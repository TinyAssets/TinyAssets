/**
 * The model ranking (`src/ranking.ts`): the platform's file read whole, every engine that
 * signs in ranked by its plan's model (so no plan is ever unknown on the platform's
 * ranking), a model a run can call of every bundled key source's catalog ranked, what a
 * source marks as not interactive or serves a key that pays for nothing, where a model is
 * placed, and a file that is no ranking refused whole.
 */
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { describe, expect, it } from "vitest";

import type { ModelRecord } from "../../contract/src/model-record";

import { bundledRecords } from "../src/catalog";
import { sourceRecord } from "../src/check";
import { matcher, pickable, rankingOf, shippedRanking } from "../src/ranking";
import { pricedBy } from "../src/routers";
import { planProvider, served, signsIn } from "../src/served";
import shipped from "../src/model-ranking.json" with { type: "json" };

const FILE = "/workspace/model-ranking.json";

describe("the platform's ranking", () => {
  it("is tiers of entries, each a provider and a model pattern", () => {
    expect(() => shippedRanking()).not.toThrow();
    expect(shipped.tiers.length).toBeGreaterThan(1);
  });

  it("ranks every engine that signs in by its plan's model, the Claude and Codex plans in " +
     "the top tier", () => {
    const plans = [...served().values()].filter(signsIn);
    expect(plans.map((record) => record.id)).toEqual(["claude-code", "codex", "gemini"]);
    const tiers = Object.fromEntries(plans.map((record) => [record.id, shippedRanking()
      .rank(planProvider(record), record.cli.login.model.id)?.tier]));
    expect(tiers).toEqual({ "claude-code": 0, codex: 0, gemini: 1 });
  });

  it("ranks a model a run can call of every bundled key source's catalog, so none runs only " +
     "unknown", () => {
    const keyed = bundledRecords().map(sourceRecord).filter((record) =>
      record.upstream !== undefined);
    expect(keyed.map((record) => record.upstream!.provider))
      .toEqual(expect.arrayContaining(["mistral", "groq", "cerebras", "openrouter"]));
    for (const record of keyed) {
      const provider = record.upstream!.provider;
      expect(catalog(provider).some((id) => pickable(record, id, null)
        && shippedRanking().rank(provider, id) !== null), record.id).toBe(true);
    }
  });

  it("marks as not interactive only what its source's catalog lists, its batch variants",
     () => {
    const marked = bundledRecords().map(sourceRecord).filter((record) =>
      record.not_interactive !== undefined);
    for (const record of marked) {
      const ids = catalog(record.upstream!.provider);
      for (const pattern of record.not_interactive!) {
        expect(ids.some((id) => !pickable({ ...record, not_interactive: [pattern] }, id, null)),
               pattern).toBe(true);
      }
    }
    const openrouter = marked.find((record) => record.id === "openrouter")!;
    expect(pickable(openrouter, "anthropic/claude-fable-5.1:batch", null)).toBe(false);
    expect(pickable(openrouter, "~anthropic/claude-fable-latest", null)).toBe(true);
    expect(pickable(openrouter, "nvidia/nemotron-3-ultra-550b-a55b:free", null)).toBe(true);
    expect(pickable(undefined, "anthropic/claude-fable-5.1:batch", null)).toBe(true);
  });

  it("serves a key that pays for nothing only models its source's catalog lists and prices " +
     "at zero, and at least one", () => {
    const reporting = bundledRecords().map(sourceRecord).filter((record) =>
      record.credit !== undefined);
    expect(reporting.map((record) => record.id)).toContain("openrouter");
    for (const record of reporting) {
      const listed = builtinProviders().find((entry) => entry.id === record.upstream!.provider)!
        .getModels();
      for (const pattern of record.credit!.free) {
        const one = { ...record, not_interactive: [], credit: { ...record.credit!,
                                                                free: [pattern] } };
        const served = listed.filter((model) => pickable(one, model.id, false));
        expect(served.length, pattern).toBeGreaterThan(0);
        expect(served.filter(({ cost }) => cost.input + cost.output + cost.cacheRead
          + cost.cacheWrite !== 0).map((model) => model.id), pattern).toEqual([]);
      }
      expect(listed.some((model) => pickable(record, model.id, false)), record.id).toBe(true);
      // And a call of each is priced at nothing, whatever a router among them routes it to.
      const models = listed as unknown as ModelRecord[];
      for (const model of models.filter((each) => pickable(record, each.id, false))) {
        expect(pricedBy(record, models, model)?.models.filter(({ cost }) => cost.input
          + cost.output + cost.cacheRead + cost.cacheWrite !== 0), model.id).toEqual([]);
      }
    }
    const openrouter = reporting.find((record) => record.id === "openrouter")!;
    expect(pickable(openrouter, "nvidia/nemotron-3-ultra-550b-a55b:free", false)).toBe(true);
    // The vendor's router to its free models alone, priced by them (`routers.ts` `pricedBy`).
    expect(pickable(openrouter, "openrouter/free", false)).toBe(true);
    // A priced model, and a router the catalog prices at zero that routes to priced ones.
    for (const id of ["~anthropic/claude-fable-latest", "openrouter/auto"]) {
      expect(pickable(openrouter, id, false), id).toBe(false);
      expect(pickable(openrouter, id, true), id).toBe(true);
    }
  });
});

/** The model ids pi-ai's catalog lists for `provider`. */
function catalog(provider: string): string[] {
  return builtinProviders().find((entry) => entry.id === provider)!.getModels()
    .map((model) => model.id);
}

describe("a ranking", () => {
  const ranking = rankingOf({ version: 2, tiers: [
    [{ provider: "anthropic", model: "claude-*-5" }, { provider: "*", model: "x" }],
    [{ provider: "*", model: "claude.opus.5" }]] }, FILE);

  it("places a model at its first entry, by provider exactly or any, and a pattern against " +
     "the id or its part after the last /", () => {
    expect(ranking.rank("anthropic", "claude-opus-5")).toEqual({ tier: 0, entry: 0 });
    expect(ranking.rank("openrouter", "vendor/x")).toEqual({ tier: 0, entry: 1 });
    expect(ranking.rank("openrouter", "anthropic/claude.opus.5")).toEqual({ tier: 1, entry: 2 });
    // Only * is special: a dot is a dot.
    expect(ranking.rank("anthropic", "claudeXopusX5")).toBeNull();
    // An unmatched model, and a provider the entry does not name, are unknown.
    expect(ranking.rank("openrouter", "anthropic/claude-opus-5")).toBeNull();
    expect(ranking.rank("openrouter", "xx")).toBeNull();
  });

  it("is refused whole when it is no ranking, its file named", () => {
    const entry = { provider: "*", model: "m" };
    for (const bad of [null, [], { version: 1, tiers: [[entry]] }, { version: 2 },
                       { version: 2, tiers: [] }, { version: 2, tiers: [[]] },
                       { version: 2, tiers: [entry] }, { version: 2, tiers: [[entry]], x: 1 },
                       { version: 2, tiers: [[entry]], about: 1 },
                       { version: 2, tiers: [[{ ...entry, extra: 1 }]] },
                       { version: 2, tiers: [[{ provider: "*" }]] },
                       { version: 2, tiers: [[{ ...entry, provider: "A B" }]] },
                       { version: 2, tiers: [[{ ...entry, model: "" }]] },
                       { version: 2, tiers: [[{ ...entry, model: "a\u0000b" }]] }]) {
      expect(() => rankingOf(bad, FILE), JSON.stringify(bad))
        .toThrow(expect.objectContaining({ code: "invalid",
                                           message: expect.stringMatching(/^\/workspace\//) }));
    }
    expect(rankingOf({ version: 2, about: "mine", tiers: [[entry]] }, FILE).rank("x", "m"))
      .toEqual({ tier: 0, entry: 0 });
    // A pattern's width is its file's: no width of its own.
    const wide = `${"m".repeat(100_000)}*`;
    expect(rankingOf({ version: 2, tiers: [[{ provider: "*", model: wide }]] }, FILE)
      .rank("x", `v/${"m".repeat(100_000)}-1`)).toEqual({ tier: 0, entry: 0 });
  });
});

describe("a model pattern", () => {
  /** The pattern read as a regular expression: `*` any run of characters, the rest itself. */
  const read = (pattern: string) => {
    const whole = new RegExp(`^${pattern.split("*").map((part) =>
      part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^]*")}$`);
    return (id: string) => whole.test(id) || whole.test(id.slice(id.lastIndexOf("/") + 1));
  };

  it("matches as its regular-expression reading for every pattern the platform ships", () => {
    const records = bundledRecords().map(sourceRecord);
    const shippedPatterns = [
      ...shipped.tiers.flat().map((entry) => entry.model),
      ...records.flatMap((record) => [...record.not_interactive ?? [],
                                      ...record.credit?.free ?? [],
                                      ...(record.routers ?? []).flatMap((router) =>
                                        [...router.models, ...router.to])]),
    ];
    // And the shapes a part found in order must get right: parts that overlap, a head and
    // tail that overlap, stars side by side, a part that recurs.
    const shapes = ["*aba*aba*", "ab*ba", "a**b", "**", "*", "a*a*a", "*-*-*", "x/*"];
    const patterns = [...new Set([...shippedPatterns, ...shapes])];
    expect(shippedPatterns.length).toBeGreaterThan(shipped.tiers.flat().length);
    const filled = patterns.flatMap((pattern) =>
      ["", "x", "v/x", "aba", "-"].map((fill) => pattern.replaceAll("*", fill)));
    const listed = builtinProviders().flatMap((entry) => entry.getModels())
      .map((model) => model.id);
    const shapeIds = ["ababa", "abaaba", "aba", "abba", "ab", "a", "aa", "aaa", "-", "--", ""];
    const ids = [...new Set([...listed, ...filled, ...shapeIds].flatMap((id) =>
      [id, `v/${id}`, `${id}/`]))];
    expect(listed.length).toBeGreaterThan(500);
    const differ = patterns.flatMap((pattern) => {
      const ours = matcher(pattern);
      const theirs = read(pattern);
      return ids.filter((id) => ours(id) !== theirs(id)).map((id) => `${pattern} ${id}`);
    });
    expect(differ).toEqual([]);
    // And each shipped pattern is met: the ids reach what it matches.
    for (const pattern of shippedPatterns) {
      expect(ids.some(matcher(pattern)), pattern).toBe(true);
    }
  });

  it("reads the id once, whatever its stars", () => {
    // A match that backtracks took 29 s here on this pattern of 18 characters against 50 `a`s
    // (`model-pattern-match.md`), so it fails this test's timeout and then ends.
    expect(matcher(`${"*a".repeat(8)}*b`)("a".repeat(50))).toBe(false);
    expect(matcher(`${"*a".repeat(8)}*`)(`${"a".repeat(50)}b`)).toBe(true);
    // A middle part that nearly matches at every place of a long id: a search that compares
    // the part afresh at each place makes 1e10 compares here (48 s on the host at 1e8 per
    // 0.5 s), a linear one a few milliseconds.
    const as = "a".repeat(1_000_000);
    const near = "a".repeat(10_000);
    const started = performance.now();
    expect(matcher(`*${near}b*`)(as)).toBe(false);
    expect(matcher(`*b${near}*`)(as)).toBe(false);
    expect(matcher(`*b${near}*`)(`${as}b${near}`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
