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

  it("are read by the owner alone", async () => {
    const r = await rig();
    expect((await r.stub.noticeList(r.bind(null))).notices).toEqual([]);
    expect((await failure(() => r.stub.noticeList(r.bind(MUSE)))).message)
      .toBe("only the owner may read its notices");
  });
});
