/** The account move's gate (`ci/window.ts`) holds to `docs/launch.md` and the address. */
import { expect, it } from "vitest";

import { open } from "../window";

const LIVE = { zone: "a.example", host: "a.example" };

it("holds the real account move while anything but the move itself is unticked", () => {
  expect(open("- [ ] `accounts`: moved\n- [x] `sign-in`: works\n- [ ] `backup`: restores\n", LIVE))
    .toEqual(["backup"]);
  expect(open("- [ ] `accounts`: moved\n- [x] `sign-in`: works\n", LIVE)).toEqual([]);
  expect(() => open("# Launch\n", LIVE)).toThrow("no item");
});

it("holds it while the switch would serve another address", () => {
  expect(open("- [ ] `accounts`: moved\n", { ...LIVE, host: "stage.a.example" }))
    .toEqual(["the contract's host is stage.a.example, not a.example"]);
});
