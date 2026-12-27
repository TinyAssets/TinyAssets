/** A resumed restore must not treat a truncated filter as proof a chunk is unreferenced. */
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { sqlIn } from "../../ci/workerd";
import { sha256Hex } from "../../contract/src/digest";
import { INLINE_BYTES } from "../../contract/src/limits";
import { owner, restored } from "./generation-support";
import { failure, gateFor, spaceOf } from "./support";

it("stops before deleting a live chunk when the stored restore filter is truncated", async () => {
  const o = await owner();
  const content = new Uint8Array(INLINE_BYTES + 1).fill(42);
  await o.stub.fileWrite(o.bind(), { path: "/workspace/kept", content, expected_etag: null });
  const ns = await spaceOf(o.stub);
  const files = gateFor(env.FILES_GATE, ns);
  await files.arm("listChunks", { hold: "before" });
  const restoring = failure(() => restored(o.stub, o.name));

  // The chunk has been checked and its name recorded. Lose the bits before the sweep reads them.
  await files.held("listChunks");
  const fresh = env.OWNER.getByName(o.name);
  try {
    await sqlIn(fresh, "UPDATE restore_filter SET bits = zeroblob(0)");
  } finally {
    await files.release("listChunks");
  }
  const result = await restoring;
  const [space] = await sqlIn(fresh, "SELECT data_key FROM file_space");
  expect(await env.FILES.checkChunks(ns, space!["data_key"] as string, [sha256Hex(content)]))
    .toEqual(["stored"]);
  expect((await files.calls()).some((call) => call.method === "deleteListed")).toBe(false);
  expect(result.message).toContain("names filter");
  expect(await sqlIn(fresh, "SELECT step FROM owner_restore")).toEqual([{ step: "sweep" }]);
});
