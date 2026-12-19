/**
 * Code run as an unprivileged user, as a device's runner and its sync are its user's, not
 * root: the root suite's way to meet what a user is refused (a folder it may not write).
 */
import { type ChildProcessByStdio, spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";

/** The user's id (`nobody`). */
export const USER = 65534;

/** What runs a program as `USER`, no other group kept. */
const AS_USER = ["setpriv", `--reuid=${USER}`, `--regid=${USER}`, "--clear-groups"] as const;

/** `paths`, each a whole tree, made `USER`'s. */
export function giveUser(...paths: readonly string[]): void {
  const ran = spawnSync("chown", ["-R", `${USER}:${USER}`, ...paths], { encoding: "utf8" });
  if (ran.status !== 0) {
    throw new Error(`chown failed: ${ran.stderr}`);
  }
}

/**
 * `code`, a module whose imports are named from `dir`, run as `USER` in a Node of its own with
 * `args`: its stdout and what it logged; it failing throws, with what it logged. It runs
 * bundled into a folder of its own that `USER` may read, and from there, so it reads nothing of
 * a checkout it may not (a CI runner's home is its own alone).
 */
export function asUser(dir: string, code: string, args: readonly string[]):
    { out: string; logged: string } {
  const out = mkdtempSync(join(tmpdir(), "ta-as-user-"));
  try {
    chmodSync(out, 0o755);
    const { buildSync } = createRequire(import.meta.url)("esbuild") as typeof import("esbuild");
    buildSync({ stdin: { contents: code, resolveDir: dir, loader: "ts" },
                bundle: true, platform: "node", format: "esm", logLevel: "error",
                banner: { js: "import { createRequire as __r } from 'node:module'; " +
                              "const require = __r(import.meta.url);" },
                outfile: join(out, "entry.mjs") });
    const ran = spawnSync(AS_USER[0], [...AS_USER.slice(1), process.execPath,
                                       join(out, "entry.mjs"), ...args],
                          { cwd: out, encoding: "utf8" });
    if (ran.status !== 0) {
      throw new Error(`as ${USER}, it exited ${String(ran.status)}: ${ran.stderr}`);
    }
    return { out: ran.stdout, logged: ran.stderr };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/**
 * `script`, plain JavaScript run as `USER` in a Node of its own with `args`, once it says it is
 * ready (its first line out): a process of a run, the same user, racing what a test does.
 * The caller kills it.
 */
export async function racing(script: string, args: readonly string[]):
    Promise<ChildProcessByStdio<null, Readable, null>> {
  const child = spawn(AS_USER[0], [...AS_USER.slice(1), process.execPath, "-e", script, ...args],
                      { cwd: "/", stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => child.stdout.once("data", resolve));
  return child;
}
