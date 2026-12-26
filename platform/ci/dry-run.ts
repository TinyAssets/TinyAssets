/**
 * The cutover's dry run (untangle B24; d3 §A10), on the checkout it runs in, which it changes
 * and never pushes (`tests.yml`'s `cutover-dry-run` jobs, which `required-tests` needs):
 *
 *   node --experimental-strip-types platform/ci/dry-run.ts apply
 *     the manifest's tree (`ci/kit/cutover.ts` `dryRun`): carry-outs moved, every edit and named
 *     move applied but those marked `anchors` (whose loads are kept and whose tests are set aside),
 *     deletes removed, and the installed deps of each workspace the edited `platform/package.json`
 *     no longer lists removed with it. npm's lock must then be npm's own:
 *     `npm install --package-lock-only` leaves it as its edit did, or the run fails;
 *   node --experimental-strip-types platform/ci/dry-run.ts legs
 *     `platform-tests`' legs (`tests.yml`) as a matrix, less each leg of a workspace it deletes.
 *
 * It reaches nothing live: no secret, no deploy, no push.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { exitDrained } from "../sandbox/runner/core/exit.ts";
import { dryRun, dryRunLegs, type Leg, pythonLoads } from "./kit/cutover.ts";
import { loadsOf } from "./kit/imports.ts";
import { treeFiles } from "./kit/sources.ts";
import { PLATFORM, REPO } from "./paths.ts";
import { workflow } from "./workflows.ts";

const git = (...args: string[]) => execFileSync("git", args, { cwd: REPO, encoding: "utf8" });
const LOCK = join(PLATFORM, "package-lock.json");
const workspaces = () => (JSON.parse(readFileSync(join(PLATFORM, "package.json"), "utf8")) as
  { workspaces: string[] }).workspaces;

/** The checkout made the manifest's tree; what it did, a line each. */
function apply(): string[] {
  const tracked = git("ls-files", "-z").split("\0").filter((path) => path !== "");
  const has = new Set(tracked);
  const files = treeFiles(["."]);
  const tracks = (path: string) => has.has(path);
  const loads = (path: string) => !tracks(path) ? []
    : path.endsWith(".py") ? pythonLoads(path, files.get(path) ?? "", tracks)
    : loadsOf(path, files.get(path) ?? "", tracks, "", "compiles").paths;
  const before = workspaces();
  const run = dryRun(tracked, files, loads);
  for (const [from, to] of run.carried) {
    mkdirSync(dirname(join(REPO, to)), { recursive: true });
    git("mv", from, to);
  }
  for (const [path, text] of run.written) {
    writeFileSync(join(REPO, path), text);
  }
  for (const list of [run.removed, run.setAside]) {
    for (let at = 0; at < list.length; at += 500) {
      git("rm", "-q", "--", ...list.slice(at, at + 500));
    }
  }
  const leaving = before.filter((each) => !workspaces().includes(each));
  // What npm installed for a workspace that leaves, which no lock names any more.
  for (const each of leaving) {
    rmSync(join(PLATFORM, each, "node_modules"), { recursive: true, force: true });
  }
  const lock = readFileSync(LOCK, "utf8");
  execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit",
                       "--no-fund"], { cwd: PLATFORM, stdio: "inherit" });
  if (readFileSync(LOCK, "utf8") !== lock) {
    // npm prints only a count, so the diff from the edited lock to npm's shows where they differ.
    const edited = join(tmpdir(), "package-lock.edited.json");
    writeFileSync(edited, lock);
    spawnSync("git", ["diff", "--no-index", "--", edited, LOCK], { stdio: "inherit" });
    throw new Error("platform/package-lock.json as its edit leaves it is not npm's: its edit " +
                    "must cut exactly what `npm install --package-lock-only` drops, no more and " +
                    "no less: the diff above runs from the edited lock to npm's");
  }
  return [`carried out: ${run.carried.map(([from, to]) => `${from} to ${to}`).join(", ")}`,
          `edited: ${[...run.written.keys()].join(", ")}`,
          `removed: ${run.removed.length} files`,
          `kept for an anchored entry that loads or moves them: ${run.kept.join(", ")}`,
          `set aside, the tests an anchored entry cuts: ${run.setAside.join(", ")}`,
          `workspaces: ${leaving.join(", ")} gone`];
}

/** `platform-tests`' legs, less each one of a workspace the manifest deletes. */
function legs(): { include: Leg[] } {
  return { include: dryRunLegs(workflow("tests.yml").jobs["platform-tests"].strategy.matrix
    .include as Leg[]) };
}

const [verb] = process.argv.slice(2);
if (verb === "apply") {
  process.stdout.write(`${apply().join("\n")}\n`);
} else if (verb === "legs") {
  process.stdout.write(`${JSON.stringify(legs())}\n`);
} else {
  process.stderr.write("usage: dry-run.ts apply | legs\n");
  exitDrained(2);
}
