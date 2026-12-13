/**
 * The split stages' health read: one Worker's invocations and errors over a window, by
 * version, as Workers Logs keeps its invocation logs (every platform Worker logs every
 * invocation: `observability`, held by `ci/kit/config.ts`, at Cloudflare's default sampling of
 * 1). Each invocation, fetch, RPC, alarm, queue or cron, leaves one invocation log, its
 * `$metadata.type` `cf-worker-event`, naming its version (`$workers.scriptVersion.id`) and its
 * outcome (`$workers.outcome`) (developers.cloudflare.com/workers/observability/logs/
 * workers-logs/, "Invocation logs", read 2026-12-13).
 *
 * The query is the logs mode's (`Cloudflare.telemetry`): a `calculations` view counting those
 * logs grouped by version and outcome, its fields as Cloudflare's OpenAPI schema
 * (`cloudflare/api-schemas` `openapi.json`, `telemetry.query`) names them, read 2026-12-13.
 * `count` is "the sum of the sample intervals of the stored events", so a sampled day still
 * counts both versions alike. It reads only; `dry` keeps it out of the account's history.
 */
import type { Cloudflare } from "./cloudflare.ts";

/** One version's invocations over a window, and how many of them failed. */
export interface Tally {
  readonly invocations: number;
  readonly errors: number;
}

/**
 * Each outcome Cloudflare gives an invocation (the Tail Workers page's `outcome`, read
 * 2026-12-13), and whether it is a failure, as its dashboard counts errors ("Script Threw
 * Exception, Exceeded Resources, or Internal Error"; a client disconnected is a success):
 * `scriptNotFound` is "an internal error", and `unknown`, "outcome status was not set", is
 * counted failed. Any other outcome is unknown to the kit, and its read stops.
 */
const FAILED: Readonly<Record<string, boolean>> = Object.freeze({
  ok: false, canceled: false, responseStreamDisconnected: false, exception: true,
  exceededCpu: true, exceededMemory: true, scriptNotFound: true, unknown: true,
});

const VERSION = "$workers.scriptVersion.id";
const OUTCOME = "$workers.outcome";

/** The query's body (`telemetry.query`) counting `script`'s invocations of `versions`. */
function countQuery(script: string, versions: readonly string[], from: Date, to: Date):
    Record<string, unknown> {
  const filter = (key: string, value: string) => ({ key, operation: "in", type: "string", value });
  return {
    queryId: "tinyassets-deploy-health", view: "calculations", chartType: "aggregate",
    dry: true, limit: 100, timeframe: { from: from.getTime(), to: to.getTime() },
    parameters: {
      datasets: ["cloudflare-workers"],
      filterCombination: "and",
      filters: [filter("$metadata.service", script), filter("$metadata.type", "cf-worker-event"),
                filter(VERSION, versions.join(","))],
      calculations: [{ operator: "count", alias: "invocations" }],
      groupBys: [{ type: "string", value: VERSION }, { type: "string", value: OUTCOME }],
    },
  };
}

/**
 * Each of `versions`' tally in a count's `result`, none counted for a version it lists no
 * invocation of. An answer out of shape, a version not asked for, or an outcome not in
 * `FAILED` throws: a count is never guessed.
 */
export function talliesOf(result: unknown, versions: readonly string[]):
    Record<string, Tally> {
  const bad = (why: string) => new Error(`the Workers Logs count answered out of shape (${why})`);
  const calculations = (result as { calculations?: unknown } | null)?.calculations;
  if (!Array.isArray(calculations)) {
    throw bad("no calculations");
  }
  const tallies = Object.fromEntries(versions.map((version) =>
    [version, { invocations: 0, errors: 0 }]));
  const aggregates = calculations.length === 0 ? []
    : (calculations[0] as { aggregates?: unknown } | null)?.aggregates;
  if (!Array.isArray(aggregates)) {
    throw bad("no aggregates");
  }
  for (const each of aggregates) {
    const { count, groups } = (each ?? {}) as { count?: unknown; groups?: unknown };
    const group = (key: string) => Array.isArray(groups)
      ? (groups as { key?: unknown; value?: unknown }[]).find((one) => one?.key === key)?.value
      : undefined;
    const [version, outcome] = [group(VERSION), group(OUTCOME)];
    const tally = typeof version === "string" ? tallies[version] : undefined;
    if (typeof count !== "number" || tally === undefined || typeof outcome !== "string"
        || !Object.hasOwn(FAILED, outcome)) {
      throw bad(`a count of ${JSON.stringify(version)}, outcome ${JSON.stringify(outcome)}`);
    }
    tallies[version as string] = { invocations: tally.invocations + count,
                                   errors: tally.errors + (FAILED[outcome] ? count : 0) };
  }
  return tallies;
}

/**
 * `script`'s invocations of each of `versions` from `from` to `to` (`talliesOf`), or the
 * refusal naming the permission the token lacks (`Cloudflare.telemetry`).
 */
export async function tallies(cloudflare: Cloudflare, account: string, script: string,
                              versions: readonly string[], from: Date, to: Date):
    Promise<{ readonly tallies: Record<string, Tally> } | { readonly refused: string }> {
  const answer = await cloudflare.telemetry(account, countQuery(script, versions, from, to));
  return "refused" in answer ? answer : { tallies: talliesOf(answer.result, versions) };
}

/** `tally`'s share of failed invocations, 0 of none. */
export function errorRate(tally: Tally): number {
  return tally.invocations === 0 ? 0 : tally.errors / tally.invocations;
}
