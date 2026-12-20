/**
 * The platform canary's alarm (d3 §J2), one path for every run of the canary's workflow:
 * the clock's dispatches, the watchdog's schedule and a run by hand.
 *
 *   node --experimental-strip-types platform/deploy/alarm.ts <result file>
 *
 * It reads the run's outcomes (`canary.ts --result`) and acts only when the canary is armed
 * (`CANARY_ARMED`: the production environment holds the clock's dispatch token, which the
 * founder mints at the deploy) and the doors serve `/mcp`. Before both, every run changes
 * nothing and pages no one, and until the token exists the workflow's schedule runs neither
 * the canary nor this: that is the canary's state from its merge until the deploy.
 *
 * - **Red** (a check failed): the first red run is only reported. A second red in a row (the
 *   previous completed run of the workflow on main failed within the clock's 30 minutes), or a
 *   failure enough alone (the clock stopped, or no night of the off-account copy passed in
 *   two), opens the `platform-down` issue; while one is open, every red comments on it. It
 *   pages the founder at Pushover's emergency priority: at once when the issue opens, then
 *   1 h, 4 h and 24 h after the last page (and every 24 h after), unless someone who can write
 *   to the repository commented on the issue since that page. Each page leaves a `[PAGED`
 *   comment, the ladder's one state. The issue is public, so the ladder reads its own marks
 *   only from the workflow's login and an answer only from a writer: a stranger's comment
 *   neither silences nor restarts it. A writer is a commenter whose repository permission
 *   GitHub states as admin or write; one it will not state is no answer, and the line says so.
 * - **Waiting** (none failed, one waits, as for its vendor's stated reset): nothing is proven,
 *   so it neither opens, closes nor pages. While the issue is open it comments what waits, and
 *   a red after it starts the ladder again: the comments before it are read no more.
 * - **Green** (every check passed): the open issue is closed, with a comment.
 *
 * Any failed GitHub or Pushover call stops it loudly.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { DISPATCH, PAGER, pageForm } from "../contract/src/canary.ts";
import { exitDrained } from "../sandbox/runner/core/exit.ts";
import { github, GitHubRefused, pages, type Reach, runLink, runOf } from "./actions.ts";
import { CLOCK_MS, type Result } from "./canary.ts";

type Json = Record<string, unknown>;

/** The alarm's world: replaced whole by its tests. */
export interface World extends Reach {
  readonly now: () => Date;
}

export const LABEL = "platform-down";
/** The page ladder: how long after the last page the next is sent, while nobody answers. */
const LADDER_S: readonly number[] = Object.freeze([3600, 4 * 3600, 24 * 3600]);
/** What begins the comment each page leaves. */
const PAGED = "[PAGED";
/** What begins the comment each waiting run leaves on an open issue. */
const WAITING = "WAITING:";
/** The workflow's own token's login: the one writer of the alarm's marks, never an answer. */
const BOT = "github-actions[bot]";
/** The repository permissions that answer a page (GitHub's own word for a writer's). */
const WRITES: ReadonlySet<string> = new Set(["admin", "write"]);

/** Every row of the GitHub listing at `path`. */
async function all(world: World, path: string): Promise<Json[]> {
  const rows: Json[] = [];
  for await (const page of pages(world, path)) {
    rows.push(...page);
  }
  return rows;
}

/** Whether the workflow's previous completed run on main failed within the clock's window. */
async function previousRed(world: World): Promise<boolean> {
  const { workflow_runs: runs } = await github(world, "GET", `/actions/workflows/${
    DISPATCH.workflow}/runs?branch=${DISPATCH.ref}&status=completed&per_page=5`) as
    { workflow_runs: Json[] };
  const self = runOf(world.env, world.now()).id;
  const previous = runs.find((run) => String(run["id"]) !== self);
  return previous !== undefined && previous["conclusion"] === "failure"
    && world.now().getTime() - Date.parse(String(previous["updated_at"])) <= CLOCK_MS;
}

const at = (comment: Json) => Date.parse(String(comment["created_at"]));
const login = (comment: Json) => (comment["user"] as Json | undefined)?.["login"];
const ours = (comment: Json, mark: string) => login(comment) === BOT
  && String(comment["body"] ?? "").trimStart().startsWith(mark);

/**
 * The ladder in the issue's comments since its last wait, for a red after a wait is a new
 * outage, its ladder and its answer its own: its pages' times, oldest first, and the comments
 * after the last page that the workflow did not write.
 */
function ladder(listed: readonly Json[]): { paged: number[]; after: Json[] } {
  const waited = Math.max(-Infinity, ...listed.filter((one) => ours(one, WAITING)).map(at));
  const comments = listed.filter((comment) => at(comment) > waited);
  const paged = comments.filter((one) => ours(one, PAGED)).map(at).sort((a, b) => a - b);
  const last = paged.at(-1) ?? Infinity;
  return { paged, after: comments.filter((one) => at(one) > last && login(one) !== BOT) };
}

/** Who could have answered the last page: each author after it once, the newest first. */
export function answerers(listed: readonly Json[]): string[] {
  return [...new Set(ladder(listed).after.sort((a, b) => at(b) - at(a)).map(login)
    .filter((one): one is string => typeof one === "string"))];
}

/**
 * Which of `logins` can write to the repository, as GitHub states each one's permission,
 * asked in turn until one can (one answer is enough), and the status of each statement it
 * refused: that author is then no answer, so the ladder pages on, and the line says so. A 404
 * is GitHub's word for no collaborator.
 */
async function writers(world: World, logins: readonly string[]):
    Promise<{ writers: Set<string>; refused: number[] }> {
  const found = new Set<string>();
  const refused: number[] = [];
  for (const login of logins) {
    try {
      const stated = await github(world, "GET",
                                  `/collaborators/${encodeURIComponent(login)}/permission`);
      if (WRITES.has(String((stated as Json)["permission"]))) {
        found.add(login);
        break;
      }
    } catch (error: unknown) {
      if (!(error instanceof GitHubRefused)) {
        throw error;
      }
      if (error.status !== 404) {
        refused.push(error.status);
      }
    }
  }
  return { writers: found, refused };
}

/** Why this tick pages, or null: the ladder (`ladder`), answered by any of `writers`. */
export function pageDue(listed: readonly Json[], now: Date, writers: ReadonlySet<string>):
    string | null {
  const { paged, after } = ladder(listed);
  const last = paged.at(-1);
  if (last === undefined) {
    return "the first page";
  }
  if (after.some((comment) => writers.has(String(login(comment))))) {
    return null;
  }
  const rung = LADDER_S[Math.min(paged.length - 1, LADDER_S.length - 1)]!;
  return now.getTime() - last >= rung * 1000 ? `no answer ${rung / 3600} h after the last page`
    : null;
}

/** The alarm for one run's result: what it did, a line each. */
export async function alarm(world: World, result: Result): Promise<string[]> {
  if (world.env["CANARY_ARMED"] !== "true") {
    return [`not armed: the production environment holds no ${DISPATCH.token}, so nothing ` +
            "alarms"];
  }
  if (result.side === "old") {
    return ["dark: the old stack serves /mcp, so nothing alarms"];
  }
  const link = runLink(world.env);
  const run = link ?? "a run by hand";
  const failed = result.outcomes.filter((each) => each.state === "failed");
  const waits = result.outcomes.filter((each) => each.state === "waiting");
  const open = (await all(world, `/issues?state=open&labels=${LABEL}`))
    .filter((issue) => issue["pull_request"] === undefined)[0];
  const lines = failed.map((each) => `- ${each.check} (exit ${each.code}): ${each.line}`);
  if (failed.length === 0 && waits.length > 0) {
    if (open === undefined) {
      return ["waits: nothing proven, and no issue is open"];
    }
    await github(world, "POST", `/issues/${open["number"]}/comments`, { body: [
      `${WAITING} ${run}`, "", ...waits.map((each) => `- ${each.check}: ${each.line}`)]
      .join("\n") });
    return [`waits: #${open["number"]} stays open, nothing proven`];
  }
  if (failed.length === 0) {
    if (open === undefined) {
      return ["green"];
    }
    await github(world, "POST", `/issues/${open["number"]}/comments`,
                 { body: `GREEN, recovered: ${run}` });
    await github(world, "PATCH", `/issues/${open["number"]}`,
                 { state: "closed", state_reason: "completed" });
    return [`green: closed #${open["number"]}`];
  }
  if (open === undefined && !failed.some((each) => each.alone)
      && !(await previousRed(world))) {
    return ["the first red: the next red in a row opens the issue and pages"];
  }
  let number: unknown;
  let due: string | null;
  let unread = "";
  if (open === undefined) {
    await github(world, "POST", "/labels", { name: LABEL, color: "d73a4a",
                                             description: "The platform canary's alarm" })
      .catch((error: unknown) => {
        // 422: the label exists already.
        if (!(error instanceof GitHubRefused && error.status === 422)) {
          throw error;
        }
      });
    const made = await github(world, "POST", "/issues", {
      title: `Platform down: ${failed.map((each) => each.check).join(", ")}`, labels: [LABEL],
      body: [`The platform canary failed twice in a row, or a check that spans its own window ` +
             `failed (its clock, the off-account copy). Run: ${run}`, "",
             ...lines, "", "Each red or waiting run comments here; only a green one, every " +
             "check passed, closes it."].join("\n") });
    number = (made as Json)["number"];
    due = "the first page";
  } else {
    number = open["number"];
    await github(world, "POST", `/issues/${number}/comments`,
                 { body: [`RED: ${run}`, "", ...lines].join("\n") });
    const listed = await all(world, `/issues/${number}/comments`);
    const read = await writers(world, answerers(listed));
    due = pageDue(listed, world.now(), read.writers);
    if (read.refused.length > 0) {
      unread = `; ${read.refused.length} commenter permission(s) unread (GitHub answered ` +
        `${[...new Set(read.refused)].join(", ")}), so none of theirs is an answer`;
    }
  }
  if (due === null) {
    return [`red: #${number}, no page due${unread}`];
  }
  const user = world.env[PAGER.user];
  const token = world.env[PAGER.token];
  if (user === undefined || user === "" || token === undefined || token === "") {
    throw new Error(`red: #${number}, and the page is due but ${PAGER.user} or ${PAGER.token} ` +
                    "is not set");
  }
  const paged = await world.fetch(PAGER.url, pageForm({ user, token }, {
    title: "TinyAssets platform down", ...(link === null ? {} : { url: link }), urgent: true,
    message: failed.map((each) => `${each.check}: ${each.line}`).join("\n") }));
  if (paged.status !== 200) {
    throw new Error(`red: #${number}, and Pushover refused the page (${paged.status})`);
  }
  await github(world, "POST", `/issues/${number}/comments`,
               { body: `${PAGED} ${world.now().toISOString()}] ${due}` });
  return [`red: #${number}, paged (${due})${unread}`];
}

async function main(argv: readonly string[]): Promise<void> {
  if (argv[0] === undefined) {
    throw new Error("alarm.ts <result file>");
  }
  const result = JSON.parse(readFileSync(argv[0], "utf8")) as Result;
  for (const line of await alarm({ fetch: (url, init) => fetch(url, init), env: process.env,
                                   now: () => new Date() }, result)) {
    console.log(line);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error: Error) => {
    console.error(`the platform canary's alarm stopped: ${error.message}`);
    exitDrained(1);
  });
}
