/**
 * A device's poll of its pairing (`device.ts` `devicePoll`, RFC 8628 §3.5), on the fake clock:
 * no poll before its wait has passed; the first wait the interval asked, else
 * `PAIR_INTERVAL_S`; 5 s more at each `slow_down` and twice as long after a poll that failed,
 * each wait at most `LINK_PING_S` and said as it is chosen; no life of its own, so it polls
 * until it is answered; and a signal that ends it at its next wait. Both of the desktop's
 * pollers run this one loop, the app's and its helper's, so their cadence is held here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { devicePoll, LINK_PING_S, PAIR_INTERVAL_S, PAIR_STATES } from "../src/device.ts";

let said: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  said = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    said.push(line);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The waits the poll said, in seconds. */
const waits = () => said.map((line) => Number(/polls the doors in (\d+) s$/.exec(line)?.[1]));

/** A poll answered by `answers` in turn, a thrown one failing it; how many it was polled. */
function doors(...answers: (Record<string, unknown> | Error)[]) {
  const polled = { count: 0 };
  return {
    polled,
    poll: () => {
      const answer = answers[polled.count++]!;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
}

describe("a device's poll of its pairing", () => {
  it("waits its interval before each poll, 5 s more at each slow_down and twice as long " +
     "after a failed poll, until it is answered", async () => {
    const key = { device_key: "ta_key_x", device_id: "dev_x", name: "x" };
    const { polled, poll } = doors({ error: PAIR_STATES.slow }, new Error("no answer"),
                                   { error: PAIR_STATES.pending }, key);
    const answered = devicePoll("this computer's", { interval: 2 }, poll,
                                new AbortController().signal);
    // Each poll only once its wait has passed, and not a millisecond before.
    for (const [wait, count] of [[2, 1], [7, 2], [14, 3], [14, 4]] as const) {
      await vi.advanceTimersByTimeAsync(wait * 1000 - 1);
      expect(polled.count).toBe(count - 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(polled.count).toBe(count);
    }
    expect(await answered).toEqual(key);
    expect(waits()).toEqual([2, 7, 14, 14]);
  });

  it.each([0, -1, 2.5, "5", null, undefined])(
    "waits PAIR_INTERVAL_S first for an interval of %s", async (interval) => {
      const { poll } = doors({ error: PAIR_STATES.denied });
      const answered = devicePoll("this computer's", { interval }, poll,
                                  new AbortController().signal);
      await vi.advanceTimersByTimeAsync(PAIR_INTERVAL_S * 1000);
      expect(await answered).toEqual({ error: PAIR_STATES.denied });
      expect(waits()).toEqual([PAIR_INTERVAL_S]);
    });

  it("holds each wait at LINK_PING_S, after a slow_down or a failed poll, and from the " +
     "interval asked", async () => {
    const pending = { error: PAIR_STATES.pending };
    const slow = { error: PAIR_STATES.slow };
    const failed = new Error("no answer");
    const { polled, poll } = doors(slow, slow, slow, pending, failed, failed, pending,
                                   { error: PAIR_STATES.denied });
    const answered = devicePoll("this computer's", { interval: 20 }, poll,
                                new AbortController().signal);
    await vi.advanceTimersByTimeAsync((20 + 25 + 30 + 30 + 30 + 30 + 30 + 30) * 1000);
    // Each wait said as it began, read before the answer is awaited: a wait past its ceiling
    // fails here, not by the test's timeout.
    expect(waits()).toEqual([20, 25, 30, 30, 30, 30, 30, 30]);
    expect(polled.count).toBe(8);
    expect(await answered).toEqual({ error: PAIR_STATES.denied });
    expect(LINK_PING_S).toBe(30);
    said = [];
    void devicePoll("this computer's", { interval: 45 }, doors(pending).poll,
                    new AbortController().signal);
    expect(waits()).toEqual([LINK_PING_S]);
  });

  it("polls until it is answered, its code lapsing never, every poll failing or not",
     async () => {
       // A day of polls with no answer, then a day of pending ones: the device hears nothing
       // but its answer, whenever it comes.
       const day = 24 * 3600 / LINK_PING_S;
       const key = { device_key: "ta_key_x", device_id: "dev_x", name: "x" };
       const { polled, poll } = doors(...Array.from({ length: day }, () => new Error("down")),
                                      ...Array.from({ length: day },
                                                    () => ({ error: PAIR_STATES.pending })),
                                      key);
       let ended: unknown;
       void devicePoll("user 501's", { interval: LINK_PING_S }, poll,
                       new AbortController().signal)
         .then((answer) => { ended = answer; });
       await vi.advanceTimersByTimeAsync((2 * day + 1) * LINK_PING_S * 1000 - 1);
       expect(ended).toBeUndefined();
       await vi.advanceTimersByTimeAsync(1);
       expect(ended).toEqual(key);
       expect(polled.count).toBe(2 * day + 1);
       expect(new Set(said)).toEqual(new Set(["user 501's pairing polls the doors in 30 s"]));
     });

  it("ends at its next wait once its signal aborts, and polls no more", async () => {
    const { polled, poll } = doors({ error: PAIR_STATES.pending });
    const cancel = new AbortController();
    const answered = devicePoll("this computer's", { interval: 1 }, poll,
                                cancel.signal);
    const ended = expect(answered).rejects.toThrow("cancelled");
    await vi.advanceTimersByTimeAsync(1_500);
    cancel.abort(new Error("cancelled"));
    await ended;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(polled.count).toBe(1);
  });
});
