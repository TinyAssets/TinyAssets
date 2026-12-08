/**
 * What a sandbox call's model is priced by, as its source record says (Direction 2: a vendor's
 * billing is record data, never code). A model is priced at its own catalog price, unless its
 * record names it a router (`routers`): its vendor bills each call as the model it routed the
 * call to, whatever the catalog lists the router at (OpenRouter lists `openrouter/auto` at zero).
 * Such a call is reserved at the dearest of the models it may route to, and, when one of those
 * is priced above nothing, settled at the model its answer says served it (`routed`,
 * `gateway/src/meter.ts`). A router to free models alone (`openrouter/free`) costs nothing
 * whatever it routes to, so it is settled as any model named alone.
 *
 * A record that names routers says its vendor's zero is no price of its own, so a model its
 * catalog prices at zero that is neither one of its routers nor one of its `credit.free` models
 * has no price known (one that fans a call out to several models, `openrouter/fusion`; a
 * third-party router no vendor page was read for, `typesafe/jev-router`; or one a catalog
 * update added): it is never metered (Fact 8), rather than counted at nothing.
 */
import type { ModelRecord } from "../../contract/src/model-record";

import { matcher } from "./ranking";
import type { SourceRecord } from "./schema";

/** What a call is reserved by: the models whose prices bound it, and whether it is routed. */
export interface PricedBy {
  readonly routed: boolean;
  readonly models: readonly ModelRecord[];
}

const matches = (patterns: readonly string[], id: string) =>
  patterns.some((pattern) => matcher(pattern)(id));

/** Whether the catalog prices `model` at nothing, every rate and tier. */
function zero({ cost }: ModelRecord): boolean {
  return [cost, ...(cost.tiers ?? [])].every((rates) =>
    rates.input === 0 && rates.output === 0 && rates.cacheRead === 0 && rates.cacheWrite === 0);
}

/**
 * What a call of `model`, one of a connection's `models`, on a source of `record` is priced
 * by: a router's, the connection's models it may route to, routed when one of them is priced
 * above nothing; any other model, itself;
 * null for a router that may route to none of them, or a model priced at zero by a vendor
 * whose zero is no price, which is neither a router nor free.
 */
export function pricedBy(record: SourceRecord | undefined, models: readonly ModelRecord[],
                         model: ModelRecord): PricedBy | null {
  const { id } = model;
  const router = record?.routers?.find((entry) => matches(entry.models, id));
  if (router !== undefined) {
    const to = models.filter((entry) => matches(router.to, entry.id));
    return to.length === 0 ? null
      : Object.freeze({ routed: !to.every(zero), models: Object.freeze(to) });
  }
  if (record?.routers !== undefined && zero(model) && !matches(record.credit?.free ?? [], id)) {
    return null;
  }
  return Object.freeze({ routed: false, models: Object.freeze([model]) });
}

/** A model's rates as a call is reserved at them, each tier's: input at its dearest, output. */
function charged({ cost }: ModelRecord): { input: number; output: number }[] {
  return [cost, ...(cost.tiers ?? [])].map((rates) => ({
    input: Math.max(rates.input, rates.cacheRead, rates.cacheWrite), output: rates.output }));
}

/**
 * Whether a call of `model` costs no more than one reserved for `than` alone, both of a
 * connection's `models` on a source of `record`. The egress door reserves `than`'s call at the
 * dearest rates of each model it is priced by, each model's input at most its context window
 * and its output at most its own cap (`owner/src/egress.ts` `#reserve`, `egressPrice`). So
 * each model `model` is priced by (`pricedBy`) must take no longer an input than the shortest
 * window of those `than` is priced by (one not known is never admitted), give no more output
 * than the smallest cap of theirs, and, at its dearest rates of any tier, cost at most one of
 * them at its cheapest. Then a fallback the owner hands beside `than` (`owner/src/runs.ts`
 * `#pick`) never raises the hold the door reserves over every model a call lists (it is held
 * at its own price whatever this says); one whose price is not known is never handed.
 */
export function pricedAtMost(record: SourceRecord | undefined, models: readonly ModelRecord[],
                             model: ModelRecord, than: ModelRecord): boolean {
  const own = pricedBy(record, models, model);
  const bound = pricedBy(record, models, than);
  if (own === null || bound === null) {
    return false;
  }
  const window = Math.min(...bound.models.map((by) => by.contextWindow));
  const most = Math.min(...bound.models.map((by) => by.maxTokens));
  return own.models.every((each) => {
    const top = charged(each);
    return each.contextWindow <= window && each.maxTokens <= most
      && bound.models.some((by) => charged(by).every((floor) => top.every((rates) =>
        rates.input <= floor.input && rates.output <= floor.output)));
  });
}
