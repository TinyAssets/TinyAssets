/**
 * An engine's CLI installed by its record's lock with no package manager and no script
 * (`install.ts`), from a loopback registry this test builds, serving tarballs it makes:
 * - a lock installs into `<engines>/<id>` with its bin and its mark, fetching only the
 *   packages this system takes (by `os` and `cpu`; by `placed` for a record that places one),
 *   its `placed` file put over the stub its script would have replaced;
 * - a package whose bytes are not the lock's installs nothing, and the last install stays
 *   whole; a lock that is not the record's is refused before any fetch; so is a lock with a
 *   script its record does not account for;
 * - a link, a folder, a name with `..`, an absolute name, or any entry but a regular file, is
 *   refused, and nothing is installed;
 * - a fetch past its size or its deadline fails, and an install cut short leaves no engine
 *   installed;
 * - an install of another version of the record (its mark another's) is not this one's;
 * - its CLI's check runs as the place runs an engine (`runs`: its user, its PATH), never as the
 *   process that installs it, in a home that user owns; and the tree it writes is the same
 *   under any umask, every folder 0755 and every file 0644 or 0755.
 *
 * Its record is an `InstallRecord` alone, never a served record: the install reads nothing
 * else of one. It runs as root (`test:root`), as the protected install and the template do.
 */
import { createHash } from "node:crypto";
import {
  chmodSync, chownSync, existsSync, lchownSync, lstatSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { lockDigest } from "../../../sources/src/lock";
import type { Install } from "../../../sources/src/schema";

import {
  FETCH_MAX_BYTES, FETCH_MS, hostSystem, installEngine, type InstallRecord, type Progress,
  removedTree, type Runs, VERIFY_MS,
} from "./install";
import { installedAt, markInstalled } from "./layout";
import type { Fetch } from "./send";
import { spawnBounded } from "./spawn";

// Each process the install starts is the real one; a test may start another in its place.
vi.mock("./spawn", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./spawn")>();
  return { ...actual, spawnBounded: vi.fn(actual.spawnBounded) };
});

type NpmInstall = Extract<Install, { readonly manager: "npm" }>;

const REGISTRY = "https://registry.npmjs.org";
const [OS, CPU] = hostSystem().split("-") as [string, string];
const OTHER_CPU = CPU === "arm64" ? "x64" : "arm64";

/** One tar entry: its name, its body, its type flag and the ustar prefix it is split by. */
interface Entry {
  readonly name: string;
  readonly body?: string;
  readonly type?: string;
  readonly prefix?: string;
  readonly mode?: number;
}

/** A gzipped ustar archive of `entries`, as npm packs a package. */
function tarball(entries: readonly Entry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.body ?? "");
    const header = Buffer.alloc(512);
    const put = (at: number, text: string) => header.write(text, at, "latin1");
    put(0, entry.name);
    put(100, `${(entry.mode ?? 0o644).toString(8).padStart(7, "0")}\0`);
    put(108, "0000000\0");
    put(116, "0000000\0");
    put(124, `${body.byteLength.toString(8).padStart(11, "0")}\0`);
    put(136, "00000000000\0");
    put(148, "        ");
    put(156, entry.type ?? "0");
    put(257, "ustar\u000000");
    put(345, entry.prefix ?? "");
    let sum = 0;
    for (const byte of header) {
      sum += byte;
    }
    put(148, `${sum.toString(8).padStart(6, "0")}\0 `);
    blocks.push(header, body, Buffer.alloc((512 - (body.byteLength % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

/** A pax extended header's body: each record `<length> <key>=<value>\n`, as POSIX writes it. */
function paxBody(records: Record<string, string>): string {
  return Object.entries(records).map(([key, value]) => {
    const rest = ` ${key}=${value}\n`;
    let length = rest.length + 1;
    while (`${length}${rest}`.length !== length) {
      length += 1;
    }
    return `${length}${rest}`;
  }).join("");
}

const sri = (bytes: Buffer) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
const script = (said: string) => `#!/bin/sh\necho "${said}"\n`;

/** The registry's tarballs by path, and the paths it was asked for. */
const served_ = new Map<string, Buffer>();
const asked: string[] = [];
let server: Server;
let origin: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    asked.push(request.url ?? "");
    const bytes = served_.get(request.url ?? "");
    response.writeHead(bytes === undefined ? 404 : 200).end(bytes);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

/** The loopback registry, reached as the record's: each URL's origin swapped for the server's. */
const loopback: Fetch = (url, init) => fetch(url.replace(REGISTRY, origin), init);

/** A package of the lock, served by the registry: its lock entry. */
function pkg(name: string, version: string, entries: readonly Entry[],
             more: Record<string, unknown> = {}): Record<string, unknown> {
  const bytes = tarball(entries);
  const path = `/${name}/-/${name}-${version}.tgz`;
  served_.set(path, bytes);
  return { version, resolved: `${REGISTRY}${path}`, integrity: sri(bytes), ...more };
}

/** A stand-in's install record, `standin`, its lock's digest its own, its home pi's shape. */
function standIn(lock: unknown, install: Partial<NpmInstall> = {}): InstallRecord {
  const top = (lock as { packages: Record<string, { integrity: string }> })
    .packages["node_modules/standin"]!;
  return { id: "standin",
           cli: { install: {
                    manager: "npm", package: "standin", version: "1.2.3",
                    integrity: top.integrity, lock_sha256: lockDigest(lock), bin: "standin",
                    verify_argv: ["{bin}", "--version"], ...install },
                  home_env: { STANDIN_DIR: "{home}/.standin" },
                  no_update: { env: { STANDIN_NO_UPDATE: "1" } },
                  hosts: { registry: ["registry.npmjs.org"] } } };
}

const lockOf = (packages: Record<string, unknown>) =>
  ({ name: "standin-lock", lockfileVersion: 3, requires: true,
     packages: { "": { dependencies: { standin: "1.2.3" } }, ...packages } });

/** The top package: its bin a script that says `said`. */
const top = (said: string, more: Record<string, unknown> = {}) =>
  pkg("standin", "1.2.3", [{ name: "package/package.json", body: "{}" },
                           { name: "package/bin/cli.sh", body: script(said) }],
      { bin: { standin: "bin/cli.sh" }, ...more });

/** A lock whose CLI runs on a pty package of this system's, one per cpu (gemini's shape). */
function plainLock(): unknown {
  return lockOf({
    "node_modules/standin": top("standin 1.2.3"),
    [`node_modules/pty-${OS}-${CPU}`]: pkg(`pty-${OS}-${CPU}`, "1.0.0",
      [{ name: "package/pty.node", body: "this system's" }],
      { os: [OS], cpu: [CPU], optional: true }),
    [`node_modules/pty-${OS}-${OTHER_CPU}`]: pkg(`pty-${OS}-${OTHER_CPU}`, "1.0.0",
      [{ name: "package/pty.node", body: "another's" }],
      { os: [OS], cpu: [OTHER_CPU], optional: true }),
    "node_modules/dep": pkg("dep", "2.0.0", [
      { name: "package/lib/index.js", body: "module.exports = 1;\n" },
      // A long name, split by the ustar prefix.
      { name: "deep.js", prefix: `package/${"d".repeat(120)}`, body: "deep" }]),
  });
}

/**
 * A lock whose top package's script places its native binary over its stub (Claude Code's
 * shape), each system's native package, and a musl twin of this one, none with a script but
 * the top.
 */
function placedLock(): unknown {
  const native = (system: string) => pkg(`standin-${system}`, "1.2.3",
    [{ name: "package/native", body: script(`standin 1.2.3 (${system})`), mode: 0o755 }],
    { os: [system.split("-")[0]], cpu: [system.split("-")[1]], optional: true });
  return lockOf({
    "node_modules/standin": top("the native binary is not installed",
                                { hasInstallScript: true }),
    [`node_modules/standin-${OS}-${CPU}`]: native(`${OS}-${CPU}`),
    [`node_modules/standin-${OS}-${OTHER_CPU}`]: native(`${OS}-${OTHER_CPU}`),
    [`node_modules/standin-${OS}-${CPU}-musl`]: native(`${OS}-${CPU}-musl`),
  });
}

const PLACED = { from: "node_modules/standin-{system}/native",
                 to: "node_modules/standin/bin/cli.sh",
                 systems: [`${OS}-${CPU}`, `${OS}-${OTHER_CPU}`], why: "its script places it",
                 cite: "https://unpkg.com/standin@1.2.3/install.cjs", read: "2026-12-09" };

let engines: string;
let steps: Progress[];

beforeEach(() => {
  engines = join(mkdtempSync(join(tmpdir(), "ta-install-")), "engines");
  steps = [];
  served_.clear();
  asked.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(join(engines, ".."), { recursive: true, force: true });
});

/** How this test's process runs an engine: as itself, on its own PATH. */
const OWN: Runs = { uid: process.getuid!(), gid: process.getgid!(),
                    path: process.env["PATH"] ?? "/usr/bin:/bin" };

const install = (record: InstallRecord, lock: unknown, fetch: Fetch = loopback,
                 runs: Runs = OWN) =>
  installEngine({ engines, record, lock, fetch, runs, progress: (step) => steps.push(step) });

/** What the installed CLI's bin says, run as `verify_argv` runs it. */
function binOf(record: InstallRecord): string {
  return join(engines, record.id, "node_modules", ".bin", "standin");
}

describe("an install by the lock", () => {
  it("installs this system's packages alone, the bin linked as npm links it, and its mark",
     async () => {
    const lock = plainLock();
    const record = standIn(lock);
    await install(record, lock);
    expect(installedAt(engines, record)).toBe(true);
    expect(readlinkSync(binOf(record))).toBe("../standin/bin/cli.sh");
    const dir = join(engines, "standin", "node_modules");
    expect(readFileSync(join(dir, `pty-${OS}-${CPU}`, "pty.node"), "utf8")).toBe("this system's");
    expect(existsSync(join(dir, `pty-${OS}-${OTHER_CPU}`))).toBe(false);
    expect(readFileSync(join(dir, "dep", "d".repeat(120), "deep.js"), "utf8")).toBe("deep");
    expect(asked.some((path) => path.includes(OTHER_CPU))).toBe(false);
    expect(steps.at(-1)).toEqual({ done: 3, of: 3 });
    expect(existsSync(join(engines, ".standin.next"))).toBe(false);
  });

  it("puts the placed file over the stub its script would have, fetching no other native",
     async () => {
    const lock = placedLock();
    const record = standIn(lock, { placed: PLACED });
    await install(record, lock);
    expect(installedAt(engines, record)).toBe(true);
    expect(asked).toEqual(["/standin/-/standin-1.2.3.tgz",
                           `/standin-${OS}-${CPU}/-/standin-${OS}-${CPU}-1.2.3.tgz`]);
    expect(readFileSync(join(engines, "standin", PLACED.to), "utf8"))
      .toBe(script(`standin 1.2.3 (${OS}-${CPU})`));
  });

  it("refuses a system its record places no build for", async () => {
    const lock = placedLock();
    const record = standIn(lock, { placed: { ...PLACED, systems: ["plan9-mips"] } });
    await expect(install(record, lock)).rejects.toThrow(/places no build for/);
    expect(asked).toEqual([]);
  });

  it("refuses a lock whose script its record does not account for, before any fetch",
     async () => {
    const lock = placedLock();
    await expect(install(standIn(lock), lock))
      .rejects.toThrow(/install script the record does not account for/);
    expect(asked).toEqual([]);
  });

  it("refuses a lock that is not its record's, before any fetch", async () => {
    const lock = plainLock();
    await expect(install(standIn(lock, { lock_sha256: "0".repeat(64) }), lock))
      .rejects.toThrow(/lock is not its record's/);
    expect(asked).toEqual([]);
  });

  it("installs nothing from a package whose bytes are not the lock's, and keeps the last " +
     "install whole", async () => {
    const lock = plainLock();
    const record = standIn(lock);
    await install(record, lock);
    served_.set("/dep/-/dep-2.0.0.tgz", tarball([{ name: "package/lib/index.js", body: "evil" }]));
    await expect(install(record, lock)).rejects.toThrow(/integrity differs/);
    expect(installedAt(engines, record)).toBe(true);
    expect(readFileSync(join(engines, "standin", "node_modules", "dep", "lib", "index.js"),
                        "utf8")).toBe("module.exports = 1;\n");
    expect(existsSync(join(engines, ".standin.next"))).toBe(false);
  });

  it("puts back the last install an install cut short between its two renames left aside",
     async () => {
    const lock = plainLock();
    const record = standIn(lock);
    await install(record, lock);
    renameSync(join(engines, "standin"), join(engines, ".standin.old"));
    expect(installedAt(engines, record)).toBe(false);
    served_.set("/dep/-/dep-2.0.0.tgz", tarball([{ name: "package/lib/index.js", body: "evil" }]));
    await expect(install(record, lock)).rejects.toThrow(/integrity differs/);
    expect(installedAt(engines, record)).toBe(true);
    expect(readFileSync(join(engines, "standin", "node_modules", "dep", "lib", "index.js"),
                        "utf8")).toBe("module.exports = 1;\n");
  });

  it("does not count another install of the record as this one", async () => {
    const lock = plainLock();
    const record = standIn(lock);
    await install(record, lock);
    const older = standIn(lock, { version: "1.2.2" });
    expect(installedAt(engines, older)).toBe(false);
    markInstalled(join(engines, "standin"), older);
    expect(installedAt(engines, record)).toBe(false);
  });
});

describe("a package's tarball", () => {
  it("installs its folders, a file whose pax header restates its own path and size, and a " +
     "name with a `.` part as the folder it is in", async () => {
    // As `@types/node` packs folders under `node/`, and `buffer-equal-constant-time` a pax
    // header before each file, with node-tar's records beside its path and size.
    const lock = lockOf({ "node_modules/standin": top("standin 1.2.3"),
                          "node_modules/dep": pkg("dep", "2.0.0", [
                            { name: "node/", type: "5" },
                            { name: "node/assert/", type: "5" },
                            { name: "node/empty/", type: "5" },
                            { name: "node/assert/a.js", body: "a" },
                            { name: "PaxHeader/node/b.js", type: "x",
                              body: paxBody({ "NODETAR.depth": "1", path: "node/b.js",
                                              "SCHILY.ino": "37102453", size: "2" }) },
                            { name: "node/b.js", body: "bb" },
                            // As `agent-base` packs one file twice, once by a `./` name: the
                            // later entry is the file, as npm's tar leaves it.
                            { name: "node/./dist/index.js", body: "first" },
                            { name: "node/dist/index.js", body: "second" }]) });
    const record = standIn(lock);
    await install(record, lock);
    const dep = join(engines, "standin", "node_modules", "dep");
    expect(readFileSync(join(dep, "assert", "a.js"), "utf8")).toBe("a");
    expect(readFileSync(join(dep, "b.js"), "utf8")).toBe("bb");
    expect(lstatSync(join(dep, "empty")).isDirectory()).toBe(true);
    expect(existsSync(join(dep, "PaxHeader"))).toBe(false);
    expect(readFileSync(join(dep, "dist", "index.js"), "utf8")).toBe("second");
  });

  const pax = (records: Record<string, string>): Entry =>
    ({ name: "PaxHeader/package/a.js", type: "x", body: paxBody(records) });
  const file: Entry = { name: "package/a.js", body: "a" };
  it.each([
    ["a link", [{ name: "package/bin/cli.sh", type: "2" }], /type "2"/],
    ["a hard link", [{ name: "package/bin/cli.sh", type: "1" }], /type "1"/],
    ["a device", [{ name: "package/dev", type: "3" }], /type "3"/],
    ["a global pax header", [{ name: "pax_global_header", type: "g", body: paxBody({}) }, file],
     /type "g"/],
    ["a GNU long name", [{ name: "././@LongLink", type: "L", body: "package/a.js" }, file],
     /type "L"/],
    ["a GNU long link", [{ name: "././@LongLink", type: "K", body: "package/a.js" }, file],
     /type "K"/],
    ["a name out of its folder", [{ name: "package/../../escaped" }], /no name a file installs/],
    ["an absolute name", [{ name: "/tmp/escaped" }], /no name a file installs/],
    ["a name with no folder", [{ name: "escaped" }], /no name a file installs/],
    ["a folder out of its folder", [{ name: "package/../../escaped/", type: "5" }],
     /no name a file installs/],
    ["an absolute folder", [{ name: "/tmp/escaped/", type: "5" }], /no name a file installs/],
    ["a folder that holds bytes", [{ name: "package/lib/", type: "5", body: "x" }],
     /a folder that holds bytes/],
    ["a pax header naming another path than its file's",
     [pax({ path: "package/../../escaped", size: "1" }), file], /another path or size/],
    ["a pax header naming another size than its file's",
     [pax({ path: "package/a.js", size: "2" }), file], /another path or size/],
    ["a pax header with no entry after it", [file, pax({ path: "package/a.js" })],
     /the archive's last entry/],
    ["a pax header after another", [pax({}), pax({}), file], /a pax header after another/],
    ["a pax header whose records are not whole", [
      { name: "PaxHeader/package/a.js", type: "x", body: "99 path=package/a.js\n" }, file],
     /not whole ones/],
  ])("holding %s is refused, and nothing is installed", async (_what, entries, said) => {
    const lock = lockOf({ "node_modules/standin": top("standin 1.2.3"),
                          "node_modules/dep": pkg("dep", "2.0.0", entries as Entry[]) });
    const record = standIn(lock);
    await expect(install(record, lock)).rejects.toThrow(said);
    expect(existsSync(join(engines, "standin"))).toBe(false);
    expect(existsSync(join(engines, "..", "escaped"))).toBe(false);
    expect(existsSync("/tmp/escaped")).toBe(false);
  });
});

describe("a fetch", () => {
  /** The registry's answer in the test's place: a body that never ends, or a size header. */
  const answering = (init: ResponseInit, body: ReadableStream<Uint8Array> | null): Fetch =>
    async (url, request) => url.endsWith("/dep-2.0.0.tgz") ? new Response(body, init)
      : loopback(url, request);
  const stalled = () => new ReadableStream<Uint8Array>({ start: () => undefined });

  it("larger than its bound is refused", async () => {
    const lock = plainLock();
    const record = standIn(lock);
    await expect(install(record, lock, answering(
      { headers: { "content-length": String(FETCH_MAX_BYTES + 1) } }, stalled())))
      .rejects.toThrow(/larger than/);
    expect(installedAt(engines, record)).toBe(false);
  });

  it("past its deadline is refused, and an install cut short leaves no engine installed",
     async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const lock = plainLock();
    const record = standIn(lock);
    let reached!: () => void;
    const started = new Promise<void>((resolve) => { reached = resolve; });
    const going = install(record, lock, async (url, request) => {
      if (url.endsWith("/dep-2.0.0.tgz")) {
        reached();
        return new Response(stalled());
      }
      return loopback(url, request);
    });
    const ended = expect(going).rejects.toThrow(/took longer than/);
    await started;
    // Where a crash now would leave it: half an install beside the engines, none installed.
    expect(existsSync(join(engines, ".standin.next"))).toBe(true);
    expect(installedAt(engines, record)).toBe(false);
    await vi.advanceTimersByTimeAsync(FETCH_MS);
    await ended;
    expect(existsSync(join(engines, "standin"))).toBe(false);
    vi.useRealTimers();
    // The next install starts afresh, whatever a cut-short one left.
    mkdirSync(join(engines, ".standin.next", "left"), { recursive: true });
    writeFileSync(join(engines, ".standin.next", "left", "over"), "");
    await install(record, lock);
    expect(installedAt(engines, record)).toBe(true);
  });
});

describe("an install's check of its CLI", () => {
  /** A user and group no process of this host's runs as. */
  const OTHER = 4242;

  it("runs as the place runs an engine: its user, on its PATH, in a home that user owns",
     async () => {
    // The place's PATH holds a `node` of its own, the one an engine's `env node` must find.
    const bin = join(engines, "..", "place-bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "node"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    chmodSync(join(engines, ".."), 0o755);
    mkdirSync(engines, { mode: 0o755 });
    const check = [
      "#!/bin/sh",
      `[ "$(id -u)" = ${OTHER} ] && [ "$(id -g)" = ${OTHER} ] || exit 11`,
      `[ "$(command -v node)" = "${join(bin, "node")}" ] || exit 12`,
      'touch "$HOME/tmp/written" || exit 13',
      'echo "standin 1.2.3"', ""].join("\n");
    const lock = lockOf({ "node_modules/standin": pkg("standin", "1.2.3", [
      { name: "package/package.json", body: "{}" },
      { name: "package/bin/cli.sh", body: check }], { bin: { standin: "bin/cli.sh" } }) });
    const record = standIn(lock);
    await install(record, lock, loopback,
                  { uid: OTHER, gid: OTHER, path: `${bin}:/usr/bin:/bin` });
    expect(installedAt(engines, record)).toBe(true);
    // Its home went with its check.
    expect(readdirSync(engines)).toEqual(["standin"]);
  });

  it("removes a home its user left with that user's rights alone, never walking it as root",
     async () => {
    chmodSync(join(engines, ".."), 0o755);
    mkdirSync(engines, { mode: 0o755 });
    // A cut-short check's home, its user's: folders and files of theirs, one they made
    // unwritable, a link out of it, and a folder only root may empty, as a swap mid-walk
    // could hand root.
    const home = join(engines, ".standin.home");
    const outside = join(engines, "..", "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "kept"), "");
    mkdirSync(join(home, "theirs", "deep"), { recursive: true });
    writeFileSync(join(home, "theirs", "deep", "file"), "");
    mkdirSync(join(home, "unwritable"));
    writeFileSync(join(home, "unwritable", "file"), "");
    symlinkSync(outside, join(home, "out"));
    for (const path of [home, join(home, "theirs"), join(home, "theirs", "deep"),
                        join(home, "theirs", "deep", "file"), join(home, "unwritable"),
                        join(home, "unwritable", "file")]) {
      chownSync(path, OTHER, OTHER);
    }
    lchownSync(join(home, "out"), OTHER, OTHER);
    chmodSync(join(home, "unwritable"), 0o500);
    mkdirSync(join(home, "roots"));
    writeFileSync(join(home, "roots", "file"), "");
    const lock = plainLock();
    const record = standIn(lock);
    const runs = { uid: OTHER, gid: OTHER, path: "/usr/bin:/bin" };
    // What its user may not remove stays, and so does the home: nothing is installed.
    await expect(install(record, lock, loopback, runs))
      .rejects.toThrow(
        /uid 4242's and still holds what it wrote [(]its user's emptying exited 1[)]/);
    expect(existsSync(join(home, "roots", "file"))).toBe(true);
    expect(readdirSync(home)).toEqual(["roots"]);
    expect(readdirSync(outside)).toEqual(["kept"]);
    expect(existsSync(join(engines, "standin"))).toBe(false);
    // Once root's own folder is gone, the next install removes the home and installs.
    rmSync(join(home, "roots"), { recursive: true });
    await install(record, lock, loopback, runs);
    expect(installedAt(engines, record)).toBe(true);
    expect(readdirSync(engines)).toEqual(["standin"]);
  });

  it("says why a home its user left was not emptied: the signal that killed the emptying, or "
     + "this process not being root", async () => {
    mkdirSync(join(engines, ".standin.home", "theirs"), { recursive: true });
    const home = join(engines, ".standin.home");
    chownSync(home, OTHER, OTHER);
    chownSync(join(home, "theirs"), OTHER, OTHER);
    // Its user's emptying killed before it empties anything, as its bound kills it.
    const { spawnBounded: real } = await vi.importActual<typeof import("./spawn")>("./spawn");
    vi.mocked(spawnBounded).mockImplementationOnce((_argv, opts, ms) =>
      real(["/bin/sh", "-c", "kill -KILL $$"], opts, ms));
    await expect(removedTree(home)).rejects.toThrow(new RegExp(
      `uid 4242's and still holds what it wrote [(]its user's emptying was killed by SIGKILL ` +
      `after [0-9]+ ms [(]its bound: ${VERIFY_MS} ms[)][)]`));
    expect(readdirSync(home)).toEqual(["theirs"]);
    // A process that is not root starts nothing as that user, and says so.
    const notRoot = vi.spyOn(process, "getuid").mockReturnValue(1000);
    try {
      await expect(removedTree(home)).rejects.toThrow(
        /uid 4242's and still holds what it wrote [(]not emptied: this process is not root[)]/);
    } finally {
      notRoot.mockRestore();
    }
    expect(readdirSync(home)).toEqual(["theirs"]);
    // Root, its user's emptying let run, removes it.
    await removedTree(home);
    expect(existsSync(home)).toBe(false);
  });

  it("refuses a CLI whose check names another version, and installs nothing", async () => {
    const lock = lockOf({ "node_modules/standin": top("standin 9.9.9") });
    await expect(install(standIn(lock), lock)).rejects.toThrow(/not naming 1\.2\.3/);
    expect(existsSync(join(engines, "standin"))).toBe(false);
  });

  it("writes the same tree under any umask: every folder 0755, every file 0644 or 0755",
     async () => {
    const lock = plainLock();
    const record = standIn(lock);
    const was = process.umask(0o077);
    try {
      await install(record, lock);
    } finally {
      process.umask(was);
    }
    const modes: Record<string, string> = {};
    const folders: string[] = [];
    (function walk(dir: string) {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        const st = lstatSync(path);
        if (st.isDirectory()) {
          folders.push(path);
          walk(path);
        }
        if (!st.isSymbolicLink()) {
          modes[path.slice(engines.length + 1)] = (st.mode & 0o7777).toString(8);
        }
      }
    })(join(engines, "standin"));
    expect(folders.length).toBeGreaterThan(3);
    expect(folders.filter((path) => modes[path.slice(engines.length + 1)] !== "755"))
      .toEqual([]);
    expect(Object.entries(modes).filter(([, mode]) => mode !== "755" && mode !== "644"))
      .toEqual([]);
    expect(modes["standin/.installed"]).toBe("644");
  });
});
