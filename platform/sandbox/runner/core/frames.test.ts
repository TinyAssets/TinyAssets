/**
 * A job's posts (`frames.ts` `Poster`), on the fake clock against a stubbed door: they are its
 * heartbeat, so once none is taken for a lease's TTL its job is refused, whether the owner's
 * object cannot be reached, answers busy, or the posts are held (a renewal never ended), and
 * a heartbeat taken within it keeps the job going however long it runs. A device's job never
 * lapses: its run is `away` while its link is down, and its frames post at the reattach. A
 * post that could not be sent is named in the job's log by its code.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { LEASE_TTL_S } from "../../../contract/src/limits";

import { HEARTBEAT_MS, Outbox, Poster } from "./frames";
import { sendWith } from "./send";

const TTL_MS = LEASE_TTL_S * 1000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A poster whose door answers by `door`, its refusals kept, its first heartbeat taken. */
async function posting(door: { answer: () => Promise<Response> }, lapses = true) {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(() => door.answer()));
  const refused: string[] = [];
  const poster = new Poster("https://egress.test/events", sendWith({ "x-ta-runner": "token" }),
                            new Outbox(), (why) => refused.push(why), lapses);
  const lapsed = { now: false };
  void poster.lapse.then(() => { lapsed.now = true; });
  await poster.tick();
  expect(poster.refused).toBeNull();
  return { poster, refused, lapsed };
}

const taken = async () => new Response("{}", { status: 200 });

describe("a job's posts", () => {
  for (const [why, answer] of [
    ["the object cannot be reached", async () => { throw new TypeError("fetch failed"); }],
    ["the object answers busy", async () => new Response("busy", { status: 503 })],
  ] as const) {
    it(`lapse a lease's TTL after the last one taken when ${why}, and the job ends`,
       async () => {
      const door = { answer: taken as () => Promise<Response> };
      const { poster, refused, lapsed } = await posting(door);
      door.answer = answer;
      poster.outbox.push({ type: "ta.line", text: "the end" });
      const finished = poster.finish(0).then(() => true);
      await vi.advanceTimersByTimeAsync(TTL_MS - 1_000);
      expect(poster.refused).toBeNull();
      // Within a retry's longest wait past the TTL, it is refused, once, by its lapse.
      await vi.advanceTimersByTimeAsync(1_000 + HEARTBEAT_MS);
      expect(await finished).toBe(true);
      expect(lapsed.now).toBe(true);
      expect(refused).toHaveLength(1);
      expect(refused[0]).toMatch(/^heartbeat_lapsed:/);
    });
  }

  it("lapse while held, a renewal's resume never told", async () => {
    const { poster, refused, lapsed } = await posting({ answer: taken });
    poster.holding = true;
    await vi.advanceTimersByTimeAsync(TTL_MS);
    await poster.tick();
    expect(lapsed.now).toBe(true);
    expect(refused).toHaveLength(1);
  });

  it("never lapse while a heartbeat is taken within the TTL, however long the job runs",
     async () => {
    const { poster, refused, lapsed } = await posting({ answer: taken });
    for (let beat = 0; beat < (3 * TTL_MS) / HEARTBEAT_MS; beat += 1) {
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
      await poster.tick();
    }
    expect(poster.refused).toBeNull();
    expect(refused).toEqual([]);
    expect(lapsed.now).toBe(false);
  });

  it("are refused by the object at once, which is no lapse", async () => {
    const door = { answer: taken };
    const { poster, refused, lapsed } = await posting(door);
    door.answer = async () => new Response("run_ended", { status: 404 });
    poster.outbox.push({ type: "ta.line", text: "more" });
    await poster.tick();
    await vi.advanceTimersByTimeAsync(TTL_MS);
    await poster.tick();
    expect(refused).toEqual(["run_ended"]);
    expect(lapsed.now).toBe(false);
  });

  it("never lapse at a device, however long its link is down, and post what waited after",
     async () => {
    const door = { answer: taken as () => Promise<Response> };
    const { poster, refused, lapsed } = await posting(door, false);
    door.answer = async () => { throw new TypeError("fetch failed"); };
    poster.outbox.push({ type: "ta.line", text: "while away" });
    const finished = poster.finish(0).then(() => true);
    await vi.advanceTimersByTimeAsync(3 * TTL_MS);
    expect(poster.refused).toBeNull();
    expect(lapsed.now).toBe(false);
    door.answer = taken;
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(await finished).toBe(true);
    expect(poster.outbox.pending).toBe(0);
    expect(refused).toEqual([]);
  });

  it("name why a post was not sent in the job's log, once a kind, and nothing of the request",
     async () => {
    const door = { answer: taken as () => Promise<Response> };
    const { poster } = await posting(door);
    const failing = (code: string) => async () => {
      throw new TypeError("fetch failed", { cause: Object.assign(
        new Error(`${code} on ${poster.url}`), { code }) });
    };
    for (const code of ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
                        "ECONNREFUSED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"]) {
      door.answer = failing(code);
      poster.outbox.push({ type: "ta.line", text: "waiting" });
      const ticked = poster.tick();
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS / 4);  // past its retry's wait
      await ticked;
    }
    // The send's own reload of the trust names its line apart (`send.ts`).
    const logged = vi.mocked(console.error).mock.calls.map((call) => String(call[0]))
      .filter((line) => line.startsWith("a post to the event door failed"));
    expect(logged).toHaveLength(2);
    expect(logged[0]).toContain("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    expect(logged[1]).toContain("ECONNREFUSED");
    for (const line of logged) {
      expect(line).not.toContain(poster.url);
      expect(line).not.toContain("token");
    }
    expect(poster.refused).toBeNull();
  });

  it("carry the sender's clock as each is sent, a post held and sent again its later one",
     async () => {
    const door = { answer: taken as () => Promise<Response> };
    const { poster } = await posting(door);
    const sent = () => vi.mocked(fetch).mock.calls
      .map((call) => (JSON.parse(String(call[1]!.body)) as { sent_at: number }).sent_at);
    expect(sent()).toEqual([Date.now()]);
    door.answer = async () => { throw new TypeError("fetch failed"); };
    poster.outbox.push({ type: "ta.line", text: "held" });
    const first = poster.tick();
    const failedAt = Date.now();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS / 4);
    await first;
    door.answer = taken;
    const resentAt = Date.now();
    await poster.tick();
    expect(resentAt).toBeGreaterThan(failedAt);
    expect(sent().slice(1)).toEqual([failedAt, resentAt]);
    expect(poster.outbox.pending).toBe(0);
  });

  it("put the place's credential on each post", async () => {
    const { poster } = await posting({ answer: taken });
    const call = vi.mocked(fetch).mock.calls[0]!;
    expect(call[0]).toBe(poster.url);
    expect((call[1]!.headers as Record<string, string>)["x-ta-runner"]).toBe("token");
  });
});
