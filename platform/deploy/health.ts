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
 * (https://raw.githubusercontent.com/cloudflare/api-schemas/main/openapi.json,
 * `telemetry.query`) names them, read 2026-12-13. It filters by Worker and log type alone, each
 * an `in` of one value (the schema's filter leaf: "in, not_in (comma-separated values)"), never
 * by version: every version the Worker ran is counted and read from the groups, so the plan's
 * read before any Worker is deployed (any version of the doors') and a split's (its two
 * versions) send the one query, and the first proves the second's shape reads invocations.
 * `count` is "the sum of
 * the sample intervals of the stored events", so a sampled day still counts both versions
 * alike: a sampled count summing to a whole number is read like any other, and one that is not
 * a whole number (for example a fractional sample interval) is an answer out of shape
 * (`talliesOf`) and stops the read. It reads only; `dry` keeps it out of the account's history.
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

/** The query's body (`telemetry.query`) counting `script`'s invocations, by version. */
function countQuery(script: string, from: Date, to: Date): Record<string, unknown> {
  const filter = (key: string, value: string) => ({ key, operation: "in", type: "string", value });
  return {
    queryId: "tinyassets-deploy-health", view: "calculations", chartType: "aggregate",
    dry: true, limit: 100, timeframe: { from: from.getTime(), to: to.getTime() },
    parameters: {
      datasets: ["cloudflare-workers"],
      filterCombination: "and",
      filters: [filter("$metadata.service", script), filter("$metadata.type", "cf-worker-event")],
      calculations: [{ operator: "count", alias: "invocations" }],
      groupBys: [{ type: "string", value: VERSION }, { type: "string", value: OUTCOME }],
    },
  };
}

/**
 * The tally of each version a count's `result` lists, by version id. An answer out of shape,
 * a count not a safe whole number of 0 or more (`above` compares them as big integers) or an
 * outcome not in `FAILED` throws: a count is never guessed.
 */
export function talliesOf(result: unknown): Readonly<Record<string, Tally>> {
  const bad = (why: string) => new Error(`the Workers Logs count answered out of shape (${why})`);
  const calculations = (result as { calculations?: unknown } | null)?.calculations;
  if (!Array.isArray(calculations)) {
    throw bad("no calculations");
  }
  const tallies: Record<string, Tally> = {};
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
    if (!Number.isSafeInteger(count) || Number(count) < 0 || typeof version !== "string"
        || typeof outcome !== "string" || !Object.hasOwn(FAILED, outcome)) {
      throw bad(`a count ${JSON.stringify(count)} of ${JSON.stringify(version)}, outcome ${
        JSON.stringify(outcome)}`);
    }
    const tally = tallyOf(tallies, version);
    const counted = Number(count);
    tallies[version] = { invocations: tally.invocations + counted,
                         errors: tally.errors + (FAILED[outcome] ? counted : 0) };
  }
  return tallies;
}

/** `version`'s tally in `tallies`, none counted when they list no invocation of it. */
export function tallyOf(tallies: Readonly<Record<string, Tally>>, version: string): Tally {
  return Object.hasOwn(tallies, version) ? tallies[version]! : { invocations: 0, errors: 0 };
}

/**
 * `script`'s invocations from `from` to `to`, by version (`talliesOf`), or the refusal naming
 * the permission the token lacks (`Cloudflare.telemetry`).
 */
export async function tallies(cloudflare: Cloudflare, account: string, script: string,
                              from: Date, to: Date):
    Promise<{ readonly tallies: Readonly<Record<string, Tally>> } | { readonly refused: string }> {
  const answer = await cloudflare.telemetry(account, countQuery(script, from, to));
  return "refused" in answer ? answer : { tallies: talliesOf(answer.result) };
}

/** `tally`'s share of failed invocations, 0 of none: for the run's lines, never compared. */
export function errorRate(tally: Tally): number {
  return tally.invocations === 0 ? 0 : tally.errors / tally.invocations;
}

/**
 * Whether `fresh`'s error rate stands more than `margin` whole points above `before`'s, 0 of
 * none, compared in whole numbers (cross-multiplied, as big integers): in floats a rate exactly
 * `margin` above reads as more (2 of 100 and 7 of 100: 7.000000000000001 > 7).
 */
export function above(fresh: Tally, before: Tally, margin: number): boolean {
  const [errors, invocations] = before.invocations === 0
    ? [0n, 1n] : [BigInt(before.errors), BigInt(before.invocations)];
  return 100n * BigInt(fresh.errors) * invocations
    > (100n * errors + BigInt(margin) * invocations) * BigInt(fresh.invocations);
}
