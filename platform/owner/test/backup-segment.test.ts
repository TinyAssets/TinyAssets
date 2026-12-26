/** A stored segment and the log it acknowledges must advance together. */
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { sqlIn } from "../../ci/workerd";
import type { ManifestSegment } from "../../contract/src/files";
import { clock, Deadline } from "../src/clock";
import type { OwnerDO } from "../src/owner-do";
import { digest, generate, owner, replay } from "./generation-support";
import { spaceOf, storesOn, through } from "./support";

it("lists a segment once after its put lands but the log acknowledgement fails", async () => {
  const o = await owner();
  const { gen } = await generate(o.stub, { onePass: true });
  const ns = await spaceOf(o.stub);
  await sqlIn(o.stub, "INSERT INTO owner_notices (at, type, detail) VALUES (0, 'x', 'first')");
  await sqlIn(o.stub, "CREATE TRIGGER interrupt_ship BEFORE UPDATE OF shipped ON log_capture " +
    "WHEN NEW.shipped > OLD.shipped BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
  const stored: ManifestSegment[] = [];
  await runInDurableObject(o.stub, (_instance: OwnerDO, state) => {
    const { backups } = storesOn(state, through({
      async putManifestSegment(space, key, id, a, b, bytes) {
        const put = await env.FILES.putManifestSegment(space, key, id, a, b, bytes);
        stored.push({ a, b, ...put });
        return put;
      },
    }));
    return backups.run(clock(), Deadline.afterMs(60_000));
  });
  expect(stored).toHaveLength(1);
  const pending = await sqlIn(o.stub, "SELECT state, segments FROM owner_backups WHERE gen = ?", gen);

  await sqlIn(o.stub, "DROP TRIGGER interrupt_ship");
  await evictDurableObject(o.stub);
  const fresh = env.OWNER.getByName(o.name);
  const made = await generate(fresh);
  expect(made.gen).toBe(gen);
  expect(digest(replay(made.lines))).toBe(made.atE);
  const root = await env.FILES.getManifestRoot(ns, gen);
  expect(root?.segments).toEqual(stored);
  expect(pending).toEqual([{ state: "writing", segments: 0 }]);
});
