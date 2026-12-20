/**
 * The runner's frames (`run-events.ts`'s bounds, ADR-034 decision 10): each event the CLI
 * writes becomes one frame `{seq, at, event}`, `seq` from 1 and rising, and frames go to
 * the run's event door in posts within the object's bounds (`EVENTS_BODY_MAX` bytes,
 * `EVENT_FRAMES_MAX` frames, each frame's JSON at most `FRAME_UNITS_MAX` UTF-16 units). An
 * event longer than a frame may be is cut, marked, before it is posted (`fitted`: its longest
 * strings cut, its shape kept, `ta_cut` naming each), the engine's own transcript keeping it
 * whole. A line that is not
 * JSON is the CLI's own text, posted as `{type: "ta.line", text}`. A line shaped as the
 * runner's own event (`runnerShaped`) is never posted as it: it is `{type: "ta.cli_refused",
 * text}`, so every `ta.…` event the doors and the object read is the runner's. A job's posts
 * (`Poster`) are its heartbeat: once none is taken for a lease's TTL, the job ends.
 */
import { HEARTBEAT_MS, LEASE_TTL_S } from "../../../contract/src/limits";
import {
  EVENT_FRAMES_MAX, EVENTS_BODY_MAX, FRAME_UNITS_MAX, MATCH_TEXT_MAX, pointerTo, valueAt,
} from "../../../contract/src/run-events";

import { failureOf } from "./failure";
import type { Send } from "./send";

export interface PostedFrame {
  readonly seq: number;
  readonly at: number;
  readonly event: unknown;
}

/**
 * Whether a frame fits: its JSON within `FRAME_UNITS_MAX` UTF-16 units, as the object
 * measures it, and its UTF-8 bytes within one post, beside the post's own fields.
 */
function fits(frame: PostedFrame): boolean {
  const text = JSON.stringify(frame);
  return text.length <= FRAME_UNITS_MAX
    && new TextEncoder().encode(text).length <= EVENTS_BODY_MAX - 128;
}

/**
 * The event, cut to fit one frame and marked, when it does not. Its strings over a cap are cut
 * to their first `cap` units, the largest cap that fits, as OpenTelemetry's attribute value
 * limit cuts each string and keeps the rest: every key and short value stays, so the record's
 * matchers read its type, role, stop, error and a short answer, and the long text (reasoning,
 * a tool's output) is what is cut. `ta_cut` maps each cut string's JSON Pointer (RFC 6901,
 * `pointerTo`) to its length before. An event whose shape alone is past a frame (a list, or
 * more keys and items than one holds) is its type and the head of its JSON, `ta_cut` mapping
 * `""`, the whole event's pointer, to its length, and, given `answer` (the record's
 * `answerFields`), `kept`: its value at each of those paths a matcher could equal, so the
 * owner reads it as an answer lost only where it could have been one (`run-events.ts`
 * `answerLost`). With no `answer` (the runner's own events), or none that fits, no `kept`.
 */
export function fitted(seq: number, at: number, event: unknown,
                       answer: readonly string[] | null = null): PostedFrame {
  const whole = { seq, at, event };
  if (fits(whole)) {
    return whole;
  }
  if (typeof event === "object" && event !== null && !Array.isArray(event)) {
    const atCap = (cap: number): PostedFrame => {
      const cut: Record<string, number> = {};
      return { seq, at, event: { ...capped(event, cap, "", cut) as object, ta_cut: cut } };
    };
    // Between two of its strings' lengths a cap cuts the same strings, so the frame grows
    // with it; below one a string's new entry can cost more than the units its cut saves. So
    // the cap is the highest fit of the highest band whose foot fits. A band is skipped
    // unread when its foot's bound (the event with no string's text, and the units its
    // strings keep, one fewer a cut where that would split a pair) is past a frame.
    const lengths: Record<string, number> = {};
    const bare = JSON.stringify({ seq, at,
      event: { ...capped(event, 0, "", lengths) as object, ta_cut: {} } }).length;
    const all = Object.values(lengths).sort((a, b) => a - b);
    const feet = [...new Set([0, ...all])];
    // `all`'s first `under` lengths are the strings a band's foot keeps whole, `kept` units.
    let [under, kept] = [all.length, all.reduce((sum, length) => sum + length, 0)];
    for (let band = feet.length - 2; band >= 0; band--) {
      let [low, high] = [feet[band]!, feet[band + 1]! - 1];
      for (; under > 0 && all[under - 1]! > low; under--) {
        kept -= all[under - 1]!;
      }
      if (bare + kept + (low - 1) * (all.length - under) > FRAME_UNITS_MAX || !fits(atCap(low))) {
        continue;
      }
      while (low < high) {
        const cap = Math.ceil((low + high) / 2);
        [low, high] = fits(atCap(cap)) ? [cap, high] : [low, cap - 1];
      }
      return atCap(low);
    }
  }
  const type = typeof event === "object" && event !== null && !Array.isArray(event)
    && typeof (event as { type?: unknown }).type === "string"
    ? (event as { type: string }).type.slice(0, MATCH_TEXT_MAX) : null;
  const text = JSON.stringify(event);
  const marker = { "": text.length };
  // Room for the frame's own fields and the marker, with the head's JSON escaping.
  let head = text.slice(0, FRAME_UNITS_MAX - 512);
  let kept = answer === null ? {} : { kept: keptAt(event, answer) };
  const headed = (): PostedFrame => ({ seq, at, event: { ta_cut: marker, type, head, ...kept } });
  let frame = headed();
  // The head shortened first; past an empty one, its kept values dropped.
  while (!fits(frame)) {
    [head, kept] = head === "" ? [head, {}] : [head.slice(0, Math.floor(head.length * 0.9)), kept];
    frame = headed();
  }
  return frame;
}

/**
 * `event`'s value at each of `paths` a matcher's `match` could equal: null, a boolean, a number,
 * or a string of at most `MATCH_TEXT_MAX` units (the record check's bound). A path it lacks or
 * holds anything else at is none.
 */
function keptAt(event: unknown, paths: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(paths.flatMap((path) => {
    const value = valueAt(event, path);
    return value === null || typeof value === "boolean" || typeof value === "number"
      || (typeof value === "string" && value.length <= MATCH_TEXT_MAX) ? [[path, value]] : [];
  }));
}

/**
 * `value` with each string over `cap` UTF-16 units cut to its first `cap` (one less where that
 * would split a surrogate pair), each cut string's pointer under `path` (`pointerTo`) and its
 * length before written to `cut`.
 */
function capped(value: unknown, cap: number, path: string, cut: Record<string, number>):
    unknown {
  const under = (key: string | number) => pointerTo(path, key);
  if (typeof value === "string") {
    if (value.length <= cap) {
      return value;
    }
    cut[path] = value.length;
    const high = cap > 0 && (value.charCodeAt(cap - 1) & 0xfc00) === 0xd800;
    return value.slice(0, high ? cap - 1 : cap);
  }
  if (Array.isArray(value)) {
    return value.map((item, i) => capped(item, cap, under(i), cut));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value)
      .map(([key, item]) => [key, capped(item, cap, under(key), cut)]));
  }
  return value;
}

/**
 * Whether an event is shaped as the runner's own: its `type` the runner's (`ta.` and on) or
 * its cut marker (`ta_cut`). The runner's alone: a CLI's line, which the run's agent and
 * every tool it runs may write, never is one.
 */
function runnerShaped(event: object): boolean {
  if (Array.isArray(event)) {
    return false;
  }
  const type = (event as Record<string, unknown>)["type"];
  return (typeof type === "string" && type.startsWith("ta.")) || Object.hasOwn(event, "ta_cut");
}

/**
 * A line of the CLI's stdout as its event: its JSON, or its text; one shaped as the runner's
 * own event refused, loudly, its text kept (`ta.cli_refused`, by its code: the app says why).
 */
export function lineEvent(line: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { type: "ta.line", text: line };  // not JSON: the CLI's own text
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { type: "ta.line", text: line };
  }
  return runnerShaped(parsed) ? { type: "ta.cli_refused", text: line, code: "runner_type" }
    : parsed;
}

/** The frames waiting to be posted, in order, each numbered once. */
export class Outbox {
  #seq: number;
  readonly #queue: PostedFrame[] = [];

  constructor(lastSeq = 0) {
    this.#seq = lastSeq;
  }

  get seq(): number {
    return this.#seq;
  }

  get pending(): number {
    return this.#queue.length;
  }

  /** `event` as the next frame, `answer` the paths an event cut whole keeps (`fitted`). */
  push(event: unknown, at = Date.now(), answer: readonly string[] | null = null): PostedFrame {
    this.#seq += 1;
    const frame = fitted(this.#seq, at, event, answer);
    this.#queue.push(frame);
    return frame;
  }

  /**
   * The next post's frames, within the bounds, left queued until `taken` is called with
   * them (a post the object did not take is posted again, the same frames).
   */
  peek(): PostedFrame[] {
    const batch: PostedFrame[] = [];
    // `{"frames":[` and `]}` and the commas between frames, and room for `end`.
    let bytes = 64;
    for (const frame of this.#queue) {
      const size = new TextEncoder().encode(JSON.stringify(frame)).length + 1;
      if (batch.length >= EVENT_FRAMES_MAX || bytes + size > EVENTS_BODY_MAX) {
        break;
      }
      batch.push(frame);
      bytes += size;
    }
    return batch;
  }

  /** The frames a post delivered, gone from the queue. */
  taken(frames: readonly PostedFrame[]): void {
    this.#queue.splice(0, frames.length);
  }
}

/** How often the runner flushes what its CLI wrote: the frames' own cadence (§2.2). */
export const FLUSH_MS = 250;

/**
 * A job's posts to its event door: one in flight, held during a renewal's pause. Its posts
 * are its heartbeat, the one thing that keeps its job and its lease live at the owner's
 * object (`owner/src/runs.ts` settles a job lost, and `files.ts` lapses its lease, a lease's
 * TTL after its last post). So once none was taken for `LEASE_TTL_S`, since it was made or
 * since the last that was, none ever will be: it is refused then as the object would refuse
 * it (`lapse`), whether the object answers or cannot be reached, and its job ends. A job
 * the object no longer hears never runs on, and its sandbox is not renewed for it. A device's
 * job never lapses (`lapses` false): while its link is down its run is `away` at the object,
 * kept unsettled however long, and its outbox posts at the reattach (ADR-040 decision 7); a
 * run the object settled meanwhile refuses that post, which ends the job.
 */
export class Poster {
  holding = false;
  /** When a post was last taken; 0 before the first. */
  #last = 0;
  readonly #made = Date.now();
  #busy = false;
  #wait = FLUSH_MS;
  #refused: string | null = null;
  /** Why its posts failed to be sent, each logged once (`failureOf`). */
  readonly #failures = new Set<string>();
  readonly #lapsed = Promise.withResolvers<void>();
  readonly url: string;
  /** How its posts go, with the place's credential (`send.ts`). */
  readonly send: Send;
  readonly outbox: Outbox;
  readonly onRefused: (why: string) => void;
  /** Whether a lease's TTL with no post taken ends the job: a sandbox's, not a device's. */
  readonly lapses: boolean;

  constructor(url: string, send: Send, outbox: Outbox, onRefused: (why: string) => void,
              lapses = true) {
    this.url = url;
    this.send = send;
    this.outbox = outbox;
    this.onRefused = onRefused;
    this.lapses = lapses;
  }

  get refused(): string | null {
    return this.#refused;
  }

  /** Settled once its heartbeat lapsed: refused by the lease's TTL, not by the object. */
  get lapse(): Promise<void> {
    return this.#lapsed.promise;
  }

  /** Refused: told once (`onRefused`), and nothing more is posted. */
  #refuse(why: string): void {
    this.#refused = why;
    this.onRefused(why);
  }

  /** Whether it is refused: by the object, or by its lapse as of now (logged loudly). */
  #over(): boolean {
    if (this.#refused === null && this.lapses
        && Date.now() - Math.max(this.#last, this.#made) >= LEASE_TTL_S * 1000) {
      this.#lapsed.resolve();
      const why = `heartbeat_lapsed: no post was taken in ${LEASE_TTL_S} s, so the owner's ` +
        "object has settled the job lost and its lease has lapsed; the job ends";
      console.error(why);
      this.#refuse(why);
    }
    return this.#refused !== null;
  }

  /**
   * One post of the next frames, with `end` when they are the last ones: `taken`, `retry`
   * (the network, or `events_busy` after its `Retry-After`, a retry's wait doubling to at
   * most a heartbeat), or `refused` (the object ended the run: cancelled, revoked, settled,
   * its lease closed).
   */
  async #post(end: { exit_code: number } | null): Promise<"taken" | "retry" | "refused"> {
    const frames = this.outbox.peek();
    const last = end !== null && frames.length === this.outbox.pending;
    let response: Response;
    try {
      // Its clock as it posts (`sent_at`): the owner reads a sync's start, on this clock, on its
      // own by it, however far this machine's clock is off (`runs.ts` `syncStart`).
      response = await this.send(this.url, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ frames, ...(last ? { end } : {}), sent_at: Date.now() }) });
    } catch (error) {
      // In the job's log, once a kind: a post that cannot reach the door (a trust the proxy's
      // CA is not in, a refused connection) says why, long before its job lapses.
      const failure = failureOf(error);
      if (!this.#failures.has(failure)) {
        this.#failures.add(failure);
        console.error(`a post to the event door failed: ${failure}; retried until taken or ` +
                      "lapsed");
      }
      await new Promise((resolve) => setTimeout(resolve, this.#wait));
      return "retry";
    }
    const text = await response.text();
    if (response.status === 200) {
      this.outbox.taken(frames);
      this.#last = Date.now();
      return "taken";
    }
    if (response.status === 503 || response.status === 429) {
      const after = Number(response.headers.get("retry-after") ?? "0") * 1000;
      await new Promise((resolve) => setTimeout(resolve, Math.min(HEARTBEAT_MS,
        Number.isFinite(after) && after > 0 ? after : this.#wait)));
      return "retry";
    }
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      this.#refuse(text);
      return "refused";
    }
    await new Promise((resolve) => setTimeout(resolve, this.#wait));
    return "retry";
  }

  async #once(end: { exit_code: number } | null): Promise<"taken" | "retry" | "refused"> {
    this.#busy = true;
    try {
      const answer = await this.#post(end);
      this.#wait = answer === "retry" ? Math.min(this.#wait * 2, HEARTBEAT_MS) : FLUSH_MS;
      return answer;
    } finally {
      this.#busy = false;
    }
  }

  /** Post whatever waits, and a heartbeat when nothing went for `HEARTBEAT_MS`. */
  async tick(): Promise<void> {
    if (this.#over() || this.holding || this.#busy) {
      return;
    }
    if (this.outbox.pending > 0 || Date.now() - this.#last >= HEARTBEAT_MS) {
      await this.#once(null);
    }
  }

  /** The post in flight finished, and every frame that waits posted (or refused or lapsed). */
  async drain(): Promise<void> {
    while (this.#busy && !this.#over()) {
      await new Promise((resolve) => setTimeout(resolve, FLUSH_MS / 5));
    }
    while (this.outbox.pending > 0 && !this.#over()) {
      await this.#once(null);
    }
  }

  /** Every frame, then the end with the last of them, until taken, refused or lapsed. */
  async finish(exitCode: number): Promise<void> {
    for (;;) {
      if (this.#over()) {
        return;
      }
      if (this.holding || this.#busy) {
        await new Promise((resolve) => setTimeout(resolve, FLUSH_MS));
        continue;
      }
      const last = this.outbox.peek().length === this.outbox.pending;
      if (await this.#once({ exit_code: exitCode }) === "taken" && last) {
        return;
      }
    }
  }
}
