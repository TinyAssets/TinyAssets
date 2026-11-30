/**
 * The protected install, as root writes it (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §3-§5): Linux's, here; macOS's `.pkg` writes the same layout.
 *
 * Into the install's root, every file root's and writable by no one else:
 * - `runtime/node`, the Node the helper, the runner and the hooks run on;
 * - `lib/helper.mjs` and `lib/helped-runner.mjs`, the helper and its runner;
 * - `engines/<id>/`, each engine's CLI, its record's pinned package installed from the
 *   record's own lock (`sources/locks/<id>/`, its digest checked against `lock_sha256`), as
 *   the sandbox's image installs them;
 * - `manifest.json`, each file's SHA-256, which the start proof checks (`proof.ts`).
 *
 * Then the user who asked is registered with the helper (`<state>/users/<uid>`), and, as a
 * service, the helper's unit is written and started.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync, chownSync, copyFileSync, existsSync, lchownSync, lstatSync, mkdirSync, readdirSync,
  readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { sha256Hex } from "../../contract/src/digest.ts";
import type { Served } from "../../sources/src/served.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";

import { fileDigest, MANIFEST, type Manifest, PROVEN } from "./proof.ts";

/** What the installer installs, from where, for whom. */
export interface InstallOptions {
  /** The install's root (`INSTALL_ROOT`). */
  readonly root: string;
  /** The helper's state (`HELPER_STATE`). */
  readonly state: string;
  /** The user to register with the helper. */
  readonly uid: number;
  /** The Node to install as the runtime: a standalone binary. */
  readonly runtime: string;
  /**
   * A Node release's folder (`bin/node`, `lib/node_modules/npm`) whose npm installs the
   * engines (`runtime.ts` `fetchedNode`); the PATH's npm when absent.
   */
  readonly node?: string;
  /** The built helper and runner bundles (`build/runner.mjs`). */
  readonly bundles: { readonly helper: string; readonly runner: string };
  /** The engines to install, each from its record's own lock folder. */
  readonly engines: readonly { readonly record: Served; readonly locks: string }[];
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

/** The PATH root's npm runs on, after the release's own `bin`: the system's alone. */
const SYSTEM_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/** The caller's variables root's npm takes: its proxy and its certificates, nothing else. */
const NETWORK_ENV = Object.freeze(["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy",
                                   "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS",
                                   "SSL_CERT_FILE", "SSL_CERT_DIR"]);

/** One engine installed under `into` from its record's lock, by `node`'s npm, or why not. */
function installEngine(into: string, record: Served, locks: string, node?: string): void {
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
  // npm runs as root on an environment of its own, never the caller's: under `sudo -E` that
  // is the user's, whose `HOME`, `.npmrc` and `npm_config_*` (a `script-shell`, a registry)
  // root's npm would otherwise take. Its home and cache are root's, inside the new install,
  // gone before the manifest is written. Of the caller's, only the network's way out passes
  // (`NETWORK_ENV`): npm checks each package against the lock's integrity, so the way changes
  // nothing that installs.
  const npmHome = join(into, "..", ".npm");
  mkdirSync(npmHome, { recursive: true, mode: 0o700 });
  const env = { PATH: `${node === undefined ? "" : `${join(node, "bin")}:`}${SYSTEM_PATH}`,
                HOME: npmHome, npm_config_cache: join(npmHome, "cache"),
                npm_config_userconfig: "/dev/null", LANG: "C.UTF-8",
                ...Object.fromEntries(NETWORK_ENV.filter((name) => process.env[name] !== undefined)
                  .map((name) => [name, process.env[name]!])) };
  const done = node === undefined
    ? spawnSync("npm", ci, { cwd: home, stdio: "inherit", env })
    : spawnSync(join(node, "bin", "node"),
                [join(node, "lib", "node_modules", "npm", "bin", "npm-cli.js"), ...ci],
                { cwd: home, stdio: "inherit", env });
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
  copyFileSync(o.runtime, join(next, PROVEN.runtime));
  chmodSync(join(next, PROVEN.runtime), 0o755);
  copyFileSync(o.bundles.helper, join(next, PROVEN.helper));
  copyFileSync(o.bundles.runner, join(next, PROVEN.runner));
  for (const { record, locks } of o.engines) {
    installEngine(join(next, "engines"), record, locks, o.node);
  }
  rmSync(join(next, ".npm"), { recursive: true, force: true });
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
  mkdirSync(users, { recursive: true, mode: 0o700 });
  chmodSync(o.state, 0o700);
  if (o.unit !== null) {
    mkdirSync(dirname(o.unit), { recursive: true });
    writeFileSync(o.unit, helperUnit(o.root), { mode: 0o644 });
    for (const args of [["daemon-reload"], ["enable", "tinyassets-helper.service"],
                        ["restart", "tinyassets-helper.service"]]) {
      if (spawnSync("systemctl", args, { stdio: "inherit" }).status !== 0) {
        throw new Error(`systemctl ${args.join(" ")} failed`);
      }
    }
  }
}
