/**
 * The sandbox line's doorbell (`src/ring.ts`), in workerd through the real owner
 * object (its `SANDBOX` a recording fake, `ci/fake-sandbox.ts`): a ring reaches the owner it names,
 * whose object, with no run waiting, leaves the line; a ring out of shape is dropped, never
 * guessed at. Only a failed delivery needs a retry. The doors' queue entry takes
 * each batch by its queue's name (`QUEUES`) and fails loudly on any other.
 */
import { doorsEnv, reached, recorded, refuseOnce } from "./support";
import { describe, expect, it } from "vitest";

import { QUEUES } from "../../contract/src/queue-names";
import { slotBusy } from "../../contract/src/slots";
import worker from "../src/index";
import { ringQueue } from "../src/ring";

const owner = () => `user_${crypto.randomUUID().replace(/-/g, "")}`;

function batch(bodies: unknown[], queue: string = QUEUES.RING, attempts = 1) {
  const acked: number[] = [];
  const retried: number[] = [];
  const messages = bodies.map((body, i) => ({
    id: String(i), timestamp: new Date(), attempts, body,
    ack: () => acked.push(i), retry: () => retried.push(i),
  }));
  return { batch: { queue, messages, ackAll: () => undefined,
                    retryAll: () => undefined } as unknown as MessageBatch<unknown>,
           acked, retried };
}

describe("the ring queue's consumer", () => {
  it("rings the owner a message names; one with nothing waiting leaves the line", async () => {
    const who = owner();
    const rung = batch([{ owner: who }]);
    await ringQueue(rung.batch, doorsEnv);
    expect(rung.acked).toEqual([0]);
    const unwaits = (await recorded(who)).unwaits;
    expect(unwaits).toEqual([who]);
  });

  it("drops a ring out of shape, acknowledged, reaching no object", async () => {
    const who = owner();
    const dropped = batch([null, who, { owner: who, extra: 1 }, { owner: "" }]);
    await ringQueue(dropped.batch, doorsEnv);
    expect(dropped.acked).toEqual([0, 1, 2, 3]);
    expect(dropped.retried).toEqual([]);
    expect(await reached(who)).toBe(false);
  });
});

describe("the doors' queue entry", () => {
  it("retries only the busy owner and delivers the rest of the batch", async () => {
    const busy = owner();
    const next = owner();
    await refuseOnce("sandboxRung", busy, slotBusy());
    const ring = { owner: busy };
    const first = batch([ring, { owner: next }]);
    await worker.queue(first.batch, doorsEnv);
    expect(first.acked).toEqual([1]);
    expect(first.retried).toEqual([0]);
    expect((await recorded(busy)).unwaits).toEqual([]);
    expect((await recorded(next)).unwaits).toEqual([next]);

    const retry = batch([ring], QUEUES.RING, 2);
    await worker.queue(retry.batch, doorsEnv);
    expect(retry.acked).toEqual([0]);
    expect(retry.retried).toEqual([]);
    expect((await recorded(busy)).unwaits).toEqual([busy]);
  });

  it("fails loudly on a queue it does not consume, taking none of its messages", async () => {
    const stray = batch([{ owner: "user_x" }], "tinyassets-other");
    await expect(worker.queue(stray.batch, doorsEnv))
      .rejects.toThrow("the doors consume no queue");
    expect([stray.acked, stray.retried]).toEqual([[], []]);
  });
});
