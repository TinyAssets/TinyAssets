/**
 * A source's routers (`src/routers.ts`): each one its catalog lists at a price of zero and
 * routes to models it lists; what a call of each model of a source that names routers is
 * priced by; and a record's routers checked whole.
 */
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { describe, expect, it } from "vitest";

import type { ModelRecord } from "../../contract/src/model-record";

import { bundledRecords } from "../src/catalog";
import { sourceRecord } from "../src/check";
import { matcher } from "../src/ranking";
import { pricedAtMost, pricedBy } from "../src/routers";
import { SourceRecordError } from "../src/schema";

const records = bundledRecords().map(sourceRecord);
const routing = records.filter((record) => record.routers !== undefined);

/** The chat models pi-ai's catalog lists for `provider` on `api`, as a connection holds them. */
function listed(provider: string, api: string): ModelRecord[] {
  return builtinProviders().find((entry) => entry.id === provider)!.getModels()
    .filter((model) => model.api === api) as unknown as ModelRecord[];
}

const zero = ({ cost }: ModelRecord) =>
  cost.input + cost.output + cost.cacheRead + cost.cacheWrite === 0;

describe("a source's routers", () => {
  it("are models its catalog lists at zero, each routing to models it lists", () => {
    expect(routing.map((record) => record.id)).toEqual(["openrouter"]);
    for (const record of routing) {
      const models = record.upstream!.apis.flatMap((row) =>
        listed(record.upstream!.provider, row.api));
      for (const router of record.routers!) {
        for (const pattern of router.models) {
          const matched = models.filter((model) => matcher(pattern)(model.id));
          expect(matched.length, pattern).toBeGreaterThan(0);
          expect(matched.filter((model) => !zero(model)).map((model) => model.id), pattern)
            .toEqual([]);
        }
        for (const pattern of router.to) {
          expect(models.some((model) => matcher(pattern)(model.id)), pattern).toBe(true);
        }
      }
    }
  });

  it("price a router's call by what it may route to, a free model and a priced one by " +
     "itself, and no other model the vendor lists at zero", () => {
    const record = routing.find((entry) => entry.id === "openrouter")!;
    const models = listed("openrouter", "openai-completions");
    const of = (id: string) => models.find((model) => model.id === id)!;
    const by = (id: string, among = models) => pricedBy(record, among, of(id));
    const priced = models.filter((model) => !zero(model));
    const free = models.filter((model) => model.id.endsWith(":free"));
    expect(by("openrouter/auto")).toEqual({ routed: true, models });
    expect(by("auto")).toEqual({ routed: true, models });
    // A router to free models alone costs nothing whatever serves it: settled as named alone.
    expect(by("openrouter/free")).toEqual({ routed: false, models: free });
    expect(by(free[0]!.id)).toEqual({ routed: false, models: [free[0]] });
    expect(by(priced[0]!.id)).toEqual({ routed: false, models: [priced[0]] });
    // Every model listed at zero but neither routed nor free: no price is known for it.
    expect(models.filter((model) => by(model.id) === null).map((model) => model.id))
      .toEqual(["openrouter/fusion", "typesafe/jev-router"]);
    // A router that may route to none of the connection's models is not priced either.
    expect(by("openrouter/free", models.filter((model) => !model.id.endsWith(":free"))))
      .toBeNull();
    // A source naming no routers prices a model at zero as free.
    const { routers: _routers, ...plain } = record;
    expect(pricedBy(plain, models, of("openrouter/fusion"))).toMatchObject({ routed: false });
  });

  it("admit a fallback only where its call costs no more than the one reserved for the chosen",
     () => {
    // The egress door reserves the chosen's call at the dearest rates of what it is priced by,
    // its input at their context windows (`owner/src/egress.ts` `#reserve`, `egressPrice`).
    const record = routing.find((entry) => entry.id === "openrouter")!;
    const [base] = listed("openrouter", "openai-completions");
    const rates = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 };
    const model = (id: string, cost: Partial<ModelRecord["cost"]> = {}, contextWindow = 100_000):
        ModelRecord => ({ ...base!, id, contextWindow, cost: { ...rates, ...cost } });
    const CHOSEN = model("acme/chosen");
    const at = (fallback: ModelRecord, chosen = CHOSEN, more: ModelRecord[] = []) =>
      pricedAtMost(record, [chosen, fallback, ...more], fallback, chosen);
    // Priced alike, or below, on the same window or a shorter one: admitted.
    expect(at(model("acme/same"))).toBe(true);
    expect(at(model("acme/cheap", { input: 0.5, output: 1 }, 50_000))).toBe(true);
    // Dearer on any rate a call is reserved at: refused.
    expect(at(model("acme/output", { output: 2.5 }))).toBe(false);
    expect(at(model("acme/write", { cacheWrite: 1.25 }))).toBe(false);
    expect(at(model("acme/read", { cacheRead: 1.5 }))).toBe(false);
    // Alike at its base rates but dearer past a long context: refused.
    const tier = { inputTokensAbove: 50_000, ...rates, input: 2, cacheWrite: 2 };
    expect(at(model("acme/long", { tiers: [tier] }))).toBe(false);
    // A longer window takes a body the chosen refuses for its length, past what was reserved.
    expect(at(model("acme/wide", {}, 200_000))).toBe(false);
    // A router is what it may route to: refused while that holds a dearer model.
    const router = model("openrouter/auto", { input: 0, output: 0, cacheRead: 0,
                                              cacheWrite: 0 });
    expect(at(router, CHOSEN, [model("acme/cheap", { input: 0.5 })])).toBe(true);
    expect(at(router, CHOSEN, [model("acme/dear", { output: 3 })])).toBe(false);
    // A model whose price is not known (listed at zero, no router and not free): never.
    expect(at(model("acme/unpriced", { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })))
      .toBe(false);
    // A router to a cheap model of a long output and a dear one of a short output is held at
    // each one's rates for its own output: a fallback at the dear one's rates with the cheap
    // one's output would bill past what was held, unless its output is the shortest.
    const routes = { ...record, routers: [{ models: ["acme/router"], to: ["acme/a", "acme/b"],
                                            cite: record.routers![0]!.cite }] };
    const capped = (id: string, cost: Partial<ModelRecord["cost"]>, maxTokens: number) =>
      ({ ...model(id, cost), maxTokens });
    const routed = [capped("acme/router", { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
                           100_000),
                    capped("acme/a", { input: 0.5, output: 1 }, 100_000),
                    capped("acme/b", { output: 4 }, 4_000)];
    const fallback = (maxTokens: number) => capped("acme/f", { output: 4 }, maxTokens);
    const over = (maxTokens: number) => pricedAtMost(routes, [...routed, fallback(maxTokens)],
                                                     fallback(maxTokens), routed[0]!);
    expect(over(100_000)).toBe(false);
    expect(over(4_000)).toBe(true);
  });

  it("are checked whole: model patterns, where each routes, and the vendor's page", () => {
    const openrouter = bundledRecords().find((record) =>
      (record as { id: string }).id === "openrouter") as Record<string, unknown>;
    const router = { models: ["x/auto"], to: ["*"], cite: "https://openrouter.ai/docs" };
    const at = (routers: unknown) => sourceRecord({ ...openrouter, routers });
    expect(at([router]).routers).toEqual([router]);
    for (const bad of [[], "x", [{ ...router, models: [] }], [{ ...router, to: ["*", "*"] }],
                       [{ ...router, models: ["a b"] }], [{ ...router, cite: "http://x.test" }],
                       [{ ...router, extra: 1 }], Array.from({ length: 9 }, () => router)]) {
      expect(() => at(bad), JSON.stringify(bad)).toThrow(SourceRecordError);
    }
  });
});
