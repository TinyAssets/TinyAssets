/**
 * The protected install, as root writes it (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §3-§5): Linux's, here; macOS's `.pkg` writes the same layout.
 *
 * Into the install's root, every file root's and writable by no one else, each from a signed
 * release, fetched and checked (`release.ts`, §13), never from this app's own files:
 * - `runtime/node`, the Node the helper, the runner and the hooks run on;
 * - `lib/helper.mjs` and `lib/helped-runner.mjs`, the helper and its runner;
 * - `engines/<id>/`, each engine's CLI, its record's pinned package installed from the
 *   release's copy of the record's own lock (its digest checked against `lock_sha256` too), as
 *   the sandbox's image installs them. npm and the lock's scripts run as an account of their
 *   own (`BUILD_USER`), never root, in a PID namespace of their own, so nothing they start
 *   outlives them; the tree is made root's after;
 * - `release.json` and its signature, the release installed, and `keys/release.pub`, the key
 *   the next release must be signed by;
 * - `manifest.json`, each file's SHA-256, which the start proof checks (`proof.ts`).
 *
 * Then the user who asked is registered with the helper (`<state>/users/<uid>`), and, as a
 * service, the helper's unit is written and started.
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import {
  chmodSync, chownSync, closeSync, constants, copyFileSync, existsSync, fstatSync, lchownSync,
  lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { sha256Hex } from "../../contract/src/digest.ts";
import type { Served } from "../../sources/src/served.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";

import { helperIdentity, stateFolder } from "../helper/identity.ts";
import { rootEnv, SYSTEM_PATH } from "./env.ts";
import { fileDigest, MANIFEST, type Manifest, PROVEN } from "./proof.ts";
import { RELEASE_JSON, RELEASE_KEY, RELEASE_SIG } from "./release.ts";

/** What the installer installs, from where, for whom. */
export interface InstallOptions {
  /** The install's root (`INSTALL_ROOT`). */
  readonly root: string;
  /** The helper's state (`HELPER_STATE`). */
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
  /** The helper's systemd unit's path, written and started; null for none (a test's). */
  readonly unit: string | null;
  /** The owner every file gets: root, but a test's own may stand in. */
  readonly owner?: number;
}

/** The helper's systemd unit, from the install. */
export function helperUnit(root: string): string {
  return ["[Unit]", "Description=TinyAssets device helper", "After=network-online.target", "",
          "[Service]", `ExecStart=${root}/${PROVEN.runtime} ${root}/${PROVEN.helper}`,
          "Restart=on-failure", "", "[Install]", "WantedBy=multi-user.target", ""].join("\n");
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
 * Every path under `dir` (`dir` too) given to `owner`, writable by no one else, and run as its
 * runner's user alone: no setuid or setgid file, which would run as `owner` for anyone.
 */
function owned(dir: string, owner: number): void {
  const st = lstatSync(dir);
  if (st.isSymbolicLink()) {
    lchownSync(dir, owner, 0);
  } else {
    chownSync(dir, owner, 0);
    chmodSync(dir, st.mode & 0o755);
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(dir)) {
      owned(join(dir, name), owner);
    }
  }
}

/** The account each engine's lock is installed as, a system account of its own. */
export const BUILD_USER = "tinyassets-build";

/** The build account's uid and gid: made, as a system account, where there is none yet. */
export function buildAccount(): { readonly uid: number; readonly gid: number } {
  const id = (flag: string) => spawnSync("id", [flag, BUILD_USER],
                                         { encoding: "utf8", env: rootEnv() });
  if (id("-u").status !== 0) {
    const made = spawnSync("useradd", ["--system", "--user-group", "--no-create-home",
                                       "--home-dir", "/nonexistent",
                                       "--shell", "/usr/sbin/nologin", BUILD_USER],
                           { stdio: "inherit", env: rootEnv() });
    if (made.status !== 0) {
      throw new Error(`the ${BUILD_USER} account could not be made (useradd)`);
    }
  }
  const [uid, gid] = [Number(id("-u").stdout), Number(id("-g").stdout)];
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(gid) || gid <= 0) {
    throw new Error(`the ${BUILD_USER} account is not one of its own (uid ${uid})`);
  }
  return { uid, gid };
}

/**
 * `argv` run as `account`, with no other groups and no way to gain privilege (`setpriv`), in
 * a PID namespace of its own (`unshare`): when it ends, every process it started ends with it,
 * so no script of a lock is left running.
 */
export function asBuildAccount(account: { readonly uid: number; readonly gid: number },
                               argv: readonly string[],
                               options: { readonly cwd: string;
                                          readonly env: Record<string, string> }):
    SpawnSyncReturns<Buffer> {
  return spawnSync("unshare", ["--pid", "--fork", "--kill-child", "--mount-proc", "setpriv",
                               `--reuid=${account.uid}`, `--regid=${account.gid}`,
                               "--clear-groups", "--no-new-privs", ...argv],
                   { cwd: options.cwd, env: options.env, stdio: "inherit" });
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
 * where it is by the descriptor's own path (`openedPath`), and its bytes read from it. So no
 * path swapped between a check and the read (a folder above it made a link into the state)
 * changes what is read. A link is followed at the open, and the descriptor's path is where it
 * led. A pipe is opened without waiting for a writer, then refused as not a regular file.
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
    const real = openedPath(fd);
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

/** Where the open descriptor `fd` leads, as the kernel resolved it at its open (Linux). */
export function openedPath(fd: number): string {
  return readlinkSync(`/proc/self/fd/${fd}`);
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
  const owner = o.owner ?? 0;
  const next = `${o.root}.next`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(join(next, "runtime"), { recursive: true, mode: 0o755 });
  mkdirSync(join(next, "lib"), { recursive: true, mode: 0o755 });
  mkdirSync(join(next, "engines"), { recursive: true, mode: 0o755 });
  copyFileSync(join(o.node, "bin", "node"), join(next, PROVEN.runtime));
  chmodSync(join(next, PROVEN.runtime), 0o755);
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
  owned(next, owner);
  chmodSync(next, 0o755);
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
  if (o.unit !== null) {
    mkdirSync(dirname(o.unit), { recursive: true });
    writeFileSync(o.unit, helperUnit(o.root), { mode: 0o644 });
    for (const args of [["daemon-reload"], ["enable", "tinyassets-helper.service"],
                        ["restart", "tinyassets-helper.service"]]) {
      if (spawnSync("systemctl", args, { stdio: "inherit", env: rootEnv() }).status !== 0) {
        throw new Error(`systemctl ${args.join(" ")} failed`);
      }
    }
  }
}
