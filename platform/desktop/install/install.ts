/**
 * The protected install, as root writes it (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §3-§5, §14): the same on Linux and macOS, each system's ways read from
 * its entry in `system.ts`.
 *
 * Into the install's root, every file root's and writable by no one else, each from an attested
 * release, fetched and checked (`release.ts`, §13), never from this app's own files:
 * - `runtime/node`, the Node the helper, the runner and the hooks run on: on Linux the release's
 *   Node as released; on macOS, signed with the hardened runtime and no `get-task-allow`
 *   (`system.ts`), as the release signed it on Developer ID's path, else re-signed ad hoc here
 *   (a dev build's);
 * - on macOS's Developer ID path, the service bundle (`SERVICE`), whose daemon is the helper,
 *   each of its signatures and the runtime's checked against the release's Team ID before
 *   anything is swapped in (`docs/decisions/untangle-2026-11/device-install-macos-signed.md`);
 * - `lib/helper.mjs` and `lib/helped-runner.mjs`, the helper and its runner;
 * - `engines/<id>/`, each engine's CLI, its record's pinned package installed from the
 *   record's own lock, bundled in this installer, by the core's install as every place installs
 *   one (`sandbox/runner/core/install.ts`): no package manager and no install script, so the
 *   one piece of an engine's code that runs is its CLI's check, as the registered user on the
 *   install's Node, as the helper's runner runs it (`docs/decisions/untangle-2026-11/
 *   engine-install-one.md`); no vendor code runs as root;
 * - `release.json` and its attestation (`release.json.sigstore.json`), the release installed;
 * - `manifest.json`, each file's SHA-256, which the start proof checks (`proof.ts`), and on
 *   macOS how the install is signed.
 *
 * The tree is made root's after, writable by no one else, and on macOS its ACLs cleared.
 *
 * Then the user who asked is registered with the helper (`<state>/users/<uid>`), and, as a
 * service, the helper's unit (Linux's systemd, a dev build's legacy launch daemon) is written
 * and started; on Developer ID's path, the legacy daemon goes, and the bundle's daemon is
 * registered as that user (`SMAppService`, approved in Login Items) and restarted if it runs.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync, chownSync, copyFileSync, existsSync, lchownSync, lstatSync, mkdirSync, readdirSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { LOCKS } from "../../sources/src/locks.ts";
import {
  installEngine, type InstallRecord, removedTree,
} from "../../sandbox/runner/core/install.ts";

import { helperIdentity, stateFolder } from "../helper/identity.ts";
import { runnerPath } from "./env.ts";
import { fileDigest, MANIFEST, type Manifest, PROVEN } from "./proof.ts";
import { type MacSigning, RELEASE_BUNDLE, RELEASE_JSON } from "./release.ts";
import {
  type Account, entitlementsPlist, installSystem, rootEnv, RUNTIME_ENTITLEMENTS, SERVICE,
  serviceTool, type SignedInstall, signedPieces,
} from "./system.ts";

/** What the installer installs, from where, for whom. */
export interface InstallOptions {
  /** The install's root (`system.ts` `root`). */
  readonly root: string;
  /** The helper's state (`system.ts` `state`). */
  readonly state: string;
  /** The user to register with the helper, as whom each engine's CLI is checked. */
  readonly user: Account;
  /** The release's Node, unpacked from its checked tarball (`bin/node`): the runtime installed. */
  readonly node: string;
  /** The release's helper and runner bundles, fetched and checked. */
  readonly bundles: { readonly helper: string; readonly runner: string };
  /** The engines to install, each from its record's lock (`LOCKS`). */
  readonly engines: readonly InstallRecord[];
  /** The release installed: its manifest's bytes and its attestation's. */
  readonly release: { readonly json: Uint8Array; readonly bundle: Uint8Array };
  /** Whether the helper's service is written and (re)started: a trial's install has none. */
  readonly service: boolean;
  /**
   * On a system whose code is signed (macOS), how the release signs it (`macSigning`), its
   * signed files by their paths in the staging; null elsewhere.
   */
  readonly signing: (Omit<MacSigning, "files"> & {
    readonly files: { readonly runtime: string; readonly service: string } | null }) | null;
}

/** `argv` run as root on root's environment, or the refusal of `what`, loudly. */
function rooted(argv: readonly string[], what: string): void {
  const done = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env: rootEnv() });
  if (done.status !== 0) {
    throw new Error(`${what} (${argv.slice(0, 2).join(" ")}: ${(done.stderr ?? "").trim()
      || done.error?.message || `status ${done.status}`})`);
  }
}

/** Every regular file under `dir`, by its path from `base`. */
function filesUnder(base: string, dir = base): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = lstatSync(path);
    if (st.isDirectory()) {
      found.push(...filesUnder(base, path));
    } else if (st.isFile()) {
      found.push(path.slice(base.length + 1));
    }
  }
  return found.sort();
}

/**
 * Every path under `dir` (`dir` too) given to root (group 0: Linux's `root`, macOS's `wheel`),
 * writable by no one else, and run as its runner's user alone: no setuid or setgid file, which
 * would run as root for anyone.
 */
function owned(dir: string): void {
  const st = lstatSync(dir);
  if (st.isSymbolicLink()) {
    lchownSync(dir, 0, 0);
  } else {
    chownSync(dir, 0, 0);
    chmodSync(dir, st.mode & 0o755);
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(dir)) {
      owned(join(dir, name));
    }
  }
}

/**
 * The install written whole beside the root and swapped in by rename, so a start never finds
 * half of one; the user registered; the helper's unit written and (re)started. Written on a
 * umask of its own (022), whatever its caller's: `sudo` keeps a caller's 077, which would make
 * the tree root's alone, so the user's runner could run none of it.
 */
export async function install(o: InstallOptions): Promise<void> {
  const was = process.umask(0o022);
  try {
    await written(o);
  } finally {
    process.umask(was);
  }
}

async function written(o: InstallOptions): Promise<void> {
  const system = installSystem();
  const next = `${o.root}.next`;
  // A cut-short install's, whose engines' check homes may be their user's (`removedTree`).
  await removedTree(next);
  mkdirSync(join(next, "runtime"), { recursive: true, mode: 0o755 });
  mkdirSync(join(next, "lib"), { recursive: true, mode: 0o755 });
  mkdirSync(join(next, "engines"), { recursive: true, mode: 0o755 });
  const signing = o.signing;
  if ((system.signed === null) !== (signing === null)) {
    throw new Error(`a ${system.os} install is ${system.signed === null ? "not " : ""}signed`);
  }
  // The release's signed runtime, as it signed it; else its Node as released.
  copyFileSync(signing?.files?.runtime ?? join(o.node, "bin", "node"), join(next, PROVEN.runtime));
  chmodSync(join(next, PROVEN.runtime), 0o755);
  if (signing !== null && signing.files === null && signing.kind !== "ad-hoc") {
    throw new Error(`a ${signing.kind} release carries its signed runtime`);
  }
  if (signing !== null && signing.files !== null) {
    rooted(system.signed!.unzip(signing.files.service, next), "the service bundle is not whole");
  } else if (system.signRuntime !== null) {
    const entitlements = join(next, ".entitlements.plist");
    writeFileSync(entitlements, entitlementsPlist(RUNTIME_ENTITLEMENTS), { mode: 0o600 });
    const argv = system.signRuntime(join(next, PROVEN.runtime), entitlements);
    if (spawnSync(argv[0]!, argv.slice(1), { stdio: "inherit", env: rootEnv() }).status !== 0) {
      throw new Error(`the runtime could not be signed (${argv.join(" ")})`);
    }
    rmSync(entitlements);
  }
  // Each signed piece held strictly, Developer ID's against the release's Team ID, before
  // anything is swapped in.
  if (signing !== null) {
    for (const piece of signedPieces(signing, PROVEN.runtime, signing.files !== null)) {
      rooted(system.signed!.verify(join(next, piece.path), piece.requirement, piece.deep),
             `${piece.path} is not signed as release's ${signing.kind} code`);
    }
  }
  copyFileSync(o.bundles.helper, join(next, PROVEN.helper));
  copyFileSync(o.bundles.runner, join(next, PROVEN.runner));
  // Each CLI checked as the helper's runner runs it: as the user, on the install's Node.
  const runs = { uid: o.user.uid, gid: o.user.gid, path: runnerPath(join(next, PROVEN.runtime)) };
  for (const record of o.engines) {
    await installEngine({ engines: join(next, "engines"), record, lock: LOCKS[record.id], fetch,
                          runs, progress: () => undefined });
  }
  writeFileSync(join(next, RELEASE_JSON), o.release.json, { mode: 0o644 });
  writeFileSync(join(next, RELEASE_BUNDLE), o.release.bundle, { mode: 0o644 });
  const manifest: Manifest = { version: 1, files: Object.fromEntries(
    filesUnder(next).map((rel) => [rel, fileDigest(join(next, rel))])),
    ...signing === null ? {} : { signing: { kind: signing.kind, team: signing.team } } };
  writeFileSync(join(next, MANIFEST), `${JSON.stringify(manifest, null, 1)}\n`, { mode: 0o644 });
  owned(next);
  chmodSync(next, 0o755);
  if (system.clearAcls !== null) {
    const argv = system.clearAcls(next);
    if (spawnSync(argv[0]!, argv.slice(1), { stdio: "inherit", env: rootEnv() }).status !== 0) {
      throw new Error(`the install's ACLs could not be cleared (${argv.join(" ")})`);
    }
  }
  const old = `${o.root}.old`;
  rmSync(old, { recursive: true, force: true });
  if (existsSync(o.root)) {
    renameSync(o.root, old);
  }
  renameSync(next, o.root);
  rmSync(old, { recursive: true, force: true });
  const users = join(o.state, "users", String(o.user.uid));
  stateFolder(o.state);
  mkdirSync(users, { recursive: true, mode: 0o700 });
  chmodSync(users, 0o700);
  // The helper's own key made here, before its service starts, so only one is ever made, and
  // its fingerprint is in place for the owner to read (`helper/identity.ts`).
  helperIdentity(o.state);
  if (o.service && signing?.kind === "developer-id") {
    signedService(o.root, o.user.uid, system.signed!, system.service);
  } else if (o.service) {
    // Root's, 0644: launchd loads a daemon's file only if no group or other may write it.
    const { file, text, stop, start } = system.service;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text([join(o.root, PROVEN.runtime), join(o.root, PROVEN.helper)]),
                  { mode: 0o644 });
    chownSync(file, 0, 0);
    chmodSync(file, 0o644);
    // One running already is stopped first; that this fails says none was.
    if (stop !== null) {
      spawnSync(stop[0]!, stop.slice(1), { stdio: "ignore", env: rootEnv() });
    }
    for (const argv of start) {
      if (spawnSync(argv[0]!, argv.slice(1), { stdio: "inherit", env: rootEnv() }).status !== 0) {
        throw new Error(`${argv.join(" ")} failed`);
      }
    }
  }
}

/**
 * The helper's daemon on Developer ID's path (macOS): the dev path's legacy daemon, which
 * holds the same label, stopped if it is loaded and its file gone; the bundle's daemon
 * registered by `uid`, the user who asked, in their own session (`SMAppService`, as Apple's
 * package sample registers one), by the system's commands (`signed`). Registered and enabled,
 * it is restarted on the install's new files; awaiting an administrator's approval, Login
 * Items is opened for it, the one outcome that does not fail the install: no helper answers
 * until then, which the app's Install button asks again (`app/install.ts`), and nothing runs
 * ruled here meanwhile. Any other outcome, and any command that fails (`launchctl asuser`,
 * `sudo`, the stop, the restart), throws, naming it (Fact 8). Its state, `enabled` or
 * `requires-approval`.
 */
export function signedService(root: string, uid: number, signed: SignedInstall,
                              legacy: { readonly file: string;
                                        readonly stop: readonly string[] | null }): string {
  // Only where the legacy file is there: the label is the bundle's daemon's too, which an
  // update finds running and restarts below.
  if (existsSync(legacy.file)) {
    const loaded = spawnSync(signed.loaded[0]!, signed.loaded.slice(1),
                             { stdio: "ignore", env: rootEnv() });
    if (loaded.status === 0 && legacy.stop !== null) {
      rooted(legacy.stop, `the legacy helper daemon (${legacy.file}) could not be stopped`);
    }
    rmSync(legacy.file, { force: true });
  }
  const as = (verb: string) => {
    const argv = signed.asUser(uid, [serviceTool(root), verb]);
    const done = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env: rootEnv() });
    return { argv, status: done.status, state: (done.stdout ?? "").trim(),
             why: (done.stderr ?? "").trim() || done.error?.message || `status ${done.status}` };
  };
  const registered = as("register");
  console.log(`the helper's daemon (${SERVICE.bundle}): ${registered.state || registered.why}`);
  if (registered.status === 2 && registered.state === "requires-approval") {
    const opened = as("approve");
    console.log(opened.status === 0
      ? "allow TinyAssets in System Settings > General > Login Items, or choose Install the " +
        "protected copy in the TinyAssets app, which asks again"
      : `Login Items did not open (${opened.why}): open System Settings > General > Login ` +
        "Items and allow TinyAssets");
    return registered.state;
  }
  if (registered.status !== 0 || registered.state !== "enabled") {
    throw new Error(`the helper's daemon was not registered (${
      registered.argv.slice(0, 2).join(" ")} … register: ${registered.state || "no state"}, ${
      registered.why})`);
  }
  rooted(signed.restart, "the helper's daemon could not be restarted on the new install");
  return registered.state;
}
