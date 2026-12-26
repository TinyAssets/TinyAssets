/**
 * The device report's byte bound (`device.ts` `DEVICE_REPORT_MAX`) is derived from the bounds
 * a report is held to, never a copy: each run's width from `RUN_ID`'s grammar, each sign-in's
 * and installed engine's from `SOURCE_ID`'s, and their counts from `RUNS_CEILING` and
 * `ENGINE_SIGNINS`. So a report a
 * device may send always fits the doors' cap, whatever those bounds become.
 */
import { describe, expect, it } from "vitest";

import { RUNS_CEILING } from "../src/control.ts";
import {
  CONFINED_STATES, DEVICE_REPORT_MAX, helperFingerprint, INSTALL_STATES, REPORT_ENGINE_BYTES,
  REPORT_RUN_BYTES, REPORT_SIGNIN_BYTES, shownUserCode, USER_CODE_LENGTH, userCodeOf,
} from "../src/device.ts";
import { RUN_ID } from "../src/ids.ts";
import { ENGINE_SIGNINS, RUN_ID_CHARS } from "../src/limits.ts";
import { SOURCE_ID, SOURCE_ID_CHARS } from "../src/text.ts";

/** The widest a grammar of a fixed prefix and one bounded class takes: prefix and its most. */
function widestOf(grammar: RegExp, shape: RegExp): number {
  const parts = shape.exec(grammar.source);
  if (parts === null) {
    throw new Error(`${grammar.source} is no longer the shape this guard reads`);
  }
  return parts[1]!.length + Number(parts[2]);
}

describe("the device report's byte bound", () => {
  it("counts a run id at RUN_ID's own width, and an engine id at SOURCE_ID's", () => {
    expect(widestOf(RUN_ID, /^\^(run_)\[0-9a-f\]\{(\d+)\}\$$/)).toBe(RUN_ID_CHARS);
    expect(RUN_ID.test(`run_${"a".repeat(RUN_ID_CHARS - 4)}`)).toBe(true);
    expect(SOURCE_ID.test("e".repeat(SOURCE_ID_CHARS))).toBe(true);
    expect(SOURCE_ID.test("e".repeat(SOURCE_ID_CHARS + 1))).toBe(false);
    expect(REPORT_RUN_BYTES).toBe(JSON.stringify({ run_id: "r".repeat(RUN_ID_CHARS),
                                                   epoch: Number.MAX_SAFE_INTEGER }).length + 1);
    expect(REPORT_SIGNIN_BYTES).toBe(JSON.stringify({ engine: "e".repeat(SOURCE_ID_CHARS),
                                                      signed_in: false }).length + 1);
    expect(REPORT_ENGINE_BYTES).toBe(JSON.stringify("e".repeat(SOURCE_ID_CHARS)).length + 1);
  });

  it("holds a report at every bound's ceiling, at every field's widest", () => {
    const report = {
      epoch: Number.MAX_SAFE_INTEGER, capacity: RUNS_CEILING,
      signins: Array.from({ length: ENGINE_SIGNINS }, () =>
        ({ engine: "e".repeat(SOURCE_ID_CHARS), signed_in: false })),
      runs: Array.from({ length: RUNS_CEILING }, () =>
        ({ run_id: `run_${"f".repeat(RUN_ID_CHARS - 4)}`, epoch: Number.MAX_SAFE_INTEGER })),
      installed: Array.from({ length: ENGINE_SIGNINS }, () => "e".repeat(SOURCE_ID_CHARS)),
      hooks: false,
      parent_tier: Array.from({ length: ENGINE_SIGNINS }, () => "e".repeat(SOURCE_ID_CHARS)),
      // The widest install state.
      install: [...INSTALL_STATES].sort((a, b) => b.length - a.length)[0],
      // The widest confinement.
      confined: [...CONFINED_STATES].sort((a, b) => b.length - a.length)[0],
    };
    // Every field at its widest, capacity among them: the bound is tight at its ceiling, but
    // for the comma each array's last entry does not take.
    expect(new TextEncoder().encode(JSON.stringify(
      { ...report, capacity: Number.MAX_SAFE_INTEGER })).byteLength).toBe(DEVICE_REPORT_MAX - 4);
    expect(new TextEncoder().encode(JSON.stringify(report)).byteLength)
      .toBeLessThanOrEqual(DEVICE_REPORT_MAX);
    expect(DEVICE_REPORT_MAX).toBeGreaterThanOrEqual(RUNS_CEILING * REPORT_RUN_BYTES
      + ENGINE_SIGNINS * (REPORT_SIGNIN_BYTES + 2 * REPORT_ENGINE_BYTES));
  });
});

describe("a user code", () => {
  it("is read as typed, its grouping dropped however wide, and shown in two halves", () => {
    const typed = `wdjb${" -".repeat(USER_CODE_LENGTH * 4)}mjht`;
    expect(userCodeOf(typed)).toBe("WDJBMJHT");
    expect(userCodeOf("WDJB-MJH")).toBeNull();
    expect(shownUserCode("WDJBMJHT")).toBe("WDJB-MJHT");
  });

  it("fingerprints a helper key in four groups of four, 80 bits of its digest", () => {
    expect(helperFingerprint("A".repeat(43))).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/);
    expect(helperFingerprint("x")).toBeNull();
  });
});
