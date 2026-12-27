/**
 * The recorders, base against head, as CI runs them (`tests.yml` `platform-recorders`), from
 * `platform/`:
 *
 *   npm run record:check -- <base-commit> <k>/<n> <body-file>
 *
 * Each recorder prints every answer of a fixed script of calls as one line under its prefix,
 * ids taken out: the doors' wire (`REC`) and MCP `tools/list` (`TOOLS`), the builder's RPC
 * (`RPC`) and the reviewer's (`RV`). They are the workspaces' `test/record/*.record.ts`, run
 * on each one's own workerd project (`project.ts` `recording`), and no test run includes
 * them: they are heavy, and CI is the one full run.
 *
 * When the working tree's diff from `<base-commit>` touches a platform file other than prose
 * (`RECORDED`), the check records shard k of n of the base (a worktree of it,
 * installed by `npm ci`) and of this tree at once, by this runner, and prints each recorder's
 * lines that differ. It fails when a recorder differs that the body's one `Recorders-Differ:`
 * line does not name (`Recorders-Differ: rpc, rv -- why`), and when a run fails or is still
 * going at the check's deadline (`DEADLINE_MINUTES`), after its lines are written. Such a
 * run's log, all it printed but its lines, is printed to the job's (`ran`). A shard's tests are
 * dealt from the names either tree lists, so a test is in the same shard of base and head. A
 * shard's lines are written sorted, every cursor (`"next"`) one placeholder, since a cursor
 * names ids minted at random.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { finished } from "node:stream/promises";

import { exitDrained } from "../sandbox/runner/core/exit.ts";
import { PLATFORM, REPO } from "./paths.ts";

/**
 * A workspace's recorders' folder: its `*.record.ts`, which no project's `include` names, and
 * the config that runs them, `record.config.ts` (`project.ts` `recording`). This runner loads
 * before any install (its job runs it on a bare checkout, and it installs each tree itself), so
 * it imports nothing but Node's, its own files and the drained exit (`exitDrained`, which imports
 * nothing): `project.ts` imports this, not the reverse.
 */
export const RECORDS = "test/record";

/**
 * The job's watchdog (`tests.yml` `platform-recorders` `timeout-minutes`, held equal by
 * `guards/legs.test.ts`), and the minutes from the check's start by which every process it
 * starts has ended: the watchdog less what the job does around the check. In the 482 shards
 * that recorded (of the 587 recorder jobs in the 98 Tests runs from 2026-12-08 17:15 to
 * 2026-12-10 11:32), the steps before the check took at most 27 s, and the job after its
 * last recording (its lines written and diffed, the base tree removed, the job's cleanup) at
 * most 32 s. The one slow runner among them was about 5 times slower (merge group
 * 48531091420, 2/6: `npm ci` 47 s against a median of 12, the doors 251 s against 47), so its
 * job around the check is about 30 s before and up to 175 s after: 4 minutes cover both
 * (`docs/decisions/untangle-2026-11/recorder-hang.md`).
 */
export const WATCHDOG_MINUTES = 30;
export const DEADLINE_MINUTES = WATCHDOG_MINUTES - 4;

/** The lines of a failed run's log printed to the job's: its end, where a run stops or fails. */
export const TAIL_LINES = 400;

/** Each recorder: its workspace, its files under `test/record/`, and its lines' prefix. */
const TABLE = Object.freeze([
  { name: "wire", workspace: "doors", files: ["wire", "wire-reach"], prefix: "REC" },
  { name: "tools", workspace: "doors", files: ["tools"], prefix: "TOOLS" },
  { name: "rpc", workspace: "owner", files: ["rpc"], prefix: "RPC" },
  { name: "rv", workspace: "owner", files: ["rv"], prefix: "RV" },
]);

/**
 * A diff the recorders can see: any platform file but prose. A recording reads a Worker's
 * source, its data and config outside `src` (`contract/*.json`, `wrangler.jsonc`), the kit and
 * test support it runs on, and the locked dependencies, so no narrower list holds.
 */
export const RECORDED = /^platform\/(?!.*\.md$)/;
const DECLARED = /^Recorders-Differ:(.*)$/gm;

export interface Shard {
  readonly index: number;
  readonly count: number;
}

export function shardOf(text: string): Shard {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(text);
  const [index, count] = [Number(match?.[1]), Number(match?.[2])];
  if (match === null || index > count) {
    throw new Error(`not a shard, <k>/<n> with k at most n: ${text}`);
  }
  return { index, count };
}

/**
 * The full names of `shard`'s tests, out of `names`, every test either tree lists: every
 * count-th name in order, from the index-th. So each shard has as many tests as another, give
 * or take one, and as many of each block's, since a block's names sort together.
 */
export function dealt(names: Iterable<string>, shard: Shard): string[] {
  return [...new Set(names)].sort().filter((_, at) => at % shard.count === shard.index - 1);
}

/** The recorders a PR body says its change makes differ on purpose. Throws on a bad line. */
export function declared(body: string): Set<string> {
  const lines = [...body.matchAll(DECLARED)];
  if (lines.length > 1) {
    throw new Error("the body has more than one Recorders-Differ: line");
  }
  if (lines.length === 0) {
    return new Set();
  }
  const names = lines[0]![1]!.split(" -- ")[0]!.split(/[\s,]+/).filter(Boolean);
  const known = TABLE.map(({ name }) => name);
  const unknown = names.filter((name) => !known.includes(name));
  if (names.length === 0 || unknown.length > 0) {
    throw new Error(`Recorders-Differ: names ${unknown.join(", ") || "no recorder"}; ` +
                    `the recorders are ${known.join(", ")}`);
  }
  return new Set(names);
}

/** Why the check stopped its runs (`stopping`): its deadline, or a signal to stop. */
export type Stopped = "timed out" | "interrupted";

/** How a run ended: its command's exit, or the check stopping it while it ran. */
export type Outcome = "passed" | "failed" | Stopped;

/** A run that did not pass: which side's workspace, and how it ended. */
export interface Failed {
  readonly run: string;
  readonly outcome: Exclude<Outcome, "passed">;
}

/**
 * Why the check fails: each run that did not pass, each recorder that differs and the body
 * does not name (`wanted`), and, when `stopped`, that it compared none (`differing` is then
 * empty: a run it stopped recorded part of its lines, and one it did not start none).
 */
export function problems(differing: readonly string[], failed: readonly Failed[],
                         wanted: ReadonlySet<string>, stopped?: Stopped): string[] {
  return [
    ...failed.map(({ run, outcome }) => `the ${run} recorders' run ${outcome} (its log is above)`),
    ...differing.filter((name) => !wanted.has(name))
      .map((name) => `${name} differs, and the body's Recorders-Differ: line does not name it`),
    ...stopped === undefined ? [] : [`the check ${stopped}, so it compared no recorder`],
  ];
}

/** Every process `child` started and has not reaped, and itself: its process group. */
function ended(child: ChildProcess): void {
  try {
    process.kill(-child.pid!, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      throw error;
    }
  }
}

/**
 * `work`, given what stops its runs and its reason why: `ms` from now, or a SIGINT or SIGTERM
 * (a person's Ctrl-C, which npm may send again, the job's cancel). Each such signal is taken
 * until `work` has ended, its own `finally` (the check's removal of what it made) with it, so
 * no second one ends the process before then.
 */
export async function stopping<T>(ms: number,
                                  work: (stop: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort("timed out" satisfies Stopped), ms);
  timer.unref();
  const signals = ["SIGINT", "SIGTERM"] as const;
  const interrupted = () => stop.abort("interrupted" satisfies Stopped);
  for (const signal of signals) {
    process.on(signal, interrupted);
  }
  try {
    return await work(stop.signal);
  } finally {
    clearTimeout(timer);
    for (const signal of signals) {
      process.off(signal, interrupted);
    }
  }
}

/**
 * `command` run in `cwd` as `what` names it, each line it prints offered to `line`, and each
 * line `line` does not keep, and all it prints to stderr, appended to the log at `log`: how it
 * ended, or null when `stop` had already stopped the check, which then starts nothing, so its
 * errors name only the runs it cut off. It runs in a process group of its own, which is
 * killed when it exits or when `stop` aborts, so nothing it started (`npx`'s vitest, its
 * workerd) outlives it or holds its output open. A run that does not pass has its log's last
 * `TAIL_LINES` printed to this process's output, the job's.
 */
export async function ran(what: string, command: readonly string[], cwd: string, log: string,
                          stop: AbortSignal, line: (text: string) => boolean = () => false):
    Promise<Outcome | null> {
  if (stop.aborted) {
    return null;
  }
  const out = createWriteStream(log, { flags: "a" });
  const child = spawn(command[0]!, command.slice(1),
                      { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(child, "close");
  let stopped: Stopped | null = null;
  const halt = () => {
    stopped = stop.reason as Stopped;
    ended(child);
  };
  stop.addEventListener("abort", halt, { once: true });
  child.on("exit", () => {
    stop.removeEventListener("abort", halt);
    ended(child);
  });
  child.stderr.pipe(out, { end: false });
  for await (const text of createInterface({ input: child.stdout })) {
    if (!line(text)) {
      out.write(`${text}\n`);
    }
  }
  const [code] = await closed as [number | null];
  out.end();
  await finished(out);
  const outcome: Outcome = stopped ?? (code === 0 ? "passed" : "failed");
  if (outcome !== "passed") {
    const lines = readFileSync(log, "utf8").replace(/\n$/, "").split("\n");
    const cut = Math.max(0, lines.length - TAIL_LINES);
    // A log line that starts with `::` would run as a workflow command; between these two
    // lines the job's log shows every line as it is.
    const token = randomUUID();
    console.log(`::group::${what} ${outcome} (its log` +
                `${cut > 0 ? `, its last ${TAIL_LINES} lines, ${cut} cut` : ""})`);
    console.log(`::stop-commands::${token}`);
    console.log(lines.slice(cut).join("\n"));
    console.log(`::${token}::`);
    console.log("::endgroup::");
  }
  return outcome;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A tree the check records, base or head: its platform, its lines' folder, and its name. */
export interface Side {
  readonly platform: string;
  readonly out: string;
  readonly label: string;
}

// A recorder file the base does not have yet records no line there, so its lines differ.
const CONFIG = ["--config", `${RECORDS}/record.config.ts`, "--passWithNoTests"];

/**
 * Shard `shard` of one workspace's recorders, on every side at once and each side's in one
 * process, each recorder's lines to `<out>/<name>.txt`, until `stop`: the runs that did not
 * pass. A side lists its recorders' tests, then runs the shard's, each test's result printed
 * as it ends (`verbose`), so a run cut off by `stop` shows in its log the last test it ended.
 */
async function recordWorkspace(sides: readonly Side[], workspace: string, shard: Shard,
                               stop: AbortSignal): Promise<Failed[]> {
  const recorders = TABLE.filter((recorder) => recorder.workspace === workspace);
  const files = recorders.flatMap((recorder) =>
    recorder.files.map((file) => `${RECORDS}/${file}.record.ts`));
  const runs = sides.map((side) => ({
    side, run: `${side.label} ${workspace}`, log: join(side.out, `${workspace}.log`),
    cwd: join(side.platform, workspace), json: join(side.out, `${workspace}.tests.json`),
  }));
  const lists = await Promise.all(runs.map(({ run, log, cwd, json }) =>
    ran(`the ${run} recorders' listing`, ["npx", "vitest", "list", "--staticParse=false",
                                          ...CONFIG, `--json=${json}`, ...files], cwd, log, stop)));
  const names = dealt(runs.flatMap(({ json }, at) => lists[at] !== "passed" ? []
    : (JSON.parse(readFileSync(json, "utf8")) as { name: string }[]).map(({ name }) => name)),
                      shard);
  const filter = ["-t", `^(?:${names.map(escaped).join("|")})$`];
  const outcomes = await Promise.all(runs.map(async ({ side, run, log, cwd }, at) => {
    const kept = new Map(recorders.map(({ prefix }) => [`${prefix}\t`, [] as string[]]));
    const keep = (text: string): boolean => {
      const lines = kept.get(text.slice(0, text.indexOf("\t") + 1));
      lines?.push(text.replace(/"next":"[^"]*"/g, '"next":"<b64>"'));
      return lines !== undefined;
    };
    const outcome = lists[at] !== "passed" ? lists[at] ?? null
      : await ran(`the ${run} recorders' run`, ["npx", "vitest", "run", ...CONFIG,
                                                "--disableConsoleIntercept", "--reporter=verbose",
                                                ...filter, ...files], cwd, log, stop, keep);
    if (outcome === null) {
      return null;
    }
    for (const { name, prefix } of recorders) {
      const lines = kept.get(`${prefix}\t`)!.sort();
      writeFileSync(join(side.out, `${name}.txt`), lines.map((text) => `${text}\n`).join(""));
      console.log(`${side.label} ${name}: ${lines.length} lines`);
    }
    console.log(`${run}: ${outcome}`);
    return outcome;
  }));
  return runs.flatMap(({ run }, at) => {
    const outcome = outcomes[at]!;
    return outcome === "passed" || outcome === null ? [] : [{ run, outcome }];
  });
}

/**
 * Shard `shard` of every recorder recorded on `base` and `head` until `stop`, after which no
 * run starts, and their lines compared unless it stopped, `wanted` the recorders the body
 * says differ: why the check fails (`problems`).
 */
export async function compare(base: Side, head: Side, shard: Shard, wanted: ReadonlySet<string>,
                              stop: AbortSignal): Promise<string[]> {
  const failed: Failed[] = [];
  for (const workspace of new Set(TABLE.map((recorder) => recorder.workspace))) {
    failed.push(...await recordWorkspace([base, head], workspace, shard, stop));
  }
  return stop.aborted ? problems([], failed, wanted, stop.reason as Stopped)
    : problems(differences(base.out, head.out), failed, wanted);
}

/** The recorders whose lines in `base` and `head` differ, each shown as `diff -u` shows it. */
function differences(base: string, head: string): string[] {
  const differing: string[] = [];
  for (const { name } of TABLE) {
    const shown = spawnSync("diff", ["-u", join(base, `${name}.txt`), join(head, `${name}.txt`)],
                            { encoding: "utf8", maxBuffer: 1 << 30 });
    if (shown.status === 0) {
      console.log(`${name}: the same`);
    } else if (shown.status === 1) {
      differing.push(name);
      console.log(`${name}: differs\n${shown.stdout}`);
    } else {
      throw new Error(`diff of ${name} failed: ${shown.stderr}`);
    }
  }
  return differing;
}

function git(...args: string[]): string {
  const done = spawnSync("git", ["-C", REPO, ...args], { encoding: "utf8", maxBuffer: 1 << 30 });
  if (done.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${done.stderr}`);
  }
  return done.stdout;
}

/** `side`'s platform, with its lockfile's dependencies installed if it has none, until `stop`. */
async function installed(side: Side, stop: AbortSignal): Promise<void> {
  if (existsSync(join(side.platform, "node_modules"))) {
    return;
  }
  const what = `the ${side.label} tree's npm ci`;
  const outcome = await ran(what, ["npm", "ci"], side.platform, join(side.out, "install.log"),
                            stop);
  if (outcome !== "passed") {
    throw new Error(`${what} ${outcome ?? `did not start: the check ${String(stop.reason)}`}`);
  }
}

/**
 * Every side installed (`installed`), each install to its end, so none still runs when the
 * check removes its tree: why each that did not.
 */
export async function installs(sides: readonly Side[], stop: AbortSignal): Promise<string[]> {
  const done = await Promise.allSettled(sides.map((side) => installed(side, stop)));
  return done.flatMap((each) => each.status === "fulfilled" ? []
    : [each.reason instanceof Error ? each.reason.message : String(each.reason)]);
}

async function check(base: string, shard: Shard, body: string,
                     stop: AbortSignal): Promise<number> {
  if (!git("diff", "--name-only", base).split("\n").some((path) => RECORDED.test(path))) {
    console.log(`The diff from ${base} touches no platform file but prose: the recorders see nothing.`);
    return 0;
  }
  const wanted = declared(readFileSync(body, "utf8"));
  const work = mkdtempSync(join(tmpdir(), "recorders-"));
  const tree = join(work, "base");
  git("worktree", "add", "--detach", tree, base);
  try {
    const from = { platform: join(tree, "platform"), out: join(work, "base-rec"), label: "base" };
    const to = { platform: PLATFORM, out: join(work, "head-rec"), label: "head" };
    for (const { out } of [from, to]) {
      mkdirSync(out, { recursive: true });
    }
    const found = await installs([from, to], stop);
    if (found.length === 0) {
      found.push(...await compare(from, to, shard, wanted, stop));
    }
    for (const problem of found) {
      console.error(`::error::recorders ${shard.index}/${shard.count}: ${problem}`);
    }
    return found.length === 0 ? 0 : 1;
  } finally {
    git("worktree", "remove", "--force", tree);
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [command, base, shard, body] = process.argv.slice(2);
  if (command !== "check" || base === undefined || shard === undefined || body === undefined) {
    console.error("usage: npm run record:check -- <base-commit> <k>/<n> <body-file>");
    exitDrained(2);
  } else {
    const file = resolve(process.env["INIT_CWD"] ?? process.cwd(), body);
    exitDrained(await stopping(DEADLINE_MINUTES * 60_000,
                               (stop) => check(base, shardOf(shard), file, stop)));
  }
}
