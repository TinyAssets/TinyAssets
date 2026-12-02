/**
 * The place rule's data (`contract/src/placement.ts`): the platform's orders and what each
 * place TinyAssets runs can do, as ADR-040 decisions 3 and 4 hold them, and the order a run of
 * an agent is offered to under the owner's places table.
 */
import { describe, expect, it } from "vitest";

import { CAN } from "../src/can.ts";
import { orderFor, placeCan, platformOrders } from "../src/placement.ts";
import type { PlacesPolicy } from "../src/policy-document.ts";

describe("the platform's orders", () => {
  it("offer a vendor's own agent first and the sandbox last, a pull agent only to unattended " +
     "work, after the device when the work has a due", () => {
    expect(platformOrders()).toEqual({
      attended: ["main_push", "device", "sandbox"],
      unattended: ["main_push", "main_pull", "device", "sandbox"],
      unattended_due: ["main_push", "device", "main_pull", "sandbox"],
      warm_first: true });
  });

  it("say only the device reaches the owner's own files, from the one vocabulary", () => {
    const can = placeCan();
    expect(can.device).toEqual([...can.sandbox, "local"]);
    expect([...can.device].sort()).toEqual([...CAN].sort());
  });
});

describe("the order a run is offered to", () => {
  it("is the owner's own for its kind of work, else the platform's, holding the places the " +
     "agent's name may use, its own before the owner's default", () => {
    expect(orderFor(undefined, "research", "attended")).toEqual(platformOrders().attended);
    const places: PlacesPolicy = {
      order: { attended: ["device", "main_push", "sandbox"] },
      agents: { research: { places: ["device"] } },
      default_places: ["main_push", "main_pull", "sandbox"] };
    expect(orderFor(places, "research", "attended")).toEqual(["device"]);
    expect(orderFor(places, "writer", "attended")).toEqual(["main_push", "sandbox"]);
    expect(orderFor(places, "writer", "unattended"))
      .toEqual(["main_push", "main_pull", "sandbox"]);
    // A place the order for its work does not hold is none of its places for that work.
    expect(orderFor({ agents: { research: { places: ["main_pull"] } } }, "research",
                    "attended")).toEqual([]);
  });
});
