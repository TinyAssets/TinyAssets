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

import { HEARTBEAT_MS } from "../../../contract/src/limits";
import {
  answerFields, EVENTS_BODY_MAX, FRAME_UNITS_MAX, MATCH_TEXT_MAX, readEvent,
} from "../../../contract/src/run-events";
import { bundledSources } from "../../../sources/src/catalog";

import { fitted, Outbox, Poster } from "./frames";
import type { Send } from "./send";

const TTL_MS = LEASE_TTL_S * 1000;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A poster whose door answers by `door`, its refusals kept, its first heartbeat taken. */
async function posting(door: { answer: () => Promise<Response> }, lapses = true) {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const send = vi.fn<Send>(() => door.answer());
  const refused: string[] = [];
  const poster = new Poster("https://egress.test/events", send, new Outbox(),
                            (why) => refused.push(why), lapses);
  const lapsed = { now: false };
  void poster.lapse.then(() => { lapsed.now = true; });
  await poster.tick();
  expect(poster.refused).toBeNull();
  return { poster, refused, lapsed, send };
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
    const { poster, send } = await posting(door);
    const sent = () => send.mock.calls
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

  it("send each post to its door by the place's send", async () => {
    const { poster, send } = await posting({ answer: taken });
    expect(send.mock.calls[0]![0]).toBe(poster.url);
  });
});

describe("an event past a frame's bound", () => {
  const pi = bundledSources().get("pi")!.cli!.engine.events;
  const within = (frame: unknown) => {
    const text = JSON.stringify(frame);
    return text.length <= FRAME_UNITS_MAX
      && new TextEncoder().encode(text).length <= EVENTS_BODY_MAX - 128;
  };
  /** pi's assistant `message_end` (pi-ai 1.6.0's shape), its content `content`. */
  const ended = (stopReason: string, content: unknown[], extra: object = {}) => ({
    type: "message_end", message: { role: "assistant", stopReason, content, ...extra } });

  it("keeps its shape, its longest text cut, so pi's answer is still read whole", () => {
    const frame = fitted(7, 1, ended("stop", [{ type: "thinking", thinking: "t".repeat(200_000) },
                                              { type: "text", text: "all done" }]));
    expect(within(frame)).toBe(true);
    expect(frame.event).toMatchObject({ ta_cut: { "/message/content/0/thinking": 200_000 } });
    expect(readEvent(pi, frame.event).text)
      .toEqual({ value: "all done", accumulate: false, cut: false });
  });

  it("cuts an answer that is itself past it, and the read says the answer was cut", () => {
    const frame = fitted(7, 1, ended("stop", [{ type: "text", text: "é".repeat(100_000) }]));
    expect(within(frame)).toBe(true);
    const text = readEvent(pi, frame.event).text!;
    expect(text.cut).toBe(true);
    expect(text.value.length).toBeGreaterThan(FRAME_UNITS_MAX / 4);
    expect(text.value).toBe("é".repeat(text.value.length));
  });

  it("never cuts a character in half: a cut that would split a surrogate pair is one shorter",
     () => {
    // Beside many other long strings, the cap whose cut would split a pair can be the largest
    // that fits, as the others grow by more than the pair's escape costs.
    const reasoning = Array.from({ length: 8 }, () => ({ type: "thinking",
                                                         thinking: "t".repeat(20_000) }));
    const halves = ["", "x"].map((lead) => {
      const value = readEvent(pi, fitted(7, 1, ended("stop", [
        ...reasoning, { type: "text", text: lead + "😀".repeat(20_000) }])).event).text!.value;
      return value.slice(lead.length);
    });
    expect(halves.map((half) => half === "😀".repeat(Math.floor(half.length / 2))))
      .toEqual([true, true]);
  });

  it("keeps an engine's error readable, and its vendor limit", () => {
    const thinking = { type: "thinking", thinking: "t".repeat(100_000) };
    const error = fitted(3, 1, ended("error", [thinking],
                                     { errorMessage: "529 overloaded" }));
    expect(within(error)).toBe(true);
    expect(readEvent(pi, error.event)).toMatchObject({ kind: "error", error: "529 overloaded" });
    const limit = fitted(3, 1, ended("error", [thinking],
                                     { errorMessage: "insufficient credits" }));
    expect(readEvent(pi, limit.event).vendor_limit).toEqual({ reset: null });
    // An error whose own text is past the bound is read, cut.
    const long = fitted(3, 1, ended("error", [], { errorMessage: "x".repeat(100_000) }));
    expect(within(long)).toBe(true);
    expect(readEvent(pi, long.event).error).toMatch(/^x{1000,}$/);
  });

  it("whose shape alone is past it keeps its type and head, marked", () => {
    const event = { type: "tool_execution_end", result: Array.from({ length: 20_000 },
                                                                    (_v, i) => i) };
    const frame = fitted(2, 1, event);
    expect(within(frame)).toBe(true);
    expect(frame.event).toMatchObject({ type: "tool_execution_end",
                                        ta_cut: { "": JSON.stringify(event).length } });
    expect((frame.event as { head: string }).head)
      .toBe(JSON.stringify(event).slice(0, (frame.event as { head: string }).head.length));
  });

  it("marks each cut string by its JSON Pointer (RFC 6901), so no key is read as another: a " +
     "key holding a dot, a slash or a tilde, nor an empty key, which is never the whole event",
     () => {
    const claude = bundledSources().get("claude-code")!.cli!.engine.events;
    const long = "y".repeat(100_000);
    const frame = fitted(4, 1, { type: "assistant", parent_tool_use_id: null,
                                 message: { content: [{ type: "text", text: "ok" }] },
                                 "": long, "message.content": long, "a/b~c": long });
    expect(within(frame)).toBe(true);
    expect((frame.event as { ta_cut: unknown }).ta_cut)
      .toEqual({ "/": 100_000, "/message.content": 100_000, "/a~1b~0c": 100_000 });
    expect(readEvent(claude, frame.event).text)
      .toEqual({ value: "ok", accumulate: true, cut: false });
  });

  it("whose shape alone is past it, of a type the record's answer is read from, is read as an " +
     "answer lost, so no earlier text stands for it; one of another type is no answer", () => {
    const blocks = Array.from({ length: 20_000 }, () => ({ type: "text", text: "x" }));
    const final = fitted(9, 1, ended("stop", blocks));
    expect(final.event).toMatchObject({ type: "message_end", ta_cut: { "": expect.any(Number) } });
    expect(readEvent(pi, final.event).text).toEqual({ value: "", accumulate: false, cut: true });
    const tool = fitted(2, 1, { type: "tool_execution_end", result: blocks });
    expect(tool.event).toMatchObject({ ta_cut: { "": expect.any(Number) } });
    expect(readEvent(pi, tool.event).text).toBeNull();
  });

  it("whose shape alone is past it keeps, beside its type, its value at each path the record's " +
     "answer is matched by, so a subagent's is no answer lost (review 6145)", () => {
    const claude = bundledSources().get("claude-code")!.cli!.engine.events;
    const blocks = Array.from({ length: 20_000 }, () => ({ type: "text", text: "x" }));
    const said = (parent: string | null) => fitted(5, 1, { type: "assistant",
      parent_tool_use_id: parent, message: { content: blocks } }, answerFields(claude));
    expect(answerFields(claude)).toEqual(["parent_tool_use_id"]);
    const sub = said("toolu_1");
    expect(within(sub)).toBe(true);
    expect(sub.event).toMatchObject({ type: "assistant", ta_cut: { "": expect.any(Number) },
                                      kept: { parent_tool_use_id: "toolu_1" } });
    expect(readEvent(claude, sub.event).text).toBeNull();
    const main = said(null);
    expect((main.event as { kept: unknown }).kept).toEqual({ parent_tool_use_id: null });
    expect(readEvent(claude, main.event).text)
      .toEqual({ value: "", accumulate: false, cut: true });
    // A path it lacks, holds no scalar at, or holds a string longer than a match's at, is not
    // kept: no matcher could have met it there.
    const odd = fitted(6, 1, { type: "message_end", n: 3, on: false,
                               message: { role: "r".repeat(MATCH_TEXT_MAX + 1), content: blocks } },
                       ["message.role", "message", "missing", "n", "on"]);
    expect((odd.event as { kept: unknown }).kept).toEqual({ n: 3, on: false });
    // Kept values past a frame of their own (escaped, at as many paths as a record may name) are
    // dropped, its head read as an older runner's.
    const many = Array.from({ length: 60 }, (_v, i) => `p${i}`);
    const crowded = fitted(8, 1, { type: "assistant", message: { content: blocks },
      ...Object.fromEntries(many.map((path) => [path, "\u0001".repeat(MATCH_TEXT_MAX)])) }, many);
    expect(within(crowded)).toBe(true);
    expect(crowded.event).not.toHaveProperty("kept");
    // One fitted with no paths (the runner's own events) keeps none, and says so by no `kept`:
    // its head is read as an older runner's, lost whenever its type is the answer's.
    const bare = fitted(7, 1, { type: "assistant", parent_tool_use_id: "toolu_1",
                                message: { content: blocks } });
    expect(bare.event).not.toHaveProperty("kept");
    expect(readEvent(claude, bare.event).text)
      .toEqual({ value: "", accumulate: false, cut: true });
  });

  it("cuts its strings to the largest cap that fits, though a lower cap's cuts would fit too " +
     "(review 6129b: pi's 250 texts of 100 units kept whole, its reasoning cut)", () => {
    const texts = Array.from({ length: 250 }, () => ({ type: "text", text: "x".repeat(100) }));
    const event = (thinking: number, pad: number) => ended("stop",
      [{ type: "thinking", thinking: "t".repeat(thinking) }, ...texts],
      { usage: Array.from({ length: pad }, () => 1) });
    const cut = { "/message/content/0/thinking": 50_000 };
    // Room for 100 to about 120 of the reasoning's units; under 70 or so, every text cut fits.
    const at100 = JSON.stringify({ seq: 1, at: 1, event: { ...event(100, 0), ta_cut: cut } });
    const pad = Math.floor((FRAME_UNITS_MAX - at100.length - 20) / 2);
    const frame = fitted(1, 1, event(50_000, pad));
    expect((frame.event as { ta_cut: unknown }).ta_cut).toEqual(cut);
    expect(JSON.stringify(frame)).toHaveLength(FRAME_UNITS_MAX);
    expect(readEvent(pi, frame.event).text)
      .toEqual({ value: "x".repeat(100 * 250), accumulate: false, cut: false });
  });

  it("is read from whatever the VM posts as an event, so a value that is no object is no answer",
     () => {
    for (const event of [null, "x", 3, true, [{ type: "message_end" }]]) {
      expect(readEvent(pi, event), String(event)).toMatchObject({ kind: "event", text: null });
    }
  });

  it("within it is posted as it is, unmarked", () => {
    const event = ended("stop", [{ type: "text", text: "all done" }]);
    expect(fitted(1, 1, event)).toEqual({ seq: 1, at: 1, event });
  });
});
