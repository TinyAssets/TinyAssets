/**
 * The owner's notices (`notices.ts`): what the owner's work reports that no call fails with,
 * kept bounded, newest first, and read by the owner alone.
 */
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { WriteGate } from "../src/gate";
import { Notices, NOTICES_KEPT } from "../src/notices";
import { NOTICE_DETAIL } from "../../contract/src/limits";
import type { OwnerDO } from "../src/owner-do";
import { MUSE, rig } from "./ledger-support";
import { failure } from "./support";

describe("the owner's notices", () => {
  it("keep only the newest NOTICES_KEPT, newest first, each detail cut", async () => {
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
