/**
 * A run as one of the sandbox's users (`users.ts`), by every CLI the runner or the template's
 * probes start as a run runs it (`withRunUser`), so a probe judges the code a run runs: a
 * pool user taken, its home made from the engine's store (`core/session.ts`), the run's config
 * files made root's, and all of it given back once the run is over. The device's shell runs
 * its CLI as the user instead (PL5).
 */
import { spawnSync } from "node:child_process";
import { chmodSync, chownSync, lchownSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

import type { Served } from "../../sources/src/served";

import { remove, safeDirs, safeWrite } from "./core/fsafe";
import { holdRun } from "./core/hooks";
import { dropHome, keepHome, makeHome, systemOf } from "./core/session";
import { SANDBOX } from "./sandbox";
import { give, type Identity, killAll, take } from "./users";

/** Every entry of a tree root just made given to `as`, links as links. */
export function giveTree(path: string, as: Identity): void {
  lchownSync(path, as.uid, as.gid);
  if (lstatSync(path).isDirectory()) {
    for (const entry of readdirSync(path)) {
      giveTree(join(path, entry), as);
    }
  }
}

/**
 * The run's config files (its MCP config, its settings, its models file) are root's,
 * readable and never writable by its CLI, so an agent cannot rewrite its own MCP door or
 * trust; a directory in the home that holds nothing but them is root's too. One that holds
 * what the CLI keeps as well (its home, its sessions, its secrets) is root's, writable by the
 * run's group and sticky, so the CLI writes its own files there and never removes or replaces
 * a config file (R5 P-hooks: a settings layer the record writes is never the agent's). In
 * `{system}`, root's, readable by the run's own group alone.
 */
function configOwned(rec: Served, home: string, system: string,
                     files: Iterable<string>, as: Identity): void {
  const cli = rec.cli;
  const kept = [...Object.values(cli.home_env), ...cli.session_paths, ...cli.secret_paths]
    .map((path) => path.replaceAll("{home}", home).replace(/\/+$/, ""));
  for (const file of files) {
    if (file.startsWith(`${system}/`)) {
      // Root's, the run user's group's to read, every folder down to it too.
      lchownSync(file, 0, as.gid);
      for (let dir = dirname(file); dir.startsWith(`${system}/`); dir = dirname(dir)) {
        lchownSync(dir, 0, as.gid);
      }
      continue;
    }
    lchownSync(file, 0, 0);
    for (let dir = dirname(file); dir.startsWith(`${home}/`); dir = dirname(dir)) {
      if (kept.some((path) => path === dir || path.startsWith(`${dir}/`))) {
        lchownSync(dir, 0, as.gid);
        chmodSync(dir, 0o1770);
        break;
      }
      lchownSync(dir, 0, 0);
    }
  }
}

/** Files a session's user left in the shared scratch directories, removed (links as links). */
function cleanScratch(uid: number): void {
  for (const dir of ["/tmp", "/var/tmp", "/dev/shm"]) {
    spawnSync("find", [dir, "-xdev", "-mindepth", "1", "-user", String(uid),
                       "-delete"], { stdio: "ignore" });
  }
}

/** A session's user, its home and its root-owned directory, as `act` is handed them. */
export interface RunSession {
  readonly as: Identity;
  readonly home: string;
  readonly system: string;
}

/**
 * `act` run as a run runs, by every CLI the runner or the probes start: a pool user taken;
 * its home made from the engine's store (with its secrets when `signedIn`, and the files of
 * the session it `resumes`, `core/session.ts` `makeHome`) and its own root-owned directory
 * (`systemOf`), the one of its group; `files` (an invocation's, by path) written, those in
 * that directory root's and readable by the user's group, the rest root's in the home
 * (`configOwned`), and the home given to the user. Once `act` is over, however it ends:
 * every process of the user killed, what it left in the shared scratch removed, the home
 * kept back into the store as a run's (`keeps`: by compare-and-swap, `keepHome`), the home
 * and the directory dropped, and the user given back.
 */
export async function withRunUser<T>(rec: Served, name: string,
                                     opts: { readonly signedIn: boolean;
                                             readonly resumes: string | null;
                                             readonly keeps: boolean;
                                             readonly files?: ReadonlyMap<string, string>;
                                             /** Bytes for the run's `{system}` alone. */
                                             readonly copies?: ReadonlyMap<string, Uint8Array> },
                                     act: (session: RunSession) => Promise<T>): Promise<T> {
  const as = await take(SANDBOX.state);
  const system = systemOf(SANDBOX, name);
  let home: string | null = null;
  let release: (() => void) | null = null;
  try {
    home = await makeHome(SANDBOX, name, rec, opts.signedIn, opts.resumes);
    safeDirs("/", SANDBOX.systems, 0o755);
    remove(system);
    // The one directory of the user's group, by which a file every run shares finds the
    // dispatcher its run (`core/engine.ts` `dispatcherCommand`): one a dead runner left for
    // this user's last run goes.
    for (const left of readdirSync(SANDBOX.systems)) {
      if (lstatSync(join(SANDBOX.systems, left), { throwIfNoEntry: false })?.gid === as.gid) {
        remove(join(SANDBOX.systems, left));
      }
    }
    mkdirSync(system, { mode: 0o750 });
    chownSync(system, 0, as.gid);
    // Held for the run's life: its hooks' dispatchers end at its close (`core/hooks.ts`).
    release = await holdRun(system, as.gid);
    const files = opts.files ?? new Map<string, string>();
    for (const [path, text] of files) {
      const inSystem = path.startsWith(`${system}/`);
      safeWrite(inSystem ? system : home, path, new TextEncoder().encode(text),
                inSystem ? 0o640 : 0o644, undefined, inSystem ? 0o750 : 0o755);
    }
    // The skills' copies, the run's own plugin, in its root-owned `{system}` alone: its user
    // reads them, and never writes them (`core/plugin.ts`).
    const copies = opts.copies ?? new Map<string, Uint8Array>();
    for (const [path, bytes] of copies) {
      if (!path.startsWith(`${system}/`)) {
        throw new Error("a run's skill copies are under its system directory alone");
      }
      safeWrite(system, path, bytes, 0o640, undefined, 0o750);
    }
    giveTree(home, as);
    configOwned(rec, home, system, [...files.keys(), ...copies.keys()], as);
    return await act({ as, home, system });
  } finally {
    try {
      release?.();
      await killAll(as);
      cleanScratch(as.uid);
      if (home !== null && opts.keeps) {
        await keepHome(SANDBOX, home, rec);
      }
    } finally {
      if (home !== null) {
        dropHome(SANDBOX, home);
      }
      remove(system);
      await give(SANDBOX.state, as);
    }
  }
}

/** A sign-in's own files (its record's `vendor_login` files), its user's. */
export function loginFiles(rec: Served, { as, home }: RunSession): void {
  const files = rec.cli.per_credential?.vendor_login?.files ?? {};
  for (const [path, text] of Object.entries(files)) {
    safeWrite(home, path.replaceAll("{home}", home), new TextEncoder().encode(text), 0o600, as);
  }
}
