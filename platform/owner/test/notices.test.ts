/**
 * The owner's notices (`notices.ts`): what the owner's work reports that no call fails with,
 * kept bounded, newest first, and read by the owner alone.
 */
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { WriteGate } from "../src/gate";
import { CUT_SHORT, Notices, NOTICES_KEPT } from "../src/notices";
import { NOTICE_DETAIL } from "../../contract/src/limits";
import { VENDOR_LIMIT } from "../../contract/src/run-events";
import type { OwnerDO } from "../src/owner-do";
import { MUSE, rig } from "./ledger-support";
import { failure } from "./support";

describe("the owner's notices", () => {
  it("keep only the newest NOTICES_KEPT, newest first, each detail cut saying so", async () => {
    const r = await rig();
    const kept = await runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const gate = new WriteGate(state.storage);
      const notices = new Notices(gate.storage);
      for (let i = 0; i < NOTICES_KEPT + 5; i++) {
        await gate.write(() => notices.add("probe", `${i} ${"x".repeat(NOTICE_DETAIL)}`, i));
      }
      return notices.list();
    });
    expect(kept).toHaveLength(NOTICES_KEPT);
    expect(kept[0]!.detail.startsWith(`${NOTICES_KEPT + 4} `)).toBe(true);
    expect(kept.at(-1)!.detail.startsWith("5 ")).toBe(true);
    expect([...kept[0]!.detail].length).toBe(NOTICE_DETAIL);
    expect(kept.every(({ detail }) => detail.endsWith(CUT_SHORT))).toBe(true);
  });

  it("keep a detail of NOTICE_DETAIL characters whole, and find a state's cut notice by its " +
     "subject to let it go", async () => {
    const r = await rig();
    const subject = `${"s".repeat(NOTICE_DETAIL - 4)}:`;
    const seen = await runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const gate = new WriteGate(state.storage);
      const notices = new Notices(gate.storage);
      await gate.write(() => notices.add("probe", "w".repeat(NOTICE_DETAIL), 1));
      await gate.write(() => notices.state("model_chosen", subject, `${subject} its own`, 2));
      const both = notices.list().map(({ detail }) => detail);
      await gate.write(() => notices.state("model_chosen", subject, null, 3));
      return { both, after: notices.list().map(({ type }) => type) };
    });
    expect(seen.both.map((detail) => [...detail].length)).toEqual([NOTICE_DETAIL, NOTICE_DETAIL]);
    expect(seen.both[0]!.endsWith(CUT_SHORT)).toBe(true);
    expect(seen.both[1]).toBe("w".repeat(NOTICE_DETAIL));
    expect(seen.after).toEqual(["probe"]);
  });

  it("keep a type whole, the platform's own name: one wider than its column fails loudly, " +
     "never cut into another's", async () => {
    const r = await rig();
    const type = "t".repeat(64);
    const seen = await runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const gate = new WriteGate(state.storage);
      const notices = new Notices(gate.storage);
      await gate.write(() => notices.add(type, "kept", 1));
      const wider = await failure(() => gate.write(() => notices.once(`${type}t`, "never", 2)));
      return { types: notices.types(), wider: wider.message };
    });
    expect(seen.types).toEqual([type]);
    expect(seen.wider).toMatch(/CHECK constraint failed/);
  });

  it("keep one notice of a refusal, which its repeat moves to the newest, dated then, with " +
     "the newest refusal's words", async () => {
    const r = await rig();
    const kept = await runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const gate = new WriteGate(state.storage);
      const notices = new Notices(gate.storage);
      await gate.write(() => notices.refused("run_refused", "main: refused (owner_limit)",
                                             "owner_limit: daily_cost is spent", 1));
      await gate.write(() => notices.add("probe", "in between", 2));
      await gate.write(() => notices.refused("run_refused", "main: refused (owner_limit)",
                                             "owner_limit: monthly_cost is spent", 20));
      return notices.list();
    });
    expect(kept.map(({ at, type, said }) => ({ at, type, said }))).toEqual([
      { at: 20, type: "run_refused", said: "owner_limit: monthly_cost is spent" },
      { at: 2, type: "probe", said: null }]);
  });

  it("keep one notice of a type and detail, told again at the newest place when its cause " +
     "comes back weeks after others were told", async () => {
    const r = await rig();
    const week = 7 * 86_400;
    const kept = await runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const gate = new WriteGate(state.storage);
      const notices = new Notices(gate.storage);
      await gate.write(() => notices.once("run_refused", "main: refused (agent_disabled)", 1));
      await gate.write(() => notices.once("run_refused", "main: refused (agent_disabled)", 2));
      await gate.write(() => notices.add("probe", "in between", week));
      await gate.write(() => notices.once("run_refused", "main: refused (agent_disabled)",
                                          3 * week));
      return notices.list();
    });
    expect(kept.map(({ at, type, said }) => ({ at, type, said }))).toEqual([
      { at: 3 * week, type: "run_refused", said: null },
      { at: week, type: "probe", said: null }]);
  });

  it("keep one notice of a state a subject is in, written only when the state changes, and " +
     "told again once it was gone and comes back", async () => {
    const r = await rig();
    const seen = await runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const gate = new WriteGate(state.storage);
      const notices = new Notices(gate.storage);
      const read = () => notices.list().map(({ seq, at, detail }) => ({ seq, at, detail }));
      const tell = (at: number, detail: string | null) =>
        gate.write(() => notices.state("model_chosen", "main:", detail, at));
      const given = (model: string) => `main: its runs are given ${model}`;
      await gate.write(() => notices.state("model_chosen", "mainly:", "mainly: its own", 1));
      for (let run = 2; run <= 6; run++) {
        await tell(run, given("a"));  // five runs of the same state
      }
      const unchanged = read();
      await tell(7, given("b"));
      const moved = read();
      await tell(8, null);
      const gone = read();
      await tell(9, given("a"));
      return { unchanged, moved, gone, back: read() };
    });
    expect(seen.unchanged).toEqual([{ seq: 2, at: 2, detail: "main: its runs are given a" },
                                    { seq: 1, at: 1, detail: "mainly: its own" }]);
    expect(seen.moved.map(({ at, detail }) => [at, detail]))
      .toEqual([[7, "main: its runs are given b"], [1, "mainly: its own"]]);
    expect(seen.gone.map(({ detail }) => detail)).toEqual(["mainly: its own"]);
    expect(seen.back.map(({ at, detail }) => [at, detail]))
      .toEqual([[9, "main: its runs are given a"], [1, "mainly: its own"]]);
  });

  it("are read by the owner alone", async () => {
    const r = await rig();
    expect((await r.stub.noticeList(r.bind(null))).notices).toEqual([]);
    expect((await failure(() => r.stub.noticeList(r.bind(MUSE)))).message)
      .toBe("only the owner may read its notices");
  });
});

describe("a vendor's limit's notices", () => {
  it("are kept and let go only by limitNotice, one a subject: every other way refuses the type",
     async () => {
    const r = await rig();
    const seen = await runInDurableObject(r.stub, async (_instance: OwnerDO, state) => {
      const gate = new WriteGate(state.storage);
      const notices = new Notices(gate.storage);
      const subject = "main, pi on its API key:";
      const read = () => notices.list().map(({ type, detail, said }) => [type, detail, said]);
      // Every other way to a notice refuses the type, whatever it would do.
      const refusals = [
        () => notices.add(VENDOR_LIMIT, `${subject} x`, 1),
        () => notices.once(VENDOR_LIMIT, `${subject} x`, 1),
        () => notices.refused(VENDOR_LIMIT, `${subject} x`, "said", 1),
        () => notices.state(VENDOR_LIMIT, subject, null, 1),
        () => notices.state(VENDOR_LIMIT, subject, `${subject} x`, 1),
        () => notices.outdated(VENDOR_LIMIT, subject, `${subject} x`),
      ].map((call) => {
        try {
          call();
          return "kept";
        } catch (error) {
          return (error as Error).message;
        }
      });
      const told = (detail: string | null, said: string | null, at: number) =>
        gate.write(() => notices.limitNotice(subject, detail, said, at));
      await gate.write(() => notices.add("probe", `${subject} another type`, 1));
      await told(`${subject} holds`, "2026-12-14T00:00:00.000Z", 2);
      const holding = read();
      await told(`${subject} upstream`, null, 3);
      const replaced = read();
      await told(null, null, 4);
      const gone = read();
      await told(null, null, 5);  // nothing to let go: nothing written
      const wrong = (() => {
        try {
          notices.limitNotice(subject, "another subject's words", null, 6);
          return "kept";
        } catch (error) {
          return (error as Error).message;
        }
      })();
      return { refusals, holding, replaced, gone, after: read(), wrong };
    });
    expect(seen.refusals).toEqual(Array(6).fill(
      `a ${VENDOR_LIMIT} notice is kept and let go only by limitNotice`));
    expect(seen.holding).toEqual([
      [VENDOR_LIMIT, "main, pi on its API key: holds", "2026-12-14T00:00:00.000Z"],
      ["probe", "main, pi on its API key: another type", null]]);
    expect(seen.replaced).toEqual([
      [VENDOR_LIMIT, "main, pi on its API key: upstream", null],
      ["probe", "main, pi on its API key: another type", null]]);
    expect(seen.gone).toEqual([
      ["probe", "main, pi on its API key: another type", null]]);
    expect(seen.after).toEqual(seen.gone);
    expect(seen.wrong).toBe(`a ${VENDOR_LIMIT} notice's detail does not start with its subject`);
  });
});
