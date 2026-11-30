/**
 * The device's protected install (`docs/decisions/untangle-2026-11/device-root-install.md`
 * §6): one root-owned folder holding everything a ruled run trusts, and the proof, at each
 * start, that what the helper launches is that copy and not one the user's processes could
 * have changed.
 *
 * - **The root** by system: Linux `/opt/tinyassets`, macOS
 *   `/Library/Application Support/TinyAssets` (§3, §5).
 * - **The manifest** (`manifest.json` in the root, root-owned like the rest): each file's
 *   SHA-256 the installer wrote, by its path in the root.
 * - **The proof** checks every path in the install, and each named file's content:
 *   1. the root's real path, and every folder from `/` down to it, is owned by the trusted
 *      user (root) and writable by no one else, so no user-writable parent can swap it;
 *   2. every file and folder in the root is the trusted user's, writable by no one else, and
 *      each link resolves inside the root;
 *   3. each file the helper or a run executes first matches the manifest;
 *   4. on Linux, `kernel.yama.ptrace_scope` is 1 or more, so no process of the user's (the
 *      runner's parent is the helper, root) can read or change the runner's memory (§7).
 *
 *   Anything else is a state that holds nothing (`InstallState`), and the device names no
 *   engine in `parent_tier`, so ruled and hooked runs go to the sandbox (§6).
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import type { InstallState } from "../../contract/src/device.ts";

/** The install's root by system. */
export const INSTALL_ROOT = Object.freeze({
  linux: "/opt/tinyassets",
  darwin: "/Library/Application Support/TinyAssets",
} as const);

/** The manifest's name in the root. */
export const MANIFEST = "manifest.json";

/** The manifest: each file's SHA-256 by its path in the root. */
export interface Manifest {
  readonly version: 1;
  readonly files: Readonly<Record<string, string>>;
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

/** How the proof reads the machine: the trusted owner, and the ptrace scope's file. */
export interface ProofOptions {
  /** The uid every path must be owned by: root's, but a test's own stands in for it. */
  readonly owner?: number;
  /** The system, for its own checks (Linux's ptrace scope). */
  readonly system?: NodeJS.Platform;
  /** Where Yama's ptrace scope is read. */
  readonly ptraceScope?: string;
  /** Extra files to hash beyond `PROVEN`, by their path in the root (each engine's entry). */
  readonly hashed?: readonly string[];
}

const PTRACE_SCOPE = "/proc/sys/kernel/yama/ptrace_scope";

/** The SHA-256 of a file's bytes, in hex. */
export function fileDigest(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * A path's mode and owner, unfit as `why` or fit as null. A link's own mode is never read (on
 * Linux every link's is 0777, and none is followed by it): where it leads is checked instead.
 */
function unfit(path: string, owner: number): string | null {
  const st = lstatSync(path);
  if (st.uid !== owner) {
    return `${path} is not owned by uid ${owner}`;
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
 * by `owner`, or writable by another), from `/` down; null when every one is fit.
 */
export function unfitChain(path: string, owner: number): string | null {
  for (let at = realpathSync(path); ; at = dirname(at)) {
    const why = unfit(at, owner);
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
  const owner = options.owner ?? 0;
  const system = options.system ?? process.platform;
  if (!existsSync(root)) {
    return { state: "missing", why: `${root} is not installed` };
  }
  try {
    const real = realpathSync(root);
    // 1. Every folder from `/` down to the root.
    const unfitAbove = unfitChain(real, owner);
    if (unfitAbove !== null) {
      return { state: "tampered", why: unfitAbove };
    }
    // 2. Everything in the root: owner, mode, and links that stay inside.
    const stack = [real];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        const why = unfit(path, owner);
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
  } catch (error) {
    return { state: "tampered",
             why: `the install can't be read: ${error instanceof Error ? error.message : error}` };
  }
  // 4. Linux: no process of the user's but the runner's parent may trace it.
  if (system === "linux") {
    let scope = NaN;
    try {
      scope = Number(readFileSync(options.ptraceScope ?? PTRACE_SCOPE, "utf8").trim());
    } catch {
      // no Yama: any process of the user's may trace the runner
    }
    if (!(scope >= 1)) {
      return { state: "unprotected",
               why: "kernel.yama.ptrace_scope is not 1 or more, so any process of the user's " +
                    "could read or change the runner's memory" };
    }
  }
  return { state: "proven", why: null };
}
