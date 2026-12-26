import { expect, it } from "vitest";

import { EXPORT_LIFE_S, EXPORTS_OPEN } from "../src/export";
import { OpenExports } from "../src/open-exports";
import { inGate, ownerObject } from "./support";

it("retires readers in opening order even when the clock goes back and then stands still",
   async () => {
  const { stub } = await ownerObject();
  await inGate(stub, async (_instance, _state, gate) => {
    const readers = new OpenExports(gate.storage);
    const open = (now: number) => gate.quiet(() => readers.open(now, "0123456789abcdef"));
    const first = await open(101);
    const second = await open(100);
    for (let i = 2; i < EXPORTS_OPEN; i++) {
      await open(100);
    }
    expect(readers.named(first.export_id, 101)).toEqual(first);
    await open(100);
    expect(() => readers.named(first.export_id, 101)).toThrow("this export is not open");
    expect(readers.named(second.export_id, 101).ends_at).toBe(100 + EXPORT_LIFE_S);
    await open(100);
    expect(() => readers.named(second.export_id, 101)).toThrow("this export is not open");
  });
});
