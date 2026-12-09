/**
 * The device runner's bundle as the app starts it, and its check. A packaged app keeps the
 * bundle beside its archive, in `app.asar.unpacked` (`build/package.mjs`), a file Node in a
 * utility process loads as any other, but outside the archive's integrity
 * (`EnableEmbeddedAsarIntegrityValidation` covers `app.asar` alone), and macOS checks no
 * resource seal at launch. So the bundle's SHA-256 is staged inside the archive, which the
 * integrity covers, and the bundle's bytes are checked against it before each start
 * (`runner-host.ts`): a bundle found changed after it was built is not started. Signed ad hoc,
 * this guards against an accidental or stale bundle, not a writer on the user's account
 * (`desktop-release.md`, "The runner's bundle"). A run from this tree has no archive:
 * `build/runner.mjs` writes the bundle and its SHA-256 side by side in `out/`, and the same
 * check reads both there.
 *
 * Beside the runner, the Node its hooks and engines run on (`runnerAt` `node`): the release's
 * pinned one (`install/runtime.ts` `NODE_RELEASE`), which a packaged app carries as a helper
 * tool and a run from this tree has in `out/` (`build/node.mjs`), so the app never runs its own
 * binary as Node (`docs/decisions/untangle-2026-11/device-node.md`).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Where the device runner's bundle is, from the app's root (the folder that holds `app/`):
 * `build/runner.mjs` writes it there for a run from this tree, and `build/app.mjs` stages it
 * there for a packaged app.
 */
export const RUNNER_BUNDLE = "out/device-runner.mjs";

/**
 * Where a packaged app keeps the pinned Node, from its `Contents/`: Apple's place for a helper
 * tool. `build/package.mjs` puts it there and `build/sign-app.mjs` signs it.
 */
export const APP_NODE = "Helpers/node";

/** Where a run from this tree keeps it, from the app's root: `build/runner.mjs` fetches it. */
export const TREE_NODE = "out/bin/node";

/** Where a bundle's SHA-256 (hex, then a newline) is written: beside it. */
export function digestOf(bundle: string): string {
  return `${bundle}.sha256`;
}

/** The runner's bundle, the SHA-256 it was built with, and the Node of its hooks, as paths. */
export interface RunnerAt {
  readonly bundle: string;
  readonly digest: string;
  readonly node: string;
}

/**
 * The runner of the app whose root is `root`: in a packaged app (`root` its `app.asar`, in
 * `Contents/Resources/`), the bundle in `app.asar.unpacked`, its SHA-256 in the archive and the
 * Node in `Contents/` (`APP_NODE`); else all three in the tree's `out/`.
 */
export function runnerAt(root: string): RunnerAt {
  const archived = root.endsWith(".asar");
  return { bundle: join(archived ? `${root}.unpacked` : root, RUNNER_BUNDLE),
           digest: join(root, digestOf(RUNNER_BUNDLE)),
           node: archived ? join(root, "..", "..", APP_NODE) : join(root, TREE_NODE) };
}

/** A runner's bundle found not to be the one its app was built with: it is not started. */
export class RunnerUnfit extends Error {}

/** Throws `RunnerUnfit` unless the bundle's bytes are the ones its SHA-256 was built from. */
export function checkRunner(at: RunnerAt): void {
  let built: string;
  try {
    built = readFileSync(at.digest, "utf8").trim();
  } catch (error) {
    throw new RunnerUnfit(`the runner's SHA-256 is not at ${at.digest}, so its runner is not ` +
                          `started (in a run from the tree: npm run build:runner -w desktop): ${
                            error instanceof Error ? error.message : String(error)}`);
  }
  const bytes = createHash("sha256").update(readFileSync(at.bundle)).digest("hex");
  if (bytes !== built) {
    throw new RunnerUnfit(`the runner at ${at.bundle} is not the one this app was built with ` +
                          `(its SHA-256 is ${bytes}, built ${built}), so it is not started`);
  }
}
