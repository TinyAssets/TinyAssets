/**
 * The account move's gate: the real move does not start while an item of `docs/launch.md` is
 * unticked, `accounts` (the move itself) apart.
 *
 *   node --no-warnings --experimental-strip-types platform/ci/window.ts
 *
 * The founder runs it by hand to start; `import-window.yml` runs it again in the real move's
 * census, before any host is made. Its log may be public, so it prints item ids alone.
 */
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { REPO } from "./paths.ts";

/** The items of the launch list still open before the move; a list with no item is an error. */
export function open(list: string): string[] {
  const items = [...list.matchAll(/^- \[([ x])\] `([a-z-]+)`/gm)];
  if (items.length === 0) {
    throw new Error("docs/launch.md lists no item");
  }
  return items.filter(([, done, id]) => done !== "x" && id !== "accounts").map(([, , id]) => id!);
}

// Real paths, so a run through a linked checkout (macOS `/tmp`) still runs the gate.
if (realpathSync(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const left = open(readFileSync(join(REPO, "docs", "launch.md"), "utf8"));
  process.stdout.write(left.length === 0 ? "the window may open\n"
    : `refused: the window does not open: ${left.join(", ")} (docs/launch.md)\n`);
  process.exitCode = left.length === 0 ? 0 : 1;
}
