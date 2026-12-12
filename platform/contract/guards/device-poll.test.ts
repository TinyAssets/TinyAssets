/**
 * A device's poll of its pairing (`device.ts` `devicePoll`, RFC 8628 §3.5), on the fake clock:
 * no poll before its wait has passed; the first wait the interval asked, else
 * `PAIR_INTERVAL_S`; 5 s more at each `slow_down` and twice as long after a poll that failed,
 * each wait said as it is chosen; `expired_token` when the code lapses, a wait that would pass
 * the lapse cut to it, even with every poll failing; and a signal that ends
 * it at its next wait. Both of the desktop's pollers run this one loop, the app's and its
 * helper's, so their cadence is held here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { devicePoll, PAIR_INTERVAL_S, PAIR_STATES } from "../src/device.ts";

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
    const answered = devicePoll("this computer's", { interval: 2, expires_in: 900 }, poll,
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
      const answered = devicePoll("this computer's", { interval, expires_in: 900 }, poll,
                                  new AbortController().signal);
      await vi.advanceTimersByTimeAsync(PAIR_INTERVAL_S * 1000);
      expect(await answered).toEqual({ error: PAIR_STATES.denied });
      expect(waits()).toEqual([PAIR_INTERVAL_S]);
    });

  it("is answered expired_token once its code lapses, polling no more", async () => {
    const { polled, poll } = doors({ error: PAIR_STATES.pending });
    const answered = devicePoll("this computer's", { interval: 3, expires_in: 5 }, poll,
                                new AbortController().signal);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await answered).toEqual({ error: PAIR_STATES.expired });
    expect(polled.count).toBe(1);
  });

  it("is answered expired_token when its code lapses with every poll failing, not after",
     async () => {
       // 5, 10, 20, 40, 80, 160 and 320 s doubled after each failed poll take 635 s; the next
       // doubled wait, 640 s, would end at 1275 s, past the 900 s code's lapse.
       const { polled, poll } = doors(...Array.from({ length: 7 }, () => new Error("no answer")));
       let ended: unknown;
       void devicePoll("this computer's", { interval: 5, expires_in: 900 }, poll,
                       new AbortController().signal)
         .then((answer) => { ended = answer; });
       await vi.advanceTimersByTimeAsync(900_000 - 1);
       expect(ended).toBeUndefined();
       await vi.advanceTimersByTimeAsync(1);
       expect(ended).toEqual({ error: PAIR_STATES.expired });
       expect(polled.count).toBe(7);
       expect(waits().filter(Number.isFinite)).toEqual([5, 10, 20, 40, 80, 160, 320]);
       expect(said.at(-1)).toBe("this computer's pairing code lapses in 265 s");
     });

  it("is answered expired_token at once by a poll that comes back past the lapse, saying " +
     "whose code lapses in 0 s", async () => {
    // Sent 3 s in with 2 s left, it comes back 30 s later (the app's `POLL_TIMEOUT_S`).
    let polled = 0;
    const poll = () => {
      polled++;
      return new Promise<Record<string, unknown>>((resolve) => {
        setTimeout(() => resolve({ error: PAIR_STATES.pending }), 30_000);
      });
    };
    let ended: unknown;
    // As the helper says it, whose pairing it is.
    void devicePoll("user 501's", { interval: 3, expires_in: 5 }, poll,
                    new AbortController().signal)
      .then((answer) => { ended = answer; });
    await vi.advanceTimersByTimeAsync(33_000 - 1);
    expect(ended).toBeUndefined();
    // Its answer at 33 s, then a 0 ms wait: no more time passes.
    await vi.advanceTimersByTimeAsync(1);
    await vi.runOnlyPendingTimersAsync();
    expect(ended).toEqual({ error: PAIR_STATES.expired });
    expect(polled).toBe(1);
    expect(said).toEqual(["user 501's pairing polls the doors in 3 s",
                          "user 501's pairing code lapses in 0 s"]);
  });

  it("ends at its next wait once its signal aborts, and polls no more", async () => {
    const { polled, poll } = doors({ error: PAIR_STATES.pending });
    const cancel = new AbortController();
    const answered = devicePoll("this computer's", { interval: 1, expires_in: 900 }, poll,
                                cancel.signal);
    const ended = expect(answered).rejects.toThrow("cancelled");
    await vi.advanceTimersByTimeAsync(1_500);
    cancel.abort(new Error("cancelled"));
    await ended;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(polled.count).toBe(1);
  });
});
