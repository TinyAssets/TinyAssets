/**
 * The sandbox's E2B image, as data (`spec`), and its one version (`tag`). `image.py` turns
 * the spec into E2B's template steps and builds it; nothing else of the image is anywhere
 * else. The image is E2B's own base image with: Node from nodejs.org, pinned by its published
 * SHA-256; every served npm engine record's CLI, installed by the core's install from the lock
 * committed beside it (`platform/sources/locks/<id>/`, its digest the record's
 * `lock_sha256`), with no package manager and no install script (`engines.ts`), each CLI's
 * check run as the first run user;
 * the pool of run users (`ta-run-<n>`, as many as the most live runs an owner may hold,
 * `RUNS_CEILING`, each its own group, in group `ta`, no home: the runner makes each run's)
 * and the sync agent's user (`ta-sync`, its directory 0700), none able to `sudo` (checked);
 * the shared workspace (root:ta 2775); the runner's loader (`ta-runner`, root's, 0700) and
 * the empty directory it installs runners into; and the root-only state directory, its
 * `incoming` the loader's uploads. The names and paths are the runner's own (`protocol.ts`,
 * `users.ts`, `sandbox.ts`), so the image and the runner name each once; the runner's tests
 * build their sandboxes' layout from this spec too (`runner/test/layout.ts`).
 *
 * The image holds no runner: the sandbox Worker ships it and names it by its digest. The
 * tag is the digest of everything the image's build reads, and of nothing else: `image.py`,
 * the hashed lock of the E2B SDK that runs it (`requirements.txt`), the spec (each engine by
 * its `InstallRecord` alone), and every file staged for it (the loader, the engines' install
 * as its own bundle, `install-engines.mjs`, and the engines' locks), each by its path and
 * mode. So a change to the runner, the probes, the checks, a record beyond its install or
 * this file's own code moves no tag, and any change to the image's inputs does
 * (`guards/template.test.ts`).
 *
 *   node <pair.ts tsTool("image.ts")> [--stage <dir> --spec <file>]
 *
 * prints `name:tag`; with `--stage`, it first stages the image's files in `<dir>` and writes
 * the spec to `<file>`, what `image.py build` reads.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RUNS_CEILING } from "../../contract/src/control";
import { canonical } from "../../contract/src/canonical";
import { npmInstalled, served } from "../../sources/src/served";
import { WORKSPACE } from "../../contract/src/paths";
import { type InstallRecord, installRecord } from "../runner/core/install";
import { INBOX, INCOMING, LOADER, RUNNERS, STATE_DIR } from "../runner/protocol";
import { ENGINE_ROOT, SYNC_HOME } from "../runner/sandbox";
import { E2B_USER, POOL_PREFIX, SHARED_GROUP, SYNC_USER } from "../runner/users";

import type { EnginesFile } from "./engines";

const TEMPLATE = dirname(fileURLToPath(import.meta.url));
/** The sandbox's bundler (`build/bundle.mjs`), whose `--engines` builds the image's install. */
const BUILD = join(TEMPLATE, "..", "build", "bundle.mjs");
const PLATFORM = join(TEMPLATE, "..", "..");
const SOURCES = join(PLATFORM, "sources");

/** The template's name at E2B; each build of it is a tag. */
export const NAME = "tinyassets-sandbox";

/** Everything the image is made of but its files (`stage`); `image.py` reads nothing else. */
export interface ImageSpec {
  readonly name: string;
  readonly cpu: number;
  readonly memory_mb: number;
  /** Node from nodejs.org, by its published SHA-256, unpacked over `prefix`. */
  readonly node: { readonly version: string; readonly sha256: string; readonly prefix: string };
  readonly loader: { readonly path: string; readonly mode: number };
  /** The run users' and the sync agent's home: none. */
  readonly no_home: string;
  /** E2B's own default user, taken out of `sudo`. */
  readonly e2b_user: string;
  readonly group: string;
  readonly pool: { readonly prefix: string; readonly size: number; readonly shell: string };
  readonly sync: { readonly user: string; readonly shell: string; readonly dir: string;
                   readonly mode: number };
  readonly state: { readonly dir: string; readonly mode: number; readonly inbox: string;
                    readonly incoming: string; readonly incoming_mode: number };
  /** What holds the runners and the engines, root's alone to write. */
  readonly opt: string;
  readonly runners: { readonly dir: string; readonly mode: number };
  readonly engines_dir: string;
  /**
   * How the engines' install checks each CLI: as the first run user, on the PATH a run's CLI
   * finds the image's Node on.
   */
  readonly engine_check: { readonly user: string; readonly path: string };
  /** Where the engines' install and what it reads are staged in the image, gone after. */
  readonly install_dir: string;
  readonly workspace: { readonly dir: string; readonly mode: number };
  /** Each engine the image installs, by what its install reads of its record. */
  readonly engines: readonly InstallRecord[];
}

/**
 * The image's spec. Node 22.19 or later is what the engines' locks need, on E2B's own base
 * image, its provisioning already in it.
 */
export function spec(): ImageSpec {
  const opt = dirname(RUNNERS);
  if (dirname(ENGINE_ROOT) !== opt) {
    throw new Error(`the engines (${ENGINE_ROOT}) and the runners (${RUNNERS}) share a parent`);
  }
  return {
    name: NAME,
    cpu: 2,
    memory_mb: 1024,
    node: { version: "v22.22.0", prefix: "/usr/local",
            sha256: "c33c39ed9c80deddde77c960d00119918b9e352426fd604ba41638d6526a4744" },
    loader: { path: LOADER, mode: 0o700 },
    no_home: "/nonexistent",
    e2b_user: E2B_USER,
    group: SHARED_GROUP,
    pool: { prefix: POOL_PREFIX, size: RUNS_CEILING, shell: "/bin/bash" },
    sync: { user: SYNC_USER, shell: "/usr/sbin/nologin", dir: SYNC_HOME, mode: 0o700 },
    state: { dir: STATE_DIR, mode: 0o700, inbox: INBOX, incoming: INCOMING,
             incoming_mode: 0o700 },
    opt,
    runners: { dir: RUNNERS, mode: 0o755 },
    engines_dir: ENGINE_ROOT,
    engine_check: { user: `${POOL_PREFIX}0`, path: "/usr/local/bin:/usr/bin:/bin" },
    install_dir: "/tmp/ta-install",
    workspace: { dir: WORKSPACE, mode: 0o2775 },
    engines: [...served().values()].filter(npmInstalled).map(installRecord),
  };
}

/** A file the image's build copies in: where it is staged (`rel`), its bytes, its mode. */
interface Staged {
  readonly rel: string;
  readonly bytes: Uint8Array;
  readonly mode: number;
}

/** The engines' install, as its own bundle (`BUILD --engines`): what the image's build runs. */
function installBundle(): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), "ta-install-engines-"));
  try {
    execFileSync(process.execPath, [BUILD, "--engines", join(dir, "install-engines.mjs")],
                 { stdio: "ignore" });
    return readFileSync(join(dir, "install-engines.mjs"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The files the image's build copies from its staging directory: the loader; the engines'
 * install (`install-engines.mjs`), what it reads of the spec (`engines.json`), and each
 * engine's lock. A committed file's mode is git's (0755 if executable, else 0644), whatever
 * umask the checkout had, and a made one's 0644, so the recipe E2B's SDK hashes is the same
 * everywhere.
 */
function staged(image: ImageSpec): Staged[] {
  const committed = (rel: string, from: string): Staged => ({
    rel, bytes: readFileSync(from), mode: (statSync(from).mode & 0o111) === 0 ? 0o644 : 0o755 });
  const file: EnginesFile = { engines_dir: image.engines_dir, engine_check: image.engine_check,
                              engines: image.engines };
  return [committed("ta-runner", join(TEMPLATE, "ta-runner")),
          { rel: "install-engines.mjs", bytes: installBundle(), mode: 0o644 },
          { rel: "engines.json", bytes: new TextEncoder().encode(`${JSON.stringify(file)}\n`),
            mode: 0o644 },
          ...image.engines.map((engine) => committed(
            `locks/${engine.id}/package-lock.json`,
            join(SOURCES, "locks", engine.id, "package-lock.json")))];
}

/** The image's version: `s` and the first 16 hex of the digest of its build's inputs. */
export function tag(image: ImageSpec = spec()): string {
  const digest = createHash("sha256");
  const part = (name: string, data: Uint8Array | string) => {
    digest.update(`${name}\0`);
    digest.update(createHash("sha256").update(data).digest());
  };
  part("image.py", readFileSync(join(TEMPLATE, "image.py")));
  // The SDK turns `image.py`'s steps into the build, so another SDK may make another image.
  part("requirements.txt", readFileSync(join(TEMPLATE, "requirements.txt")));
  part("spec", canonical(image));
  for (const file of staged(image)) {
    part(`${file.rel}\0${file.mode.toString(8)}`, file.bytes);
  }
  return `s${digest.digest("hex").slice(0, 16)}`;
}

/** The image's files staged in `dir`, each at its path and with its mode (`staged`). */
export function stage(dir: string, image: ImageSpec = spec()): void {
  for (const file of staged(image)) {
    const to = join(dir, file.rel);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, file.bytes);
    chmodSync(to, file.mode);
  }
}

if (process.argv[1] !== undefined
    && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const image = spec();
  const at = (flag: string) => {
    const i = args.indexOf(flag);
    return i < 0 ? undefined : args[i + 1];
  };
  const dir = at("--stage");
  const file = at("--spec");
  if ((dir === undefined) !== (file === undefined) || args.length !== (dir ? 4 : 0)) {
    throw new Error("image.ts [--stage <dir> --spec <file>]");
  }
  if (dir !== undefined && file !== undefined) {
    stage(dir, image);
    writeFileSync(file, `${JSON.stringify(image, null, 2)}\n`);
  }
  process.stdout.write(`${NAME}:${tag(image)}\n`);
}
