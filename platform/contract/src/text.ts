/** Text and byte rules every Worker reads. */
import { AGENT_ID_CHARS, PRINCIPAL_CHARS } from "./limits.ts";
import { Refusal } from "./refusal.ts";

/** Characters Python's `str.isprintable()` refuses: other, and separators but the space. */
const NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]|[^\P{Zs} ]/u;

/** A text's length in code points, not UTF-16 units. */
export function codePoints(value: string): number {
  let count = 0;
  for (const _ of value) {
    count++;
  }
  return count;
}

/**
 * UTF-8's widths past ASCII's one byte: a character below U+0800 takes two bytes, the rest of
 * the BMP three (a lone surrogate too, written as U+FFFD), a surrogate pair's character four.
 */
export const UTF8_BYTES = Object.freeze({ below800: 2, bmp: 3, pair: 4 });

/** Below this many UTF-16 units, a count by hand is the fastest (measured in Node 22). */
const COUNTED_UNITS = 4096;
/** The window a longer text is encoded through, a piece at a time, and let go. */
const WINDOW_BYTES = 64 * 1024;

/**
 * The UTF-8 bytes of `text`, a lone surrogate as U+FFFD (3), as `TextEncoder` makes them,
 * without holding them: a short text counted by hand, a longer one encoded through one
 * window of at most 64 KiB, so a 16 MiB body costs the window, not its own bytes again.
 * Measured in Node 22 against encoding whole and against counting by hand: the hand count
 * itself below 4 Ki units, faster than it above, and past about 40 Ki units faster than
 * both (16 MiB of ASCII in about 1 ms, against 8 to 11 ms whole and 20 to 30 ms by hand).
 * From about 4 to 40 Ki units of ASCII it is microseconds slower than encoding whole (up to
 * 9 times as long).
 */
export function utf8Bytes(text: string): number {
  if (text.length < COUNTED_UNITS) {
    let bytes = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c < 0x80) {
        bytes += 1;
      } else if (c < 0x800) {
        bytes += UTF8_BYTES.below800;
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length
                 && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
        bytes += UTF8_BYTES.pair;
        i++;
      } else {
        bytes += UTF8_BYTES.bmp;
      }
    }
    return bytes;
  }
  const encoder = new TextEncoder();
  const window = new Uint8Array(Math.min(WINDOW_BYTES, UTF8_BYTES.bmp * text.length));
  let bytes = 0;
  for (let rest = text; rest.length > 0;) {
    const { read, written } = encoder.encodeInto(rest, window);
    bytes += written;
    rest = rest.slice(read);
  }
  return bytes;
}

/**
 * A strict UTF-8 decoder: malformed bytes throw. `keep` leaves a leading byte-order mark in
 * the text, as a stored file's bytes are read back verbatim (Fact 9); `strip` drops it, as a
 * parser reads a body, a name or a document.
 */
export function utf8Decoder(bom: "keep" | "strip"): TextDecoder {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: bom === "keep" });
}

/** `bytes` as strict UTF-8 (`utf8Decoder`), whole. */
export function utf8Text(bytes: ArrayBuffer | ArrayBufferView, bom: "keep" | "strip"): string {
  return utf8Decoder(bom).decode(bytes);
}

export function isPrintable(value: string): boolean {
  return !NOT_PRINTABLE.test(value);
}

/** The widest `SOURCE_ID`, an engine's or a source's id. */
export const SOURCE_ID_CHARS = 64;
/**
 * A model source record's id, which a connection names its source by (`connections.ts`)
 * and owner policy keys a source's ceilings by (`models.sources`, `policy-document.ts`), so
 * a source's ceilings outlive any one connection of it.
 */
export const SOURCE_ID = new RegExp(`^(?=.{1,${SOURCE_ID_CHARS}}$)[a-z0-9][a-z0-9_.-]*$`);

/**
 * One of the owner's agents: its directory's name under `/workspace/agents/`, which its runs,
 * its ledger identity and an action rule's `agent` name it by (`policy-document.ts`), at most
 * `AGENT_ID_CHARS`.
 */
export const AGENT_ID = new RegExp(`^(?=[A-Za-z0-9])[A-Za-z0-9._-]{1,${AGENT_ID_CHARS}}$`);

/**
 * The owner's default agent, the starter's package: the one a grant is until the owner names
 * another, the owner's own calls act as, and the app's New agent picker lists first. Frozen:
 * the owner's schema spells it (the frozen-bounds guard holds the two equal).
 */
export const MAIN_AGENT = "main";

/** An agent's id (`AGENT_ID`), or refused `invalid`. */
export function agentId(value: unknown): string {
  if (typeof value !== "string" || !AGENT_ID.test(value)) {
    throw new Refusal("invalid", `an agent id is 1 to ${AGENT_ID_CHARS} letters, digits, dots, ` +
                      "dashes and underscores");
  }
  return value;
}

/**
 * A variable name shaped like a credential, an endpoint or a proxy: a source record's own
 * variables, which every run carries, are never one, so nothing credential-shaped is set but a
 * key run's own placeholder (`sandboxEnv`); the runner refuses a run whose agent's files set
 * one (`sandbox/runner/core/guards.ts`); and the agent's own MCP servers are never given one
 * (`agent-definition.ts`): their credentials come through a connection.
 */
export const CREDENTIAL_NAME =
  /(?:^|_)(?:API_?KEY|KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|AUTH|BASE_URL|ENDPOINT|PROXY)(?:_|$)/;

/**
 * Whether `list` (variable names and `PREFIX_*` patterns, as a source record's
 * `forbid_env` holds them) names `name`.
 */
export function forbids(list: readonly string[], name: string): boolean {
  return list.some((entry) => entry.endsWith("*") ? name.startsWith(entry.slice(0, -1))
    : entry === name);
}

/** A request's text `what`: 1 to `max` printable characters, or refused `invalid`. */
export function printable(value: unknown, max: number, what: string): string {
  if (typeof value !== "string" || !value || codePoints(value) > max || !isPrintable(value)) {
    throw new Refusal("invalid", `${what} is 1 to ${max} printable characters`);
  }
  return value;
}

/** A collection's, a row's or a writer's name, or a history op, in code points. */
export const NAME_CHARS = 256;

/**
 * A caller's own id for a request it may retry, in code points: a proposal's `request_id` and
 * a message's `client_message_id`, each kept beside what it names (`owner/src/policy.ts`,
 * `owner/src/ledger.ts`).
 */
export const RETRY_KEY_CHARS = 128;

/** A collection, row or writer name: 1 to `NAME_CHARS` printable characters. */
export function name(value: unknown, what: string): string {
  return printable(value, NAME_CHARS, what);
}

/** An owner or caller: trimmed, 1 to `PRINCIPAL_CHARS` printable characters. */
export function principal(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()
      || codePoints(value) > PRINCIPAL_CHARS || !isPrintable(value)) {
    throw new Refusal("invalid", "invalid owner principal");
  }
  return value;
}
