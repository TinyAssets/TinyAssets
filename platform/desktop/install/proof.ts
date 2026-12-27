/**
 * The device's protected install (`docs/decisions/untangle-2026-11/device-root-install.md`
 * §6): one root-owned folder holding everything a ruled run trusts, and the proof, at each
 * start, that what the helper launches is that copy and not one the user's processes could
 * have changed.
 *
 * - **The root** by system (`system.ts`): Linux `/opt/tinyassets`, macOS
 *   `/Library/Application Support/TinyAssets` (§3, §5).
 * - **The manifest** (`manifest.json` in the root, root-owned like the rest): each file's
 *   SHA-256 the installer wrote, by its path in the root.
 * - **The proof** checks every path in the install, and each named file's content:
 *   1. the root's real path, and every folder from `/` down to it, is owned by the trusted
 *      user (root) and writable by no one else, so no user-writable parent can swap it;
 *   2. every file and folder in the root is the trusted user's, writable by no one else (on
 *      macOS, by no ACL either), and each link resolves inside the root;
 *   3. each file the helper or a run executes first matches the manifest, and on macOS each
 *      signed piece's signature holds strictly, on a Developer ID install against the Team ID
 *      its manifest records (`device-install-macos-signed.md`);
 *   4. no process of the user's (the runner's parent is the helper, root) can read or change
 *      the runner's memory (§7): on Linux, `kernel.yama.ptrace_scope` is 1 or more; on macOS,
 *      SIP is wholly on and the runtime is signed with the hardened runtime, without
 *      `get-task-allow` (§14).
 *
 *   Anything else is a state that holds nothing (`InstallState`), and the device names no
 *   engine in `parent_tier`, so ruled and hooked runs go to the sandbox (§6).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import type { InstallState } from "../../contract/src/device.ts";

import {
  type InstallSigning, installSystem, rootEnv, SERVICE, signedPieces,
} from "./system.ts";

/** The manifest's name in the root. */
export const MANIFEST = "manifest.json";

/**
 * The manifest: each file's SHA-256 by its path in the root, and, on a system whose code is
 * signed (macOS), how the install is signed; absent there, ad hoc (an install from before it
 * was recorded).
 */
export interface Manifest {
  readonly version: 1;
  readonly files: Readonly<Record<string, string>>;
  readonly signing?: InstallSigning;
}

/** How the install whose manifest is `manifest` is signed: as recorded, or ad hoc. */
export function signingOf(manifest: Manifest): InstallSigning {
  return manifest.signing ?? { kind: "ad-hoc", team: null };
}

/** Whether the install whose manifest is `manifest` holds the service bundle (`SERVICE`). */
export function bundled(manifest: Manifest): boolean {
  return Object.keys(manifest.files ?? {}).some((rel) => rel.startsWith(`${SERVICE.bundle}/`));
}

/** The files the proof hashes at each start, by their path in the root. */
export const PROVEN = Object.freeze({
  runtime: "runtime/node",
  runner: "lib/helped-runner.mjs",
  helper: "lib/helper.mjs",
} as const);

/** What the proof found: the state, and in words why it is not `proven`. */
export interface Proof {
  readonly state: InstallState;
  readonly why: string | null;
}

/** How the proof reads the machine: the ptrace scope's file, and the engines' entries. */
export interface ProofOptions {
  /** Where Yama's ptrace scope is read (Linux): the kernel's, but a trial's own stands in. */
  readonly ptraceScope?: string;
  /** Extra files to hash beyond `PROVEN`, by their path in the root (each engine's entry). */
  readonly hashed?: readonly string[];
}

/** The SHA-256 of a file's bytes, in hex. */
export function fileDigest(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * A path's mode and owner, unfit as `why` or fit as null: root's, writable by no one else. A
 * link's own mode is never read (on Linux every link's is 0777, and none is followed by it):
 * where it leads is checked instead. Its group is not read: on macOS a root-owned folder's may
 * be `admin` (`/Library/Application Support`), and only a group's write would matter.
 */
function unfit(path: string): string | null {
  const st = lstatSync(path);
  if (st.uid !== 0) {
    return `${path} is not owned by root`;
  }
  if (!st.isSymbolicLink() && (st.mode & 0o022) !== 0) {
    return `${path} is writable by others than its owner`;
  }
  if (!st.isSymbolicLink() && (st.mode & 0o6000) !== 0) {
    return `${path} runs as its owner for anyone (setuid or setgid)`;
  }
  return null;
}

/**
 * Why a folder above `path`, or `path` itself, is unfit for what root trusts there (not owned
 * by root, or writable by another), from `/` down; null when every one is fit.
 */
export function unfitChain(path: string): string | null {
  for (let at = realpathSync(path); ; at = dirname(at)) {
    const why = unfit(at);
    if (why !== null || dirname(at) === at) {
      return why;
    }
  }
}

/**
 * Whether the install at `root` is the protected copy: its state, and why not. It reads only;
 * it never repairs, so a later start finds the same.
 */
export function proveInstall(root: string, options: ProofOptions = {}): Proof {
  const system = installSystem();
  if (!existsSync(root)) {
    return { state: "missing", why: `${root} is not installed` };
  }
  try {
    const real = realpathSync(root);
    // 1. Every folder from `/` down to the root.
    const unfitAbove = unfitChain(real);
    if (unfitAbove !== null) {
      return { state: "tampered", why: unfitAbove };
    }
    // 2. Everything in the root: owner, mode, links that stay inside, and no ACL's write.
    const stack = [real];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        const why = unfit(path);
        if (why !== null) {
          return { state: "tampered", why };
        }
        const st = lstatSync(path);
        if (st.isSymbolicLink()) {
          const target = realpathSync(path);
          if (target !== real && !target.startsWith(real + sep)) {
            return { state: "tampered", why: `${path} leads out of the install` };
          }
        } else if (st.isDirectory()) {
          stack.push(path);
        } else if (!st.isFile()) {
          return { state: "tampered", why: `${path} is neither a file, a folder nor a link` };
        }
      }
    }
    const acl = system.aclWriter(real);
    if (acl !== null) {
      return { state: "tampered", why: `an ACL lets another than root write the install: ${acl}` };
    }
    // 3. The manifest, and each file a start executes first.
    const manifestPath = join(real, MANIFEST);
    if (!existsSync(manifestPath)) {
      return { state: "missing", why: `${manifestPath} is not installed` };
    }
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
    for (const rel of [...Object.values(PROVEN), ...options.hashed ?? []]) {
      const path = join(real, rel);
      if (!existsSync(path)) {
        return { state: "missing", why: `${rel} is not in the install` };
      }
      // A link's file (an engine's entry in its `node_modules/.bin`) is pinned where it leads.
      const resolved = realpathSync(path);
      const inside = relative(real, resolved);
      if (inside.startsWith("..")) {
        return { state: "tampered", why: `${rel} leads out of the install` };
      }
      const want = manifest.files?.[inside];
      if (want === undefined) {
        return { state: "tampered", why: `${rel} is not in the install's manifest` };
      }
      if (fileDigest(resolved) !== want) {
        return { state: "tampered", why: `${rel} is not the file installed` };
      }
    }
    // Each signed piece's signature, as a start would trust it.
    if (system.signed !== null) {
      for (const piece of signedPieces(signingOf(manifest), PROVEN.runtime, bundled(manifest))) {
        const argv = system.signed.verify(join(real, piece.path), piece.requirement, piece.deep);
        const done = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env: rootEnv() });
        if (done.status !== 0) {
          return { state: "tampered", why: `${piece.path}'s signature does not hold${
            piece.requirement === null ? "" : " as its Team ID's"}: ${(done.stderr ?? "").trim()
            || done.error?.message || `status ${done.status}`}` };
        }
      }
    }
  } catch (error) {
    return { state: "tampered",
             why: `the install can't be read: ${error instanceof Error ? error.message : error}` };
  }
  // 4. No process of the user's but the runner's parent may reach into it.
  let open: string | null;
  try {
    open = system.unprotected({ runtime: join(root, PROVEN.runtime),
                                ...options.ptraceScope === undefined ? {}
                                  : { ptraceScope: options.ptraceScope } });
  } catch (error) {
    open = `its protection can't be read: ${error instanceof Error ? error.message : error}`;
  }
  if (open !== null) {
    return { state: "unprotected", why: open };
  }
  return { state: "proven", why: null };
}
