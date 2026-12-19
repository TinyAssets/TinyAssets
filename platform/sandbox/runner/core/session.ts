/**
 * The session store, the core's (`layout.ts`) at any place: the platform's CLI records, the
 * engines' stores under their locks and generations, and a run's home made from its store and
 * kept back into it, each in the place's layout. Who a run runs as is the place's (the
 * sandbox's: `../run-user.ts`). Nothing here reads a job.
 */
import { sha256Hex } from "../../../contract/src/digest";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Served, servedRecord } from "../../../sources/src/served";

import { COMMAND_MS } from "../protocol";

import { isKept, keptPaths, resumePaths } from "./engine";
import { homeDirs } from "./engine-env";
import { remove, removeWithin, safeDirs, safeRead, safeWrite, type Walk, walkFiles }
  from "./fsafe";
import { type Layout, runnerOnly } from "./layout";
import { withLock } from "./pid-lock";

/** Each engine's store: what a run's home is made from and kept back into. */
export function storeDir(layout: Layout): string {
  return `${layout.state}/store`;
}

/** The runner's locks: each engine's store's (`withStore`), and any other of the place's. */
export function locksDir(layout: Layout): string {
  return `${layout.state}/locks`;
}

/** Each engine's store generation, one file an engine (`generation`). */
export function generationsDir(layout: Layout): string {
  return `${layout.state}/generations`;
}

/**
 * The engine's CLI record, checked whole when read (`servedRecord`), never at import: so what
 * imports this module and reads no record (the hook program, `../hook-entry.ts`) checks none.
 */
export function record(engine: string): Served {
  const found = servedRecord(engine);
  if (found === undefined) {
    throw new Error(`engine ${engine} has no CLI record`);
  }
  return found;
}

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** A tree's files in a walk's sorted order, each directory read whole before it is offered. */
export function sortedWalk(dir: string, skip?: (rel: string) => boolean): Generator<string> {
  const walk: Walk = skip === undefined ? { sorted: true } : { sorted: true, skip };
  return walkFiles(dir, walk);
}

// -- homes and the engines' stores ----------------------------------------------------

/** How long a store's lock is waited for: one command's bound, then the call fails loudly. */
const LOCK_WAIT_MS = COMMAND_MS;

/**
 * The engine's store held by this process alone while `act` runs (a home copied from it, a
 * run's secrets written back, a sign-in's or sign-out's generation), by its lock
 * (`withLocked`, named by the engine).
 */
export async function withStore<T>(layout: Layout, rec: Served, act: () => T): Promise<T> {
  return withLocked(layout, rec.id, act);
}

/**
 * The place's lock `name` held by this process alone while `act` runs (`pid-lock.ts`). The
 * wait sleeps, so the runner's heartbeats go on, and it is bounded (`LOCK_WAIT_MS`): past it
 * the call fails loudly. Every hold is short and synchronous, and none is nested.
 */
export async function withLocked<T>(layout: Layout, name: string, act: () => T): Promise<T> {
  const locks = locksDir(layout);
  safeDirs("/", locks, 0o700);
  // `.lock`: a name no earlier runner's lock (a directory at `<id>`) ever had, so neither
  // form is read by the other's runner, across an adoption or a rollback.
  return withLock(`${locks}/${name}.lock`, LOCK_WAIT_MS, () => new Error(
    `the lock ${name} stayed held past ${LOCK_WAIT_MS} ms`), act);
}

/**
 * A place's session home: a folder where an engine's sessions stay between its runs (the
 * engine's store, `storeHome`; at a device, also its vendor sign-in's one home), read and
 * written under its lock (`hold`). Each is a cache of the owner's files, fetched into by a
 * session's id and staged out of by it (`sync.ts` `storeResume`, `stageSessions`).
 */
export interface SessionHome {
  readonly dir: string;
  hold<T>(act: () => T): Promise<T>;
}

/** The engine's store as a session home: every sandbox run's, and a device's key runs'. */
export function storeHome(layout: Layout, rec: Served): SessionHome {
  return { dir: `${storeDir(layout)}/${rec.id}`, hold: (act) => withStore(layout, rec, act) };
}

/**
 * The engine's store generation: a sign-in that writes new secrets and a sign-out each move
 * it on (a sign-in that only began, failed or was stopped moves nothing), and a run's home
 * made under an older one never writes a secret back (a run live across a sign-out never
 * undoes it, nor clobbers a new sign-in).
 */
export function generation(layout: Layout, rec: Served): number {
  const path = `${generationsDir(layout)}/${rec.id}`;
  return existsSync(path) ? Number(readFileSync(path, "utf8")) : 0;
}

export function nextGeneration(layout: Layout, rec: Served): void {
  safeDirs("/", generationsDir(layout), 0o700);
  writeFileSync(`${generationsDir(layout)}/${rec.id}`, String(generation(layout, rec) + 1),
                { mode: 0o600 });
}

/**
 * What a home was made from: its store's generation, each secret's digest as copied, and
 * whether it carries the store's secrets at all (an API-key run's never does).
 */
export interface Snapshot {
  readonly generation: number;
  readonly secrets: Readonly<Record<string, string>>;
  readonly signedIn: boolean;
}

function snapshotOf(layout: Layout, home: string): string {
  return `${layout.state}/kept/${home.split("/").at(-1)!}.json`;
}

/** The home a session named `name` runs in. */
export function homeOf(layout: Layout, name: string): string {
  return `${layout.homes}/${name}`;
}

/** The own directory of a session named `name`, for the files a CLI takes only there. */
export function systemOf(layout: Layout, name: string): string {
  return `${layout.systems}/${name}`;
}

/**
 * A home gone, and the snapshot it was made under: none is left behind. A home's own user may
 * have made a folder of it read-only (a CLI's module cache), so it goes as the homes' entry it
 * is (`fsafe.ts` `removeWithin`): `home` is one of `layout.homes`, or this throws.
 */
export function dropHome(layout: Layout, home: string): void {
  removeWithin(runnerOnly(layout, "homes"), home);
  remove(snapshotOf(layout, home));
}

/**
 * A run's home, made fresh by the runner in its own parent from the engine's store, under
 * the store's lock, its snapshot kept (the generation and each secret's digest); in the
 * sandbox, `../run-user.ts` then gives it to the run's user entry by entry: no other user can
 * reach it while it is made. Of the store's sessions it holds those a resume of `session`
 * reads (`resumePaths`), a new conversation's none, so no home copies the whole store. A
 * home made for an API-key run (`signedIn` false) never carries the store's secrets: the
 * vendor sign-in's files (Codex's `auth.json`, Claude's `.credentials.json`) stay out of a
 * key run's reach, so no key run's CLI can send them anywhere (the route probe proves it
 * live). Each file is written fresh, its time now, so an engine's own age rule (Codex
 * compresses a rollout 7 days old, `compression.rs`) never finds one old.
 */
export async function makeHome(layout: Layout, name: string, rec: Served, signedIn: boolean,
                               session: string | null): Promise<string> {
  safeDirs("/", layout.homes, 0o711);
  const home = homeOf(layout, name);
  remove(home);
  mkdirSync(home, { mode: 0o700 });
  const store = `${storeDir(layout)}/${rec.id}`;
  const { secrets } = keptPaths(rec);
  const taken = [...(signedIn ? secrets : []), ...resumePaths(rec, session)];
  const copied: Record<string, string> = {};
  const made = await withStore(layout, rec, () => {
    for (const rel of sortedWalk(store)) {
      if (isKept(taken, rel)) {
        const bytes = safeRead(store, join(store, rel));
        if (bytes !== null) {
          safeWrite(home, join(home, rel), bytes, 0o600);
          if (isKept(secrets, rel)) {
            copied[rel] = sha256Hex(bytes);
          }
        }
      }
    }
    return generation(layout, rec);
  });
  safeDirs("/", `${layout.state}/kept`, 0o700);
  const snapshot: Snapshot = { generation: made, secrets: copied, signedIn };
  safeWrite(`${layout.state}/kept`, snapshotOf(layout, home),
            new TextEncoder().encode(JSON.stringify(snapshot)), 0o600);
  homeDirs(home, rec);
  return home;
}

/**
 * The run's kept paths back into its engine's store, once no process of its user is left
 * (so nothing changes the home while it is read), no link followed, under the store's lock.
 * A run's secret is written back by compare-and-swap: only one this run changed,
 * only while the store still holds the copy the run started from, and only under the
 * generation its home was made in. So a stale copy never replaces a newer one (a vendor's
 * refresh token is single-use), and a run live across a sign-in or sign-out never undoes
 * it. A completed sign-in's (`signin`) new secrets are the owner's new login: written
 * whatever the store holds, and they move the generation on, then and only then.
 */
export async function keepHome(layout: Layout, home: string, rec: Served, signin = false):
    Promise<void> {
  const store = `${storeDir(layout)}/${rec.id}`;
  safeDirs("/", store, 0o700);
  const { secrets, sessions } = keptPaths(rec);
  const path = snapshotOf(layout, home);
  const snapshot = existsSync(path) ? readJson<Snapshot>(path) : null;
  await withStore(layout, rec, () => {
    const current = generation(layout, rec);
    let renewed = false;
    for (const rel of sortedWalk(home)) {
      if (!isKept([...secrets, ...sessions], rel)) {
        continue;
      }
      const bytes = safeRead(home, join(home, rel));
      if (bytes === null) {
        continue;
      }
      if (isKept(secrets, rel)) {
        const base = snapshot?.secrets[rel] ?? null;
        const stored = safeRead(store, join(store, rel));
        if (sha256Hex(bytes) === base) {
          continue;  // unchanged: never written back
        }
        // A key run's home carried none, so it writes none back (it never had the login).
        if (!signin && (snapshot === null || snapshot.signedIn !== true
                        || snapshot.generation !== current
                        || (stored === null ? null : sha256Hex(stored)) !== base)) {
          continue;
        }
        renewed ||= signin;
      } else {
        // A session the store holds as it is is not written again, so its change time
        // stands and it is not hashed again (`SESSIONS_SEEN`).
        const stored = safeRead(store, join(store, rel));
        if (stored !== null && sha256Hex(stored) === sha256Hex(bytes)) {
          continue;
        }
      }
      safeWrite(store, join(store, rel), bytes, 0o600);
    }
    if (renewed) {
      nextGeneration(layout, rec);
    }
  });
  remove(path);
}
