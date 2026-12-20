/**
 * A package installed by copy (`src/packages.ts`, ADR-039 decision 3): an agent's folder with a
 * `manifest.json`, copied whole as a new agent, never over anything, and nothing written for a
 * package that does not read; and the files plane's copy beneath it (`Files.copy`). And a
 * published package as another owner reads it (`publishedPackages`, `publishedFiles`): only the
 * folders `published.json` names, whole and verbatim, and nothing else of the publisher's. And
 * another owner's package copied (`package_copy` with `owner`): its pages staged as they come
 * and landed whole in one unit, or nothing written (`Files.stage`, `land`); the test plays the
 * postmaster, as `outbox.test.ts` does.
 */
import { evictDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { until } from "../../ci/workerd";
import { OWNER } from "../src/authority";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { cut } from "../../contract/src/content";
import { refusalOf } from "../../contract/src/refusal";
import { PUBLISHED } from "../../contract/src/paths";
import { FILE_INDEX_FULL, FILE_SHARE } from "../src/files";
import { ADMITTED_FILE_BYTES } from "../src/holds";
import { INDEX_BYTES } from "../src/manifest";
import { PACKAGE_MANIFEST_MAX } from "../../contract/src/agent-definition";
import { BATCH_BYTES, CHUNK_BYTES, MAX_PATH_BYTES } from "../../contract/src/limits";
import { carried } from "../src/starter-package";
import { AGENTS_OWNER_ONLY } from "../src/paths";
import { MUSE, rig, type Rig } from "./ledger-support";
import { crowd, failure, fileCounters, inFiles, setFiles } from "./support";

const MAIN = "/workspace/agents/main";
/** The files of the starter's `main`, the package every owner holds, by name in its folder. */
const MAIN_FILES = carried().files.filter((file) => file.path.startsWith(`${MAIN}/`))
  .map((file) => file.path.slice(MAIN.length + 1));
const MANIFEST = { description: "Drafts the owner's posts." };
const AGENT = { engine: "auto", scopes: ["read_files"] };

const install = (r: Rig, from: string, agent: string, binding = r.session(null)) =>
  r.stub.packageCopy(binding, { package: from, agent });
const textOf = async (r: Rig, path: string) =>
  (await r.stub.fileText(r.bind(null), { path })).text;
const stat = async (r: Rig, path: string) =>
  (await r.stub.fileStat(r.bind(null), { path })).entry;
const write = (r: Rig, path: string, content: string, mode = 0) =>
  r.stub.fileWrite(r.session(null), { path, expected_etag: null, content, mode });
const liveAgents = async (r: Rig) => (await r.stub.outsideAgents(r.bind(null))).owner_agents
  .filter((agent) => agent.retired_at === null).map((agent) => agent.agent).sort();

describe("a package's install", () => {
  it("copies the package's folder whole as a new agent, and never over one", async () => {
    const r = await rig();
    expect(MAIN_FILES).toContain("manifest.json");
    const { agent, entry } = await install(r, MAIN, "writer");
    expect([agent, entry.path, entry.kind]).toEqual(["writer", "/workspace/agents/writer", "dir"]);
    for (const name of MAIN_FILES) {
      expect(await textOf(r, `/workspace/agents/writer/${name}`))
        .toBe(await textOf(r, `${MAIN}/${name}`));
    }
    expect(await liveAgents(r)).toEqual(["main", "writer"]);
    // The copy is the owner's own: changing it leaves the package as it was.
    await write(r, "/workspace/agents/writer/AGENTS.md", "Write the owner's posts.");
    expect(await textOf(r, `${MAIN}/AGENTS.md`))
      .toBe(carried().files.find((file) => file.path === `${MAIN}/AGENTS.md`)!.text);
    const before = await stat(r, "/workspace/agents/writer/AGENTS.md");
    expect(await failure(() => install(r, MAIN, "writer")))
      .toMatchObject({ code: "exists",
                       message: "exists: /workspace/agents/writer is there already" });
    expect(await stat(r, "/workspace/agents/writer/AGENTS.md")).toEqual(before);
  });

  it("copies every level below the folder, each file with its text and mode", async () => {
    const r = await rig();
    const skill = "/.agents/skills/drafting/SKILL.md";
    const script = "/bin/post.sh";
    await write(r, `${MAIN}${skill}`, "---\nname: drafting\n---\nDraft a post.");
    await write(r, `${MAIN}${script}`, "#!/bin/sh\necho posted", 1);
    await install(r, MAIN, "writer");
    for (const [path, mode] of [[skill, 0], [script, 1]] as const) {
      expect([await textOf(r, `/workspace/agents/writer${path}`),
              (await stat(r, `/workspace/agents/writer${path}`))!.mode])
        .toEqual([await textOf(r, `${MAIN}${path}`), mode]);
    }
  });

  it("copies a starter's pending update beside its file: the copy is whole", async () => {
    const r = await rig();
    const offer = "A newer AGENTS.md the starter offers main.";
    await write(r, `${MAIN}/AGENTS.md.ta-new`, offer);
    await install(r, MAIN, "writer");
    expect(await textOf(r, "/workspace/agents/writer/AGENTS.md.ta-new")).toBe(offer);
    expect(await textOf(r, "/workspace/agents/writer/AGENTS.md"))
      .toBe(await textOf(r, `${MAIN}/AGENTS.md`));
  });

  it("copies no path past the bytes a path may hold, which no door could name", async () => {
    const r = await rig();
    await write(r, "/workspace/packages/p/manifest.json", JSON.stringify(MANIFEST));
    await write(r, "/workspace/packages/p/agent.json", JSON.stringify(AGENT));
    let path = "/workspace/packages/p";
    while (MAX_PATH_BYTES - path.length > 201) {
      path += `/${"d".repeat(200)}`;
    }
    await write(r, `${path}/`.padEnd(MAX_PATH_BYTES, "f"), "deep");
    expect(await failure(() => install(r, "/workspace/packages/p", "writer01")))
      .toMatchObject({ code: "invalid", message: `a path below would pass the ` +
                       `${MAX_PATH_BYTES} bytes a path may hold, which no door could name` });
    expect(await stat(r, "/workspace/agents/writer01")).toBeNull();
    // A new folder no longer than the package's fits.
    expect((await install(r, "/workspace/packages/p", "x")).agent).toBe("x");
  });

  it("copies nothing past the owner's index or a client's share of it", async () => {
    const r = await rig();
    const back = await crowd(r.stub, INDEX_BYTES, 0);
    expect((await failure(() => install(r, MAIN, "writer"))).code).toBe(FILE_INDEX_FULL);
    expect(await stat(r, "/workspace/agents/writer")).toBeNull();
    await back();
    await r.register(MUSE);
    await setFiles(r, { client_share: 1 });
    await r.stub.fileWrite(r.bind(MUSE), { path: "/workspace/muse.md", expected_etag: "",
                                           content: "m" });
    await crowd(r.stub, Math.floor(INDEX_BYTES / 100), 0, `client:${MUSE.client}`);
    expect((await failure(() => install(r, MAIN, "helper", r.bind(MUSE)))).code)
      .toBe(FILE_SHARE);
    expect(await stat(r, "/workspace/agents/helper")).toBeNull();
    expect((await install(r, MAIN, "writer")).agent).toBe("writer");
  });

  it("writes nothing for a folder that is no package, or a file of it that does not read",
     async () => {
    const r = await rig();
    await write(r, "/workspace/notes/a.md", "a");
    await write(r, "/workspace/pkg/manifest.json", JSON.stringify(MANIFEST));
    const refused = async (from: string, agent = "x") => {
      const { code, message } = await failure(() => install(r, from, agent));
      expect(await stat(r, `/workspace/agents/${agent}`)).toBeNull();
      return `${code}: ${message}`;
    };
    const is = "a package is an agent's folder holding its agent.json and a manifest.json";
    expect(await refused("/workspace/notes/a.md"))
      .toBe(`not_found: /workspace/notes/a.md holds no manifest.json: ${is}`);
    expect(await refused("/workspace/notes"))
      .toBe(`not_found: /workspace/notes holds no manifest.json: ${is}`);
    expect(await refused("/workspace/pkg"))
      .toBe(`invalid: /workspace/pkg holds no agent.json: ${is}`);
    await write(r, "/workspace/odd/manifest.json", JSON.stringify(MANIFEST));
    await write(r, "/workspace/odd/agent.json/a.md", "A folder, not an agent.json.");
    expect(await refused("/workspace/odd"))
      .toBe(`invalid: /workspace/odd holds no agent.json: ${is}`);
    await write(r, "/workspace/pkg/agent.json", JSON.stringify(AGENT));
    expect(await refused("/workspace/pkg", "-x")).toMatch(/^invalid: an agent id is /);
    await write(r, "/workspace/pkg/hooks.json", "{}");
    expect(await refused("/workspace/pkg"))
      .toBe("agent_file_invalid: hooks.json: holds only hooks, an object of hooks by event");
    await write(r, "/workspace/pkg/hooks.json", JSON.stringify({ hooks: {} }));
    await write(r, "/workspace/pkg/manifest.json", JSON.stringify({ ...MANIFEST, version: 2 }));
    expect(await refused("/workspace/pkg"))
      .toBe("agent_file_invalid: manifest.json: holds only a description");
    const at = JSON.stringify(MANIFEST).padEnd(PACKAGE_MANIFEST_MAX, " ");
    await write(r, "/workspace/pkg/manifest.json", `${at} `);
    expect(await refused("/workspace/pkg")).toBe("agent_file_invalid: manifest.json: is past " +
      `${PACKAGE_MANIFEST_MAX} bytes, the most a manifest holds`);
    // A byte-order mark is no part of the text its reader is given: at the most, it copies.
    await write(r, "/workspace/pkg/manifest.json", `﻿${at}`);
    expect(await install(r, "/workspace/pkg", "y")).toMatchObject({ agent: "y" });
    await write(r, "/workspace/pkg/manifest.json", JSON.stringify(MANIFEST));
    expect(await install(r, "/workspace/pkg", "x")).toMatchObject({ agent: "x" });
    expect(await liveAgents(r)).toEqual(["main", "x", "y"]);
  });

  it("is a write in the owner's trees: a full grant installs, a narrowed one never",
     async () => {
    const r = await rig();
    await r.register(MUSE);
    const client = r.bind(MUSE);
    const { entry } = await install(r, MAIN, "helper", client);
    expect(entry.writer).toBe(`client:${MUSE.client}`);
    expect((await stat(r, "/workspace/agents/helper/agent.json"))!.writer)
      .toBe(`client:${MUSE.client}`);
    const [row] = (await r.stub.grantList(r.bind(null))).clients;
    await r.stub.grantSet(r.session(null), { client: MUSE.client, source: "mcp", mode: "scoped",
      scopes: [{ agent: "main", capability: "write_files" }],
      expected_revision: row!.revision, name: "" });
    expect((await failure(() => install(r, MAIN, "other", client))).message)
      .toBe(AGENTS_OWNER_ONLY);
    expect(await stat(r, "/workspace/agents/other")).toBeNull();
  });
});

/** What another owner reads of `r`'s published packages: its binding, as the postmaster's. */
const visitor = (r: Rig): Binding => ({ owner: r.owner, caller: "user_visitor", origin: null });
const publish = (r: Rig, names: readonly string[]) =>
  r.stub.fileWrite(r.session(null), { path: PUBLISHED, expected_etag: null,
                                      content: JSON.stringify({ packages: names }) });

/** One piece of a published package's page, as `publishedFiles` answers it. */
type Piece = { path: string; kind: string; size?: number; mode?: number; offset?: number;
               bytes?: Uint8Array; chunks?: string[] };
type Next = { after: string; offset: number; state: string } | null;

/** A page after the package changed below its folder since its first page. */
const CHANGED = { code: "conflict", message: "main changed as it was read; read the package " +
                  "again" };

/** Every page of the published package `name`, as a visitor reads them, in order. */
async function pages(r: Rig, name: string, binding = visitor(r)):
    Promise<{ entries: Piece[]; next: Next }[]> {
  const read: { entries: Piece[]; next: Next }[] = [];
  let next: Next = null;
  do {
    const page = await r.stub.publishedFiles(binding, { package: name, ...next }) as
      unknown as { entries: Piece[]; next: Next };
    read.push(page);
    next = page.next;
  } while (next !== null);
  return read;
}

/** The files the pages make, each file's pieces joined in order, by path. */
function joined(read: readonly { entries: Piece[] }[]): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  for (const piece of read.flatMap((page) => page.entries)) {
    if (piece.kind === "file") {
      const had = files.get(piece.path) ?? new Uint8Array(0);
      expect(piece.offset).toBe(had.length);
      const whole = new Uint8Array(had.length + piece.bytes!.length);
      whole.set(had);
      whole.set(piece.bytes!, had.length);
      files.set(piece.path, whole);
    }
  }
  return files;
}

describe("a published package, as another owner reads it", () => {
  it("lists the packages the owner publishes, each by its folder and description, and the " +
     "ones that are none in the package rule's words", async () => {
    const r = await rig();
    expect(await r.stub.publishedPackages(visitor(r))).toEqual({ packages: [], refused: [] });
    await install(r, MAIN, "writer");
    await write(r, "/workspace/agents/writer/manifest.json", JSON.stringify(MANIFEST));
    await install(r, MAIN, "private");
    // The rule reads an agent's entry alone, and so does the directory: never its file.
    await write(r, "/workspace/agents/large/manifest.json", JSON.stringify(MANIFEST));
    await inFiles(r.stub, (files) => files.write(
      "/workspace/agents/large/agent.json", new Uint8Array(ADMITTED_FILE_BYTES + 1),
      { expected: null, writer: OWNER }));
    await publish(r, ["writer", "main", "large", "gone"]);
    const is = "a package is an agent's folder holding its agent.json and a manifest.json";
    expect(await r.stub.publishedPackages(visitor(r))).toEqual({
      packages: [{ package: "writer", description: MANIFEST.description },
                 { package: "main", description: (JSON.parse(await textOf(
                   r, `${MAIN}/manifest.json`)) as typeof MANIFEST).description },
                 { package: "large", description: MANIFEST.description }],
      refused: [{ package: "gone",
                  why: `/workspace/agents/gone holds no manifest.json: ${is}` }],
    });
    await write(r, PUBLISHED, JSON.stringify({ packages: ["main", "main"] }));
    expect(await failure(() => r.stub.publishedPackages(visitor(r)))).toMatchObject({
      code: "agent_file_invalid",
      message: "published.json: names each package once, by its folder's name: an agent's id" });
  });

  it("reads a published package's files whole and verbatim, a page at a time, and nothing " +
     "of the publisher's but the package", async () => {
    const r = await rig();
    // Three chunks, the last short, and bytes no text decoder keeps.
    const large = new Uint8Array(2 * CHUNK_BYTES + 7).map((_, at) => (at * 31 + 7) % 256);
    await inFiles(r.stub, (files) => files.write(`${MAIN}/data/big.bin`, large,
                                                 { expected: null, writer: OWNER }));
    await write(r, `${MAIN}/bin/post.sh`, "#!/bin/sh\necho posted", 1);
    await write(r, "/workspace/notes/private.md", "the owner's own");
    await publish(r, ["main"]);
    const read = await pages(r, "main");
    expect(read.length).toBeGreaterThan(1);
    for (const page of read) {
      expect(page.entries.reduce((sum, piece) => sum + (piece.bytes?.length ?? 0), 0))
        .toBeLessThanOrEqual(BATCH_BYTES);
    }
    const files = joined(read);
    const names = [...MAIN_FILES, "data/big.bin", "bin/post.sh"].sort();
    expect([...files.keys()].sort()).toEqual(names);
    // Compared as bytes: a deep equality of 8 MiB, element by element, takes down the runtime.
    expect(Buffer.compare(files.get("data/big.bin")!, large)).toBe(0);
    for (const name of MAIN_FILES) {
      expect(new TextDecoder().decode(files.get(name))).toBe(await textOf(r, `${MAIN}/${name}`));
    }
    const pieces = read.flatMap((page) => page.entries);
    expect(pieces.filter((piece) => piece.kind === "dir").map((piece) => piece.path))
      .toEqual(expect.arrayContaining(["data", "bin"]));
    expect(pieces.find((piece) => piece.path === "bin/post.sh")).toMatchObject({ mode: 1 });
    // Nothing of the publisher's own crosses: who wrote a file, when, or its versions; a larger
    // file's first piece names its chunks' hashes, the bytes the pages send, and only it.
    for (const piece of pieces) {
      expect(Object.keys(piece).filter((key) => !["path", "kind", "size", "mode", "offset",
                                                   "bytes", "chunks"].includes(key))).toEqual([]);
    }
    expect(pieces.filter((piece) => piece.chunks !== undefined)
      .map((piece) => [piece.path, piece.offset, piece.chunks]))
      .toEqual([["data/big.bin", 0, cut(large).map((chunk) => chunk.sha256)]]);
  });

  it("serves no folder it does not publish, in one set of words, and no caller but a visitor",
     async () => {
    const r = await rig();
    await install(r, MAIN, "private");
    const unpublished = async (name: string) => {
      const refused = await failure(() => r.stub.publishedFiles(visitor(r), { package: name }));
      return [refused.code, refused.message];
    };
    const words = (name: string) => ["not_found", `no published package ${name}`];
    expect(await unpublished("private")).toEqual(words("private"));
    expect(await unpublished("absent")).toEqual(words("absent"));
    await publish(r, ["main"]);
    expect(await unpublished("private")).toEqual(words("private"));
    expect((await failure(() => r.stub.publishedFiles(visitor(r), { package: "../notes" })))
      .code).toBe("invalid");
    // A next page carries its first page's state, a first page none; one it never told is
    // refused as a stale one is.
    const asked = (cursor: object) => failure(() => r.stub.publishedFiles(
      visitor(r), { package: "main", ...cursor }));
    for (const cursor of [{ after: "agent.json" }, { state: "0".repeat(64) },
                          { after: "agent.json", state: "a state" }]) {
      expect(await asked(cursor)).toMatchObject({
        code: "invalid", message: "a next page carries its first page's state, and only it" });
    }
    expect(await asked({ after: "agent.json", state: "0".repeat(64) })).toMatchObject({
      code: "conflict", message: "main changed as it was read; read the package again" });
    // Only another owner reads them: the owner's own callers read their files as files.
    for (const own of [r.bind(null), r.session(null)]) {
      expect(await failure(() => r.stub.publishedFiles(own, { package: "main" })))
        .toMatchObject({ code: "refused", message: "only another owner, visiting through the " +
                         "postmaster, reads this door" });
    }
    // Withdrawn, it is gone at the next page.
    await publish(r, []);
    expect(await unpublished("main")).toEqual(words("main"));
  });

  it("refuses a page that goes on in a file changed since: read it again", async () => {
    const r = await rig();
    // Two chunks of a page's two: the second goes on the next page.
    const large = new Uint8Array(2 * CHUNK_BYTES).fill(1);
    const put = (bytes: Uint8Array) => inFiles(r.stub, async (files) => files.write(
      `${MAIN}/data/big.bin`, bytes, { expected: null, writer: OWNER }));
    await put(large);
    await publish(r, ["main"]);
    let next: Next = null;
    for (;;) {
      const page = await r.stub.publishedFiles(visitor(r), { package: "main", ...next }) as
        unknown as { next: Next };
      next = page.next;
      if (next === null || next.offset > 0) {
        break;
      }
    }
    expect(next).toMatchObject({ after: "data/big.bin", offset: CHUNK_BYTES });
    await put(large.map(() => 2));
    expect(await failure(() => r.stub.publishedFiles(visitor(r), { package: "main", ...next })))
      .toMatchObject(CHANGED);
  });

  /** Each change below the folder, or another folder under its name, after a first page. */
  const changes: [string, (r: Rig) => Promise<unknown>][] = [
    ["an edit of a file a page sent", async (r) => r.stub.fileWrite(r.session(null), {
      path: `${MAIN}/hooks.json`, expected_etag: (await stat(r, `${MAIN}/hooks.json`))!.etag,
      content: JSON.stringify({ hooks: [] }) })],
    ["an edit of a file below a folder a page sent", (r) => inFiles(r.stub, (files) =>
      files.write(`${MAIN}/data/a.bin`, new Uint8Array(CHUNK_BYTES).fill(2),
                  { expected: files.stat(`${MAIN}/data/a.bin`)!.etag, writer: OWNER }))],
    ["a delete of a file a page sent", (r) => inFiles(r.stub, (files, unit) => unit(
      () => files.remove(`${MAIN}/SOUL.md`, { expected: files.stat(`${MAIN}/SOUL.md`)!.etag,
                                              writer: OWNER })))],
    ["a delete of a file a page sent, its history let go", async (r) => {
      await inFiles(r.stub, (files, unit) => unit(() => files.remove(`${MAIN}/SOUL.md`, {
        expected: files.stat(`${MAIN}/SOUL.md`)!.etag, writer: OWNER })));
      return inFiles(r.stub, (files, unit) => unit(() => files.purge(`${MAIN}/SOUL.md`)));
    }],
    ["another folder under its name", (r) => inFiles(r.stub, (files, unit) => unit(() => {
      const moved = (from: string, to: string) => files.rename(from, to, {
        expected: files.stat(from)!.etag, replace: false, writer: OWNER });
      moved(MAIN, "/workspace/agents/was");
      return moved("/workspace/agents/other", MAIN);
    }))],
  ];

  it.each(changes)("refuses the next page after %s: read it again", async (_, change) => {
    const r = await rig();
    await install(r, MAIN, "other");
    // Two files of a chunk each: the second starts the next page, the folder's own files sent.
    for (const name of ["a.bin", "b.bin"]) {
      await inFiles(r.stub, (files) => files.write(`${MAIN}/data/${name}`,
                                                   new Uint8Array(CHUNK_BYTES).fill(1),
                                                   { expected: null, writer: OWNER }));
    }
    await publish(r, ["main", "other"]);
    const read = async () => await r.stub.publishedFiles(visitor(r), { package: "main" }) as
      unknown as { entries: Piece[]; next: Next };
    const first = await read();
    expect(first.entries.map((piece) => piece.path)).toEqual(
      expect.arrayContaining(["agent.json", "hooks.json", "SOUL.md", "data/a.bin"]));
    expect(first.next).toMatchObject({ after: "data/a.bin", offset: 0 });
    // What the owner writes beside the folder moves nothing of it, nor of what a page tells.
    await write(r, "/workspace/notes/beside.md", "beside");
    expect((await read()).next).toEqual(first.next);
    const again = () => r.stub.publishedFiles(visitor(r), { package: "main", ...first.next });
    expect((await again() as unknown as { entries: Piece[] }).entries[0]!.path)
      .toBe("data/b.bin");
    // A rewrite of equal bytes moves the file's version and time, and nothing the state holds:
    // the next page goes on, the copy still one state's.
    const hooks = (await stat(r, `${MAIN}/hooks.json`))!;
    await r.stub.fileWrite(r.session(null), { path: `${MAIN}/hooks.json`,
                                              expected_etag: hooks.etag,
                                              content: await textOf(r, `${MAIN}/hooks.json`) });
    expect((await stat(r, `${MAIN}/hooks.json`))!.version).toBeGreaterThan(hooks.version);
    expect((await again() as unknown as { entries: Piece[] }).entries[0]!.path)
      .toBe("data/b.bin");
    // Another folder holding the same files, under its name, reads on into the same copy.
    await inFiles(r.stub, (files, unit) => unit(() => {
      const twin = "/workspace/agents/twin";
      files.copy(MAIN, twin, { writer: OWNER, expected: new Map() });
      const moved = (from: string, to: string) => files.rename(from, to, {
        expected: files.stat(from)!.etag, replace: false, writer: OWNER });
      moved(MAIN, "/workspace/agents/first");
      return moved(twin, MAIN);
    }));
    expect((await again() as unknown as { entries: Piece[] }).entries[0]!.path)
      .toBe("data/b.bin");
    // Another package holding other files refuses the cursor of this one's read.
    expect(await failure(() => r.stub.publishedFiles(visitor(r), {
      package: "other", ...first.next }))).toMatchObject({
      code: "conflict", message: "other changed as it was read; read the package again" });
    await change(r);
    expect(await failure(again)).toMatchObject(CHANGED);
  });
});

describe("the files plane's copy", () => {
  it("copies nothing when a file its caller read changed", async () => {
    const r = await rig();
    const copied = (expected: ReadonlyMap<string, string | null>) => inFiles(r.stub,
      (files, unit) => unit(() => files.copy(MAIN, "/workspace/agents/copy",
                                             { writer: OWNER, expected })));
    const read = await inFiles(r.stub, (files) => files.open(`${MAIN}/agent.json`).content_id);
    expect((await failure(() => copied(new Map([[`${MAIN}/agent.json`, `${read}x`]])))).message)
      .toBe(`${MAIN}/agent.json changed as it was copied; copy it again`);
    expect((await failure(() => copied(new Map([[`${MAIN}/absent.json`, read]])))).message)
      .toBe(`${MAIN}/absent.json changed as it was copied; copy it again`);
    expect(await stat(r, "/workspace/agents/copy")).toBeNull();
    expect(await copied(new Map([[`${MAIN}/agent.json`, read], [`${MAIN}/absent.json`, null]])))
      .toMatchObject({ path: "/workspace/agents/copy", kind: "dir", writer: OWNER });
  });
});

/** The postmaster's binding for `r`'s owner, as only the postmaster builds it. */
const postmaster = (r: Rig): Binding =>
  ({ owner: r.owner, caller: PLATFORM_CALLER, origin: null, postmaster: true }) as Binding;

/** A message of an outbox, as the postmaster reads it. */
type Message = { id: string; recipient: string; door: string; request: object | null };
type Page = { entries: Piece[]; next: Next };

/**
 * `installer`'s copy of `publisher`'s published package `name` as `agent`, the test carrying
 * each of its messages as the postmaster does: `publishedFiles` called as the installer
 * visiting, its answer (as `change` makes it of the page it is, from 0) or its refusal handed
 * back. `between` runs after each page's answer, once the next message is posted or the copy
 * has ended. Its outcome: the copy's answer, or its refusal.
 */
async function copied(installer: Rig, publisher: Rig, name: string, agent: string,
                      change: (page: Page, at: number) => Page = (page) => page,
                      between: (at: number) => Promise<void> = async () => {}):
    Promise<{ agent: string; entry: { path: string } } | { code: string; message: string }> {
  let ended = false;
  const outcome = installer.stub.packageCopy(installer.session(null),
                                             { owner: publisher.owner, package: name, agent })
    .then((answer) => answer as unknown as { agent: string; entry: { path: string } },
          (error: Error) => ({ code: refusalOf(error)?.code ?? "", message: error.message }))
    .finally(() => { ended = true; });
  const waiting = async () => (await installer.stub.outboxRead(postmaster(installer)))
    .messages as unknown as Message[];
  let read: Message[] = [];
  for (let at = 0; ; at++) {
    read = [];
    await until(async () => ended || (read = await waiting()).length > 0, "a message or the end");
    if (read.length === 0) {
      return outcome;
    }
    const [message] = read;
    expect(read).toHaveLength(1);
    expect([message!.recipient, message!.door]).toEqual([publisher.owner, "publishedFiles"]);
    let answered: object;
    try {
      const page = await publisher.stub.publishedFiles(
        { owner: publisher.owner, caller: installer.owner, origin: null },
        message!.request as never) as unknown as Page;
      answered = { answer: change(page, at) };
    } catch (error) {
      answered = { refused: { code: refusalOf(error)!.code, message: (error as Error).message } };
    }
    await installer.stub.outboxAnswer(postmaster(installer), { id: message!.id, ...answered });
    await until(async () => ended || (await installer.sql(
      "SELECT COUNT(*) AS n FROM outbox WHERE id != ?", message!.id))[0]!["n"] === 1,
                "the next message or the end");
    await between(at);
  }
}

/** The bytes of each file below `dir` in `r`'s files, and each folder, by its path there. */
async function treeOf(r: Rig, dir: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const rows = await r.sql("SELECT parent, name, kind, content_id, mode FROM file_entries " +
                           "WHERE parent = ? OR parent LIKE ? ESCAPE '!'", dir,
                           `${dir.replaceAll("!", "!!").replaceAll("%", "!%")
                             .replaceAll("_", "!_")}/%`);
  for (const row of rows) {
    const path = `${row["parent"] as string}/${row["name"] as string}`.slice(dir.length + 1);
    found.set(path, `${row["kind"] as string}:${row["content_id"] as string | null}:` +
                    `${row["mode"] as number}`);
  }
  return found;
}

/** What a failed copy leaves: no copy, no stage, no upload open, every counter as recounted. */
async function nothingLeft(r: Rig, target: string): Promise<void> {
  expect(await stat(r, target)).toBeNull();
  expect((await r.sql("SELECT COUNT(*) AS n FROM file_staged"))[0]!["n"]).toBe(0);
  expect((await r.sql("SELECT COUNT(*) AS n FROM file_intents"))[0]!["n"]).toBe(0);
  const [kept, recounted] = await fileCounters(r.stub);
  expect(kept).toEqual(recounted);
}

/** Alice's `main` with three chunks (the last short), a file of one chunk twice, and an empty. */
async function publishedMain(alice: Rig): Promise<Uint8Array> {
  const large = new Uint8Array(2 * CHUNK_BYTES + 7).map((_, at) => (at * 31 + 7) % 256);
  await inFiles(alice.stub, async (files) => {
    await files.write(`${MAIN}/data/big.bin`, large, { expected: null, writer: OWNER });
    await files.write(`${MAIN}/data/twice.bin`, new Uint8Array(2 * CHUNK_BYTES).fill(3),
                      { expected: null, writer: OWNER });
  });
  await write(alice, `${MAIN}/bin/post.sh`, "#!/bin/sh\necho posted", 1);
  await write(alice, `${MAIN}/empty.md`, "");
  await publish(alice, ["main"]);
  return large;
}

describe("another owner's package, copied", () => {
  it("lands every page's entries whole, verbatim and the installer's own, and shows nothing " +
     "before the last page", async () => {
    const [alice, bob] = [await rig(), await rig()];
    await publishedMain(alice);
    const target = "/workspace/agents/writer";
    const staged = async () => (await bob.sql("SELECT COUNT(*) AS n FROM file_staged"))[0]!["n"];
    let pages = 0;
    const answer = await copied(bob, alice, "main", "writer", (page) => page, async () => {
      pages++;
      if ((await bob.sql("SELECT COUNT(*) AS n FROM outbox"))[0]!["n"] === 1) {
        // Between pages: the entries so far are staged, counted as the index counts an entry,
        // and nothing is at the copy's path.
        expect(await staged()).toBeGreaterThan(0);
        expect(await stat(bob, target)).toBeNull();
        const [kept, recounted] = await fileCounters(bob.stub);
        expect(kept).toEqual(recounted);
      }
    });
    expect(pages).toBeGreaterThan(2);
    expect(answer).toMatchObject({ agent: "writer", entry: { path: target } });
    expect(await treeOf(bob, target)).toEqual(await treeOf(alice, MAIN));
    expect([...(await treeOf(bob, target)).keys()]).toEqual(expect.arrayContaining(
      ["data/big.bin", "data/twice.bin", "bin/post.sh", "empty.md", "agent.json"]));
    expect((await stat(bob, `${target}/bin/post.sh`))!.mode).toBe(1);
    expect((await stat(bob, `${target}/agent.json`))!.writer).toBe(OWNER);
    expect(await liveAgents(bob)).toEqual(["main", "writer"]);
    await nothingLeft(bob, "/workspace/agents/absent");
    // Its chunks are the installer's own, live under its own scope.
    const chunks = await bob.sql("SELECT state FROM file_chunks k JOIN file_content_chunks x " +
                                 "ON x.sha256 = k.sha256 JOIN file_entries e ON " +
                                 "e.content_id = x.content_id WHERE e.parent = ?",
                                 `${target}/data`);
    expect(chunks.length).toBeGreaterThan(0);
    expect(new Set(chunks.map((row) => row["state"]))).toEqual(new Set(["live"]));
  });

  /** Each way a page may be wrong, and the refusal the copy fails with. */
  const wrong: [string, (page: Page, at: number) => Page, string, RegExp][] = [
    ["a piece that is not its hash's bytes", (page) => ({ ...page, entries: page.entries.map(
      (piece) => piece.path === "data/big.bin" && piece.offset === CHUNK_BYTES
        ? { ...piece, bytes: piece.bytes!.map((byte, at) => at === 0 ? byte ^ 1 : byte) }
        : piece) }), "invalid", /data\/big\.bin that is not its hash's bytes/],
    ["a path outside the package", (page, at) => at > 0 ? page : { ...page, entries: [
      ...page.entries, { path: "../main/stray.md", kind: "file", size: 1, mode: 0, offset: 0,
                         bytes: new Uint8Array([1]) }] }, "invalid",
     /a path has no empty, \. or \.\. component/],
    ["a page that ends inside a file", (page) => page.next !== null && page.next.offset > 0
      ? { ...page, next: null } : page, "invalid", /ends data\/big\.bin before its last piece/],
    ["a page that holds nothing and goes on", (page, at) => at > 0 ? page
      : { ...page, entries: [] }, "invalid", /holds nothing and goes on/],
    ["a piece out of its place", (page) => ({ ...page, entries: page.entries.map(
      (piece) => piece.offset !== undefined && piece.offset > 0
        ? { ...piece, offset: piece.offset + 1 } : piece) }), "invalid", /out of its place/],
    ["a definition file's first piece out of its place", (page) => ({ ...page,
      entries: page.entries.map((piece) => piece.path === "agent.json"
        ? { ...piece, offset: 1 } : piece) }), "invalid", /agent\.json out of its place/],
    ["a cursor past the bytes a request holds", (page) => page.next === null ? page
      : { ...page, next: { ...page.next, after: "a".repeat(30_000) } }, "invalid",
     /request is at most 25000 bytes of JSON/],
  ];

  it.each(wrong)("writes nothing for %s", async (_, change, code, words) => {
    const [alice, bob] = [await rig(), await rig()];
    await publishedMain(alice);
    const refused = await copied(bob, alice, "main", "writer", change);
    expect(refused).toMatchObject({ code });
    expect((refused as { message: string }).message).toMatch(words);
    await nothingLeft(bob, "/workspace/agents/writer");
  });

  it("writes nothing for a publisher's refusal at any page, or a package that does not read",
     async () => {
    const [alice, bob] = [await rig(), await rig()];
    await publishedMain(alice);
    // The package changes after the first page: the next is refused, and so is the copy.
    let once = false;
    const changed = await copied(bob, alice, "main", "writer", (page) => page, async () => {
      if (!once) {
        once = true;
        await write(alice, `${MAIN}/later.md`, "later");
      }
    });
    expect(changed).toMatchObject(CHANGED);
    await nothingLeft(bob, "/workspace/agents/writer");
    // Its hooks do not read: refused after the last page, as a local install refuses it.
    const hooks = await textOf(alice, `${MAIN}/hooks.json`);
    await rewrite(alice, `${MAIN}/hooks.json`, "not json");
    expect(await copied(bob, alice, "main", "writer"))
      .toMatchObject({ code: "agent_file_invalid" });
    await nothingLeft(bob, "/workspace/agents/writer");
    // And never over an agent the installer has: refused before any page is asked.
    await rewrite(alice, `${MAIN}/hooks.json`, hooks);
    let pages = 0;
    expect(await copied(bob, alice, "main", "main", (page) => (pages++, page))).toMatchObject({
      code: "exists", message: "exists: /workspace/agents/main is there already" });
    expect(pages).toBe(0);
    await nothingLeft(bob, "/workspace/agents/writer");
  });
});

/** `path`'s next version in `r`'s files, whatever is there. */
async function rewrite(r: Rig, path: string, content: string): Promise<void> {
  await r.stub.fileWrite(r.session(null), { path, content,
                                            expected_etag: (await stat(r, path))?.etag ?? null });
}

describe("the files plane's stage", () => {
  it("holds a staged file's chunks as its upload did, lands whole or not at all, and lets go " +
     "of what it held", async () => {
    const r = await rig();
    const bytes = new Uint8Array(CHUNK_BYTES + 5).fill(9);
    const chunks = cut(bytes);
    const stage = "a".repeat(32);
    const target = "/workspace/agents/staged";
    await inFiles(r.stub, async (files, unit) => {
      const { intent_id } = await unit(() => files.begin(
        bytes.length, chunks.map((c) => c.sha256), OWNER));
      await files.upload(intent_id, chunks.slice(0, 1));
      // An upload that did not send its bytes is never staged.
      await expect(unit(() => files.stage(stage, `${target}/big.bin`, OWNER,
                                          { kind: "file", mode: 0, intent: intent_id })))
        .rejects.toThrow("a chunk of this commit was never stored; send its bytes first");
      await files.upload(intent_id, chunks.slice(1));
      await unit(() => files.stage(stage, `${target}/data`, OWNER, { kind: "dir" }));
      await unit(() => files.stage(stage, `${target}/data/big.bin`, OWNER,
                                   { kind: "file", mode: 1, intent: intent_id }));
      await unit(() => files.stage(stage, `${target}/data/small.md`, OWNER, {
        kind: "file", mode: 0, bytes: new TextEncoder().encode("s") }));
      await expect(unit(() => files.stage(stage, `${target}/data`, OWNER, { kind: "dir" })))
        .rejects.toThrow(`${target}/data is staged once`);
    });
    // The upload is gone, its holds the stage's, each counted as the rows recount them.
    expect((await r.sql("SELECT COUNT(*) AS n FROM file_intents"))[0]!["n"]).toBe(0);
    let [kept, recounted] = await fileCounters(r.stub);
    expect(kept).toEqual(recounted);
    expect(await r.sql("SELECT state, holds FROM file_chunks WHERE sha256 IN (?, ?)",
                       chunks[0]!.sha256, chunks[1]!.sha256))
      .toEqual([{ state: "uploading", holds: 1 }, { state: "uploading", holds: 1 }]);
    // Over a folder there, whatever it holds: refused, the stage kept for its install to let go.
    await write(r, `${target}/other.md`, "in the way");
    expect(await failure(() => inFiles(r.stub, (files, unit) => unit(
      () => files.land(stage, target, OWNER))))).toMatchObject({ code: "exists" });
    expect(await stat(r, `${target}/data`)).toBeNull();
    await inFiles(r.stub, (files, unit) => unit(() => files.remove(target, {
      expected: files.stat(target)!.etag, recursive: true, writer: OWNER })));
    const landed = await inFiles(r.stub, (files, unit) => unit(
      () => files.land(stage, target, OWNER)));
    expect(landed).toMatchObject({ path: target, kind: "dir" });
    expect([(await stat(r, `${target}/data/big.bin`))!.mode,
            await textOf(r, `${target}/data/small.md`)]).toEqual([1, "s"]);
    expect((await r.sql("SELECT COUNT(*) AS n FROM file_staged"))[0]!["n"]).toBe(0);
    expect(await r.sql("SELECT state, holds FROM file_chunks WHERE sha256 IN (?, ?)",
                       chunks[0]!.sha256, chunks[1]!.sha256))
      .toEqual([{ state: "live", holds: 0 }, { state: "live", holds: 0 }]);
    [kept, recounted] = await fileCounters(r.stub);
    expect(kept).toEqual(recounted);
  });

  it("lets go of a stage unlanded, and of every stage an earlier instance left at its start",
     async () => {
    const r = await rig();
    const bytes = new Uint8Array(CHUNK_BYTES + 5).fill(7);
    const chunks = cut(bytes);
    const stage = (n: number) => String(n).repeat(32);
    const begun = async (at: number) => inFiles(r.stub, async (files, unit) => {
      const { intent_id } = await unit(() => files.begin(
        bytes.length, chunks.map((c) => c.sha256), OWNER));
      await files.upload(intent_id, chunks);
      await unit(() => files.stage(stage(at), `/workspace/agents/s${at}/big.bin`, OWNER,
                                   { kind: "file", mode: 0, intent: intent_id }));
    });
    const unstaged = () => inFiles(r.stub, (files, unit) => unit(() => files.unstage(stage(1))));
    await begun(1);
    expect(await unstaged()).toEqual({ ended: true });
    expect(await unstaged()).toEqual({ ended: false });
    expect(await r.sql("SELECT state, holds FROM file_chunks WHERE sha256 = ?",
                       chunks[0]!.sha256)).toEqual([{ state: "garbage", holds: 0 }]);
    await begun(2);
    await begun(3);
    expect((await r.sql("SELECT COUNT(*) AS n FROM file_staged"))[0]!["n"]).toBe(2);
    await evictDurableObject(r.stub);
    await stat(r, "/workspace/USER.md");
    expect((await r.sql("SELECT COUNT(*) AS n FROM file_staged"))[0]!["n"]).toBe(0);
    expect(await r.sql("SELECT state, holds FROM file_chunks WHERE sha256 = ?",
                       chunks[0]!.sha256)).toEqual([{ state: "garbage", holds: 0 }]);
    const [kept, recounted] = await fileCounters(r.stub);
    expect(kept).toEqual(recounted);
  });
});
