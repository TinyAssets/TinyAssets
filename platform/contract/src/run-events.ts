/**
 * A run's events (ADR-034 decision 10; `engines-replan.md` §2.2): the engine's own JSON
 * stream, read by its source record's matchers (`engine.events`), as data.
 *
 * The in-VM runner posts each event it reads as `{seq, at, event}`, `event` the
 * CLI's raw JSON. The VM is untrusted, so the object classifies each event itself, by the
 * run's record, and frames it for the owner's app sockets as `{v, run, seq, at, kind,
 * event}`. `kind` is the first of the record's matchers the event meets, in this order:
 * `error`, `result` (its `final_text`), `init` (its `session_id`), `tool_call`, `usage`;
 * else `event`. The record's matchers name no text deltas or tool results, so those arrive
 * as `event` until a record matches them.
 *
 * What an event changes durably is read here too, once, by the same matchers: the
 * conversation's session id (`init`), the run's answer (`final_text`, of a list of blocks its
 * text blocks' alone; cut, when the runner cut it to fit a frame, its `ta_cut`), whether the
 * engine said that answer finished (`finished`; the two read together by `answerAfter`) and
 * whether it sends its model a request (`request`; the runner's `quiet` reads the two between
 * them), its first error,
 * and whether the engine stopped at a tool call it deferred (`deferred`: Claude Code's
 * `defer`, the turn ended `tool_deferred`), which a resume of its session answers, and whether
 * the vendor refused it for its own rate limit, quota or billing (`vendor_limit`, ADR-034
 * decision 7), with the reset the vendor stated, if any. An engine that reports a failed call
 * and then retries it itself says so (`retry`), which withdraws that error: only a call it gave
 * up on fails the run.
 */
import { RESET_LATEST_S, SESSION_ID_CHARS } from "./limits.ts";
import { Refusal } from "./refusal.ts";

/**
 * One event matcher, as a source record's `engine.events` holds it: an event whose fields at
 * `match` equal those values (null a field that is present and null, as Claude Code's main
 * thread's `parent_tool_use_id`), and whose fields at `pattern` are text those regular
 * expressions find (case-insensitive: an engine that reports a limit only in prose), read at
 * `path`.
 */
export interface EventMatcher {
  readonly match: Readonly<Record<string, string | number | boolean | null>>;
  readonly pattern?: Readonly<Record<string, string>>;
  /** A dotted path into the event; empty for the event itself. */
  readonly path: string;
  /**
   * A match's value continues the answer before it while that answer is unfinished, with no
   * `finished` word since it (`answerAfter`): a streamed text (Gemini's deltas), or a message
   * its engine prints a block at a time and continues past its model's output cap (Claude
   * Code's). Without it, each match is a new answer.
   */
  readonly accumulate?: true;
}

/** How the runner reads the engine's stream (ADR-034 decision 10), and the object its events. */
export interface EngineEvents {
  readonly format: "jsonl" | "json";
  readonly session_id: readonly EventMatcher[];
  readonly final_text: readonly EventMatcher[];
  readonly error: readonly EventMatcher[];
  readonly usage: readonly EventMatcher[];
  readonly tool_call: readonly EventMatcher[];
  /**
   * The engine's word that its answer finished: its turn's end, or its model's own stop. An
   * answer read with none at or after it was cut short (`answerAfter`): its model's
   * output cap stopped it, or its CLI exited before its output drained.
   */
  readonly finished: readonly EventMatcher[];
  /**
   * The engine's word that it sends its model a request: a `finished` word before it no
   * longer stands for a pause between its model's requests (the runner's `quiet`).
   */
  readonly request: readonly EventMatcher[];
  /**
   * The engine's stop at a tool call its pre-tool hook deferred, the call left pending in its
   * session for a resume (none for an engine that cannot defer).
   */
  readonly deferred: readonly EventMatcher[];
  /**
   * The vendor's refusal for its own rate limit, quota or billing (ADR-034 decision 7), its
   * `path` at the reset it states, in seconds since the epoch; a matcher whose path reads no
   * number states none.
   */
  readonly vendor_limit: readonly EventMatcher[];
  /**
   * The engine's own retry of the call whose error it reported last (pi's `auto_retry_start`),
   * which withdraws that error: the call has not failed yet (none for an engine that reports
   * only the error it gave up on).
   */
  readonly retry: readonly EventMatcher[];
}

export const FRAME_VERSION = 1;

/**
 * The runner's events post, bounded so the relay's memory guard counts every post the
 * object may hold at once (`memory-bound.test.ts`): each
 * run's runner posts on its own, one post at a time, so as many posts as the tier's top
 * runs may be in flight. Each post's body at most `EVENTS_BODY_MAX` bytes, at most
 * `EVENT_FRAMES_MAX` frames, each frame's JSON at most `FRAME_UNITS_MAX` UTF-16 code units.
 * Technical ceilings of the isolate's memory; a CLI event longer than a frame may be is the
 * runner's to cut, marked, before it posts it, the engine's own transcript keeping
 * the whole, and a busy CLI's events go in more posts, not bigger ones.
 */
export const EVENTS_BODY_MAX = 65_536;
export const EVENT_FRAMES_MAX = 64;
export const FRAME_UNITS_MAX = 32_768;

/**
 * The runners' events posts the object holds at once, whatever the tier:
 * one more is answered `events_busy` (503, `Retry-After`) and its runner posts it again. A
 * technical ceiling of the isolate's memory, sized so the memory guard fits its budget; no
 * run is refused, a post only waits.
 */
export const EVENTS_IN_FLIGHT = 8;
export const EVENTS_BUSY = "events_busy: the object holds as many runner posts as it may";
/**
 * Another batch of the run committed between an events post's two units, so the reply its
 * first unit placed in R2 is not the one its settle would post: refused, written nothing,
 * and posted again (503, as `EVENTS_BUSY`), so no reply is lost.
 */
export const EVENTS_RACED = "events_raced: another batch of this run landed first";

/** The count of events posts the object holds, refusing one past `EVENTS_IN_FLIGHT`. */
export class PostGate {
  #held = 0;

  get held(): number {
    return this.#held;
  }

  /** Hold one more post, or refuse it `EVENTS_BUSY`. */
  enter(): void {
    if (this.#held >= EVENTS_IN_FLIGHT) {
      throw new Refusal("events_busy", EVENTS_BUSY);
    }
    this.#held += 1;
  }

  leave(): void {
    this.#held -= 1;
  }
}

/** Whether an events post is within its frame bounds (the doors' and the object's check). */
export function eventsBounded(body: unknown): boolean {
  const frames = typeof body === "object" && body !== null
    ? (body as { frames?: unknown }).frames : undefined;
  return Array.isArray(frames) && frames.length <= EVENT_FRAMES_MAX
    && frames.every((frame) => (JSON.stringify(frame) ?? "").length <= FRAME_UNITS_MAX);
}
export const FRAME_KINDS = Object.freeze(["error", "result", "init", "tool_call", "usage",
                                          "event"] as const);
export type FrameKind = (typeof FRAME_KINDS)[number];

/** A frame as the object relays it. */
export interface Frame {
  readonly v: typeof FRAME_VERSION;
  readonly run: string;
  readonly seq: number;
  readonly at: number;
  readonly kind: FrameKind;
  readonly event: unknown;
}

/** The value at a dotted path, or undefined; the empty path is the event itself. */
export function valueAt(event: unknown, path: string): unknown {
  if (path === "") {
    return event;
  }
  let at: unknown = event;
  for (const part of path.split(".")) {
    if (typeof at !== "object" || at === null || Array.isArray(at)
        || !Object.hasOwn(at, part)) {
      return undefined;
    }
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

/** The flags a matcher's `pattern` is read with, as the record check compiles it. */
export const PATTERN_FLAGS = "iu";

/** Whether `event` has each of the matcher's fields at its value, and its text at each pattern. */
export function meets(event: unknown, matcher: EventMatcher): boolean {
  return Object.entries(matcher.match).every(([path, value]) => valueAt(event, path) === value)
    && Object.entries(matcher.pattern ?? {}).every(([path, pattern]) => {
      const text = valueAt(event, path);
      return typeof text === "string" && new RegExp(pattern, PATTERN_FLAGS).test(text);
    });
}

/** The first of `matchers` the event meets, or undefined. */
function first(matchers: readonly EventMatcher[], event: unknown): EventMatcher | undefined {
  return matchers.find((matcher) => meets(event, matcher));
}

/**
 * `pointer`, a JSON Pointer (RFC 6901: `""` the whole value, each reference token after a `/`),
 * with `key` as one more token, its `~` and `/` written `~0` and `~1`, so every key, a dotted or
 * an empty one too, has its own pointer. How the runner names a value it cut (`ta_cut`) and
 * how a read names the values it read.
 */
export function pointerTo(pointer: string, key: string | number): string {
  return `${pointer}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/**
 * The text at `path` in `event`, and the pointers it was read from: a string as it is; a list
 * of blocks, the `text` of each block that has one, joined (a block with none, as pi's
 * reasoning, tool call and image blocks, is no text: pi-ai 1.6.0's `dist/types.d.ts`); anything
 * else as its JSON. Null for none.
 */
function textAt(event: unknown, path: string): { text: string; from: string[] } | null {
  const value = valueAt(event, path);
  if (value === undefined || value === null) {
    return null;
  }
  const at = path === "" ? "" : path.split(".").reduce(pointerTo, "");
  if (typeof value === "string") {
    return { text: value, from: [at] };
  }
  if (Array.isArray(value) && value.every((block) => typeof block === "object" && block !== null
                                          && !Array.isArray(block))) {
    const texts = value.flatMap((block: { text?: unknown }, i) => typeof block.text === "string"
      ? [{ text: block.text, from: pointerTo(pointerTo(at, i), "text") }] : []);
    return { text: texts.map((each) => each.text).join(""), from: texts.map((each) => each.from) };
  }
  return { text: JSON.stringify(value), from: [at] };
}

/**
 * Whether the runner cut a value of `event` to fit it in a frame at, above or under one of
 * `pointers`: its `ta_cut`, each cut value's pointer to its length before
 * (`sandbox/runner/core/frames.ts` `fitted`; `""`, the whole event's, cut to its head).
 */
function cutUnder(event: unknown, pointers: readonly string[]): boolean {
  const within = (outer: string, inner: string) =>
    inner === outer || inner.startsWith(`${outer}/`);
  return cutOf(event).some((at) => pointers.some((read) => within(at, read) || within(read, at)));
}

/** The pointers of what the runner cut of `event` (its `ta_cut`'s keys), or none. */
function cutOf(event: unknown): string[] {
  const cut = typeof event === "object" && event !== null && !Array.isArray(event)
    ? (event as { ta_cut?: unknown }).ta_cut : undefined;
  return typeof cut === "object" && cut !== null && !Array.isArray(cut) ? Object.keys(cut) : [];
}

/**
 * The longest string a matcher's `match` may name (the record check's bound), so the head of an
 * event cut whole keeps whole every string one could equal (`fitted`'s `kept`).
 */
export const MATCH_TEXT_MAX = 128;

/**
 * The dotted paths `events`' `final_text` matchers match on, but `type`, which every head
 * keeps: an event cut whole to its head keeps its value at each (`fitted`'s `kept`), so it is
 * read as an answer lost only where it could have been one (`answerLost`).
 */
export function answerFields(events: EngineEvents): string[] {
  return [...new Set(events.final_text.flatMap((matcher) => Object.keys(matcher.match)))]
    .filter((path) => path !== "type");
}

/**
 * Whether `event` was cut whole to its head (`ta_cut` at `""`, `fitted`) and a `final_text`
 * matcher may have met it: its own `type` the head's, and its value at each other path its
 * head's `kept` value there (`answerFields`), its `pattern` taken as met (the text it reads is
 * cut). A head with no `kept` (an older runner's) keeps its `type` alone, so a matcher may have
 * met it unless its own `type` is another. Its answer, if it was one, is lost.
 */
function answerLost(events: EngineEvents, event: unknown): boolean {
  if (!cutOf(event).includes("")) {
    return false;
  }
  // `cutOf` holds a key only of an object, so `event` is one before its fields are read.
  const { type, kept } = event as { type?: unknown; kept?: unknown };
  const known = typeof kept === "object" && kept !== null && !Array.isArray(kept)
    ? kept as Record<string, unknown> : null;
  return events.final_text.some((matcher) => Object.entries(matcher.match).every(
    ([path, value]) => path === "type" ? value === type
      : known === null || (Object.hasOwn(known, path) && known[path] === value)));
}

/**
 * A session id a conversation keeps and a resume hands back to its CLI: 1 to
 * `SESSION_ID_CHARS` printable ASCII characters, no space (`conversations.session_id`'s
 * CHECK); no `/` or `*`, which would reach past its own files in the engine's store
 * (`resume_paths`); no leading `-`, which the CLI would read as a flag. The VM is untrusted,
 * so the owner keeps no other: an event's id is read as it names it (`readEvent`), and the
 * owner and the desktop's runner hold it to this shape. The sandbox's runner resumes by it
 * unchecked, or refuses it where its resume goes through `resume_paths`; either way the owner
 * refuses the run.
 */
export const SESSION_ID = new RegExp(`^(?!-)[!-)+-.0-~]{1,${SESSION_ID_CHARS}}$`);

/** What one event is, by its record's matchers. */
export interface Read {
  readonly kind: FrameKind;
  /** The session id it names (`init`), if any. */
  readonly session_id: string | null;
  /**
   * The result text it carries, whether the matcher accumulates it, and whether the runner cut
   * it to fit a frame.
   */
  readonly text: { readonly value: string; readonly accumulate: boolean;
                   readonly cut: boolean } | null;
  /** The error it reports. */
  readonly error: string | null;
  /** Whether it is the engine's word that its answer finished. */
  readonly finished: boolean;
  /** Whether it is the engine's word that it sends its model a request. */
  readonly request: boolean;
  /** Whether it is the engine's stop at a deferred tool call. */
  readonly deferred: boolean;
  /** The vendor's limit it reports, and the reset the vendor stated (seconds), or null. */
  readonly vendor_limit: { readonly reset: number | null } | null;
  /** Whether it is the engine's own retry of the call it last reported failed. */
  readonly retry: boolean;
}

/**
 * The reset a vendor's limit event states at `path`: a count of seconds a `Date` holds
 * (`RESET_LATEST_S`), else null. The VM is untrusted.
 */
function resetAt(event: unknown, path: string): number | null {
  const reset = valueAt(event, path);
  return typeof reset === "number" && Math.abs(reset) <= RESET_LATEST_S ? reset : null;
}

/** `event`, read by `events`. */
export function readEvent(events: EngineEvents, event: unknown): Read {
  const error = first(events.error, event);
  const limit = first(events.vendor_limit, event);
  const result = first(events.final_text, event);
  const init = first(events.session_id, event);
  const kind: FrameKind = error !== undefined ? "error" : result !== undefined ? "result"
    : init !== undefined ? "init" : first(events.tool_call, event) !== undefined ? "tool_call"
      : first(events.usage, event) !== undefined ? "usage" : "event";
  const session = init === undefined ? undefined : valueAt(event, init.path);
  const text = result === undefined ? null : textAt(event, result.path);
  // An answer cut whole is no answer: a run's earlier text never stands for it.
  const lost = answerLost(events, event);
  return {
    kind,
    session_id: typeof session === "string" && session.length > 0 ? session : null,
    text: lost ? { value: "", accumulate: false, cut: true } : text === null ? null
      : { value: text.text, accumulate: result?.accumulate === true,
          cut: cutUnder(event, text.from) },
    error: error === undefined ? null
      : textAt(event, error.path)?.text ?? "the engine reported an error",
    finished: first(events.finished, event) !== undefined,
    request: first(events.request, event) !== undefined,
    deferred: first(events.deferred, event) !== undefined,
    vendor_limit: limit === undefined ? null : { reset: resetAt(event, limit.path) },
    retry: first(events.retry, event) !== undefined,
  };
}

/**
 * A run's answer as its events read so far: its text (null, none yet), whether the runner cut
 * any of it, and whether it stands unfinished, its engine's word that it finished not read since.
 */
export interface Answer {
  readonly text: string | null;
  readonly cut: boolean;
  readonly unfinished: boolean;
}

export const NO_ANSWER: Answer = Object.freeze({ text: null, cut: false, unfinished: false });

/**
 * The answer after `read`, from `before`. An answer read continues the one before when its
 * matcher accumulates and that one is unfinished, else it is a new answer; it leaves the answer
 * unfinished until the engine's word that it finished, in the same event or a later one (its
 * record's `finished`). The run and the route probe read an answer by it alike.
 */
export function answerAfter(before: Answer, read: Read): Answer {
  const unfinished = !read.finished && (read.text !== null || before.unfinished);
  if (read.text === null) {
    return { ...before, unfinished };
  }
  const continued = read.text.accumulate && before.unfinished;
  return { text: continued ? `${before.text ?? ""}${read.text.value}` : read.text.value,
           cut: read.text.cut || (continued && before.cut), unfinished };
}

/**
 * The code a run settles with when it failed and its engine reported the vendor's refusal for
 * its own rate limit, quota or billing (its record's `vendor_limit` matcher, ADR-034 decision
 * 7), as every client reads it: the canary waits on one whose vendor stated its reset
 * (`deploy/canary.ts`). The run keeps that its engine reported it (`runs.limited`).
 */
export const VENDOR_LIMIT = "vendor_limit";

/**
 * The runner's refusals of a run before its CLI starts, the codes of its `ta.refused` frame
 * (`sandbox/runner/core/guards.ts`; a device's, `desktop/runner/run.ts`): the object repeats a
 * frame's code only when it is one of these (`owner/src/runs.ts`), since the VM is untrusted.
 * A device's are its state changed after its report placed the run there (a hook it does not
 * carry, an engine no longer installed, an agent its files do not hold yet, a runner that can
 * no longer keep runs to their own paths, `device_unconfined`), or a run's rule
 * files changed while its CLI ran there (`rules_altered`, `desktop/runner/fence.ts`). Either
 * place's: a skill of the agent's whose frontmatter names what its engine would run outside
 * the owner's rules, or that can't be read (`skill_refused`, `sandbox/runner/core/plugin.ts`).
 */
export const RUN_REFUSALS = Object.freeze(["instructions_shadowed", "engine_settings_refused",
                                           "instructions_too_large", "project_env_refused",
                                           "device_hooks_owed", "engine_not_installed",
                                           "agent_missing", "rules_altered",
                                           "skill_refused", "device_unconfined"] as const);
export type RunRefusalCode = (typeof RUN_REFUSALS)[number];

/**
 * A device's runner's word that TinyAssets quit there (`desktop/runner/device.ts` `stop`), put
 * in each live run's frames before it is stopped: the object keeps it on a device's run alone
 * (`DEVICE_QUIT`), since a VM's runner never quits so. No CLI can send it: a CLI's line typed
 * `ta.…` is refused as `ta.cli_refused` (`sandbox/runner/core/frames.ts`).
 */
export const QUIT_FRAME = "ta.quit";

/**
 * The directories whose files a run's definition refusal reads: its cwd, then each ancestor
 * up to `workspace`, the nearest first.
 */
export function definitionDirs(workspace: string, cwd: string): string[] {
  const dirs = [cwd];
  for (let dir = cwd.slice(0, cwd.lastIndexOf("/")); dir === workspace
       || dir.startsWith(`${workspace}/`); dir = dir.slice(0, dir.lastIndexOf("/"))) {
    dirs.push(dir);
  }
  return dirs;
}
