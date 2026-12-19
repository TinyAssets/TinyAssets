/**
 * The control record's module (`src/control.ts`), the one every Worker reads the record by:
 * its key, the live name the founder's record is stored under, the grammar of its sign-in
 * switches, how a malformed record is read a part at a time over the reader's last good copy,
 * its gates never the copy's, and how an outage serves that copy. Its parse and gates are held
 * in the doors' tests, against the doors.
 */
import { describe, expect, it, onTestFinished, vi } from "vitest";

import {
  CONTROL_KEY, CONTROL_TEXT_MAX, type ControlKeeper, type ControlRead, type ControlStore,
  FRESH_ONLY, type FreshAct, freshRecord, gateClosed, inboundGate, type Kept, MAINTENANCE,
  OUTSIDE_OFF, parseControl, readControl, requireFresh, RUNS_CEILING, servedOf,
  TIER_STORAGE_MAX,
} from "../src/control";

const GATES = Object.freeze({ outside: "on", ordinary: "all", canary: [], inbound: true });
const TIERS = Object.freeze({ free: { sandboxes: 5, storage_bytes: 1 },
                              paid: { sandboxes: 10, storage_bytes: 2 } });

describe("the control record", () => {
  it("is read under its live key, which renaming would orphan", () => {
    expect(CONTROL_KEY).toBe("c:control");
  });

  it("switches sign-ins by source id, the records' own grammar", () => {
    expect(parseControl({ ...GATES, signins: { google_ai_studio: true, "claude-code": false } })
      ?.signins).toEqual({ google_ai_studio: true, "claude-code": false });
    for (const id of ["", "Claude", "-x", "a b", "x".repeat(65)]) {
      expect(parseControl({ ...GATES, signins: { [id]: true } }), id).toBeNull();
    }
  });

  it("bounds each tier by the owner database's own ceilings", () => {
    const tier = (sandboxes: number, bytes: number) => ({ ...GATES, tiers: {
      free: { sandboxes, storage_bytes: bytes }, paid: { sandboxes: 1, storage_bytes: 1 } } });
    expect(parseControl(tier(RUNS_CEILING, TIER_STORAGE_MAX))?.tiers?.free)
      .toEqual({ sandboxes: RUNS_CEILING, storage_bytes: TIER_STORAGE_MAX });
    expect(parseControl(tier(RUNS_CEILING + 1, 1))).toBeNull();
    expect(parseControl(tier(1, TIER_STORAGE_MAX + 1))).toBeNull();
    // A record that still counts runs is malformed whole, never read as sandboxes.
    expect(parseControl({ ...GATES, tiers: { free: { runs: 5, storage_bytes: 1 },
                                             paid: { runs: 10, storage_bytes: 1 } } }))
      .toBeNull();
  });

  it("serves a malformed record a part at a time: a gate it holds unreadable closed, never the " +
     "copy's, any other part the copy's", () => {
    const copy = parseControl({ ...GATES, tiers: TIERS, signins: { codex: true } })!;
    // A schema move (place-shapes): tiers that count runs leave the gates and switches read.
    const moved = { ...GATES, tiers: { free: { runs: 5, storage_bytes: 1 },
                                       paid: { runs: 10, storage_bytes: 1 } } };
    expect(servedOf(JSON.stringify(moved), copy)).toEqual({
      control: { ...GATES, tiers: TIERS, sandbox: null, signins: null }, unread: ["tiers"] });
    expect(servedOf(JSON.stringify(moved), null)?.control.tiers).toBeNull();
    // Each gate that doesn't read is closed, whatever the copy opens; a close it holds applies.
    const none = { tiers: null, sandbox: null, signins: null };
    const served = (gates: object) => servedOf(JSON.stringify({ ...GATES, ...gates }), copy);
    expect(served({ outside: "of", ordinary: "most", inbound: "true" })).toEqual({
      control: { outside: "off", ordinary: "none", canary: [], inbound: false, ...none },
      unread: ["outside", "maintenance", "inbound"] });
    expect(served({ outside: undefined, canary: [" alice"] })).toEqual({
      control: { outside: "off", ordinary: "none", canary: [], inbound: true, ...none },
      unread: ["outside", "maintenance"] });
    expect(served({ ordinary: "canary", canary: "alice" })).toEqual({
      control: { outside: "on", ordinary: "none", canary: [], inbound: true, ...none },
      unread: ["maintenance"] });
    const kill = { ...moved, outside: "off" };
    expect(servedOf(JSON.stringify(kill), copy)?.control.outside).toBe("off");
    // A switch is an opening too: a `signins` that doesn't read switches every source off,
    // never the copy's on; `false` is that record, read whole.
    expect(servedOf(JSON.stringify({ ...GATES, signins: { codex: "off" } }), copy)).toEqual({
      control: { ...GATES, tiers: null, sandbox: null, signins: false }, unread: ["signins"] });
    expect(parseControl({ ...GATES, signins: false })?.signins).toBe(false);
    // A key no reader knows is named, and the rest read; the record is not read whole.
    expect(servedOf(JSON.stringify({ ...GATES, scratch_retention_days: 30 }), copy)).toEqual({
      control: { ...GATES, tiers: null, sandbox: null, signins: null },
      unread: ['key "scratch_retention_days"'] });
    // A text that is no record holds no part to read.
    for (const none of ["{outside", "[]", '"on"', JSON.stringify(GATES).padEnd(
      CONTROL_TEXT_MAX + 1)]) {
      expect(servedOf(none, copy), none.slice(0, 20)).toBeNull();
    }
  });

  it("opens the inbound door only on a record read well formed with it on", () => {
    const control = parseControl(GATES)!;
    const text = JSON.stringify(GATES);
    expect(inboundGate({ kind: "read", control, text })).toBe(control);
    expect(inboundGate({ kind: "read", control: { ...control, inbound: false }, text }))
      .toBe("off");
    expect(inboundGate({ kind: "missing" })).toBe("off");
    expect(inboundGate({ kind: "malformed" })).toBe("unavailable");
    expect(inboundGate({ kind: "unreadable" })).toBe("unavailable");
  });
});

/** A keeper in memory, counting its writes. */
function memory(copy: Kept | null = null): ControlKeeper & { copy: Kept | null; writes: number } {
  return {
    copy, writes: 0,
    kept() {
      return this.copy;
    },
    keep(text, at) {
      if (this.copy?.text === (text ?? undefined)) {
        return false;
      }
      this.copy = text === null ? null : { text, read_at: at };
      this.writes += 1;
      return true;
    },
  };
}

/** A namespace holding `text` (null: no record), or one whose reads throw (an outage). */
function store(text: string | null | "down"): ControlStore {
  return { get: (async (key: string, options: unknown) => {
    expect([key, options]).toEqual([CONTROL_KEY, { type: "text" }]);
    if (text === "down") {
      throw new Error("KV down");
    }
    return text;
  }) as unknown as ControlStore["get"] };
}

const OPEN = JSON.stringify({ ...GATES, tiers: TIERS });
const COPY: Kept = Object.freeze({ text: OPEN, read_at: 1_700_000_000_000 });

describe("a read of the control record", () => {
  it("keeps each well-formed read's text, written only when it changes", async () => {
    const keeper = memory();
    for (let read = 0; read < 3; read++) {
      expect(await readControl(store(OPEN), keeper))
        .toEqual({ kind: "read", control: parseControl(JSON.parse(OPEN)), text: OPEN });
    }
    expect([keeper.copy?.text, keeper.writes]).toEqual([OPEN, 1]);
    const off = JSON.stringify({ ...GATES, outside: "off" });
    await readControl(store(off), keeper);
    expect([keeper.copy?.text, keeper.writes]).toEqual([off, 2]);
  });

  it("serves the copy kept when the namespace throws, of any age, and none when none is kept",
     async () => {
    expect(await readControl(store("down"), memory(COPY))).toEqual({
      kind: "kept", control: parseControl(JSON.parse(OPEN)), read_at: COPY.read_at,
      malformed: null });
    expect(await readControl(store("down"), memory())).toEqual({ kind: "unreadable" });
  });

  it("serves a malformed record over the copy, keeps what it served, and an outage after it " +
     "keeps the close it held", async () => {
    // A clock that moves at each reading, as it may between two in the same read: what is
    // kept is stamped with the time it served (#5952: CI read 1 ms apart).
    let now = 1_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now++);
    onTestFinished(() => clock.mockRestore());
    const keeper = memory(COPY);
    // A kill flip beside a typo in the tiers: the kill applies, the tiers are the copy's.
    const typo = JSON.stringify({ ...GATES, outside: "off", tiers: { free: 5 } });
    const served = { ...parseControl(JSON.parse(OPEN))!, outside: "off" };
    const read = await readControl(store(typo), keeper);
    expect(read).toEqual({ kind: "kept", control: served, read_at: expect.any(Number),
                           malformed: ["tiers"] });
    expect(parseControl(JSON.parse(keeper.copy!.text))).toEqual(served);
    expect(await readControl(store(typo), keeper)).toEqual(read);
    expect(keeper.writes).toBe(1);
    expect(await readControl(store("down"), keeper))
      .toMatchObject({ kind: "kept", control: { outside: "off" }, malformed: null });
    // Mended, it reads whole again.
    expect((await readControl(store(OPEN), keeper)).kind).toBe("read");
    expect(keeper.copy?.text).toBe(OPEN);
    // With no copy, its readable parts alone: a gate it holds open opens, the tiers none.
    expect(await readControl(store(typo.replace('"off"', '"on"')), memory())).toMatchObject({
      kind: "kept", control: { outside: "on", tiers: null }, malformed: ["tiers"] });
    // What it keeps reads back whole as what it served, each of the copy's parts included.
    const full = { ...GATES, tiers: TIERS, sandbox_runtime_ceiling_s: 3600,
                   sandbox_concurrency_ceiling: 20, sandbox_renewal_window_s: 600,
                   signins: { codex: true } };
    const whole = memory({ text: JSON.stringify(full), read_at: 1 });
    const got = await readControl(store(JSON.stringify({ ...full, tiers: 1 })), whole);
    expect(got).toMatchObject({ kind: "kept", control: parseControl(full), read_at: 1 });
    expect(parseControl(JSON.parse(whole.copy!.text))).toEqual(parseControl(full));
  });

  it("serves the copy whole for a text that is no record, the copy left, and none with none",
     async () => {
    const long = JSON.stringify(GATES).padEnd(CONTROL_TEXT_MAX + 1);
    for (const bad of ["{outside", "not json", "[]", long]) {
      const keeper = memory(COPY);
      expect(await readControl(store(bad), keeper), bad.slice(0, 20)).toEqual({
        kind: "kept", control: parseControl(JSON.parse(OPEN)), read_at: COPY.read_at,
        malformed: "record" });
      expect([keeper.copy, keeper.writes]).toEqual([COPY, 0]);
      expect(await readControl(store(bad), memory())).toEqual({ kind: "malformed" });
    }
    expect(await readControl(store(JSON.stringify(GATES).padEnd(CONTROL_TEXT_MAX)), memory()))
      .toMatchObject({ kind: "read" });
  });

  it("reads no record as missing, the copy dropped", async () => {
    const keeper = memory(COPY);
    expect(await readControl(store(null), keeper)).toEqual({ kind: "missing" });
    expect(await readControl(store("down"), keeper)).toEqual({ kind: "unreadable" });
  });

  it("keeps a good read good when its keeper fails, and an outage then unreadable", async () => {
    const failing: ControlKeeper = {
      kept: () => Promise.reject(new Error("cache down")),
      keep: () => Promise.reject(new Error("cache down")),
    };
    expect((await readControl(store(OPEN), failing)).kind).toBe("read");
    expect(await readControl(store("down"), failing)).toEqual({ kind: "unreadable" });
  });

  it("serves a copy a newer parser no longer reads whole a part at a time", async () => {
    // Kept before a schema move: its gates still read, its tiers no longer do.
    const before = JSON.stringify({ ...GATES, tiers: { free: { runs: 5, storage_bytes: 1 },
                                                       paid: { runs: 9, storage_bytes: 1 } } });
    expect(await readControl(store("down"), memory({ text: before, read_at: 1 }))).toEqual({
      kind: "kept", control: { ...GATES, tiers: null, sandbox: null, signins: null },
      read_at: 1, malformed: null });
    // One holding no gate at all serves them closed.
    expect(await readControl(store("down"), memory({ text: "{}", read_at: 1 })))
      .toMatchObject({ kind: "kept", control: { outside: "off", ordinary: "none",
                                                inbound: false } });
  });
});

describe("a kept copy", () => {
  const kept = { kind: "kept", control: parseControl(JSON.parse(OPEN))!, read_at: 1,
                 malformed: null } as const;
  const read: ControlRead = { kind: "read", control: kept.control, text: OPEN };

  it("opens every gate the copy opens", () => {
    expect([gateClosed(kept, "a", "outside"), gateClosed(kept, "a", "owner"), inboundGate(kept)])
      .toEqual([null, null, kept.control]);
    const off = { ...kept, control: { ...kept.control, outside: "off", ordinary: "none",
                                      inbound: false } } as const;
    // A copy's hooks gate that is off is a 503 to retry, never the 404 of a URL that is gone.
    expect([gateClosed(off, "a", "outside"), gateClosed(off, "a", "owner"), inboundGate(off)])
      .toEqual([OUTSIDE_OFF, MAINTENANCE, "unavailable"]);
    expect(inboundGate({ ...off, malformed: "record" })).toBe("unavailable");
  });

  it("closes the hooks gate a malformed record holds readable off, and retries one unread",
     async () => {
    const closed = JSON.stringify({ ...GATES, inbound: false, tiers: { free: 5 } });
    expect(inboundGate(await readControl(store(closed), memory(COPY)))).toBe("off");
    const unread = JSON.stringify({ ...GATES, inbound: "false", tiers: TIERS });
    expect(inboundGate(await readControl(store(unread), memory(COPY)))).toBe("unavailable");
  });

  it("refuses each act that needs a fresh read, for a while, and none on any other read", () => {
    const acts = Object.keys(FRESH_ONLY) as FreshAct[];
    expect(acts).toEqual(["authorization", "admit", "key", "signin"]);
    for (const act of acts) {
      expect(() => requireFresh(kept, act)).toThrow(expect.objectContaining({
        code: "unavailable", message: expect.stringMatching(/can't be read just now$/) }));
      for (const other of [read, { kind: "missing" }, { kind: "malformed" },
                           { kind: "unreadable" }] as const) {
        expect(() => requireFresh(other, act)).not.toThrow();
      }
    }
  });

  it("hands the object no record to keep unless read whole, and none to drop unless missing",
     () => {
    expect([freshRecord(kept), freshRecord({ ...kept, malformed: ["tiers"] }),
            freshRecord({ kind: "unreadable" }), freshRecord({ kind: "malformed" })])
      .toEqual([undefined, undefined, undefined, undefined]);
    expect([freshRecord(read), freshRecord({ kind: "missing" })]).toEqual([OPEN, null]);
  });
});
