/**
 * The window's gate (`tasks.md` §9 step 10, "Before it opens"): the window does not open while
 * - a row of `docs/commitments.md` is owed, or the table does not hold: read through
 *   `scripts/commitments.py`, whose `rows` is the table's one parser, run as a command (it prints
 *   each owed row's id, or says why the table does not hold and fails);
 * - `ci/guards/rules.ts` owes the cutover guard a row (`OWED`; the guard reads `ci`'s alone);
 * - a manifest entry is marked `anchors` (`kit/cutover.ts` `anchored`): its file would be cut by
 *   hand inside the window, unchecked by the dry run.
 *
 *   node --no-warnings --experimental-strip-types platform/ci/window.ts
 *
 * The founder runs it by hand before Stripe or the old stack is touched, and that run opens the
 * window (`deploy/checklist.md`); `import-window.yml` runs it again in the real window's census,
 * before any host is made or reached, the runner's backstop inside the open window. The window's
 * log may be public, so it prints one line of codes and counts, and where to read what blocks
 * it. It reaches nothing live.
 */
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { exitDrained } from "../sandbox/runner/core/exit.ts";
import { anchored, MANIFEST, type Manifest } from "./kit/cutover.ts";
import { type Owed, rulesOf } from "./kit/owed.ts";
import { REPO } from "./paths.ts";

/** What the table's command answered: its exit status (null when it did not run), its stdout. */
export interface Table {
  readonly status: number | null;
  readonly stdout: string;
}

/** Why the window may not open, each a code and a count, in a fixed order; none when it may. */
export function refusals(table: Table, owed: readonly Owed[], of: Manifest): string[] {
  const found: string[] = [];
  const rows = table.stdout.split("\n").filter((line) => line !== "").length;
  if (table.status !== 0) {
    found.push(`commitments-unreadable (exit ${table.status})`);
  } else if (rows > 0) {
    found.push(`commitments-owed ${rows}`);
  }
  const cutover = owed.filter((each) => each.guard === "cutover").length;
  if (cutover > 0) {
    found.push(`cutover-owed ${cutover}`);
  }
  const marked = anchored(of).length;
  if (marked > 0) {
    found.push(`manifest-anchored ${marked}`);
  }
  return found;
}

// The module's URL is its real path, and argv[1] keeps a linked directory's: compare real paths,
// or a run from a linked checkout (macOS `/tmp`) would skip the gate and exit 0.
if (realpathSync(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  // Its own words go to its stderr, which is not printed: they name rows and paths.
  const ran = spawnSync("python3", [join(REPO, "scripts", "commitments.py")], { encoding: "utf8" });
  // A guard's rules are loaded by a computed path, as the kit's `ruleLists` loads them; its
  // `owedLists` cannot run under plain Node, which other workspaces' extensionless imports stop.
  const { OWED } = await import(join(REPO, rulesOf("ci"))) as { OWED: readonly Owed[] };
  const found = refusals({ status: ran.status, stdout: ran.stdout ?? "" }, OWED, MANIFEST);
  if (found.length > 0) {
    process.stdout.write(`refused: the window does not open: ${found.join(", ")} (python3 ` +
                         "scripts/commitments.py names each owed row; platform/ci/guards/" +
                         "rules.ts' OWED, the cutover guard's; platform/cutover.json, each entry " +
                         "marked anchors)\n");
    exitDrained(1);
  } else {
    process.stdout.write("the window may open: no commitment or cutover row owed, no " +
                         "manifest entry marked anchors\n");
  }
}
