/**
 * The arithmetic of a sandbox call's charge (`egress.ts`): the UTC periods its spend counters
 * are kept by and how long each is kept, micro-dollars, a model's price by pi-ai's own
 * `calculateCost`, and the bisection that finds the most output a cost room takes. Pure: no
 * storage, no engine.
 */
import type { Api, Model, Usage } from "@earendil-works/pi-ai";
import { calculateCost } from "@earendil-works/pi-ai/models";

import { EGRESS_BEAT_S } from "../../contract/src/egress";
import { meteredCost } from "../../contract/src/gateway";
import { EGRESS_DEADLINE_S } from "../../contract/src/limits";
import { utcDate } from "./clock";

/** The UTC day and month of `now` (seconds). */
export function periods(now: number): { day: string; month: string } {
  const day = utcDate(now * 1000);
  return { day, month: day.replace(/-\d{2}$/, "") };
}

/**
 * The longest a charge stays open, in seconds: a sandbox call's door holds its stream at most
 * its deadline, and the object settles a row still open a beat past that `lost`, its charge
 * `unknown`, which moves no counter (`egress.ts`).
 */
export const SETTLED_WITHIN_S = EGRESS_DEADLINE_S + EGRESS_BEAT_S;

/**
 * The oldest day and month whose spend counters are kept at `now`. The ceilings read the
 * current day and month alone, and a charge settles into the periods it was reserved in, so
 * a period is kept until every charge reserved in it has settled: the settle moves its own
 * counter, never one made anew. Nothing reads an older one.
 */
export function keptFrom(now: number): { day: string; month: string } {
  return periods(now - SETTLED_WITHIN_S);
}

/** µ$ of a cost pi-ai reports in dollars, one a call settles at (`meteredCost`), else a throw. */
export function costMicros(dollars: number): number {
  if (!meteredCost(dollars)) {
    throw new RangeError(`${dollars} dollars is no cost a call settles at`);
  }
  return Math.ceil(dollars * 1_000_000);
}

/**
 * µ$ of a call of `input` uncached input tokens and `output` output tokens on `model`, by
 * pi-ai's own `calculateCost` (which reads only the model's `cost`, tiers included).
 */
export function priced(model: Pick<Model<Api>, "cost">, input: number, output: number): number {
  const usage: Usage = {
    input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  return costMicros(calculateCost(model as Model<Api>, usage).total);
}

/**
 * The largest `n` in `[0, most]` that `fits`, where `fits` holds from 0 up to some point and
 * not past it; -1 when it holds for none. By bisection: about log2(most) calls of `fits`.
 */
export function largestFitting(most: number, fits: (n: number) => boolean): number {
  if (most < 0 || !fits(0)) {
    return -1;
  }
  let low = 0;
  let high = most;
  while (low < high) {
    const middle = low + Math.ceil((high - low) / 2);
    if (fits(middle)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}
