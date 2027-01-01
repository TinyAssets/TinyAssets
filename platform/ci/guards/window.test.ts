/** The account move's gate (`ci/window.ts`) holds to `docs/launch.md`. */
import { expect, it } from "vitest";

import { open } from "../window";

it("holds the real account move while anything but the move itself is unticked", () => {
  expect(open("- [ ] `accounts`: moved\n- [x] `sign-in`: works\n- [ ] `backup`: restores\n"))
    .toEqual(["backup"]);
  expect(open("- [ ] `accounts`: moved\n- [x] `sign-in`: works\n")).toEqual([]);
  expect(() => open("# Launch\n")).toThrow("no item");
});
