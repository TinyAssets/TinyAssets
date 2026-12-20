/**
 * A model record's checker (`model-record.ts` `checkedRecord`): its id and name held to
 * `NAME_UNITS`, and no width or count of its own where the record's shape already bounds a
 * field (`limits-literals-rest.md`).
 */
import { describe, expect, it } from "vitest";

import { checkedRecord, NAME_UNITS } from "../src/model-record.ts";

const RECORD = Object.freeze({
  id: "m", name: "M", reasoning: true, input: ["text"], contextWindow: 1000, maxTokens: 100,
  cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
});
const record = (fields: Record<string, unknown>): unknown => ({ ...RECORD, ...fields });

describe("a model record", () => {
  it("holds its id and name to NAME_UNITS", () => {
    expect(checkedRecord(record({ id: "i".repeat(NAME_UNITS), name: "n".repeat(NAME_UNITS) })))
      .toMatchObject({ id: "i".repeat(NAME_UNITS) });
    expect(() => checkedRecord(record({ id: "i".repeat(NAME_UNITS + 1) })))
      .toThrow("invalid_source");
    expect(() => checkedRecord(record({ name: "n".repeat(NAME_UNITS + 1) })))
      .toThrow("invalid_source");
  });

  it("takes a thinking level's value of any width, its record bounding it", () => {
    const value = "x".repeat(65);
    expect(checkedRecord(record({ thinkingLevelMap: { high: value } })))
      .toMatchObject({ thinkingLevelMap: { high: value } });
    expect(() => checkedRecord(record({ thinkingLevelMap: { high: "two words" } })))
      .toThrow("invalid_source");
  });

  it("takes text and image as inputs, each once, and nothing else", () => {
    expect(checkedRecord(record({ input: ["text", "image"] })))
      .toMatchObject({ input: ["text", "image"] });
    for (const input of [[], ["text", "text"], ["text", "image", "text"], ["audio"]]) {
      expect(() => checkedRecord(record({ input }))).toThrow("invalid_source");
    }
  });
});
