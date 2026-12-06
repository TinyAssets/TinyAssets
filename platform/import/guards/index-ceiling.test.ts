/**
 * The file index's ceiling, held before the window (`shapes-census.md`): the census writes
 * each owner's tree through the owner's own object (`object.ts`), so the object's refusal at
 * its ceiling (`file_index_full`) refuses the owner, loudly, in the census and in the bundle
 * builder alike, with the owner, the measure and the ceiling named.
 *
 * The ceiling is the object's constant (`owner/src/manifest.ts` `INDEX_BYTES`, 512 MiB of
 * index charge, a quarter of a million small files); here it is moved to the fixture's own
 * measure, so a tree is just under it, or one byte over, with no tree of that size: the module
 * is mocked, and the object reads the ceiling it holds each change to from it, as the census's
 * words do.
 */
import { rmSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { TIERS } from "../../ci/fixtures";
import { buildBundles } from "../bundle";
import { census } from "../census";
import { type Fixture, fixture, FOUNDER, keyOf, ALICE } from "./fixture";

const ceiling = vi.hoisted(() => ({ bytes: null as number | null }));
vi.mock(import("../../owner/src/manifest"), async (original) => {
  const real = await original();
  return { ...real, get INDEX_BYTES() { return ceiling.bytes ?? real.INDEX_BYTES; } };
});

const made: Fixture[] = [];
afterEach(() => {
  ceiling.bytes = null;
  for (const f of made.splice(0)) {
    rmSync(f.work, { recursive: true, force: true });
  }
});

/** A row of the per-owner table, by owner key and field. */
function field(table: string, key: string, name: string): string | undefined {
  return table.split("\n").map((line) => line.split("\t"))
    .find(([k, f]) => k === key && f === name)?.[2];
}

/** The fixture, and the owner whose tree takes the most of the index, with what it takes. */
function largest(): { f: Fixture; key: string; bytes: number; writes: string } {
  const f = fixture();
  made.push(f);
  const { table } = census(f.copy, TIERS);
  const measured = table.split("\n").map((line) => line.split("\t"))
    .filter(([, name]) => name === "index_bytes")
    .map(([key, , value]) => ({ key: key!, bytes: Number(value) }))
    .sort((a, b) => b.bytes - a.bytes);
  expect(measured.length).toBeGreaterThan(1);
  expect(measured[0]!.bytes).toBeGreaterThan(measured[1]!.bytes);
  return { f, ...measured[0]!, writes: field(table, measured[0]!.key, "index_writes")! };
}

describe("the file index's ceiling, held by the owner's own object", () => {
  it("measures each owner's tree as the object charges it, and admits one just under", () => {
    const { f, key, bytes, writes } = largest();
    // alice's tree, with its two-chunk file and her old stores' copies, is the largest.
    expect(key).toBe(keyOf(ALICE));
    const [written, of] = writes.split(" of ");
    expect(written).toBe(of);
    ceiling.bytes = bytes;
    const { report, table, ready } = census(f.copy, TIERS);
    expect(ready).toBe(true);
    expect(report["problems"]).toEqual({});
    expect(report["refusals"]).toEqual({});
    expect(field(table, key, "index_bytes")).toBe(String(bytes));
    expect((report["fit"] as { most_index_bytes: number }).most_index_bytes).toBe(bytes);
  });

  it("refuses one a byte over, naming the owner, the measure and the ceiling, census and " +
     "bundle alike", () => {
    const { f, key, bytes, writes } = largest();
    ceiling.bytes = bytes - 1;
    const { report, table, ready } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ over_file_index: 1 });
    expect(field(table, key, `problem over_file_index`)).toBe(`owner/${key}`);
    // The write that passed the ceiling ended the writes: the object holds less than the tree.
    const [written, of] = field(table, key, "index_writes")!.split(" of ");
    expect(Number(written)).toBeLessThan(Number(of));
    expect(of).toBe(writes.split(" of ")[1]);
    expect(Number(field(table, key, "index_bytes"))).toBeLessThanOrEqual(bytes - 1);
    const words = (report["refusals"] as Record<string, string>)["over_file_index"]!;
    expect(words).toContain(`${bytes - 1} bytes`);
    expect(words).toContain("index_bytes");
    expect(words).toContain("file_index_full");
    const dry = buildBundles(f.copy, { out: null, private: null, exclude: new Set([FOUNDER]),
                                       tiers: TIERS });
    expect(dry.refused).toEqual({ over_file_index: 1 });
  });
});
