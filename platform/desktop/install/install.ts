/**
 * The protected install, as root writes it (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §3-§5, §14): the same on Linux and macOS, each system's ways read from
 * its entry in `system.ts`.
 *
 * Into the install's root, every file root's and writable by no one else, each from a signed
 * release, fetched and checked (`release.ts`, §13), never from this app's own files:
 * - `runtime/node`, the Node the helper, the runner and the hooks run on (on macOS re-signed
 *   ad hoc with the hardened runtime and no `get-task-allow`, `system.ts`);
 * - `lib/helper.mjs` and `lib/helped-runner.mjs`, the helper and its runner;
 * - `engines/<id>/`, each engine's CLI, its record's pinned package installed from the
 *   release's copy of the record's own lock (its digest checked against `lock_sha256` too), as
 *   the sandbox's image installs them. npm and the lock's scripts run as an account of their
 *   own (`BUILD_USER`), never root, and nothing they start outlives them (Linux's PID
 *   namespace; on macOS, every process of the account's killed after); the tree is made
 *   root's after, and on macOS its ACLs cleared;
 * - `release.json` and its signature, the release installed, and `keys/release.pub`, the key
 *   the next release must be signed by;
 * - `manifest.json`, each file's SHA-256, which the start proof checks (`proof.ts`).
 *
 * Then the user who asked is registered with the helper (`<state>/users/<uid>`), and, as a
 * service, the helper's unit (Linux's systemd, macOS's launch daemon) is written and started.
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import {
  chmodSync, chownSync, closeSync, constants, copyFileSync, existsSync, fstatSync, lchownSync,
  lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { sha256Hex } from "../../contract/src/digest.ts";
import type { Served } from "../../sources/src/served.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";

import { helperIdentity, stateFolder } from "../helper/identity.ts";
import { SYSTEM_PATH } from "./env.ts";
import { fileDigest, MANIFEST, type Manifest, PROVEN } from "./proof.ts";
import { RELEASE_JSON, RELEASE_KEY, RELEASE_SIG } from "./release.ts";
import { entitlementsPlist, type Ids, installSystem, rootEnv } from "./system.ts";

/** What the installer installs, from where, for whom. */
export interface InstallOptions {
  /** The install's root (`system.ts` `root`). */
  readonly root: string;
  /** The helper's state (`system.ts` `state`). */
  readonly state: string;
  /** The user to register with the helper. */
  readonly uid: number;
  /**
   * The release's Node, unpacked from its checked tarball (`bin/node`, `lib/node_modules/npm`):
   * the runtime installed, and its npm installs the engines.
   */
  readonly node: string;
  /** The release's helper and runner bundles, fetched and checked. */
  readonly bundles: { readonly helper: string; readonly runner: string };
  /** The engines to install, each from the release's copy of its record's lock folder. */
  readonly engines: readonly { readonly record: Served; readonly locks: string }[];
  /**
   * The release installed: its manifest's bytes and signature, and the key the install trusts
   * from now on (its `next_key`, else the key it was checked by).
   */
  readonly release: { readonly json: Uint8Array; readonly signature: string;
                      readonly key: string };
  /** Whether the helper's service is written and (re)started: a trial's install has none. */
  readonly service: boolean;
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

/** The account each engine's lock is installed as, a system account of its own. */
export const BUILD_USER = "tinyassets-build";

/**
 * The build account's uid and gid: made whole, as a system account, by the system's own tool
 * (`makeAccount`: Linux's `useradd` where there is none yet, macOS's `dscl` each time, so a
 * making cut short is finished).
 */
export function buildAccount(): Ids {
  const id = (flag: string) => spawnSync("id", [flag, BUILD_USER],
                                         { encoding: "utf8", env: rootEnv() });
  for (const argv of installSystem().makeAccount(BUILD_USER)) {
    const made = spawnSync(argv[0]!, argv.slice(1), { stdio: "inherit", env: rootEnv() });
    if (made.status !== 0) {
      throw new Error(`the ${BUILD_USER} account could not be made (${argv.join(" ")})`);
    }
  }
  const [uid, gid] = [Number(id("-u").stdout), Number(id("-g").stdout)];
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(gid) || gid <= 0) {
    throw new Error(`the ${BUILD_USER} account is not one of its own (uid ${uid})`);
  }
  return { uid, gid };
}

/**
 * `argv` run as `account`, with no other groups, as the system runs it (`asAccount`), and then
 * every process of the account's that is left killed (`sweepBuildAccount`): so no script of a
 * lock is left running.
 */
export function asBuildAccount(account: Ids, argv: readonly string[],
                               options: { readonly cwd: string;
                                          readonly env: Record<string, string> }):
    SpawnSyncReturns<Buffer> {
  const { before, ids } = installSystem().asAccount(account);
  const all = [...before, ...argv];
  const done = spawnSync(all[0]!, all.slice(1), { cwd: options.cwd, env: options.env,
                                                  stdio: "inherit", ...ids ?? {} });
  sweepBuildAccount(account);
  return done;
}

/**
 * Every process of `account`'s ended, so no code a lock's scripts started runs on: by root,
 * every process of its uid killed (`pkill -9 -U`), then what the system keeps running for the
 * uid ended (`endSession`: macOS's `user/<uid>` launchd domain, whose `distnoted` launchd would
 * start again), then, until `pgrep -U` finds none, a wait for them to go, as a killed process
 * is listed until it is reaped. Ten seconds is a liveness bound only. Where its scripts ran in
 * a PID namespace of their own (Linux), none is left already; on macOS, this is what ends a
 * process one left behind. One that outlives it fails the install, loudly, naming it. The
 * account is the build's alone, so nothing else is ended.
 */
function sweepBuildAccount(account: Ids): void {
  const uid = String(account.uid);
  // Each fails when it finds nothing to end; what is left is `pgrep`'s to say.
  spawnSync("pkill", ["-9", "-U", uid], { stdio: "ignore", env: rootEnv() });
  const end = installSystem().endSession?.(account.uid);
  if (end !== undefined) {
    spawnSync(end[0]!, end.slice(1), { stdio: "ignore", env: rootEnv() });
  }
  const swept = spawnSync("/bin/sh", ["-c", `i=0; while pgrep -U ${uid} > /dev/null; ` +
    "do i=$((i + 1)); [ $i -lt 100 ] || exit 1; sleep 0.1; done"],
  { stdio: "ignore", env: rootEnv() });
  if (swept.status !== 0) {
    const left = spawnSync("pgrep", ["-l", "-U", uid], { encoding: "utf8", env: rootEnv() });
    throw new Error(`a process of the ${BUILD_USER} account's outlived its install: ${
      left.stdout?.trim().split("\n").join("; ") || `none listed (status ${swept.status})`}`);
  }
}

/** A PEM certificate block. */
const CERTIFICATE = new RegExp("-----BEGIN CERTIFICATE-----\\r?\\n[A-Za-z0-9+/=\\r\\n]+?" +
                               "-----END CERTIFICATE-----", "g");

/**
 * The certificates the file `path` holds, its PEM `CERTIFICATE` blocks alone, for the build
 * account. Under `sudo -E` the file's name is the user's (`NODE_EXTRA_CA_CERTS`,
 * `SSL_CERT_FILE`), and the lock's scripts that read what is passed on have the network: so
 * root reads no file under the helper's state (`state`, where its keys are) and nothing but a
 * regular file, and passes on only certificates, never the rest. A file holding none fails,
 * loudly.
 *
 * The file is opened once, and everything after is of what that opened: its kind by `fstat`,
 * where it is by the descriptor's own path (`system.ts` `openedPath`), and its bytes read from
 * it. So no path swapped between a check and the read (a folder above it made a link into the
 * state) changes what is read. A link is followed at the open, and the descriptor's path is
 * where it led. A pipe is opened without waiting for a writer, then refused as not a regular
 * file.
 */
export function certificatesOf(path: string, state: string): string {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch {
    throw new Error(`${path}, named for the network's certificates, is not there`);
  }
  try {
    if (!fstatSync(fd).isFile()) {
      throw new Error(`${path}, named for the network's certificates, is not a regular file`);
    }
    const real = installSystem().openedPath(fd);
    const held = existsSync(state) ? realpathSync(state) : state;
    if (real === held || real.startsWith(`${held}/`)) {
      throw new Error(`${path}, named for the network's certificates, is in the helper's ${
        ""}state (${state}), which is read for nothing of the kind`);
    }
    const blocks = readFileSync(fd, "utf8").match(CERTIFICATE) ?? [];
    if (blocks.length === 0) {
      throw new Error(`${path}, named for the network's certificates, holds no certificate`);
    }
    return `${blocks.join("\n")}\n`;
  } finally {
    closeSync(fd);
  }
}

/** One engine installed under `into` from its record's lock, by `node`'s npm, or why not. */
function installEngine(into: string, record: Served, locks: string, node: string,
                       state: string): void {
  const install = record.cli!.install;
  if (install.manager !== "npm") {
    throw new Error(`${record.id} is not an npm package, which this installer installs`);
  }
  const lock = readFileSync(join(locks, "package-lock.json"));
  if (sha256Hex(lock.toString("utf8")) !== install.lock_sha256) {
    throw new Error(`${record.id}'s lock is not its record's (lock_sha256)`);
  }
  const home = join(into, record.id);
  mkdirSync(home, { recursive: true, mode: 0o755 });
  copyFileSync(join(locks, "package.json"), join(home, "package.json"));
  copyFileSync(join(locks, "package-lock.json"), join(home, "package-lock.json"));
  const ci = ["ci", "--omit=dev", "--no-audit", "--no-fund",
              ...install.lifecycle_scripts === true ? [] : ["--ignore-scripts"]];
  // npm runs as the build account, on root's own environment (`env.ts`) but for its home,
  // cache and config, the account's alone, inside the new install and gone before the
  // manifest is written; the release's `node` first on its PATH, for the lock's scripts.
  const account = buildAccount();
  const npmHome = join(into, "..", ".npm");
  mkdirSync(npmHome, { recursive: true, mode: 0o700 });
  for (const path of [home, join(home, "package.json"), join(home, "package-lock.json"),
                      npmHome]) {
    chownSync(path, account.uid, account.gid);
  }
  const env = rootEnv({
    PATH: `${join(node, "bin")}:${SYSTEM_PATH}`,
    HOME: npmHome, npm_config_cache: join(npmHome, "cache"), npm_config_userconfig: "/dev/null",
  });
  // The network's certificates, which root may read where the build account can't (a proxy's
  // under root's home): their certificates alone, the account's, in its npm home.
  for (const name of ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"]) {
    const from = env[name];
    if (from !== undefined) {
      const copy = join(npmHome, `${name}.pem`);
      writeFileSync(copy, certificatesOf(from, state), { mode: 0o600 });
      chownSync(copy, account.uid, account.gid);
      env[name] = copy;
    }
  }
  const done = asBuildAccount(account, [
    join(node, "bin", "node"), join(node, "lib", "node_modules", "npm", "bin", "npm-cli.js"),
    ...ci], { cwd: home, env });
  if (done.status !== 0 || !existsSync(engineBin(into, record))) {
    throw new Error(`${record.id} could not be installed from its lock`);
  }
}

/**
 * The install written whole beside the root and swapped in by rename, so a start never finds
 * half of one; the user registered; the helper's unit written and (re)started.
 */
export function install(o: InstallOptions): void {
  const system = installSystem();
  const next = `${o.root}.next`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(join(next, "runtime"), { recursive: true, mode: 0o755 });
  mkdirSync(join(next, "lib"), { recursive: true, mode: 0o755 });
  mkdirSync(join(next, "engines"), { recursive: true, mode: 0o755 });
  copyFileSync(join(o.node, "bin", "node"), join(next, PROVEN.runtime));
  chmodSync(join(next, PROVEN.runtime), 0o755);
  if (system.signRuntime !== null) {
    const entitlements = join(next, ".entitlements.plist");
    writeFileSync(entitlements, entitlementsPlist(), { mode: 0o600 });
    const argv = system.signRuntime(join(next, PROVEN.runtime), entitlements);
    if (spawnSync(argv[0]!, argv.slice(1), { stdio: "inherit", env: rootEnv() }).status !== 0) {
      throw new Error(`the runtime could not be signed (${argv.join(" ")})`);
    }
    rmSync(entitlements);
  }
  copyFileSync(o.bundles.helper, join(next, PROVEN.helper));
  copyFileSync(o.bundles.runner, join(next, PROVEN.runner));
  for (const { record, locks } of o.engines) {
    installEngine(join(next, "engines"), record, locks, o.node, o.state);
  }
  rmSync(join(next, ".npm"), { recursive: true, force: true });
  writeFileSync(join(next, RELEASE_JSON), o.release.json, { mode: 0o644 });
  writeFileSync(join(next, RELEASE_SIG), o.release.signature, { mode: 0o644 });
  mkdirSync(dirname(join(next, RELEASE_KEY)), { mode: 0o755 });
  writeFileSync(join(next, RELEASE_KEY), o.release.key, { mode: 0o644 });
  const manifest: Manifest = { version: 1, files: Object.fromEntries(
    filesUnder(next).map((rel) => [rel, fileDigest(join(next, rel))])) };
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
  const users = join(o.state, "users", String(o.uid));
  stateFolder(o.state);
  mkdirSync(users, { recursive: true, mode: 0o700 });
  chmodSync(users, 0o700);
  // The helper's own key made here, before its service starts, so only one is ever made, and
  // its fingerprint is in place for the owner to read (`helper/identity.ts`).
  helperIdentity(o.state);
  if (o.service) {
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
