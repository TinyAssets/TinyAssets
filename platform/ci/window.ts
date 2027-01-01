/**
 * The account move's gate: the real move does not start while an item of `docs/launch.md` is
 * unticked, `accounts` (the move itself) apart, or while the contract's `host` is not the zone:
 * the switch serves the doors on that host alone, so the address would answer nothing.
 *
 *   node --no-warnings --experimental-strip-types platform/ci/window.ts
 *
 * The founder runs it by hand to start; `import-window.yml` runs it again in the real move's
 * census, before any host is made. Its log may be public, so it prints item ids alone.
 */
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import identity from "../contract/identity.json" with { type: "json" };
import { REPO } from "./paths.ts";

/** What still holds the move: each open item of the list, then a host that is not the zone. */
export function open(list: string, at: { zone: string; host: string }): string[] {
  const items = [...list.matchAll(/^- \[([ x])\] `([a-z-]+)`/gm)];
  if (items.length === 0) {
    throw new Error("docs/launch.md lists no item");
  }
  return [
    ...items.filter(([, done, id]) => done !== "x" && id !== "accounts").map(([, , id]) => id!),
    ...(at.host === at.zone ? [] : [`the contract's host is ${at.host}, not ${at.zone}`]),
  ];
}

// Real paths, so a run through a linked checkout (macOS `/tmp`) still runs the gate.
if (realpathSync(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const left = open(readFileSync(join(REPO, "docs", "launch.md"), "utf8"), identity);
  process.stdout.write(left.length === 0 ? "the window may open\n"
    : `refused: the window does not open: ${left.join(", ")}\n`);
  process.exitCode = left.length === 0 ? 0 : 1;
}
