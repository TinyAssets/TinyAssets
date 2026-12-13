/**
 * A package installed by copy (`src/packages.ts`, ADR-039 decision 3): an agent's folder with a
 * `manifest.json`, copied whole as a new agent, never over anything, and nothing written for a
 * package that does not read; and the files plane's copy beneath it (`Files.copy`).
 */
import { describe, expect, it } from "vitest";

import { OWNER } from "../src/authority";
import { FILE_INDEX_FULL, FILE_SHARE } from "../src/files";
import { INDEX_BYTES } from "../src/manifest";
import { PACKAGE_MANIFEST_MAX } from "../../contract/src/agent-definition";
import { MAX_PATH_BYTES } from "../../contract/src/limits";
import { carried } from "../src/starter-package";
import { AGENTS_OWNER_ONLY } from "../src/paths";
import { MUSE, rig, type Rig } from "./ledger-support";
import { crowd, failure, inFiles, setFiles } from "./support";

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
