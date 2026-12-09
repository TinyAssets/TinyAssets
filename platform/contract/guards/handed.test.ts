/**
 * The shapes one Worker hands another (`handed.json`): each names two platform Workers, its
 * sender and its parser, and lists its fields once, in known parts; each is read by name in
 * its parser's Worker or the contract (`taken`, a binding's `fields`, a connection's
 * `requested`), so no shape is listed that nothing reads; and each still handed is handed by
 * name in its sender's Worker or the contract (`hand`), so every sender is held to what the
 * listing says it hands. Which way each is held across a deploy is `deploy/handed.ts`'s.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { PLATFORM } from "../../ci/paths";
import { workerFolders } from "../../ci/wrangler";
import { hand, handedShapes, type ShapeName } from "../src/handed";
import table from "../handed.json" with { type: "json" };

const SHAPES = Object.entries(handedShapes()) as [ShapeName, ReturnType<
  typeof handedShapes>[ShapeName]][];
const PARTS = ["from", "to", "handed", "required", "always", "optional", "dropped"];

/** Every TypeScript source under `folder`, read. */
function sources(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts") && !path.endsWith(".d.ts"))
    .map((path) => readFileSync(join(folder, path), "utf8"));
}

/** Whether `pattern` is in a source of `folder`'s Worker or of the contract. */
function named(folder: string, pattern: RegExp): boolean {
  return [folder, "contract"].flatMap((each) => sources(join(PLATFORM, each, "src")))
    .some((text) => pattern.test(text));
}

describe("the shapes one Worker hands another (handed.json)", () => {
  it.each(SHAPES)("%s names its two Workers and lists each field once", (_name, shape) => {
    const listed = [...shape.required, ...shape.always ?? [], ...shape.optional,
                    ...shape.dropped ?? []];
    expect(Object.keys(shape).filter((key) => !PARTS.includes(key))).toEqual([]);
    expect(workerFolders()).toEqual(expect.arrayContaining([shape.from, shape.to]));
    expect(shape.from).not.toBe(shape.to);
    expect([undefined, false]).toContain(shape.handed);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it.each(SHAPES)("%s is read by name where its parser runs", (name, shape) => {
    expect(named(shape.to, new RegExp(`\\b(?:taken|fields|requested)\\([^()]*"${name}"\\)`)))
      .toBe(true);
  });

  it.each(SHAPES.filter(([, shape]) => shape.handed !== false))(
    "%s is handed by name where its sender runs", (name, shape) => {
      expect(named(shape.from, new RegExp(`\\bhand\\([^,]*"${name}"`))).toBe(true);
    });
});

describe("a sender, held to what its shape lists as handed (hand)", () => {
  /** A value of the shape `name` with every field it lists as handed. */
  const whole = (name: ShapeName) => {
    const { required, always = [], optional } = handedShapes()[name];
    return Object.fromEntries([...required, ...always, ...optional].map((field) => [field, 1]));
  };

  it.each(SHAPES)("hands %s with its handed fields, and not with one unlisted or one it " +
                  "always hands left out", (name, shape) => {
    expect(hand(name, whole(name))).toEqual(whole(name));
    expect(() => hand(name, { ...whole(name), unlisted: 1 })).toThrow(
      `a sender handed ${name} as ${JSON.stringify([...Object.keys(whole(name)), "unlisted"])}`);
    for (const field of [...shape.required, ...shape.always ?? []]) {
      const { [field]: _left, ...short } = whole(name);
      expect(() => hand(name, short), field).toThrow(`a sender handed ${name} as `);
    }
    expect(() => hand(name, null)).toThrow(`a sender handed ${name} as []`);
  });

  afterEach(() => {
    vi.doUnmock("../handed.json");
    vi.resetModules();
  });

  /** The contract's modules read again, with `shapes` over the listing's. */
  const listing = async (shapes: Record<string, object>) => {
    vi.resetModules();
    vi.doMock("../handed.json", () => ({ default: { shapes: { ...table.shapes, ...shapes } } }));
    return { handed: await import("../src/handed"), gateway: await import("../src/gateway") };
  };

  it("refuses a sender that hands a field its shape drops, or a shape no longer handed",
     async () => {
       // The gateway's refused settle as it hands `limit`, once `limit` is dropped again:
       // taken by the owner, and not handed.
       const failed = { state: "failed", reset: 1_765_195_260, limit: "upstream" } as const;
       const dropped = await listing({ spend_ended: { ...table.shapes.spend_ended,
                                                      optional: ["reset"], dropped: ["limit"] } });
       expect(() => dropped.gateway.outcomeLine(failed))
         .toThrow('a sender handed spend_ended as ["state","reset","limit"]');
       expect(dropped.gateway.outcomeLine({ state: "failed", reset: 1_765_195_260 }))
         .toBe('{"state":"failed","reset":1765195260}\n');
       const gone = await listing({ resealed: { ...table.shapes.resealed, handed: false } });
       expect(() => gone.handed.hand("resealed", { blob: "b", kid: "k", version: 2 }))
         .toThrow('a sender handed resealed as ["blob","kid","version"]');
       const now = await listing({});
       expect(now.gateway.outcomeLine(failed))
         .toBe('{"state":"failed","reset":1765195260,"limit":"upstream"}\n');
     });
});
