/**
 * The owner's sync doors as a stand-in holds them, for the sync agent's tests on any disk
 * (`../core/sync.test.ts`, and the folding disks' `desktop/runner/fold.test.ts`): a door on
 * loopback, its client, a place to sync in a fresh folder, and the owner's files that apply
 * each commit and feed each change, as the owner's object does. The runner's own test doors
 * (`harness.ts` `Doors`) serve their feed, listing and read from the same files.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach } from "vitest";

import { SYNC_HEADER } from "../../../contract/src/egress";
import { sendWith } from "../core/send";
import { openMirror, type Place, SyncClient } from "../core/sync";

type Answered = { status: number; body: unknown };
export type Handler = (door: string, body: Record<string, unknown>) =>
  Answered | Promise<Answered>;

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const servers: Server[] = [];
const keptServers: Server[] = [];
const close = (list: Server[]) => {
  for (const server of list.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
};
afterEach(() => close(servers));
afterAll(() => close(keptServers));

/** What a stand-in door answers one call: its door's name and its body as sent. */
export type Answer = (door: string, raw: string) =>
  { status: number; text: string } | Promise<{ status: number; text: string }>;

/**
 * A stand-in sync door on loopback, answering each call by `answer`; its client. It is closed
 * after the test, unless it is `kept` (closed after the file).
 */
export async function serve(answer: Answer, kept = false): Promise<SyncClient> {
  const server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on("data", (chunk: Buffer) => { parts.push(chunk); });
    request.on("end", () => {
      void (async () => {
        const got = await answer((request.url ?? "").split("/sync/")[1]!,
                                 Buffer.concat(parts).toString("utf8"));
        response.writeHead(got.status, { "content-type": "application/json" });
        response.end(got.text);
      })();
    });
  });
  (kept ? keptServers : servers).push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return new SyncClient(`http://127.0.0.1:${port}`, sendWith({ [SYNC_HEADER]: "tok" }), 1, 2);
}

export function client(handler: Handler, log: string[] = []): Promise<SyncClient> {
  return serve(async (door, raw) => {
    log.push(door);
    const got = await handler(door, JSON.parse(raw) as Record<string, unknown>);
    return { status: got.status, text: JSON.stringify(got.body) };
  });
}

/** A mirror of the sync agent's own kind (`openMirror`), in memory. */
export const mirrorOf = () => openMirror(":memory:");

let version = 100;
/** A version the owner's files have not given yet. */
export function nextVersion(): number {
  return version += 1;
}
export function commitAll(body: Record<string, unknown>, sent?: string[]) {
  const ops = body["ops"] as { path: string; op: string }[];
  sent?.push(...ops.map((op) => op.path));
  return { status: 200, body: { outcomes: ops.map((op) => ({
    path: op.path, outcome: "committed",
    entry: op.op === "remove" ? null : { version: version += 1 } })) } };
}

/** A place to sync, in a fresh folder under `under`. */
export function place(under = tmpdir()): { place: Place; local: string; root: string } {
  const root = mkdtempSync(join(under, "sync-"));
  roots.push(root);
  const local = join(root, "ws");
  mkdirSync(local, { recursive: true });
  mkdirSync(join(root, "out"), { recursive: true });
  return { local, root, place: { local, sessionsIn: join(root, "in"),
                                 sessionsOut: join(root, "out"), authority: "owner",
                                 records: new Map() } };
}

export const LEASE = { lease_id: "l", epoch: 1 };
export const FULL = "storage_full: your storage is full: 24.5 GB of 25.0 GB used, and this " +
  "needs 2.0 GB more (500 MB free). Free some space (delete files you no longer need) or upgrade " +
  "to paid for 250 GB. {}";

/** A path's record in the owner's files: its version and text, null if gone or a folder. */
type Held = { version: number; text: string | null; kind?: "dir" };

const kindOf = (file: Held | undefined) => file?.kind ?? (file?.text == null ? null : "file");

/**
 * The owner's files as a stand-in holds them: each path's record, and the version their feed's
 * history is pruned to (`files.ts` `feed_floor`), a feed read from behind it a reset.
 */
export class Files extends Map<string, Held> {
  floor = 0;

  /**
   * `text` as `path`'s next version, as the owner's object writes it: each folder above it the
   * owner's files lack made first, a record and a version of its own (`files.ts` `#parents`).
   */
  write(path: string, text: string): void {
    const parts = path.split("/");
    for (let end = 3; end < parts.length; end++) {
      const dir = parts.slice(0, end).join("/");
      if (kindOf(this.get(dir)) === null) {
        this.set(dir, { version: nextVersion(), text: null, kind: "dir" });
      }
    }
    this.set(path, { version: nextVersion(), text });
  }

  /** The feed's history pruned to now: the next read from behind it reads the tree again. */
  prune(): void {
    this.floor = Math.max(this.floor, ...[...this.values()].map((file) => file.version));
  }
}

/**
 * A stand-in feed, listing, read and commit door over `files`, a commit's write against a
 * version that moved on, onto a folder, or under a file (the copy beside that file, the rest
 * of the path below it) kept beside the owner's under a conflict name and its outcome naming
 * the owner's entry, as the owner's object does (`files.ts` `#syncOp`, `#copyPath`); `refuse`
 * names what a commit refuses (the owner's storage full). The feed names each path's last
 * change in the order of their versions; a listing (a reset's) names a folder's entries in
 * one page.
 */
export function feedOf(files: Files, reads: string[], refuse: Set<string> = new Set()):
    (door: string, body: Record<string, unknown>) => Answered {
  return (door, body) => {
    if (door === "changes") {
      const after = body["after"] as number;
      const changes = [...files.entries()].filter(([, file]) => file.version > after)
        .map(([path, file]) => ({ path, kind: kindOf(file), version: file.version }))
        .sort((one, other) => one.version - other.version);
      return { status: 200, body: { changes, reset: after < files.floor, cursor: Math.max(after,
        files.floor, ...changes.map((change) => change.version)) } };
    }
    if (door === "list") {
      const under = `${body["dir"] as string}/`;
      const entries = [...files.entries()].filter(([path, file]) => kindOf(file) !== null
        && path.startsWith(under) && !path.slice(under.length).includes("/"))
        .map(([path, file]) => ({ path, kind: kindOf(file), version: file.version }))
        .sort((one, other) => one.path < other.path ? -1 : 1);
      return { status: 200, body: { entries, next: null } };
    }
    if (door === "read") {
      const path = body["path"] as string;
      reads.push(path);
      const file = files.get(path);
      return file?.kind === "dir"
        ? { status: 200, body: { entry: { version: file.version, mode: 0, kind: "dir" } } }
        : file === undefined || file.text === null ? { status: 404, body: {} }
        : { status: 200, body: { entry: { version: file.version, mode: 0, kind: "file" },
                                 inline: Buffer.from(file.text).toString("base64") } };
    }
    if (door !== "commit") {
      return { status: 404, body: {} };
    }
    const ops = body["ops"] as { op: string; path: string; base: number | null;
                                 inline?: string }[];
    return { status: 200, body: { outcomes: ops.map((op) => {
      if (refuse.has(op.path)) {
        return { path: op.path, outcome: "refused", reason: FULL, code: "storage_full" };
      }
      const now = files.get(op.path);
      const current = kindOf(now) === null ? undefined : now;
      const text = op.op === "remove" ? null : Buffer.from(op.inline!, "base64").toString();
      const parts = op.path.split("/");
      const blocked = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"))
        .find((dir) => kindOf(files.get(dir)) === "file");
      if ((op.base === null ? current !== undefined : current?.version !== op.base)
          || (text !== null && (current?.kind === "dir" || blocked !== undefined))) {
        if (text !== null) {
          const at = blocked ?? op.path;
          const name = (n: number) => `${at}.ta-conflict-${LEASE.epoch}${n > 1 ? `-${n}` : ""}${
            op.path.slice(at.length)}`;
          let n = 1;
          while (files.get(name(n))?.text != null) {
            n += 1;
          }
          files.write(name(n), text);
        }
        return { path: op.path, outcome: "conflict", current: current === undefined ? null
          : { kind: kindOf(current), version: current.version } };
      }
      if (text === null) {
        files.set(op.path, { version: nextVersion(), text });
      } else {
        files.write(op.path, text);
      }
      return { path: op.path, outcome: "committed",
               entry: text === null ? null : { version } };
    }) } };
  };
}
