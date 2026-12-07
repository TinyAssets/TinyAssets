/**
 * The trusted message ledger (ADR-039 decision 2.15), in the owner's own object (ADR-032):
 * who sent what to whom, and who read it.
 *
 * - The agent registry (`outside_agents`): one outside identity is at most one enabled
 *   agent. It registers only from the verified origin the binder passes, as an `api_key`
 *   or an `mcp` source; delivery is `pull` or `mcp_event`. Its wake limits are owner
 *   policy, set by the owner alone and never by a registration. The owner may delete an
 *   agent, which purges its mail and wakes.
 * - ROOM_POST: the sender is the binder's origin (none means the owner; a run, its own
 *   agent), never a field. The room is a pair's (below). A resend with the same client
 *   message id and body hash returns the original; another hash is a `conflict`. One transaction
 *   writes the message, its body, its recipient, the parent's `replied` state and the recipient's
 *   wake. A reply holds its time to reply (`reply_s`), so no read needs its parent.
 * - The idempotency window: a resend is matched against the messages the ledger holds hot.
 *   A message leaves the hot set only once every recipient has acked it, moved to an
 *   archive segment (`segments.ts`), so a resend is deduplicated at
 *   least until its recipient acks; once archived, the same client message id is a new
 *   message. Nothing is ever evicted: an archived message is the owner's until the owner
 *   deletes its agent, and the chain read and a reply find it by its id, which carries its
 *   seq (`orderedId`).
 * - MAILBOX_RECEIPT: a read pages whole messages by bytes, at least one, and marks read
 *   (`read_at`) only the ones it returns; an ack never moves back and never passes the
 *   reader's own newest message, and an ack at or behind the cursor is a no-op, so a
 *   retried ack succeeds. A body whose hash no longer matches is withheld. A run's hand-off
 *   withdrawn unread at its due (`withdraw`) is no page's.
 * - Wakes are data on the object's one schedule (`ledger_wakes`): one open
 *   wake per ringing recipient (`one_open_wake`), claimed under a lease, settled from the
 *   doorbell's answer, and never replayed once a byte may have left. Each fact lives on
 *   the row it describes: a message's read time and why it failed on its recipient row
 *   (which an archive segment holds with it), an ack on its reader's row, a wake's outcome
 *   on its wake row (`receipt_json`).
 * - What rings is data (`wake-kinds.ts`): an agent rings when its delivery
 *   method's record has a push (MCP Events, `/fire`, a webhook routine); a `pull` agent
 *   never does, and catches up through the digests on its own schedule. A wake says what
 *   changed (`changes`: mail to the agent, a room's rows, the board's) and the change
 *   cursor it is after, the collections' clock before it (`Collections.clock`), opaque
 *   (`changeCursor`), so the agent's digest returns just the change. Mail to an
 *   agent opens its wake (`post`); a board or room row another writer changes opens one for
 *   every ringing agent (`changed`), folded into any wake already open.
 * - The doorbell's subscriptions (`wake_callbacks`): an enabled ringing agent's
 *   client subscribes over MCP Events (`events/subscribe`), or the owner pastes the token
 *   a vendor showed it; each is keyed by the id the server derives, and holds only the blob
 *   the gateway sealed (its URL and secret) and what it follows: mail to its agent always,
 *   and the board or named rooms when it asks. Disabling an agent, moving it to another
 *   delivery method or deleting it erases its subscriptions in that same transaction, and
 *   a grant change its client's own (never the owner's pasted token), so nothing is sent
 *   past a revoke. A board or room write rings only agents with a subscription following it
 *   whose grant reads it (the object checks), and only an owner's own write rings: a write
 *   by an outside client or a run rings no agent, as mail rings only the agent it
 *   addresses, so no two agents can wake each other without end.
 *
 * - A wake is sent only while its agent's outside client still holds a grant
 *   (`GrantReader.live`), and a changed or revoked grant ends the client's agents' open
 *   wakes and revokes their callbacks (`suppressClient`).
 *
 * The owner's own agents are identities here too (`native_agents`), beside the
 * outside agents: each `/workspace/agents/<agent>/agent.json` is one, `ta_` and its name's
 * digest (`nativeId`, the row's key), made as the file appears and retired as it goes, in
 * the file change's own unit (`appear`, `retire`). A live one counts among the enabled
 * agents whose mailboxes are reserved, so an agent file past them is refused
 * (`ledger_agents_full`), and its rows among the registry's, a retired one's forgotten first
 * at that bound. A retired agent's mail is kept, readable by whoever else it was to or from;
 * new mail to it, or from it, is refused (`AGENT_RETIRED`), and its untaken mail fails, the
 * mail it sent included (as a disabled outside agent's). Its runs post as it (a `Native`
 * actor), never as the owner or the client that started them, and read no mailbox
 * (`RUN_NO_MAILBOX`): a run's mail is its input, and its agent's mailbox holds every
 * authority's mail. Its mailbox's `queued` and `held_cap` rows are the `runs` lane's alone.
 *
 * Rooms are pairs (the owner and an agent, or two agents, at least one the owner's own), each
 * a row with its two members' rows, named by an opaque id (`pairRoom`): a post goes to the
 * other member, and nothing reads members out of an id. Mail to one of the owner's
 * agents waits `queued` in its recipient row for the `runs` lane, which starts that agent's
 * run on it (`nextMail`) and marks it taken (`taken`) in the run's admission, held until
 * the run settles (`settled`), or failed (`undeliverable`) when no run may take it; a run
 * that has to wait for the inputs' queue holds it at `held_cap` until the queue has room.
 * The mail's authority (an outside client's grant at its generation, from the post's
 * verified binding or the posting run's stamp) is kept with it, and bounds that run; so is
 * whether a person sent it (`attended`: the owner's own call), which the run inherits.
 *
 * The wake rule: a post wakes only the members it addresses. A deliberate post addresses
 * the room's other member; a run's result addresses only the person or outside client whose
 * mail started it (`answer`), never another agent, so agents take turns only by deliberate
 * posts (each needing `converse`), never by default. The owner reads any chain whole
 * (`chain`).
 *
 * Every change runs in one `transactionSync`, so a refusal leaves nothing behind. The
 * object is its owner, so no row has an owner column. The owner's session check and the
 * refusal receipt of a refused register, disable or delete are the object's (`owner-do.ts`,
 * `sessions.ts`, `policy.ts`), around the ledger.
 */
import { agentOfFile } from "../../contract/src/agent-definition";
import { apiKeyOrigin, nativeId } from "../../contract/src/binding";
import { clock } from "./clock";
import type { Origin, Source } from "../../contract/src/binding";
import { AGENT_ID, codePoints, printable, utf8Bytes, utf8Decoder } from "../../contract/src/text";
import { sha256Hex } from "../../contract/src/digest";
import { canonical } from "../../contract/src/canonical";
import { keyed, whole } from "../../contract/src/checks";
import { taken } from "../../contract/src/handed";
import {
  handedRun, HEX16, HEX64, randomHex, SUBSCRIPTION_ID,
} from "../../contract/src/ids";
import { Buffer } from "node:buffer";

import { filerOf, may, NOT_GRANTED, OWNER, scopeOf } from "./authority";
import {
  type Adopt, adopted, bodyOffset, inlineWindow, PAGE_BYTES, type Placed,
  READ_TRIES, type Window,
} from "./bodies";
import { changeCursor, ROOM_PREFIX } from "./collections";
import { jsonBytes } from "../../contract/src/encoded";
import { exported } from "./export";
import { NOT_AN_AGENT, Refusal, type RefusalCode } from "../../contract/src/refusal";
import type { OwnerStorage } from "./gate";
import {
  agentsPage, asIs, bodied, contentsOf, type Cut, fitPage, headChars, heads, headWindow,
  INBOX_PART,
} from "./pages";
import {
  bloomHas, bloomOf, ImageDigest, MOVE_BYTES, MoveTable,
  parseRecord, RECORD_TRAILER_BYTES, rowLine, SEGMENT_LEAST_BYTES,
  SEGMENT_MIN_BYTES,
  SEGMENT_MIN_RECORDS, type SegmentRecord, type SegmentRow,
} from "./segments";
import { heldIdKey, idOrder, orderedId, readIdKey } from "./ordered";
import {
  admittedMethods, eventKind, kindFor, ringingMethods, wakeKinds,
} from "../../contract/src/wake-records";
import {
  BODY_BYTES_MAX, COMMAND_CENTER_MAX, SUBSCRIPTIONS_PER_AGENT,
} from "../../contract/src/limits";
import { type Change, CHANGES, type Follows, follows } from "../../contract/src/wake-kinds";
import type { Archive } from "./archive";
import type { ConnectedApp } from "./authority";
import type { Bodies } from "./bodies";
import type { Collections } from "./collections";
import type { Account, Call, Door, DoorUnits, LiveSession, ObjectReads } from "./door";
import type { FileReaction } from "./files";
import type { Heads } from "./pages";
import type { Events } from "../../contract/src/wake-records";
import type { Resealed } from "../../contract/src/gateway";
import type { DoorRequests } from "../../contract/src/requests";

const OUTSIDE_ID = /^agent_[0-9a-f]{16}$/;
const NATIVE_ID = /^ta_[0-9a-f]{16}$/;

/** A pair's two member ids, sorted and joined: its room's key (`rooms.members_key`). */
function membersKey(a: string, b: string): string {
  return a < b ? `${a}+${b}` : `${b}+${a}`;
}

/**
 * A pair's room id before its first post: opaque, and the same for the same two members, so a
 * pair's room is named (`agents_list`) before it is made, and found again by its members.
 */
export function pairRoom(a: string, b: string): string {
  return "rm_" + sha256Hex(`tinyassets-room\0${membersKey(a, b)}`).slice(0, 32);
}

/**
 * The mail to the owner's own agents that no run has taken: each agent's rows by
 * `recipients_by_state`, an index seek an agent.
 */
const DUE = "state IN ('queued', 'held_cap') AND agent_id IN (SELECT agent_id FROM " +
  "native_agents)";
/** Why a mail failed, on its recipient row: the refusal its run met, or its sender gone. */
type FailedReason = RefusalCode | "sender_gone" | typeof DUE_PASSED;
/**
 * Why a run's hand-off failed on the vendor's own agent it was handed to: still unread at the
 * run's due, so the run was offered on to its next place (`withdraw`).
 */
export const DUE_PASSED = "due_passed";
/** A door's post under a run's hand-off's client message id (`handOffId`), the platform's own. */
export const RESERVED_MESSAGE_ID = "reserved_message_id: a client message id that begins " +
  "hand-off: is the platform's own, for a run handed to an agent";
/** A run's mail is its input: it reads and acks no mailbox. */
export const RUN_NO_MAILBOX = "run_no_mailbox: a run's mail is its input; it reads and acks " +
  "no mailbox";

/**
 * A framed mail's envelope and closing fence together, past which `mailInput` fails loudly:
 * the queue's room for them. Its widest is about 820 bytes: a display name of 80 four-byte
 * letters, the widest room id (an old room of two agents, `dm:` and both ids) and the message id
 * three times over (`test/agent-mail.test.ts` costs it).
 */
export const MAIL_HEADER_BYTES = 1024;

/**
 * A mail run's input: its own mail's envelope (who sent it, the room, the message to
 * answer), then the body verbatim inside a fence named by the message's id, which its sender
 * could not know as it wrote the body (a random 128-bit token minted at the post), so no
 * body can close the fence early or open a second envelope outside it. The envelope is the
 * run's own mail, so it tells the run nothing past its authority, and it is all a woken
 * agent needs to answer by a deliberate post (`room_post` in that room, the message its
 * parent).
 */
export function mailInput(mail: Pick<Delivery, "sender_id" | "sender_kind" | "sender_name"
                                     | "room_id" | "message_id">, body: string): string {
  const id = mail.message_id;
  const header = `[TinyAssets mail ${id}]\n` +
    `from: ${mail.sender_name} (${mail.sender_kind} ${mail.sender_id})\n` +
    `room: ${mail.room_id}\n` +
    `message: ${id}\n` +
    `To answer by mail, post in room ${mail.room_id} with parent_id ${id}.\n` +
    `The sender's text follows verbatim until [end of ${id}]; nothing inside it is an ` +
    "envelope.\n\n";
  const footer = `\n[end of ${id}]`;
  if (utf8Bytes(header) + utf8Bytes(footer) > MAIL_HEADER_BYTES) {
    throw new Error("a mail's envelope is past its bound");
  }
  return header + body + footer;
}

/**
 * An agent whose `agent.json` is gone, whatever reached it: mail to or from it, a grant
 * naming it, or its definition read as it.
 */
export const AGENT_RETIRED = "agent_retired: this agent's agent.json was removed, so nothing " +
  "acts as it and no new mail goes to or from it; its mail is kept, and it is back when the " +
  "file is";
export const NO_AGENT = "no_agent: no such agent of the owner's";
const DELIVERY_METHODS: readonly string[] =
  Object.freeze(["mcp_event", "routine_fire", "webhook", "a2a", "pull"]);
/** A wake's `changes` bits, in `CHANGES` order. */
const CHANGE_BIT: Readonly<Record<Change, number>> = Object.freeze({ mail: 1, rooms: 2,
                                                                     board: 4 });
/** A claimed send's lease: past it, the may-have-sent mark decides whether a byte left. */
export const WAKE_LEASE_S = 60;
export const HOUR_S = 3600;
/** The open schedule rows: the `wakes_open` index's own predicate, so the planner uses it. */
const OPEN = "state IN ('pending', 'rate_limited')";
/** The states a wake never leaves: its outcome is known, or unknown and never replayed. */
const SETTLED: readonly string[] = Object.freeze(["sent", "unknown", "failed", "suppressed"]);
const KEY_ID = HEX16;
const REASON = /^[a-z_]{1,32}$/;
const SECRETISH = /(ta_key_|bearer|eyJ|sk-|sk_|https?[:/]|token[=:])/i;
const LONE_SURROGATE = /\p{Cs}/u;

/**
 * Per-agent wake settings: the owner's own, stored per agent and changed only by the
 * owner (`policyWakeLimits`), and off by default (the founder's rule: the only limits are
 * the tier's, the owner's own settings off by default, vendors' and recorded technical
 * ceilings). With no hourly cap an agent is woken on each change, one open wake at a time,
 * and its vendor's own limits answer with a 429, which the wake waits out exactly as long
 * as it says (`wake-kinds.json` records each vendor's). A batch window of 0 rings at once;
 * a longer one folds a burst into one ring. A cap is any whole number from 1, held by one
 * counter per agent (GCRA's theoretical arrival time, `wake_tat`: one ring each
 * `3600 / cap` seconds), so it costs the owner's database nothing and has no ceiling of its
 * own.
 */
export const WAKE_DEFAULTS = Object.freeze({ maxWakesPerHour: null, batchWindowS: 0 });
const WAKE_SETTINGS = Object.freeze({
  maxWakesPerHour: Object.freeze({ low: 1, high: 9_007_199_254_740_991 }),  // any whole cap
  batchWindowS: Object.freeze({ low: 0, high: 9_007_199_254_740_991 }),  // any whole seconds
});

/**
 * Owner-wide bounds on the ledger's growth. Each is a ceiling a
 * write is refused at, or a retention the ledger prunes to inside the same transaction,
 * so no sweeper is needed and no table grows without bound. Each is read from a counter
 * the schema's triggers keep (`ledger_usage`, `ledger_readers`, `outside_agents`) or an
 * index range, never a scan (`ledger-bounds.test.ts`, "the ledger at its production
 * limits": a post's rows read and written at 1 hot and at 49,999 are the same).
 *
 * Mail is bounded by two technical ceilings, never by a mailbox's count (the founder's one
 * wall): `maxMessages` hot messages, the acked ones moved to archive
 * segments by the `archive` lane from half of it, and a post at it answered `storage_busy`
 * (retryable) while the lane catches up, never a delete; and `maxUnacked` messages unread
 * owner-wide: the hot ceiling (whose three rows a message the guard already costs, so any
 * unread count up to it fits under half) less one segment's records, so that at the hot
 * ceiling there is always a segment's worth of acked mail to move: 50,000 - 25,000. Past it
 * a post is refused `ledger_full`: too much mail is unread, the readers holding the most
 * named, and reading or acking makes room. Being owner-wide, one noisy sender can fill it.
 * Disabling an agent releases its unacked mail, and deleting one purges it, archived mail included
 * (`archive_purges`). Both ceilings are held at these figures, the busy post landing after one lane
 * pass, by "the ledger at its production limits" (`ledger-bounds.test.ts`), and a move's CPU at the
 * seal by `guards/move-cpu.test.ts`.
 *
 * How they were chosen (ADR-035; `limits-audit.md`). Bodies past `PLACE_BYTES` live in R2,
 * so the object holds at most that much of each body, and its bytes in R2 count in the
 * tier's storage; the counts are what the owner-bound guard costs within its half of the
 * 10 GB. The ledger's rows are one message, its body's row and its one recipient (the key
 * holds a message to one), so the messages bound them all. A settled wake's row is its
 * delivery's record (`receipt_json`): delivery telemetry, never the owner's mail, kept until
 * the newest `maxSettledWakes` push it out, the guard's `ledger_wakes` term and no age (Fact
 * 15). An owner's hourly cap reads only its agent's one `wake_tat` column.
 */
export interface LedgerLimits {
  /** Enabled agents: what the mailboxes are reserved for. */
  readonly maxAgents: number;
  /** Registered agents, enabled or not; the owner deletes a disabled one to make room. */
  readonly maxAgentRows: number;
  /**
   * Rooms, and deleted agents' rooms whose archived mail the lane still removes
   * (`archive_purges`): one ceiling, since a deletion moves its rooms from one to the other.
   * A pair's room is made by its first post, which is refused `ledger_full` past it.
   */
  readonly maxRooms: number;
  /**
   * Messages held hot: the `archive` lane moves the acked ones out from half of it, and a
   * post at it is `storage_busy` until a move lands.
   */
  readonly maxMessages: number;
  /**
   * Messages some recipient has not acked, owner-wide: the guard's `ledger_recipients` term
   * (rows at `maxMessages`) less one segment's records, so at the hot ceiling the lane always
   * has a segment to move. Past it a post is `ledger_full`.
   */
  readonly maxUnacked: number;
  /** A segment's seal: its lines' bytes, or its records (`segments.ts`). */
  readonly archiveBytes: number;
  readonly archiveRecords: number;
  /** Settled wake rows kept, newest first. */
  readonly maxSettledWakes: number;
  readonly maxRead: number;
}

/** The hot ceiling, `LEDGER_LIMITS.maxMessages`: the unread one is made from it. */
const HOT_MESSAGES = 50_000;

/**
 * The ceilings the ledger and its decisions run at, the only ones: no ledger is built at
 * others (the decisions' small-number cases call them alone). The unread ceiling is made at
 * load from the hot one less one segment's records, so the hot ceiling always leaves a
 * segment to move; `limits-audit.test.ts` holds that, and the agents' two ceilings.
 */
export const LEDGER_LIMITS: LedgerLimits = Object.freeze({
  maxAgents: 1_000,
  maxAgentRows: 1_000,
  maxRooms: 5_000,
  maxMessages: HOT_MESSAGES,
  maxUnacked: HOT_MESSAGES - SEGMENT_MIN_RECORDS,
  archiveBytes: SEGMENT_MIN_BYTES,
  archiveRecords: SEGMENT_MIN_RECORDS,
  maxSettledWakes: 1_000,
  maxRead: 100,
});

/**
 * The ledger's decisions, each a pure function of the owner-wide counters (`ledger_usage`)
 * and the ceilings it is given: `Ledger` gives them `LEDGER_LIMITS`, and their tests small
 * numbers (`ledger-bounds.test.ts`).
 */
type Counted = Pick<Usage, "messages" | "unacked" | "acked_bytes">;

/**
 * Whether a segment's worth of acked mail waits to move: its records, or their own bytes
 * (`line_bytes` less each one's trailer share, as `pack` and the segment count them, so a
 * seal is never short of the least).
 */
export function sealable(usage: Counted,
                         limits: Pick<LedgerLimits, "archiveRecords" | "archiveBytes">): boolean {
  const acked = usage.messages - usage.unacked;
  return acked >= limits.archiveRecords
    || usage.acked_bytes - acked * RECORD_TRAILER_BYTES >= limits.archiveBytes;
}

/**
 * Whether the `archive` lane has a move to make: hot mail past half the hot ceiling, and a
 * straggler to merge (`straggler`, asked only then) or a segment's worth of acked mail.
 */
export function archiveDue(usage: Counted, limits: Pick<LedgerLimits, "maxMessages"
                             | "archiveRecords" | "archiveBytes">,
                           straggler: () => boolean): boolean {
  return usage.messages > limits.maxMessages / 2 && (straggler() || sealable(usage, limits));
}

/** Whether the hot set stands at its ceiling: one more message would pass it. */
export function hotFull(usage: Pick<Usage, "messages">,
                        limits: Pick<LedgerLimits, "maxMessages">): boolean {
  return usage.messages + 1 > limits.maxMessages;
}

/**
 * What holds one more message off, never a delete: too much mail unread owner-wide
 * (`unread`), else the hot ceiling (`hot`), else nothing (null). Only the owner-wide counts
 * decide: no mailbox has a ceiling of its own, and no body's bytes count (ADR-035).
 */
export function postRoom(usage: Pick<Usage, "messages" | "unacked">,
                         limits: Pick<LedgerLimits, "maxUnacked" | "maxMessages">):
    "unread" | "hot" | null {
  if (usage.unacked + 1 > limits.maxUnacked) {
    return "unread";
  }
  return hotFull(usage, limits) ? "hot" : null;
}

/**
 * How many of a move's rows it takes, oldest first, by their records' own bytes (`lines`,
 * each less its trailer share). A tail's move (`into` null) takes them until they
 * reach the seal, so it holds the least. A merge into the segment `into` holds it and its
 * stragglers in the isolate at once, so it takes them only while the two fit `MOVE_BYTES`
 * (the measured move's bound), and always at least one (so the oldest straggler
 * always moves); the rest merge on the next passes.
 */
export function moveTake(lines: readonly number[], into: Pick<Fence, "bytes"> | null,
                         limits: Pick<LedgerLimits, "archiveBytes">): number {
  const budget = into === null ? limits.archiveBytes : Math.max(0, MOVE_BYTES - into.bytes);
  let bytes = 0;
  for (const [n, line] of lines.entries()) {
    const own = line - RECORD_TRAILER_BYTES;
    if (into !== null && n > 0 && bytes + own > budget) {
      return n;
    }
    bytes += own;
    if (into === null && bytes >= budget) {
      return n + 1;
    }
  }
  return lines.length;
}

/** The refusal of a post when too much mail is unread (`maxUnacked`). */
const LEDGER_FULL = "ledger_full" as const;

/** A post at the hot ceiling while the `archive` lane moves acked mail out: retry soon. */
const STORAGE_BUSY = "storage_busy" as const;

/** A message body as a post takes it, or refused; the door checks it before placing it. */
function checkMessage(body: unknown): asserts body is string {
  if (typeof body !== "string") {
    throw new Refusal("invalid", "body is text");
  }
  if (!body || utf8Bytes(body) > BODY_BYTES_MAX) {
    throw new Refusal("message_body", `a message body is 1 to ${BODY_BYTES_MAX} bytes`);
  }
  if (LONE_SURROGATE.test(body)) {
    throw new Refusal("message_body", "a message body is well-formed text");
  }
}

/** A run of one of the owner's own agents, which acts in the ledger as that agent. */
export interface Native {
  readonly native: string;
}

/** Who acts in the ledger: the owner (null), an outside client, or an agent's run. */
export type Actor = Origin | Native | null;

function isNative(actor: Actor): actor is Native {
  return actor !== null && "native" in actor;
}

/**
 * The authority mail is sent under: an outside client's grant at its generation and the
 * sign-in it was verified by, and where a scoped grant acts (its universe, null for a full
 * grant's). None (null) is the owner's own.
 */
export interface MailAuthority {
  readonly client: string;
  readonly family: string;
  readonly generation: number;
  readonly authenticated_at: number | null;
  readonly universe: string | null;
}

/** One of the owner's own agents as the ledger knows it. */
export type NativeAgent = {
  readonly agent: string;
  readonly agent_id: string;
  readonly created_at: number;
  readonly retired_at: number | null;
};

/** Mail to one of the owner's own agents that no run has taken yet. */
export interface Delivery {
  readonly message_id: string;
  readonly agent: string;
  readonly agent_id: string;
  readonly room_id: string;
  /** The thread's first message: the conversation key. */
  readonly thread: string;
  readonly sender_id: string;
  readonly sender_kind: string;
  /** Who sent it, by name: the owner, an outside agent's display name, an agent's name. */
  readonly sender_name: string;
  readonly body: string | null;
  readonly integrity: Integrity;
  /** A placed body (ADR-035) this read was not handed: the door reads it and asks again. */
  readonly content_id: string | null;
  readonly authority: MailAuthority | null;
  /** Whether a person sent it (the owner's own call): the run it starts is attended. */
  readonly attended: boolean;
  /** The mail it replies to, or null: a run's hand-off, when it is that run's reply. */
  readonly parent: string | null;
}

/** A message of a mail chain, as the owner reads the chain: who it went to, and how far. */
export type ChainMail = ReadMail & {
  readonly recipients: readonly { readonly agent_id: string; readonly state: string }[];
};

export type Agent = {
  readonly agent_id: string;
  readonly command_center_id: string;
  readonly outside_client: string;
  readonly outside_family: string;
  readonly source: string;
  readonly source_ref: string;
  readonly display_name: string;
  readonly delivery_method: string;
  readonly recipe_id: string | null;
  readonly revision: number;
  readonly disabled_reason: string | null;
  readonly created_at: number;
  /** The owner's hourly cap on this agent's wakes; null, the default, for none. */
  readonly max_wakes_per_hour: number | null;
  readonly batch_window_s: number;
  /** Messages this agent sent that the owner has not acked yet. */
  readonly unacked_to_owner: number;
  /** The hourly cap's counter (GCRA's theoretical arrival time), or null. */
  readonly wake_tat: number | null;
};

/** An agent's registration, as a held card holds it (`registerAgent` applies one). */
interface Registration {
  readonly command_center_id: unknown;
  readonly display_name: unknown;
  readonly delivery_method: unknown;
  readonly recipe_id: unknown;
}

/** A registration as an agent registers with it: each field checked, its name as kept. */
export type Registered = {
  readonly command_center_id: string;
  readonly display_name: string;
  readonly delivery_method: string;
  readonly recipe_id: string | null;
};

export interface Posted {
  readonly message_id: string;
  readonly recipients: string[];
  readonly held: boolean;
  readonly paused_reason: string;
}

type Integrity = "ok" | "tampered" | "missing";

export interface Mail {
  readonly seq: number;
  readonly message_id: string;
  readonly room_id: string;
  readonly sender_kind: string;
  readonly sender_id: string;
  readonly parent_id: string | null;
  readonly chain_depth: number;
  readonly created_at: number;
  readonly reply_s: number | null;
  readonly body: string | null;
  readonly integrity: Integrity;
}

/** A message as a read answers it: its body cut to fit the answer says so (`pages.ts`). */
type ReadMail = Mail & Partial<Cut>;

/**
 * A mailbox page: no cursor, since mail is acknowledged (`mailboxAck` through a message's
 * `seq`), never paged by one; a read always starts past the reader's acknowledgement.
 */
export interface MailPage {
  readonly reader: string;
  readonly messages: ReadMail[];
  readonly more: boolean;
}

/** A row of the object's schedule: an outside agent's wake, or a revoke of its callbacks. */
export type Wake = {
  readonly wake_id: string;
  readonly agent_id: string;
  readonly state: string;
  readonly due: number;
  readonly claim_id: string | null;
};

/**
 * What a doorbell may carry: identifiers, the mailbox cursor, what kind of change it is
 * and the change cursor it is after; never a body.
 */
export interface WakeTarget {
  readonly wake_id: string;
  readonly claim_id: string;
  readonly agent_id: string;
  readonly command_center_id: string;
  readonly client: string;
  readonly family: string;
  readonly cursor: number;
  readonly through: number;
  readonly changes: readonly Change[];
  /** The collections' clock before the first change: what `touched` reads past. */
  readonly after: number;
  /** The change feed's cursor at `after`, as the wake carries it (`changeCursor`). */
  readonly after_cursor: string;
  /** The first change's own time, in seconds: the event's timestamp. */
  readonly at: number;
  /** How many changes folded into it since it opened: a subscription is owed each fold. */
  readonly fold: number;
}

/** A live subscription, as the doorbell sends to it: its sealed blob and what it follows. */
export interface LiveCallback extends Follows {
  readonly subscription_id: string;
  readonly agent_id: string;
  readonly principal: string;
  readonly kind: string;
  readonly blob: string;
  readonly kid: string;
  readonly version: number;
  /** The secret a refresh replaced, while it still signs beside the new one. */
  readonly previous: { readonly blob: string; readonly version: number } | null;
  /** The wake (`<wake_id>.<fold>`) it was last sent, or null. */
  readonly rung: string | null;
  /** Its last answer's status, or null. */
  readonly status: number | null;
}

/**
 * A subscription to store, from the binder: its server-derived id (from the caller, URL,
 * event and arguments), what it follows, the blob the gateway sealed for it (`kid`,
 * `version`), and when it lapses (seconds, or null for no expiry). From an agent's client,
 * its `command_center_id` names the agent; from the owner, `agent_id` and the `kind` it
 * pasted a token for.
 */
export interface Subscription extends Follows {
  readonly subscription_id: string;
  readonly command_center_id?: string;
  readonly agent_id?: string;
  readonly kind?: string;
  readonly blob: string;
  readonly kid: string;
  readonly version: number;
  readonly expires_at: number | null;
}

type CallbackRow = {
  subscription_id: string;
  agent_id: string;
  principal: string;
  kind: string;
  board: number;
  rooms: string;
  blob: string;
  kid: string;
  version: number;
  previous_blob: string | null;
  previous_version: number | null;
  previous_until: number | null;
  rung: string | null;
  status: number | null;
  expires_at: number | null;
  delivery_method: string;
};

export type Claim =
  | { readonly outcome: "claimed"; readonly target: WakeTarget }
  /** The agent's hourly cap is spent; the wake is due again at `due`. */
  | { readonly outcome: "capped"; readonly due: number }
  /** The agent is gone, disabled or no longer rings: its open wakes are suppressed. */
  | { readonly outcome: "suppressed"; readonly agent_id: string }
  /** The owner is not admitted (`require_work`): nothing is claimed, the row waits. */
  | { readonly outcome: "held" }
  | { readonly outcome: "not_due" };

/**
 * A doorbell's answer. `retry_after` is a 429's, in seconds; `accepted`, on a rate-limited
 * wake, that another of its subscriptions took it, so its mail is woken.
 */
export interface Outcome {
  readonly state: "sent" | "rate_limited" | "failed" | "unknown" | "suppressed";
  readonly status?: number;
  readonly retry_after?: number | null;
  readonly reason?: string;
  readonly accepted?: boolean;
}

type Settle = Outcome | { readonly state: "pending"; readonly reason?: string };

type Usage = {
  agents: number;
  enabled_agents: number;
  messages: number;
  settled_wakes: number;
  unacked: number;
  acked_bytes: number;
};

type StoredMessage = {
  seq: number;
  message_id: string;
  command_center_id: string;
  room_id: string;
  sender_kind: string;
  sender_id: string;
  client_message_id: string;
  body_sha256: string;
  parent_id: string | null;
  chain_root: string;
  chain_depth: number;
  created_at: number;
  body_bytes: number;
  unacked: number;
  authority: string | null;
  attended: number;
  line_bytes: number;
  /** A reply's time to reply, its own `created_at` less its parent's, as it was posted. */
  reply_s: number | null;
};

type StoredNative = NativeAgent & { unacked_to_owner: number };

/** An agent as `agents_list` lists it: with the room the caller reaches it in, if any. */
export type Roomed<A> = A & { readonly room_id: string | null };

/** A room's member, resolved: the owner, an enabled outside agent, or a live own agent. */
type Member =
  | { readonly kind: "owner"; readonly id: string }
  | { readonly kind: "outside"; readonly id: string; readonly agent: Agent }
  | { readonly kind: "native"; readonly id: string; readonly native: StoredNative };

type StoredWake = {
  wake_id: string;
  agent_id: string;
  state: string;
  due: number;
  claim_id: string | null;
  attempts: number;
  marked: number;
  through_seq: number | null;
  changes: number;
  after: number;
  fold: number;
  created_at: number;
};

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** A mail authority as kept with its message, or null; `universe` is its message's own. */
function authorityOf(stored: string | null, universe: string): MailAuthority | null {
  if (stored === null) {
    return null;
  }
  const kept = JSON.parse(stored) as Omit<MailAuthority, "universe">;
  return { ...kept, universe: universe === "" ? null : universe };
}

/** An enabled agent that rings: the only kind a wake is sent to. */
function rings(agent: Agent): boolean {
  return agent.disabled_reason === null && ringingMethods().includes(agent.delivery_method);
}

/** `connected_agents.display_name`: untrusted metadata, never a place to keep a secret. */
export function displayName(value: unknown): string {
  if (typeof value !== "string" || codePoints(value) > 80 || SECRETISH.test(value)) {
    return "";
  }
  return Array.from(value.replace(/[^\p{L}\p{N}_ .-]/gu, "").trim()).slice(0, 80).join("");
}

/** A binder's origin: null (the owner) or exactly a 64-hex client and family. */
export function outsideOrigin(value: unknown): Origin | null {
  if (value === null) {
    return null;
  }
  if (!keyed(value, ...taken("origin"))) {
    throw new Refusal("invalid", "invalid outside origin");
  }
  const { client, family } = value;
  if (typeof client !== "string" || typeof family !== "string" || !HEX64.test(client)
      || !HEX64.test(family)) {
    throw new Refusal("invalid", "invalid outside origin");
  }
  return { client, family };
}

/**
 * The registered identity, as the binder verified it (`_registrant`). An MCP agent's is
 * its verified origin. An API-key agent's is the key's own origin: the binder, which
 * alone holds the key store, checked the key is the owner's live key, and the object
 * re-derives the origin from the key id so the two can never disagree.
 */
export function registrant(source: unknown, origin: Origin | null): Source {
  if (!keyed(source, ...taken("source"))) {
    throw new Refusal("invalid", "source is api_key or mcp");
  }
  const { kind, ref } = source;
  if (kind !== "api_key" && kind !== "mcp") {
    throw new Refusal("invalid", "source is api_key or mcp");
  }
  if (origin === null) {
    throw new Refusal("refused", "an agent registers only from its verified outside identity");
  }
  if (kind === "api_key") {
    if (typeof ref !== "string" || !KEY_ID.test(ref)) {
      throw new Refusal("invalid", "an api_key source_ref is the key id");
    }
    const derived = apiKeyOrigin(ref);
    if (derived.client !== origin.client || derived.family !== origin.family) {
      throw new Refusal("refused", "the origin is not this API key's");
    }
  }
  return { kind, ref: printable(ref, 512, "source_ref") };
}

/** A doorbell's answer as the sender gave it, or refused. */
export function outcome(value: unknown): Outcome {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Refusal("invalid", "invalid wake outcome");
  }
  const given = value as Record<string, unknown>;
  const keys = Object.keys(given);
  const states = ["sent", "rate_limited", "failed", "unknown", "suppressed"];
  if (!states.includes(given["state"] as string)
      || !keys.every((k) => ["state", "status", "retry_after", "reason", "accepted"].includes(k))
      || ("accepted" in given && (typeof given["accepted"] !== "boolean" || given["state"] !== "rate_limited"))
      || ("status" in given && !whole(given["status"], 100, 599))
      || ("retry_after" in given && given["retry_after"] !== null && typeof given["retry_after"] !== "number")
      || ("reason" in given && (typeof given["reason"] !== "string" || !REASON.test(given["reason"])))) {
    throw new Refusal("invalid", "invalid wake outcome");
  }
  return given as unknown as Outcome;
}

/**
 * How long a wake waits before it goes again, in seconds: a 429's `Retry-After` exactly as
 * the vendor sent it; with none it could read, or none in the future (zero, or a past
 * date, which would keep the object busy at the callback's word), the lease doubled for
 * each attempt the wake has made (exponential backoff from the lane's own smallest
 * interval, never a constant).
 */
export function retryAfter(value: number | null | undefined, attempts: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value
    : WAKE_LEASE_S * 2 ** Math.max(0, attempts - 1);
}

/** Whether an outside client's grant still stands: the object's grants (`grants.ts`). */
interface GrantReader {
  live(client: string): boolean;
}

/**
 * A message as its archive segment holds it: its row, its body's window (as a read shows
 * it: from an offset, at most a page's worth; null where the body is not read, as a reply's
 * parent), its recipients.
 */
export interface ArchivedMail {
  readonly message: StoredMessage;
  readonly body: Window | null;
  readonly recipients: readonly { readonly agent_id: string; readonly state: string }[];
}

/** A segment's fence row (`archive_segments`): where it is and what it spans. */
export type Fence = {
  readonly segment: number;
  readonly first_key: number;
  readonly last_key: number;
  readonly first_at: number;
  readonly last_at: number;
  readonly records: number;
  readonly bytes: number;
  readonly content_id: string;
  readonly trailer_offset: number;
  readonly trailer_bytes: number;
  readonly rooms: string;
};

/** A row cut to the columns its table exports, in their order: its export line's row. */
function exportRow(table: string, row: Readonly<Record<string, unknown>>):
    Record<string, unknown> {
  return Object.fromEntries(exported()[table]!.columns.map((column) =>
    [column, row[column] ?? null]));
}

/**
 * A message's record, as a segment holds it: its row, its body's row with the body's bytes
 * raw beside it (never escaped), its recipients.
 */
export function mailRecord(message: Readonly<Record<string, unknown>>,
                           body: Readonly<Record<string, unknown>>,
                           recipients: readonly Readonly<Record<string, unknown>>[],
                           raw: readonly Uint8Array[]): SegmentRecord {
  return { key: message["seq"] as number, chain: message["chain_root"] as string,
           rows: [["ledger_messages", exportRow("ledger_messages", message)],
                  ["message_bodies", { ...exportRow("message_bodies", body), body: null }, raw],
                  ...recipients.map((each) =>
                    ["ledger_recipients", exportRow("ledger_recipients", each)] as const)] };
}

/**
 * The bytes a message takes as its segment will hold it, from its rows as they stand:
 * its lines, its body raw (`body_bytes`) and its newline, and its trailer share. Counted
 * again each time its recipient row changes (`Ledger.#restate`), so the count is exact. Its
 * own `line_bytes` and its body's `meta_bytes` are in its lines, so settled to a fixed point;
 * the body is never copied. Its body's row as the record holds it (`mailParts`): with no
 * content id, since the record holds a placed body's bytes too.
 */
function mailLineBytes(message: Readonly<Record<string, unknown>>,
                       body: Readonly<Record<string, unknown>>,
                       recipients: readonly Readonly<Record<string, unknown>>[]): number {
  const size = body["body_bytes"] as number;
  const [[, own], [, stored], ...held] = mailRecord(message, { ...body, content_id: null },
                                                    recipients, []).rows as
    [SegmentRow, SegmentRow, ...SegmentRow[]];
  const fixed = held.reduce((sum, [table, row]) => sum + utf8Bytes(rowLine(table, row)), 0)
    + size + 1 + RECORD_TRAILER_BYTES;
  let bytes = 0;
  for (let i = 0; i < 6; i++) {
    const next = fixed + utf8Bytes(rowLine("ledger_messages", { ...own, line_bytes: bytes }))
      + utf8Bytes(rowLine("message_bodies", { ...stored, meta_bytes: Math.max(0, bytes - size) },
                          size));
    if (next === bytes) {
      return bytes;
    }
    bytes = next;
  }
  return bytes;
}

/**
 * An archived record's bytes, read back as its message: its raw body as the window from
 * `offset` (null: the body not shown), its recipients.
 */
export function archivedMail(bytes: Uint8Array, offset: number | null = 0): ArchivedMail {
  let message: StoredMessage | undefined;
  let body: Uint8Array | undefined;
  const recipients: { agent_id: string; state: string }[] = [];
  for (const [table, row, raw] of parseRecord(bytes)) {
    if (table === "ledger_messages") {
      message = row as unknown as StoredMessage;
    } else if (table === "message_bodies" && raw !== undefined) {
      body = raw[0];
    } else if (table === "ledger_recipients") {
      recipients.push({ agent_id: row["agent_id"] as string, state: row["state"] as string });
    }
  }
  if (message === undefined || body === undefined) {
    throw new Error("an archived mail record lacks its message or its body");
  }
  recipients.sort((a, b) => (a.agent_id < b.agent_id ? -1 : a.agent_id > b.agent_id ? 1 : 0));
  return { message, recipients, body: offset === null ? null : inlineWindow(
    utf8Decoder("keep").decode(body), offset) };
}

/**
 * An archived record's head, from bytes read at its start: its message's row, and where its
 * raw body starts (past its first two lines) and how long it is; null when `bytes` hold
 * less than the two lines.
 */
export function archivedHead(bytes: Uint8Array):
    { message: StoredMessage; bodyAt: number; bodyBytes: number } | null {
  const one = bytes.indexOf(0x0a);
  const two = one < 0 ? -1 : bytes.indexOf(0x0a, one + 1);
  if (two < 0) {
    return null;
  }
  const decoder = utf8Decoder("keep");
  const line = (from: number, to: number): { table?: unknown; row?: Record<string, unknown>;
                                             raw_bytes?: unknown } =>
    JSON.parse(decoder.decode(bytes.subarray(from, to)));
  const first = line(0, one);
  const second = line(one + 1, two);
  if (first.table !== "ledger_messages" || second.table !== "message_bodies"
      || typeof second.raw_bytes !== "number") {
    throw new Error("an archived mail record lacks its message or its body");
  }
  return { message: first.row as unknown as StoredMessage, bodyAt: two + 1,
           bodyBytes: second.raw_bytes };
}

/** An archived record's recipients, from its lines past its body (and the body's newline). */
export function archivedRecipients(bytes: Uint8Array):
    { agent_id: string; state: string }[] {
  const recipients = parseRecord(bytes).filter(([table]) => table === "ledger_recipients")
    .map(([, row]) => ({ agent_id: row["agent_id"] as string, state: row["state"] as string }));
  return recipients.sort((a, b) => (a.agent_id < b.agent_id ? -1
    : a.agent_id > b.agent_id ? 1 : 0));
}

/**
 * A hot message's bytes as its segment record holds them, but its body: its row's line and
 * its body row's (the body raw after it, the row naming no content: the segment holds it),
 * its inline body's bytes if it has no placed one, and the newline after the body with its
 * recipients' lines (`mailRecord`'s, exactly).
 */
export interface MailParts {
  readonly head: Uint8Array;
  readonly inline: Uint8Array | null;
  readonly tail: Uint8Array;
}

/** A hot message's parts (`MailParts`) from its rows (`guards/move-cpu.test.ts` times them). */
export function mailParts(message: Readonly<Record<string, unknown>>,
                          body: Readonly<Record<string, unknown>>,
                          recipients: readonly Readonly<Record<string, unknown>>[]):
    MailParts {
  const encoder = new TextEncoder();
  const size = body["body_bytes"] as number;
  return {
    head: encoder.encode(rowLine("ledger_messages", exportRow("ledger_messages", message))
      + rowLine("message_bodies", { ...exportRow("message_bodies", body), body: null,
                                    content_id: null }, size)),
    inline: body["content_id"] === null ? encoder.encode(body["body"] as string) : null,
    tail: encoder.encode("\n" + recipients.map((each) =>
      rowLine("ledger_recipients", exportRow("ledger_recipients", each))).join("")),
  };
}

/**
 * What a segment's record says of itself in its first line (its message's row, the only
 * part a move reads): its room, its chain and its time.
 */
export function recordHead(line: Uint8Array): { room: string; chain: string; at: number } {
  const [row] = parseRecord(line);
  if (row === undefined || row[0] !== "ledger_messages") {
    throw new Error("an archived mail record lacks its message");
  }
  const message = row[1];
  return { room: message["room_id"] as string, chain: message["chain_root"] as string,
           at: message["created_at"] as number };
}

/**
 * A record a segment holds, kept as it is, appended to a move's table: its range of that
 * segment's content (`ref`), with its head (`recordHead`).
 */
export function keptRecord(table: MoveTable, key: number, offset: number, length: number,
                           ref: number, head: { room: string; chain: string; at: number }):
    number {
  return table.push(key, head.chain, head.room, head.at, length, MoveTable.KEPT, ref, offset);
}

/** A fence row's rooms bloom, as bytes. */
function fenceBloom(fence: Fence): Uint8Array {
  return Uint8Array.from(Buffer.from(fence.rooms, "hex"));
}

/** The hot messages a move reads at once, its rows and its lines. */
const IMAGE_GROUP = 512;

/** The archive chain read's segments a page reads at most. */
const CHAIN_SEGMENTS = 8;

/**
 * A read on from `offset` into its page's first message's body names that message: the
 * `message_id` the earlier part came with; another first message is refused, so a
 * body is never spliced from two messages.
 */
function readsOn(first: string, offset: number, named: unknown): void {
  if (offset === 0) {
    return;
  }
  if (typeof named !== "string") {
    throw new Refusal("invalid", "body_offset reads on a message's body: name it by message_id");
  }
  if (named !== first) {
    throw new Refusal("message_changed",
                      "message_changed: the page's first message is no longer the one named: " +
                      "read again from its start");
  }
}

/**
 * A message's body as a read shows it, and its integrity: a body its row keeps is checked
 * whole against the message's hash; a placed one read whole likewise, and a placed one read
 * by window is its chunks, each rechecked against its hash as `FILES` read it.
 */
function checked(row: { body_sha256: string },
                 stored: { body: string; content_id: string | null } | undefined,
                 window: Window | undefined): [Window | null, Integrity] {
  if (stored === undefined || window === undefined) {
    return [null, "missing"];
  }
  const whole = stored.content_id === null ? stored.body
    : window.offset === 0 && window.end === window.size ? window.text : null;
  return whole !== null && sha256Hex(whole) !== row.body_sha256 ? [null, "tampered"]
    : [window, "ok"];
}

export class Ledger {
  readonly #storage: OwnerStorage;
  readonly #grants: GrantReader;
  /** Whether the owner is admitted (`admission.ts`'s `require_work`), read in each claim. */
  readonly #admitted: () => boolean;

  /** The collections' clock (`Collections.clock`): what a mail wake is after. */
  readonly #changes: () => number;

  /** How a posting unit adopts a placed body's content (`Bodies.adopt`). */
  readonly #adopt: Adopt;
  /** The one wall's refusal for a post that needs `needed` bytes (`Files.fullRefusal`). */
  readonly #wall: (needed: number) => Refusal;

  constructor(storage: OwnerStorage, grants: GrantReader, admitted: () => boolean,
              changes: () => number, adopt: Adopt, wall: (needed: number) => Refusal) {
    this.#storage = storage;
    this.#grants = grants;
    this.#admitted = admitted;
    this.#changes = changes;
    this.#adopt = adopt;
    this.#wall = wall;
  }

  get #sql(): OwnerStorage["sql"] {
    return this.#storage.sql;
  }

  /** The owner-wide counters; only migration 2's triggers write them. */
  #usage(): Usage {
    return this.#sql.exec<Usage>(
      "SELECT agents, enabled_agents, messages, settled_wakes, unacked, acked_bytes " +
        "FROM ledger_usage",
    ).one();
  }

  /** A registered agent, enabled or not. */
  #agent(agentId: string): Agent | undefined {
    return this.#sql.exec<Agent>(
      "SELECT * FROM outside_agents WHERE agent_id = ?", agentId,
    ).toArray()[0];
  }

  // -- the agent registry ---------------------------------------------------

  /** Every agent for the owner; an outside caller sees only its own identity's. */
  agents(origin: Origin | null): Agent[] {
    if (origin === null) {
      return this.#sql.exec<Agent>(
        "SELECT * FROM outside_agents ORDER BY created_at, agent_id",
      ).toArray();
    }
    return this.#sql.exec<Agent>(
      "SELECT * FROM outside_agents WHERE outside_client = ? AND outside_family = ? " +
        "ORDER BY created_at, agent_id", origin.client, origin.family,
    ).toArray();
  }

  // -- the owner's own agents: identities that follow their files -----------------

  /** The owner's own agents: every one known for the owner, the live ones for anyone else. */
  natives(all: boolean): NativeAgent[] {
    return this.#sql.exec<NativeAgent>(
      "SELECT agent, agent_id, created_at, retired_at FROM native_agents " +
        `${all ? "" : "WHERE retired_at IS NULL "}ORDER BY agent`).toArray();
  }

  #native(id: string): StoredNative | undefined {
    return this.#sql.exec<StoredNative>("SELECT * FROM native_agents WHERE agent_id = ?", id)
      .toArray()[0];
  }

  /** A live own agent by name, or refused: gone (`AGENT_RETIRED`) or never one (`NO_AGENT`). */
  liveNative(agent: string): StoredNative {
    return this.#live(nativeId(agent));
  }

  /** `liveNative` by the agent's id. */
  #live(id: string): StoredNative {
    const row = this.#native(id);
    if (row === undefined) {
      throw new Refusal("no_agent", NO_AGENT);
    }
    if (row.retired_at !== null) {
      throw new Refusal("agent_retired", AGENT_RETIRED);
    }
    return row;
  }

  /**
   * The agents' own files' reaction (`FileReaction`, the files' table): each agent is a
   * ledger identity while its `agent.json` exists.
   */
  readonly agentFiles: FileReaction = (path, present, now) => {
    const agent = agentOfFile(path);
    if (agent === null) {
      return;
    }
    if (present) {
      this.appear(agent, now);
    } else {
      this.retire(agent, now);
    }
  };

  /**
   * In the file change's unit: `agent`'s `agent.json` appeared, so it is an identity, made
   * or live again as itself (its id and mail kept). A live one takes one of the reserved
   * mailboxes, refused past them; a new row past the registry's rows forgets the oldest
   * retired one first (its mail stays). A name that is no agent id is no identity.
   */
  appear(agent: string, now: number = clock()): void {
    if (!AGENT_ID.test(agent)) {
      return;
    }
    const sql = this.#sql;
    this.#storage.transactionSync(() => {
      const row = this.#native(nativeId(agent));
      if (row !== undefined && row.retired_at === null) {
        return;
      }
      const usage = this.#usage();
      if (usage.enabled_agents >= LEDGER_LIMITS.maxAgents) {
        throw new Refusal("ledger_agents_full",
                          `ledger_agents_full: the owner's agents are at the ledger's ${
          LEDGER_LIMITS.maxAgents} enabled agents, each a reserved mailbox`);
      }
      if (row !== undefined) {
        sql.exec("UPDATE native_agents SET retired_at = NULL WHERE agent_id = ?", row.agent_id);
        return;
      }
      if (usage.agents >= LEDGER_LIMITS.maxAgentRows) {
        // At most `maxAgentRows` rows to look through, and only when the registry is full.
        // Agents retired at one instant (the runtime's clock stands still in a unit) go in
        // their names' order, never their digests'.
        const forgotten = sql.exec<{ agent_id: string }>(
          "DELETE FROM native_agents WHERE agent_id = (SELECT agent_id FROM native_agents " +
            "WHERE retired_at IS NOT NULL ORDER BY retired_at, agent LIMIT 1) " +
            "RETURNING agent_id",
        ).toArray()[0];
        if (forgotten === undefined) {
          throw new Refusal("ledger_agents_full",
                            "ledger_agents_full: the owner's agent registry is full");
        }
        sql.exec("DELETE FROM ledger_readers WHERE reader = ?", forgotten.agent_id);
      }
      sql.exec("INSERT INTO native_agents (agent_id, agent, created_at) VALUES (?, ?, ?)",
               nativeId(agent), agent, now);
    });
  }

  /**
   * In the file change's unit: `agent`'s `agent.json` is gone, so its identity is retired.
   * Its mail is kept; what it held unacked is released, and what no run took yet fails,
   * the mail it sent another agent included.
   */
  retire(agent: string, now: number = clock()): void {
    const sql = this.#sql;
    this.#storage.transactionSync(() => {
      const row = sql.exec<{ agent_id: string }>(
        "UPDATE native_agents SET retired_at = ? WHERE agent_id = ? AND retired_at IS NULL " +
          "RETURNING agent_id", now, nativeId(agent)).toArray()[0];
      if (row === undefined) {
        return;
      }
      this.#restate("UPDATE ledger_recipients SET state = 'failed', changed_at = ?, " +
                      "failed_reason = 'agent_retired' WHERE agent_id = ? AND " +
                      "state IN ('queued', 'held_cap')", now, row.agent_id);
      sql.exec("UPDATE ledger_recipients SET unacked = 0 WHERE agent_id = ? AND unacked = 1",
               row.agent_id);
      this.#failSent(row.agent_id, now);
    });
  }

  /**
   * The mail `sender` sent the owner's agents that no run took yet: failed, its sender gone
   * (retired or disabled, it starts nothing). An index range of its messages.
   */
  #failSent(sender: string, now: number): void {
    const gone: FailedReason = "sender_gone";
    this.#restate("UPDATE ledger_recipients SET state = 'failed', unacked = 0, changed_at = ?, " +
                    `failed_reason = ? WHERE ${DUE} AND message_id IN (SELECT message_id ` +
                    "FROM ledger_messages WHERE sender_id = ?)", now, gone, sender);
  }

  /**
   * Every change to a recipient row's state, `update` (an `UPDATE ledger_recipients`), with
   * its messages' lines counted again from their rows as they now stand (`mailLineBytes`): a
   * message's `line_bytes` and its body's `meta_bytes` are what its segment will hold, exactly,
   * so a seal holds the bytes it counted and a move frees what it places. The
   * schema's triggers move the acked bytes and the files' counters with them.
   */
  #restate(update: string, ...bindings: SqlStorageValue[]): void {
    const sql = this.#sql;
    for (const { message_id: id } of sql.exec<{ message_id: string }>(
      `${update} RETURNING message_id`, ...bindings).toArray()) {
      const message = sql.exec("SELECT * FROM ledger_messages WHERE message_id = ?", id).one();
      const body = sql.exec("SELECT * FROM message_bodies WHERE message_id = ?", id).toArray()[0];
      if (body === undefined) {
        continue;  // gone under the object, which its read flags `missing`: nothing to count
      }
      const bytes = mailLineBytes(message, body, sql.exec(
        "SELECT * FROM ledger_recipients WHERE message_id = ? ORDER BY agent_id", id).toArray());
      if (bytes !== message["line_bytes"]) {
        sql.exec("UPDATE ledger_messages SET line_bytes = ? WHERE message_id = ?", bytes, id);
        sql.exec("UPDATE message_bodies SET meta_bytes = ? WHERE message_id = ?",
                 bytes - (body["body_bytes"] as number), id);
      }
    }
  }

  /**
   * `request` as an agent registers with it, or refused: the one rule every registration
   * (`register`) and every held card's filing (`registerPropose`) hold, so the owner is shown
   * only a card that applies. A read of nothing.
   */
  registration(request: Registration): Registered {
    const commandCenter = printable(request.command_center_id, COMMAND_CENTER_MAX,
                                    "command_center_id");
    const recipe = request.recipe_id === null ? null
      : printable(request.recipe_id, 128, "recipe_id");
    const name = displayName(request.display_name);
    if (!name) {
      throw new Refusal("invalid",
                        "display_name is required: letters, digits, spaces, dots, dashes");
    }
    const method = request.delivery_method;
    if (typeof method !== "string" || !DELIVERY_METHODS.includes(method)) {
      throw new Refusal("invalid", "unknown delivery method");
    }
    if (!admittedMethods().includes(method)) {
      throw new Refusal("refused",
                        `only ${admittedMethods().join(", ")} delivery are available yet`);
    }
    return { command_center_id: commandCenter, display_name: name, delivery_method: method,
             recipe_id: recipe };
  }

  register(origin: Origin | null, source: unknown, request: Registration,
           now: number = clock()): Agent {
    const verified = registrant(source, origin);
    const client = origin!.client;
    const family = origin!.family;
    const { command_center_id: commandCenter, display_name: name, delivery_method: method,
            recipe_id: recipe } = this.registration(request);
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      const row = sql.exec<Agent>(
        "SELECT * FROM outside_agents WHERE command_center_id = ? " +
          "AND outside_client = ? AND outside_family = ?", commandCenter, client, family,
      ).toArray()[0];
      // One outside identity is one enabled agent; a second would lock both out.
      if (sql.exec(
        "SELECT 1 FROM outside_agents WHERE outside_client = ? AND outside_family = ? " +
          "AND disabled_reason IS NULL AND command_center_id != ?", client, family, commandCenter,
      ).toArray().length) {
        throw new Refusal("refused", "this outside identity is already an enabled agent");
      }
      const usage = this.#usage();
      if ((row === undefined || row.disabled_reason !== null)
          && usage.enabled_agents >= LEDGER_LIMITS.maxAgents) {
        throw new Refusal("refused", "the owner's enabled agents are at their limit");
      }
      // A registration never sets wake limits: they are owner policy (`policyWakeLimits`).
      const fields = [verified.kind, verified.ref, name, method, recipe];
      let agentId: string;
      if (row === undefined) {
        if (usage.agents >= LEDGER_LIMITS.maxAgentRows) {
          throw new Refusal("refused",
                            "the owner's agent registry is full; delete a disabled agent " +
                            "to make room");
        }
        agentId = "agent_" + randomHex(8);
        sql.exec(
          "INSERT INTO outside_agents (agent_id, command_center_id, outside_client, " +
            "outside_family, source, source_ref, display_name, delivery_method, recipe_id, " +
            "revision, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)",
          agentId, commandCenter, client, family, ...fields, now,
        );
      } else {
        // The same outside identity again: re-enabled, one revision on.
        agentId = row.agent_id;
        if (method !== row.delivery_method) {
          this.#erase(row.agent_id, true);  // a subscription of another kind never rings it
        }
        sql.exec(
          "UPDATE outside_agents SET source = ?, source_ref = ?, display_name = ?, " +
            "delivery_method = ?, recipe_id = ?, disabled_reason = NULL, " +
            "revision = revision + 1 WHERE agent_id = ?",
          ...fields, agentId,
        );
      }
      if (!ringingMethods().includes(method)) {
        this.#suppress(agentId, "delivery_method", now);
      }
      return this.#agent(agentId)!;
    });
  }

  /**
   * In a revoke's unit: the agents an API key registered (`source` `api_key`) under
   * `client`, removed as the owner removes one (`remove`). A revoked key never acts again
   * (its directory entry goes with it), so its agent would only hold a reserved mailbox, a
   * registry row and its revoked grant from being forgotten. An MCP client's agent is kept:
   * its client may come back from a sign-in. The agents removed.
   */
  removeKeyAgents(client: string, now: number = clock()): string[] {
    const ids = this.#sql.exec<{ agent_id: string }>(
      "SELECT agent_id FROM outside_agents WHERE outside_client = ? AND source = 'api_key'",
      client).toArray().map((row) => row.agent_id);
    for (const id of ids) {
      this.remove(id, now);
    }
    return ids;
  }

  /**
   * The owner turns an agent off. A disabled agent can neither read nor ack, so its unacked
   * mail is released: it no longer holds the ledger and is evicted in turn (a re-enabled
   * agent may still read what is left). Its open wakes are suppressed and its subscriptions
   * erased.
   */
  disable(agentId: string, reason: unknown, now: number = clock()): Agent {
    printable(reason, 200, "reason");
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      if (this.#agent(agentId) === undefined) {
        throw new Refusal("refused", "agent not found");
      }
      this.#erase(agentId, true);
      sql.exec("UPDATE outside_agents SET disabled_reason = ?, revision = revision + 1 " +
                 "WHERE agent_id = ?", reason, agentId);
      sql.exec("UPDATE ledger_recipients SET unacked = 0 WHERE agent_id = ? AND unacked = 1",
               agentId);
      this.#failSent(agentId, now);
      this.#suppress(agentId, "disabled", now);
      return this.#agent(agentId)!;
    });
  }

  /**
   * The owner deletes an agent: every message in its dm room with their bodies and
   * recipients, its cursor, wakes, subscriptions and its registry row. Each step is an index
   * range of
   * that agent's rows.
   */
  remove(agentId: string, now: number = clock()): { agent_id: string; messages: number } {
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      const agent = this.#agent(agentId);
      if (agent === undefined) {
        throw new Refusal("refused", "agent not found");
      }
      this.#erase(agentId, true);
      const ids = sql.exec<{ message_id: string }>(
        "SELECT message_id FROM ledger_recipients WHERE agent_id = ? " +
          "UNION SELECT message_id FROM ledger_messages WHERE sender_id = ?", agentId, agentId,
      ).toArray().map((r) => r.message_id);
      const list = JSON.stringify(ids);
      const inList = "IN (SELECT value FROM json_each(?))";
      // Recipients before their messages: their triggers read the message's size.
      sql.exec(`DELETE FROM ledger_recipients WHERE message_id ${inList}`, list);
      sql.exec(`DELETE FROM message_bodies WHERE message_id ${inList}`, list);
      sql.exec(`DELETE FROM ledger_messages WHERE message_id ${inList}`, list);
      sql.exec("DELETE FROM ledger_readers WHERE reader = ?", agentId);
      sql.exec("DELETE FROM ledger_wakes WHERE agent_id = ?", agentId);
      sql.exec("DELETE FROM outside_agents WHERE agent_id = ?", agentId);
      // Its rooms go. Their archived mail is dropped from every read and the export at once,
      // and rewritten out of each segment that may hold it by the `archive` lane
      // (`archive_purges`), each room counted among the rooms until then (`maxRooms`).
      if (sql.exec("SELECT 1 FROM archive_segments LIMIT 1").toArray().length > 0) {
        sql.exec("INSERT INTO archive_purges (room_id, at) SELECT room_id, ? FROM room_members " +
                   "WHERE member_id = ? ON CONFLICT (room_id) DO NOTHING", now, agentId);
      }
      sql.exec("DELETE FROM rooms WHERE room_id IN (SELECT room_id FROM room_members WHERE " +
                 "member_id = ?)", agentId);
      return { agent_id: agentId, messages: ids.length };
    });
  }

  /** Owner policy: an agent's hourly wake cap and batch window. */
  setWakeLimits(agentId: string, maxWakesPerHour: unknown, batchWindowS: unknown): Agent {
    const { low: hourLow, high: hourHigh } = WAKE_SETTINGS.maxWakesPerHour;
    if (maxWakesPerHour !== null && !whole(maxWakesPerHour, hourLow, hourHigh)) {
      throw new Refusal("invalid",
                        `max_wakes_per_hour is a whole number from ${hourLow}, or null for none`);
    }
    const { low: batchLow, high: batchHigh } = WAKE_SETTINGS.batchWindowS;
    if (!whole(batchWindowS, batchLow, batchHigh)) {
      throw new Refusal("invalid", `batch_window_s is a whole number of seconds from ${batchLow}`);
    }
    return this.#storage.transactionSync(() => {
      // A changed cap counts afresh: its counter goes with the old cap.
      if (!this.#sql.exec(
        "UPDATE outside_agents SET max_wakes_per_hour = ?, batch_window_s = ?, wake_tat = NULL, " +
          "revision = revision + 1 WHERE agent_id = ? RETURNING agent_id",
        maxWakesPerHour, batchWindowS, agentId,
      ).toArray().length) {
        throw new Refusal("refused", "agent not found");
      }
      return this.#agent(agentId)!;
    });
  }

  /** The reader an actor is: the owner, an origin's one enabled agent, or a live own agent. */
  #reader(origin: Actor): string {
    if (isNative(origin)) {
      throw new Refusal("run_no_mailbox", RUN_NO_MAILBOX);
    }
    return this.#self(origin);
  }

  /** The id an actor posts and reads as, or refused: an outside identity not one agent. */
  #self(actor: Actor): string {
    const me = this.#identity(actor);
    if (me === null) {
      throw new Refusal("refused", NOT_AN_AGENT);
    }
    return me;
  }

  /**
   * The id an actor posts and reads as: the owner, its own agent's, or an outside identity's
   * one enabled agent (null when it has none, or more). A read.
   */
  #identity(actor: Actor): string | null {
    if (actor === null) {
      return OWNER;
    }
    if (isNative(actor)) {
      return nativeId(actor.native);
    }
    const rows = this.#sql.exec<{ agent_id: string }>(
      "SELECT agent_id FROM outside_agents WHERE outside_client = ? AND outside_family = ? " +
        "AND disabled_reason IS NULL", actor.client, actor.family,
    ).toArray();
    return rows.length === 1 ? rows[0]!.agent_id : null;
  }

  /**
   * A room's two members, the owner first: its rows, or for a pair with no row yet, the
   * actor and the one identity whose pair room with it is `room` (`pairRoom`), whose rows its
   * first post makes (`#made`). An outside member is an enabled agent; an own one a live one
   * (`AGENT_RETIRED`, `NO_AGENT`). A read.
   */
  #room(room: string, actor: Actor): { members: [Member, Member]; stored: boolean } {
    const stored = this.#sql.exec<{ member_id: string }>(
      "SELECT member_id FROM room_members WHERE room_id = ?", room).toArray()
      .map((row) => row.member_id);
    const [a, b] = (stored.length === 2 ? stored : this.#pairOf(room, actor))
      .map((id) => this.#member(id));
    return { members: b!.kind === "owner" ? [b!, a!] : [a!, b!], stored: stored.length === 2 };
  }

  /** The pair `room` would be, the actor one of its two, or refused: no such pair of its. */
  #pairOf(room: string, actor: Actor): [string, string] {
    const me = this.#self(actor);
    const partners = this.#sql.exec<{ agent_id: string }>(
      "SELECT agent_id FROM native_agents UNION ALL SELECT agent_id FROM outside_agents " +
        "WHERE ?", OUTSIDE_ID.test(me) ? 0 : 1).toArray().map((row) => row.agent_id);
    // A pair has one room: one whose room has another id (an old room's) is not this one.
    const partner = [OWNER, ...partners].find((id) => id !== me
      && pairRoom(me, id) === room && this.roomOf(me, id) === room);
    if (partner === undefined) {
      throw new Refusal("refused", "room is not an enabled agent's dm");
    }
    return [me, partner];
  }

  /** A room's member by its id: the owner, an enabled outside agent, or a live own agent. */
  #member(id: string): Member {
    if (id === OWNER) {
      return { kind: "owner", id };
    }
    if (OUTSIDE_ID.test(id)) {
      const agent = this.#sql.exec<Agent>(
        "SELECT * FROM outside_agents WHERE agent_id = ? AND disabled_reason IS NULL", id,
      ).toArray()[0];
      if (agent === undefined) {
        throw new Refusal("refused", "room is not an enabled agent's dm");
      }
      return { kind: "outside", id, agent };
    }
    return { kind: "native", id, native: this.#live(id) };
  }

  /**
   * Whether a new pair's room fits: refused past `maxRooms`, a deleted agent's rooms counted
   * until the lane has removed their archived mail. A read, in both of a post's units.
   */
  #roomsFit(): void {
    const { n } = this.#sql.exec<{ n: number }>(
      "SELECT (SELECT COUNT(*) FROM rooms) + (SELECT COUNT(*) FROM archive_purges) AS n").one();
    if (n >= LEDGER_LIMITS.maxRooms) {
      throw new Refusal("ledger_full", `ledger_full: the owner's ${LEDGER_LIMITS.maxRooms} ` +
                        "rooms are all in use, a deleted agent's until its archived mail is " +
                        "removed: delete outside agents to free theirs");
    }
  }

  /** In a post's unit: a pair's room and its two members' rows, made by its first post. */
  #made(room: string, members: readonly Member[], now: number): void {
    const sql = this.#sql;
    const [a, b] = members.map((m) => m.id);
    sql.exec("INSERT INTO rooms (room_id, kind, members_key, created_at) VALUES (?, 'pair', " +
               "?, ?)", room, membersKey(a!, b!), now);
    for (const member of members) {
      sql.exec("INSERT INTO room_members (room_id, member_id) VALUES (?, ?)", room, member.id);
    }
  }

  /**
   * The room `a` and `b` post in to each other: its row's id (an old room keeps the id it had)
   * or, before its first post, `pairRoom`'s. A read.
   */
  roomOf(a: string, b: string): string {
    return this.#sql.exec<{ room_id: string }>(
      "SELECT room_id FROM rooms WHERE members_key = ?", membersKey(a, b)).toArray()[0]
      ?.room_id ?? pairRoom(a, b);
  }

  /**
   * Each agent with the room `actor` posts in to reach it, or, on the actor's own entry, its
   * room with the owner; null for an outside identity that is not one enabled agent, which
   * posts nowhere. A read.
   */
  withRooms<A extends { readonly agent_id: string }>(actor: Actor, agents: readonly A[]):
      Roomed<A>[] {
    const me = this.#identity(actor);
    return agents.map((agent) => ({ ...agent, room_id: me === null ? null
      : this.roomOf(agent.agent_id === me ? OWNER : me, agent.agent_id) }));
  }

  /** The member an actor is in a room, or refused: it posts only in its own rooms. */
  #sender(actor: Actor, members: readonly Member[]): Member {
    if (actor === null) {
      const owner = members.find((m) => m.kind === "owner");
      if (owner === undefined) {
        throw new Refusal("refused", "the owner posts only in its own dm rooms");
      }
      return owner;
    }
    if (isNative(actor)) {
      const own = this.liveNative(actor.native);
      const found = members.find((m) => m.id === own.agent_id);
      if (found === undefined) {
        throw new Refusal("refused", "an agent posts only in its own dm rooms");
      }
      return found;
    }
    const found = members.find((m) => m.kind === "outside"
      && m.agent.outside_client === actor.client && m.agent.outside_family === actor.family);
    if (found === undefined) {
      throw new Refusal("refused", "an outside agent posts only in its own dm room");
    }
    return found;
  }

  /**
   * Who a post by `actor` in `room` would go to, as the post itself resolves it: the
   * recipient's id, its agent's name when it is one of the owner's own, and whether it is an
   * outside agent (neither the owner nor one of its own). A read.
   */
  recipient(actor: Actor, roomId: unknown):
      { id: string; native: string | null; outside: boolean } {
    const { members } = this.#room(printable(roomId, 128, "room_id"), actor);
    const sender = this.#sender(actor, members);
    const to = members.find((m) => m !== sender)!;
    return { id: to.id, native: to.kind === "native" ? to.native.agent : null,
             outside: to.kind === "outside" };
  }

  /** The message the owner posted under `clientMessageId`, if any: an inbound replay's. */
  ownerPosted(clientMessageId: string): string | null {
    return this.#sql.exec<{ message_id: string }>(
      "SELECT message_id FROM ledger_messages WHERE sender_id = ? AND client_message_id = ?",
      OWNER, clientMessageId).toArray()[0]?.message_id ?? null;
  }

  // -- ROOM_POST: a pair's room -----------------------------------------------

  /**
   * Whether a post would be answered as a resend, its original returned, or refused, read
   * before its body is placed (ADR-035): the room, the sender, the parent and the mailboxes'
   * caps checked, nothing written, so no body goes to R2 for a post its write refuses or
   * answers from what is held. Null for a new post.
   */
  prepare(origin: Actor, roomId: unknown, clientMessageId: unknown, body: unknown,
          parentId: unknown, archived: ArchivedMail | null = null): Posted | null {
    checkMessage(body);
    const addressed = this.#addressed(origin, roomId, clientMessageId, body, parentId, archived);
    if ("resend" in addressed) {
      return addressed.resend;
    }
    this.#roomForOne(utf8Bytes(body));
    return null;
  }

  /** A post's room, members, parent and caps' share, or its original when it is a resend. */
  #addressed(origin: Actor, roomId: unknown, clientMessageId: unknown, body: string,
             parentId: unknown, archived: ArchivedMail | null = null):
      { resend: Posted } | { room: string; cmid: string; parentKey: string | null; sha: string;
                             members: [Member, Member]; from: Member; to: Member;
                             kind: string; sender: string; recipient: string;
                             parent: StoredMessage | undefined; parentArchived: boolean;
                             stored: boolean } {
    const room = printable(roomId, 128, "room_id");
    const cmid = printable(clientMessageId, 128, "client_message_id");
    const parentKey = parentId === null ? null : printable(parentId, 128, "parent_id");
    const sha = sha256Hex(body);
    const sql = this.#sql;
    const { members, stored } = this.#room(room, origin);
    const from = this.#sender(origin, members);
    const to = members.find((m) => m !== from)!;
    const [kind, sender, recipient] = [from.kind, from.id, to.id];
    const same = sql.exec<StoredMessage>(
      "SELECT * FROM ledger_messages WHERE sender_id = ? AND client_message_id = ?",
      sender, cmid,
    ).toArray()[0];
    if (same !== undefined) {
      if (same.body_sha256 !== sha || same.room_id !== room || same.parent_id !== parentKey) {
        throw new Refusal("post_conflict", "conflict");
      }
      return { resend: {
        message_id: same.message_id,
        recipients: sql.exec<{ agent_id: string }>(
          "SELECT agent_id FROM ledger_recipients WHERE message_id = ? ORDER BY agent_id",
          same.message_id,
        ).toArray().map((r) => r.agent_id),
        held: false,
        paused_reason: "",
      } };
    }
    let parent: StoredMessage | undefined;
    let parentArchived = false;
    if (parentKey !== null) {
      parent = sql.exec<StoredMessage>(
        "SELECT m.* FROM ledger_messages m JOIN ledger_recipients r " +
          "ON r.message_id = m.message_id AND r.agent_id = ? " +
          "WHERE m.message_id = ? AND m.room_id = ?", sender, parentKey, room,
      ).toArray()[0];
      // An archived parent (acked, so its reply marks nothing): read from its segment by
      // the door beforehand, and held to the same: to this sender, in this room.
      if (parent === undefined && archived !== null && archived.message.message_id === parentKey
          && archived.message.room_id === room && !this.#purged(archived.message.room_id)
          && archived.recipients.some((each) => each.agent_id === sender)) {
        parent = archived.message;
        parentArchived = true;
      }
      if (parent === undefined) {
        throw new Refusal("refused", "parent is not a message to this sender in this room");
      }
    }
    if (!stored) {
      this.#roomsFit();
    }
    return { room, cmid, parentKey, sha, members, from, to, kind, sender, recipient, parent,
             parentArchived, stored };
  }

  /**
   * Post `body` in a pair's room. A body past `PLACE_BYTES` comes `placed` (ADR-035, the
   * door's `Bodies.begin`): its content is adopted in this unit, in its writer's files scope
   * (`filer`: the owner's, an outside client's, or a visiting owner's), and the body's row
   * names it. A resend's original is answered without it.
   */
  post(origin: Actor, roomId: unknown, clientMessageId: unknown, body: unknown,
       parentId: unknown, now: number = clock(), authority: MailAuthority | null = null,
       placed: Placed | null = null, filer = OWNER, archived: ArchivedMail | null = null):
      Posted {
    checkMessage(body);
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      const addressed = this.#addressed(origin, roomId, clientMessageId, body, parentId,
                                        archived);
      if ("resend" in addressed) {
        return addressed.resend;
      }
      const { room, cmid, parentKey, sha, members, to, kind, sender, recipient,
              parent, parentArchived, stored } = addressed;
      const size = utf8Bytes(body);
      this.#roomForOne(size);
      if (!stored) {
        this.#made(room, members, now);
      }
      return adopted(body, placed, filer, this.#adopt, (contentId) => {
      // The seq is given here, and the id carries it (`orderedId`): an archived message is
      // found by its id with no row for it.
      const seq = sql.exec<{ last_seq: number }>(
        "UPDATE ledger_usage SET last_seq = max(last_seq, coalesce((SELECT max(seq) FROM " +
          "ledger_messages), 0)) + 1 RETURNING last_seq").one().last_seq;
      const messageId = "msg_" + orderedId(heldIdKey(this.#sql), seq);
      const depth = kind === OWNER ? 0 : (parent?.chain_depth ?? 0) + 1;
      // The owner's dm with an outside agent is in that agent's command center; any other
      // room's mail, in the universe its authority acts in.
      const outside = members.find((m) => m.kind === "outside");
      const center = members[0].kind === "owner" && outside?.kind === "outside"
        ? outside.agent.command_center_id : authority?.universe ?? "";
      const kept = authority === null ? null : JSON.stringify({
        authenticated_at: authority.authenticated_at, client: authority.client,
        family: authority.family, generation: authority.generation });
      const message = {
        seq, message_id: messageId, command_center_id: center, room_id: room,
        sender_kind: kind, sender_id: sender, client_message_id: cmid, body_sha256: sha,
        parent_id: parentKey, chain_root: parent?.chain_root ?? messageId, chain_depth: depth,
        created_at: now, body_bytes: size, unacked: 0, authority: kept,
        attended: origin === null ? 1 : 0, line_bytes: 0,
        reply_s: parent === undefined ? null : round3(now - parent.created_at) };
      const lineBytes = mailLineBytes(message, {
        message_id: messageId, room_id: room, body, created_at: now, body_bytes: size,
        content_id: contentId, filer, meta_bytes: 0 },
                                      [{ message_id: messageId, agent_id: recipient, seq,
                                         state: "queued", changed_at: now, unacked: 1 }]);
      sql.exec(
        "INSERT INTO ledger_messages (seq, message_id, command_center_id, room_id, " +
          "sender_kind, sender_id, client_message_id, body_sha256, parent_id, chain_root, " +
          "chain_depth, created_at, body_bytes, authority, attended, line_bytes, reply_s) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        seq, messageId, center, room, kind, sender, cmid, sha, parentKey, message.chain_root,
        depth, now, size, kept, message.attended, lineBytes, message.reply_s);
      sql.exec("INSERT INTO message_bodies (message_id, room_id, body, created_at, " +
                 "body_bytes, content_id, filer, meta_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
               messageId, room, contentId === null ? body : "", now, size, contentId, filer,
               lineBytes - size);
      sql.exec("INSERT INTO ledger_recipients (message_id, agent_id, seq, state, changed_at) " +
                 "VALUES (?, ?, ?, 'queued', ?)", messageId, recipient, seq, now);
      // One open wake per ringing recipient; never one for the message's own sender. A
      // new wake waits out the agent's batch window, so a burst of mail rings once.
      // Mail to one of the owner's own agents waits `queued` for the `runs` lane instead.
      if (to.kind === "outside" && ringingMethods().includes(to.agent.delivery_method)
          && recipient !== sender) {
        this.#open([to.agent.agent_id], CHANGE_BIT.mail, this.#changes(), now);
      }
      if (parent !== undefined && !parentArchived) {
        // A failure's reason is the row's only while it is `failed`: a reply to a withdrawn
        // hand-off answers it, so it is no miss (`misses`).
        this.#restate("UPDATE ledger_recipients SET state = 'replied', changed_at = ?, " +
                        "failed_reason = NULL WHERE message_id = ? AND agent_id = ?", now,
                      parentKey, sender);
      }
      return { message_id: messageId, recipients: [recipient], held: false, paused_reason: "" };
      });
    });
  }

  /**
   * In the settle's unit: a mail's run's result, posted as its agent's reply in that mail's
   * room, the mail its parent and `postId` (the run's id) its own id, so it posts once.
   *
   * A post wakes only the members it addresses, and a result addresses only the person or
   * outside client whose mail started the run: mail from another of the owner's agents gets
   * no automatic reply (null), so no agent's result ever wakes another agent. A further turn
   * between agents is a deliberate post, which needs `converse` (`roomPost`).
   */
  answer(actor: Native, mailId: string, postId: string, body: string, now: number,
         authority: MailAuthority | null, placed: Placed | null = null): Posted | null {
    const mail = this.#sql.exec<{ room_id: string; sender_kind: string }>(
      "SELECT room_id, sender_kind FROM ledger_messages WHERE message_id = ?", mailId)
      .toArray()[0];
    if (mail === undefined) {
      // Gone with its other side (an outside agent the owner deleted): nothing to answer.
      throw new Refusal("refused", "the mail answered is no longer held");
    }
    if (mail.sender_kind === "native") {
      return null;
    }
    return this.post(actor, mail.room_id, postId, body, mailId, now, authority, placed,
                     scopeOf(authority?.client ?? null));
  }

  /**
   * Where a chain read starts: the chain holding `messageId`, its root, the root's seq and
   * its room (a reply is always in its parent's room), when the message is hot; else the seq
   * its id carries, for the door to find it archived. A read.
   */
  chainStart(messageId: unknown):
      { root: string; root_seq: number; room: string } | { archived: number } {
    if (typeof messageId !== "string") {
      throw new Refusal("invalid", "a chain read names a message id");
    }
    const row = this.#sql.exec<{ chain_root: string; room_id: string }>(
      "SELECT chain_root, room_id FROM ledger_messages WHERE message_id = ?", messageId)
      .toArray()[0];
    if (row !== undefined) {
      const rootSeq = this.seqOf(row.chain_root);
      return { root: row.chain_root, root_seq: rootSeq ?? 0, room: row.room_id };
    }
    const seq = this.seqOf(messageId);
    if (seq === null) {
      throw new Refusal("refused", "no such message held");
    }
    return { archived: seq };
  }

  /**
   * The segments a chain read past `after` reads next: those whose keys run past it (and
   * past the root's seq), at most `CHAIN_SEGMENTS`, in key order, and the frontier: the next
   * segment's first key (no archived message of the chain below it is unread), null for
   * none. Segments never overlap in key range (`archive_segments_disjoint`), so key order is
   * one order.
   */
  chainFences(rootSeq: number, after: number): { fences: Fence[]; frontier: number | null } {
    const from = Math.max(after, rootSeq - 1);
    const fences = this.#sql.exec<Fence>(
      "SELECT * FROM archive_segments WHERE stream = 'mail' AND last_key > ? " +
        "ORDER BY last_key LIMIT ?", from, CHAIN_SEGMENTS + 1).toArray();
    return fences.length <= CHAIN_SEGMENTS ? { fences, frontier: null }
      : { fences: fences.slice(0, CHAIN_SEGMENTS), frontier: fences[CHAIN_SEGMENTS]!.first_key };
  }

  /**
   * The archive's segments as a read saw them: `mark` changes on any move, rewrite or drop (a
   * new segment's id is past every id the table ever gave, `AUTOINCREMENT`; a drop alone
   * lowers the count), and `newest` is the newest segment's id. A read of segments takes it
   * with its fences: a read that then fails (a fence's content gone, its chunk collected)
   * failed because the archive changed when `mark` did, and is read again. A read.
   */
  archiveMark(): { mark: string; newest: number } {
    const { n, newest } = this.#sql.exec<{ n: number; newest: number | null }>(
      "SELECT COUNT(*) AS n, MAX(segment) AS newest FROM archive_segments").one();
    return { mark: `${n}:${newest ?? 0}`, newest: newest ?? 0 };
  }

  /**
   * Whether a segment made after `newest` may hold `room`'s mail past `after`: a move (a
   * tail's, a merge's, a rewrite's) that may have taken that room's hot rows out after a read
   * took its fences. By its keys and its rooms bloom, so another room's moves never count. A
   * read.
   */
  movedSince(newest: number, room: string, after: number): boolean {
    return this.#sql.exec<Fence>(
      "SELECT * FROM archive_segments WHERE segment > ? AND last_key > ?", newest, after)
      .toArray().some((fence) => bloomHas(fenceBloom(fence), room));
  }

  /**
   * The owner's view of a mail chain: the chain rooted at the hot message's root, or at
   * `archived.root` when the door read the chain's start from its segment; oldest first,
   * past `after`, each message with its recipients and how far each took it. Its archived
   * messages (read from their segments by the door, by range: `archived.mail`, each its body's
   * window) merge with the hot ones by seq, below `frontier` when the door has more to read.
   * The page fits one answer (`pages.ts`), its first body cut to fit and read on from
   * `offset` (`body_offset`, naming the message by `bodyMessage`), hot or archived alike. A
   * read.
   */
  chain(messageId: unknown, after: unknown, limit: unknown,
        placed: ReadonlyMap<string, Window> = new Map(), offset = 0,
        bodyMessage: unknown = null,
        archived: { readonly root: string; readonly mail: readonly ArchivedMail[];
                    readonly frontier: number | null } | null = null): {
      root: string; messages: ChainMail[]; more: boolean; placed: string[]; first: string | null;
    } {
    const maxRead = LEDGER_LIMITS.maxRead;
    if (typeof messageId !== "string" || !whole(after, 0)
        || !whole(limit, 1, maxRead)) {
      throw new Refusal("invalid",
                        `a chain read names a message id, after a seq, and 1 to ${maxRead}`);
    }
    const sql = this.#sql;
    let root = archived?.root;
    if (root === undefined) {
      root = sql.exec<{ chain_root: string }>(
        "SELECT chain_root FROM ledger_messages WHERE message_id = ?", messageId).toArray()[0]
        ?.chain_root;
      if (root === undefined) {
        throw new Refusal("refused", "no such message held");
      }
    }
    const below = archived?.frontier ?? Number.MAX_SAFE_INTEGER;
    const rows = sql.exec<StoredMessage>(
      "SELECT * FROM ledger_messages WHERE seq > ? AND seq < ? AND chain_root = ? " +
        "ORDER BY seq LIMIT ?", after, below, root, (limit as number) + 1).toArray();
    const cold = (archived?.mail ?? []).filter((mail) => mail.message.seq > (after as number)
      && mail.message.seq < below && mail.message.chain_root === root
      && !this.#purged(mail.message.room_id));
    const merged = [...rows.map((row) => ({ seq: row.seq, row, mail: null })),
                    ...cold.map((mail) => ({ seq: mail.message.seq, row: null, mail }))]
      .sort((x, y) => x.seq - y.seq).slice(0, (limit as number) + 1);
    const unread: string[] = [];
    let first: string | null = null;
    if (merged[0] !== undefined) {
      readsOn(merged[0].row?.message_id ?? merged[0].mail!.message.message_id, offset,
              bodyMessage);
    }
    const shown = merged.slice(0, limit as number).map((item, index) => {
      if (item.mail !== null) {
        // Archived: its window as the door read it (from `offset` when it is the first).
        const { message, body: window, recipients } = item.mail;
        const whole = window !== null && window.offset === 0 && window.end === window.size
          ? window.text : null;
        const integrity: Integrity = window === null ? "missing"
          : whole !== null && sha256Hex(whole) !== message.body_sha256 ? "tampered" : "ok";
        return {
          mail: {
            seq: message.seq, message_id: message.message_id, room_id: message.room_id,
            sender_kind: message.sender_kind, sender_id: message.sender_id,
            parent_id: message.parent_id, chain_depth: message.chain_depth,
            // A segment sealed before migration 9 holds no `reply_s`.
            created_at: message.created_at, reply_s: message.reply_s ?? null, body: null,
            integrity,
            recipients: [...recipients],
          } as ChainMail,
          text: integrity === "ok" ? window : null, unread: false,
        };
      }
      const row = item.row!;
      const stored = sql.exec<{ body: string; content_id: string | null; body_bytes: number }>(
        "SELECT body, content_id, body_bytes FROM message_bodies WHERE message_id = ?",
        row.message_id).toArray()[0];
      if (index === 0 && stored?.content_id != null) {
        first = stored.content_id;
      }
      const window = stored === undefined ? undefined : stored.content_id === null
        ? inlineWindow(stored.body, index === 0 ? offset : 0) : placed.get(stored.content_id);
      if (stored?.content_id != null && window === undefined) {
        unread.push(stored.content_id);
      }
      const [text, integrity] = checked(row, stored, window);
      return {
        mail: {
          seq: row.seq, message_id: row.message_id, room_id: row.room_id,
          sender_kind: row.sender_kind, sender_id: row.sender_id, parent_id: row.parent_id,
          chain_depth: row.chain_depth, created_at: row.created_at, reply_s: row.reply_s,
          body: null,
          integrity,
          recipients: sql.exec<{ agent_id: string; state: string }>(
            "SELECT agent_id, state FROM ledger_recipients WHERE message_id = ? " +
              "ORDER BY agent_id", row.message_id).toArray(),
        } as ChainMail,
        text, unread: stored?.content_id != null && window === undefined,
      };
    });
    // The page ends before a placed body (ADR-035) the door did not hand in, and fits the
    // answer (`pages.ts`); the bodies not handed are named, for it to read and ask again.
    const stop = shown.findIndex((m) => m.unread);
    const readable = stop < 0 ? shown : shown.slice(0, stop);
    const fixed = jsonBytes({ root, messages: [], more: true });
    const messages = readable.length === 0 ? [] : fitPage(fixed, readable,
      (m, room, isFirst) => m.text === null ? asIs(m.mail, room)
        : bodied(m.mail, m.text, room, isFirst));
    return { root, messages,
             more: merged.length > messages.length || archived?.frontier != null,
             placed: unread, first };
  }

  /** The seq of the chain's first hot message past `after`, or null. A read. */
  chainNext(root: string, after: number): number | null {
    return this.#sql.exec<{ seq: number | null }>(
      "SELECT MIN(seq) AS seq FROM ledger_messages WHERE chain_root = ? AND seq > ?", root, after)
      .one().seq;
  }

  // -- THE ARCHIVE: acked mail moved to segments (`segments.ts`) ----------------------------

  /**
   * In a unit, once a restore has loaded the rows (`restore.ts`): the seq allocator past every
   * seq they name, the archived ones' too, so none is given again.
   */
  restored(): void {
    this.#sql.exec("UPDATE ledger_usage SET last_seq = max(last_seq, coalesce((SELECT max(seq) " +
                     "FROM ledger_messages), 0), coalesce((SELECT max(last_key) FROM " +
                     "archive_segments), 0))");
  }

  /** The seq a message id carries, or null for one the object never gave. A read. */
  seqOf(messageId: string): number | null {
    const key = readIdKey(this.#sql);
    return key === null || !messageId.startsWith("msg_") ? null
      : idOrder(key, messageId.slice(4));
  }

  /** Whether a room is a deleted agent's, its segments not yet all rewritten. A read. */
  #purged(room: string): boolean {
    return this.#sql.exec("SELECT 1 FROM archive_purges WHERE room_id = ?", room).toArray()
      .length > 0;
  }

  /** Deleted agents' rooms, while segments may still hold their mail. A read. */
  purgedRooms(): string[] {
    return this.#sql.exec<{ room_id: string }>("SELECT room_id FROM archive_purges")
      .toArray().map((row) => row.room_id);
  }

  /**
   * The oldest acked hot message whose seq is below the archive's last key: acked after the
   * mail around it moved, so it goes into the segment its key falls in (`archivePick`), never
   * a new one that would overlap. A read of one index range.
   */
  #straggler(): number | null {
    return this.#sql.exec<{ seq: number | null }>(
      "SELECT min(seq) AS seq FROM ledger_messages WHERE unacked = 0 AND seq < (SELECT " +
        "coalesce(max(last_key), 0) FROM archive_segments WHERE stream = 'mail')").one().seq;
  }

  /** Whether the `archive` lane has a move to make (`archiveDue`). A read. */
  archiveDue(): boolean {
    return archiveDue(this.#usage(), LEDGER_LIMITS, () => this.#straggler() !== null);
  }

  /**
   * The next move's batch and the placed bodies to read for it; null when none waits. A
   * straggler's: every acked hot message whose key falls in the segment that holds the
   * oldest straggler's range or lies just past it (`into`), merged into it, so no two
   * segments ever overlap. Else the tail's: the oldest acked messages, every one past the
   * archive's last key, up to a seal (its lines' bytes or its records). A read.
   */
  archivePick(): { seqs: number[]; contents: string[]; into: Fence | null } | null {
    const sql = this.#sql;
    const straggler = this.#straggler();
    let into: Fence | null = null;
    let rows: { seq: number; line_bytes: number; content_id: string | null }[];
    if (straggler !== null) {
      into = sql.exec<Fence>(
        "SELECT * FROM archive_segments WHERE stream = 'mail' AND last_key >= ? " +
          "ORDER BY last_key LIMIT 1", straggler).one();
      rows = sql.exec<{ seq: number; line_bytes: number; content_id: string | null }>(
        "SELECT m.seq, m.line_bytes, b.content_id FROM ledger_messages m JOIN message_bodies b " +
          "ON b.message_id = m.message_id WHERE m.unacked = 0 AND m.seq >= ? AND m.seq <= ? " +
          "ORDER BY m.seq LIMIT ?", straggler, into.last_key, LEDGER_LIMITS.archiveRecords).toArray();
    } else {
      if (!sealable(this.#usage(), LEDGER_LIMITS)) {
        return null;
      }
      rows = sql.exec<{ seq: number; line_bytes: number; content_id: string | null }>(
        "SELECT m.seq, m.line_bytes, b.content_id FROM ledger_messages m JOIN message_bodies b " +
          "ON b.message_id = m.message_id WHERE m.unacked = 0 ORDER BY m.seq LIMIT ?",
        LEDGER_LIMITS.archiveRecords).toArray();
    }
    const taken = rows.slice(0, moveTake(rows.map((row) => row.line_bytes), into, LEDGER_LIMITS));
    return taken.length === 0 ? null : {
      seqs: taken.map((row) => row.seq),
      contents: taken.flatMap((row) => row.content_id === null ? [] : [row.content_id]),
      into,
    };
  }

  /**
   * The batch's rows as the object holds them, in seq order, a group at a time (never the
   * batch held at once): each message's row, its body's and its recipients', as
   * `each` takes them; false when one is no longer hot and acked.
   */
  #images(seqs: readonly number[],
          each: (message: StoredMessage, body: Record<string, SqlStorageValue>,
                 recipients: Record<string, SqlStorageValue>[]) => void): boolean {
    for (let at = 0; at < seqs.length; at += IMAGE_GROUP) {
      const group = seqs.slice(at, at + IMAGE_GROUP);
      const messages = this.#sql.exec<StoredMessage>(
        "SELECT * FROM ledger_messages WHERE seq IN (SELECT value FROM json_each(?)) " +
          "AND unacked = 0 ORDER BY seq", JSON.stringify(group)).toArray();
      if (messages.length !== group.length) {
        return false;
      }
      for (const message of messages) {
        each(message, this.#sql.exec<Record<string, SqlStorageValue>>(
          "SELECT * FROM message_bodies WHERE message_id = ?", message.message_id).one(),
             this.#sql.exec<Record<string, SqlStorageValue>>(
               "SELECT * FROM ledger_recipients WHERE message_id = ? ORDER BY agent_id",
               message.message_id).toArray());
      }
    }
    return true;
  }

  /** The digest of the batch's rows as held (`ImageDigest`), or null when one is gone. */
  #imageDigest(seqs: readonly number[]): string | null {
    const images = new ImageDigest();
    return this.#images(seqs, (message, body, recipients) =>
      images.add({ message, body, recipients })) ? images.digest() : null;
  }

  /**
   * A batch planned into a move's table (from its rows' lengths, never their bytes held;
   * packed, never an object a record): each message's record, its
   * length, room, time, and its placed body's content (`place` names it in the table, with
   * the hash it must have as the move reads it) or its inline body, checked here; the digest
   * of its rows as held; null when it changed since it was picked. A read.
   */
  archiveBatch(seqs: readonly number[], table: MoveTable,
               place: (contentId: string, bytes: number, sha256: string) => number):
      { digest: string } | null {
    const images = new ImageDigest();
    let count = 0;
    const held = this.#images(seqs, (message, body, recipients) => {
      images.add({ message, body, recipients });
      const parts = mailParts(message, body, recipients);
      const placed = body["content_id"] as string | null;
      if (parts.inline !== null
          && sha256Hex(parts.inline) !== message.body_sha256) {
        throw new Error("an archived body is not the body its message holds");
      }
      table.push(message.seq, message.chain_root, message.room_id, message.created_at,
                 parts.head.byteLength + message.body_bytes + parts.tail.byteLength,
                 placed === null ? MoveTable.INLINE : MoveTable.PLACED,
                 placed === null ? -1 : place(placed, message.body_bytes, message.body_sha256),
                 0);
      count++;
    });
    return !held || count === 0 ? null : { digest: images.digest() };
  }

  /**
   * Hot messages' parts (`MailParts`) by seq, read again for the chunk a move is making;
   * one missing (no longer hot and acked) is `archive_changed`. A read.
   */
  archiveParts(seqs: readonly number[]): Map<number, MailParts> {
    const parts = new Map<number, MailParts>();
    if (!this.#images(seqs, (message, body, recipients) =>
      parts.set(message.seq, mailParts(message, body, recipients)))) {
      throw new Refusal("archive_changed",
                        "archive_changed: a message moved went from the hot set mid-move");
    }
    return parts;
  }

  /**
   * In a move's second unit, its pieces' contents adopted: the segments it `replaced` (a
   * merge's or a rewrite's), each still held as read, gone; the batch (`seqs`), unchanged
   * since it was read (its digest), gone from the hot set; and each piece's fence named, the
   * schema holding no two to overlap. The purges' cursors move past what it replaced, and a
   * blocked archive is unblocked. Refused `archive_changed` when anything changed, so the
   * unit rolls back whole and the next pass picks again.
   */
  archiveCommit(seqs: readonly number[], expected: string, replaced: readonly Fence[],
                pieces: readonly { content_id: string;
                                   fence: Omit<Fence, "segment" | "content_id"> }[],
                now: number): void {
    // A piece a rewrite made again byte for byte (a purged segment's neighbour taken in
    // whole, alone in its piece) is that segment, kept as it stands: deleted, its content's
    // last reference would go with it, and the piece would name a content no longer held.
    const made = new Set(pieces.map((piece) => piece.content_id));
    for (const old of replaced) {
      const gone = made.has(old.content_id)
        ? this.#sql.exec("SELECT segment FROM archive_segments WHERE segment = ? AND " +
                           "content_id = ?", old.segment, old.content_id).toArray()
        : this.#sql.exec("DELETE FROM archive_segments WHERE segment = ? AND content_id = ? " +
                           "RETURNING segment", old.segment, old.content_id).toArray();
      if (gone.length === 0) {
        throw new Refusal("archive_changed",
                          "archive_changed: a replaced segment went between the units");
      }
    }
    const kept = new Set(replaced.map((old) => old.content_id).filter((id) => made.has(id)));
    if (seqs.length > 0) {
      if (this.#imageDigest(seqs) !== expected) {
        throw new Refusal("archive_changed",
                          "archive_changed: the batch changed between the move's units");
      }
      const list = JSON.stringify(seqs);
      const inList = "IN (SELECT message_id FROM ledger_messages WHERE seq IN " +
        "(SELECT value FROM json_each(?)))";
      // Recipients before their messages: their triggers read the message's size.
      this.#sql.exec(`DELETE FROM ledger_recipients WHERE message_id ${inList}`, list);
      this.#sql.exec(`DELETE FROM message_bodies WHERE message_id ${inList}`, list);
      this.#sql.exec(`DELETE FROM ledger_messages WHERE message_id ${inList}`, list);
    }
    // The purges' cursors stay where they are: what this replaced is gone, and what it
    // named comes after every cursor, its bloom naming no purged agent, so each purge still
    // visits every segment it had not (a jump past the replaced segments' ids
    // would skip the segments between them).
    for (const piece of pieces) {
      if (!kept.has(piece.content_id)) {
        this.#fence(piece.content_id, piece.fence, now);
      }
    }
    this.#sql.exec("UPDATE ledger_usage SET archive_blocked = 0");
  }

  /**
   * The segment a bounded rewrite left under the least, for the next pass to go on with,
   * derived from the fences alone (so an export's restore keeps it): the
   * smallest under `SEGMENT_LEAST_BYTES` while it is not the only one. Null when none. A
   * read of one index range.
   */
  #compactTarget(): Fence | null {
    // The bound as a literal, so the partial index `archive_segments_small` serves it.
    const small = this.#sql.exec<Fence>(
      `SELECT * FROM archive_segments WHERE bytes < ${SEGMENT_LEAST_BYTES} AND ` +
        "stream = 'mail' ORDER BY bytes LIMIT 1").toArray()[0];
    return small !== undefined && this.#sql.exec<{ n: number }>(
      "SELECT COUNT(*) AS n FROM (SELECT 1 FROM archive_segments WHERE stream = 'mail' " +
        "LIMIT 2)").one().n > 1 ? small : null;
  }

  /** Whether a segment under the least waits to take in its neighbours. A read. */
  archiveCompactPending(): boolean {
    return this.#compactTarget() !== null;
  }

  /** A segment's fence row, its content named (counted as a placed body's). In a unit. */
  #fence(contentId: string, fence: Omit<Fence, "segment" | "content_id">, now: number): number {
    return this.#sql.exec<{ segment: number }>(
      "INSERT INTO archive_segments (stream, first_key, last_key, first_at, last_at, records, " +
        "bytes, content_id, filer, trailer_offset, trailer_bytes, rooms, made_at) VALUES " +
        "('mail', ?, ?, ?, ?, ?, ?, ?, 'owner', ?, ?, ?, ?) RETURNING segment",
      fence.first_key, fence.last_key, fence.first_at, fence.last_at, fence.records,
      fence.bytes, contentId, fence.trailer_offset, fence.trailer_bytes, fence.rooms, now)
      .one().segment;
  }

  /** A segment's neighbour by key: the one just past it, else the one just before it. */
  fenceBeside(fence: Fence): Fence | null {
    return this.#sql.exec<Fence>(
      "SELECT * FROM archive_segments WHERE stream = 'mail' AND first_key > ? " +
        "ORDER BY first_key LIMIT 1", fence.last_key).toArray()[0]
      ?? this.#sql.exec<Fence>(
        "SELECT * FROM archive_segments WHERE stream = 'mail' AND last_key < ? " +
          "ORDER BY last_key DESC LIMIT 1", fence.first_key).toArray()[0] ?? null;
  }

  /** Whether the archive's last move was refused for the storage figure. A read. */
  archiveBlocked(): boolean {
    return this.#sql.exec<{ blocked: number }>(
      "SELECT archive_blocked AS blocked FROM ledger_usage").one().blocked === 1;
  }

  /** In a unit: the archive's move refused for the storage figure, so posts say so. */
  blockArchive(): void {
    this.#sql.exec("UPDATE ledger_usage SET archive_blocked = 1");
  }

  /**
   * In a unit, as an `archive` pass begins: the passes before it that never ended well and
   * the last one's error (null when it stopped before it could say), then this one counted
   * among them until it ends (kept in storage, so a pass killed with its isolate
   * still counts).
   */
  archiveBegin(): { fails: number; error: string | null } {
    const was = this.#sql.exec<{ fails: number; error: string | null }>(
      "SELECT archive_fails AS fails, archive_error AS error FROM ledger_usage").one();
    this.#sql.exec("UPDATE ledger_usage SET archive_fails = archive_fails + 1, " +
                     "archive_error = NULL");
    return was;
  }

  /** In a unit: an `archive` pass ended well (or for a cause it handles), so none failed. */
  archiveEnded(): void {
    this.#sql.exec("UPDATE ledger_usage SET archive_fails = 0, archive_error = NULL");
  }

  /**
   * In a unit: an `archive` pass refused `busy` (the isolate's pool had not the units free):
   * contention, not a failure, so the count and the last error stand as the pass found them.
   */
  archiveBusy(was: { fails: number; error: string | null }): void {
    this.#sql.exec("UPDATE ledger_usage SET archive_fails = ?, archive_error = ?", was.fails,
                   was.error);
  }

  /** Whether the hot set stands at its ceiling: the next post is refused `storage_busy`. */
  atHotCeiling(): boolean {
    return hotFull(this.#usage(), LEDGER_LIMITS);
  }

  /** When the archive last placed a segment (`made_at`), or 0 for none. A read. */
  lastPlaced(): number {
    return this.#sql.exec<{ at: number | null }>(
      "SELECT MAX(made_at) AS at FROM archive_segments").one().at ?? 0;
  }

  /** In a unit: an `archive` pass failed, as `error` says; it stays counted. */
  archiveFailed(error: string): void {
    this.#sql.exec("UPDATE ledger_usage SET archive_error = ?", error);
  }

  /** The segment whose key range holds `seq`, if any: segments never overlap, so one. */
  archiveFences(seq: number): Fence[] {
    return this.#sql.exec<Fence>(
      "SELECT * FROM archive_segments WHERE stream = 'mail' AND last_key >= ? AND " +
        "first_key <= ? ORDER BY last_key LIMIT 1", seq, seq).toArray();
  }

  /** A segment's fence row, if it is still held. A read. */
  fenceOf(segment: number): Fence | null {
    return this.#sql.exec<Fence>("SELECT * FROM archive_segments WHERE segment = ?", segment)
      .toArray()[0] ?? null;
  }

  /**
   * The next segment a deleted agent's mail may be in, for the lane to rewrite, the purges'
   * cursors moved past every segment whose bloom names none of them; null when none is left,
   * each purge then done. In a unit.
   */
  purgeNext(): { fence: Fence; compact: boolean } | null {
    const sql = this.#sql;
    // First, a segment a bounded rewrite left under the least, while it has a neighbour.
    const small = this.#compactTarget();
    if (small !== null) {
      return { fence: small, compact: true };
    }
    for (let batch = 0; batch < 64; batch++) {
      const purges = sql.exec<{ room_id: string; next_segment: number }>(
        "SELECT room_id, next_segment FROM archive_purges ORDER BY next_segment").toArray();
      if (purges.length === 0) {
        return null;
      }
      const from = purges[0]!.next_segment;
      const fences = sql.exec<Fence>(
        "SELECT * FROM archive_segments WHERE segment > ? ORDER BY segment LIMIT 256", from)
        .toArray();
      for (const fence of fences) {
        const bloom = fenceBloom(fence);
        if (purges.some((purge) => purge.next_segment < fence.segment
                        && bloomHas(bloom, purge.room_id))) {
          sql.exec("UPDATE archive_purges SET next_segment = ? WHERE next_segment < ?",
                   fence.segment - 1, fence.segment - 1);
          return { fence, compact: false };
        }
      }
      if (fences.length === 0) {
        sql.exec("DELETE FROM archive_purges WHERE next_segment >= ?", from);
        continue;
      }
      sql.exec("UPDATE archive_purges SET next_segment = ? WHERE next_segment < ?",
               fences.at(-1)!.segment, fences.at(-1)!.segment);
    }
    return null;
  }

  /** In a unit: past a segment whose bloom named a purged room but held none of its mail. */
  purgeSkip(segment: number): void {
    this.#sql.exec("UPDATE archive_purges SET next_segment = ? WHERE next_segment < ?",
                   segment, segment);
  }

  /** A move begun (its first unit): its upload and its batch's digest, until it ends. */
  moveBegun(stream: "mail" | "rewrite", intentId: string, expected: string, now: number,
            storedBefore: number): void {
    this.#sql.exec("INSERT INTO archive_moves (stream, intent_id, digest, started_at, " +
                     "stored_before) VALUES (?, ?, ?, ?, ?) ON CONFLICT (stream) DO UPDATE SET " +
                     "intent_id = excluded.intent_id, digest = excluded.digest, started_at = " +
                     "excluded.started_at, stored_before = excluded.stored_before", stream,
                   intentId, expected, now, storedBefore);
  }

  /** A move ended, adopted or given up: its row gone (only its own, when `intentId`). */
  moveEnded(stream: "mail" | "rewrite", intentId: string | null = null): void {
    this.#sql.exec("DELETE FROM archive_moves WHERE stream = ? AND (? IS NULL OR intent_id = ?)",
                   stream, intentId, intentId);
  }

  /** The bloom of a segment's records' rooms, as its fence row keeps it (hex). */
  static rooms(rooms: Iterable<string>): string {
    return Buffer.from(bloomOf(rooms)).toString("hex");
  }

  // -- MAIL TO THE OWNER'S OWN AGENTS: what the `runs` lane delivers -------------

  /**
   * Whether any mail waits for an agent's run: queued, or held while `room` (the inputs'
   * queue has room for any mail). A read of one index.
   */
  mailDue(room: boolean): boolean {
    return this.#sql.exec(
      `SELECT 1 FROM ledger_recipients WHERE ${DUE} AND (state = 'queued' OR ?) LIMIT 1`,
      room ? 1 : 0).toArray().length > 0;
  }

  /**
   * The oldest mail no run has taken, its body checked against its hash. A read. A body
   * placed in R2 (ADR-035) is the door's to read: handed in `placed` by content id, or
   * named (`content_id`) with no body, for the door to read and ask again.
   */
  nextMail(placed: ReadonlyMap<string, string> = new Map()): Delivery | null {
    // Driven from the agents (a `CROSS JOIN` keeps that order): each agent's queued rows
    // by `recipients_by_state`, an index seek an agent; only those rows are sorted.
    const row = this.#sql.exec<StoredMessage & { recipient: string; agent: string;
                                                 sender_name: string | null }>(
      "SELECT m.*, r.agent_id AS recipient, n.agent, coalesce(s.agent, o.display_name) " +
        "AS sender_name FROM native_agents n " +
        "CROSS JOIN ledger_recipients r ON r.agent_id = n.agent_id AND r.state = 'queued' " +
        "JOIN ledger_messages m ON m.message_id = r.message_id " +
        "LEFT JOIN native_agents s ON s.agent_id = m.sender_id " +
        "LEFT JOIN outside_agents o ON o.agent_id = m.sender_id " +
        "ORDER BY r.seq LIMIT 1").toArray()[0];
    if (row === undefined) {
      return null;
    }
    return this.#delivery(row, placed);
  }

  /**
   * A held mail to the owner's agent `agentId`, as `nextMail` reads it: a waiting run's
   * input, whose row keeps only the mail's reference (the run's `mail`) and reads the body
   * again as the run starts, a placed one (ADR-035) from R2 as `nextMail`'s. Null once the
   * mail is no longer held for it. A read.
   */
  mailFor(messageId: string, agentId: string,
          placed: ReadonlyMap<string, string> = new Map()): Delivery | null {
    const row = this.#sql.exec<StoredMessage & { recipient: string; agent: string;
                                                 sender_name: string | null }>(
      "SELECT m.*, r.agent_id AS recipient, n.agent, coalesce(s.agent, o.display_name) " +
        "AS sender_name FROM ledger_recipients r " +
        "JOIN native_agents n ON n.agent_id = r.agent_id " +
        "JOIN ledger_messages m ON m.message_id = r.message_id " +
        "LEFT JOIN native_agents s ON s.agent_id = m.sender_id " +
        "LEFT JOIN outside_agents o ON o.agent_id = m.sender_id " +
        "WHERE r.message_id = ? AND r.agent_id = ? AND r.unacked = 1",
      messageId, agentId).toArray()[0];
    return row === undefined ? null : this.#delivery(row, placed);
  }

  /** A mail row as its run reads it, its body checked against its hash. */
  #delivery(row: StoredMessage & { recipient: string; agent: string;
                                   sender_name: string | null },
            placed: ReadonlyMap<string, string>): Delivery {
    const stored = this.#sql.exec<{ body: string; content_id: string | null }>(
      "SELECT body, content_id FROM message_bodies WHERE message_id = ?", row.message_id)
      .toArray()[0];
    const kept = stored === undefined ? undefined
      : stored.content_id === null ? stored.body : placed.get(stored.content_id);
    const unread = stored?.content_id != null && kept === undefined ? stored.content_id : null;
    const [body, integrity]: [string | null, Integrity] = kept === undefined
      ? [null, "missing"]
      : sha256Hex(kept) !== row.body_sha256 ? [null, "tampered"] : [kept, "ok"];
    return { content_id: unread, message_id: row.message_id, agent: row.agent,
             agent_id: row.recipient, room_id: row.room_id, thread: row.chain_root,
             sender_id: row.sender_id, sender_kind: row.sender_kind,
             sender_name: row.sender_kind === OWNER ? OWNER : row.sender_name ?? "", body,
             integrity, authority: authorityOf(row.authority, row.command_center_id),
             attended: row.attended === 1, parent: row.parent_id };
  }

  /**
   * In the run's admission unit: the mail taken by its agent's run, read. Its recipient row
   * still holds it, so it is never evicted before the run answers it (`settled`).
   */
  taken(messageId: string, agentId: string, now: number = clock()): void {
    this.#restate("UPDATE ledger_recipients SET state = 'read', changed_at = ?, read_at = ? " +
                    `WHERE message_id = ? AND agent_id = ? AND ${DUE}`, now, now, messageId,
                  agentId);
  }

  /**
   * In a run's settle unit, however it settles: the mail it took no longer held by its
   * agent's recipient row.
   */
  settled(messageId: string, agent: string): void {
    this.#sql.exec("UPDATE ledger_recipients SET unacked = 0 WHERE message_id = ? AND " +
                     "agent_id = ? AND unacked = 1", messageId, nativeId(agent));
  }

  /** In a unit: mail no run may take (its refusal's code), failed and no longer held. */
  undeliverable(messageId: string, agentId: string, code: RefusalCode,
                now: number = clock()): void {
    this.#restate("UPDATE ledger_recipients SET state = 'failed', unacked = 0, changed_at = ?, " +
                    `failed_reason = ? WHERE message_id = ? AND agent_id = ? AND ${DUE}`, now,
                  code, messageId, agentId);
  }

  /**
   * In a unit: a run's hand-off (`messageId`, the owner's agent's mail to the vendor's own
   * agent `agentId`) withdrawn while that agent has not read it: failed (`due_passed`), no
   * longer held, and no page of its mailbox returns it. Whether it was not read: withdrawn
   * now, or gone with its agent; one read stays the reader's.
   */
  withdraw(messageId: string, agentId: string, now: number = clock()): boolean {
    const state = this.#sql.exec<{ state: string }>(
      "SELECT state FROM ledger_recipients WHERE message_id = ? AND agent_id = ?", messageId,
      agentId).toArray()[0]?.state;
    // Unread: queued, rung (`woken`), or held back by the agent's own wake cap (`held_cap`).
    const unread = state === undefined || ["queued", "woken", "held_cap"].includes(state);
    if (state !== undefined && unread) {
      this.#restate("UPDATE ledger_recipients SET state = 'failed', unacked = 0, changed_at = " +
                      "?, failed_reason = ? WHERE message_id = ? AND agent_id = ?", now,
                    DUE_PASSED, messageId, agentId);
    }
    return unread;
  }

  /**
   * How many of the hand-offs to the outside agent `agentId` were withdrawn unread (`withdraw`)
   * since it last read any of its mail, by when each was withdrawn and when it last read. A
   * read.
   */
  misses(agentId: string): number {
    return this.#sql.exec<{ n: number }>(
      "SELECT COUNT(*) AS n FROM ledger_recipients WHERE agent_id = ? AND failed_reason = ? " +
        "AND changed_at > coalesce((SELECT MAX(read_at) FROM ledger_recipients WHERE " +
        "agent_id = ?), 0)", agentId, DUE_PASSED, agentId).one().n;
  }

  /**
   * The client message id `messageId` was posted under by `senderId`, while it is hot; null
   * for another sender's, or one no longer held. A read.
   */
  postedAs(messageId: string, senderId: string): string | null {
    return this.#sql.exec<{ client_message_id: string }>(
      "SELECT client_message_id FROM ledger_messages WHERE message_id = ? AND sender_id = ?",
      messageId, senderId).toArray()[0]?.client_message_id ?? null;
  }

  /** In a unit: mail whose run has to wait for the inputs' queue, held until it has room. */
  hold(messageId: string, agentId: string, now: number = clock()): void {
    this.#restate("UPDATE ledger_recipients SET state = 'held_cap', changed_at = ? WHERE " +
                    `message_id = ? AND agent_id = ? AND ${DUE}`, now, messageId, agentId);
  }

  /** In a unit, once the inputs' queue has room: every held mail queued again. */
  release(now: number = clock()): void {
    this.#restate("UPDATE ledger_recipients SET state = 'queued', changed_at = ? " +
                    `WHERE ${DUE} AND state = 'held_cap'`, now);
  }

  /** The readers holding the most unread mail, at most three, as the owner knows them. */
  #holders(): string {
    return this.#sql.exec<{ reader: string; unacked: number; name: string | null }>(
      "SELECT r.reader, r.unacked, coalesce(o.display_name, n.agent) AS name FROM " +
        "ledger_readers r LEFT JOIN outside_agents o ON o.agent_id = r.reader LEFT JOIN " +
        "native_agents n ON n.agent_id = r.reader WHERE r.unacked > 0 " +
        "ORDER BY r.unacked DESC, r.reader LIMIT 3").toArray()
      .map((row) => `${row.reader === OWNER ? "you" : row.name ?? row.reader} (${row.unacked})`)
      .join(", ");
  }

  /**
   * Room for one more message, else its refusal: too much mail unread (`ledger_full`), or the
   * hot ceiling. The ceiling is `storage_busy`, transient, while the archive lane can move
   * acked mail out; while its moves are blocked at the storage figure it clears only when the
   * owner frees space or upgrades, so it is the one wall (`storage_full`, terminal, its facts
   * marked `ceiling`), the same answer for every poster: a door, a run's reply, its placement.
   */
  #roomForOne(needed: number): void {
    const room = postRoom(this.#usage(), LEDGER_LIMITS);
    if (room === "unread") {
      const most = LEDGER_LIMITS.maxUnacked;
      throw new Refusal("ledger_full", `${LEDGER_FULL}: too much mail is unread (${most} ` +
                        `messages wait for their readers; the most for ${this.#holders()}); ` +
                        "reading and acking mail makes room");
    }
    if (room === "hot") {
      if (this.archiveBlocked()) {
        // The one wall, marked as the ceiling's: an inbound app's event is told to send it
        // again (`OwnerDO#inboundRefused`), as at a ceiling that clears by itself.
        const wall = this.#wall(needed);
        throw new Refusal(wall.code, wall.message, { facts: { ...wall.facts, ceiling: true } });
      }
      throw new Refusal("storage_busy",
                        `${STORAGE_BUSY}: your storage is catching up, moving older mail ` +
                        "out");
    }
  }

  /**
   * The bytes of the owner's mail, as the one number counts them: each hot message's
   * lines past its body, its body inline or placed (once a content), and every archive
   * segment's content. A read.
   */
  storedBytes(): number {
    return this.#sql.exec<{ bytes: number }>(
      "SELECT coalesce((SELECT SUM(body_bytes) FROM message_bodies WHERE content_id IS NULL), " +
        "0) + coalesce((SELECT SUM(meta_bytes) FROM message_bodies), 0) + " +
        "coalesce((SELECT SUM(size) FROM file_contents WHERE content_id IN (SELECT " +
        "content_id FROM message_bodies WHERE content_id IS NOT NULL UNION SELECT content_id " +
        "FROM archive_segments)), 0) AS bytes").one().bytes;
  }

  // -- MAILBOX_RECEIPT ------------------------------------------------------

  /**
   * Messages to this reader past its cursor; a reread returns the same message_ids.
   *
   * A page fits one answer (`pages.ts`): whole messages while their JSON fits `pageBytes`,
   * and at least one, the first's body cut at a character to fit when it does not, saying
   * so (`body_bytes`, `body_next_offset`, `truncated`); `bodyOffset` reads the first's body
   * from that byte, so a read by range returns the rest. `maxBytes` bounds it further:
   * whole messages (each measured as returned, plus `padBytes` for the caller's own
   * wrapping) while they fit, and at least one. A body placed in R2 (ADR-035) is the door's
   * to read first (`placedNext`), handed in `placed` by content id as its window; the page
   * ends before a placed body it was not handed, even its first (an empty page, `more`,
   * which the door reads again). Only a returned message is marked read (`read_at`), so
   * a held-back one stays unread until a read returns it.
   */
  read(origin: Actor, limit: unknown, maxBytes: unknown = null, padBytes: unknown = 0,
       now: number = clock(), placed: ReadonlyMap<string, Window> = new Map(),
       bodyOffset = 0, pageBytes: number = PAGE_BYTES, bodyMessage: unknown = null): MailPage {
    const maxRead = LEDGER_LIMITS.maxRead;
    if (!whole(limit, 1, maxRead)) {
      throw new Refusal("invalid", `limit is 1 to ${maxRead}`);
    }
    if (maxBytes !== null && !whole(maxBytes, 1)) {
      throw new Refusal("invalid", "max_bytes is a positive integer");
    }
    if (!whole(padBytes, 0)) {
      throw new Refusal("invalid", "pad_bytes is a non-negative integer");
    }
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      const reader = this.#reader(origin);
      const cursor = this.#cursor(reader);
      const rows = sql.exec<StoredMessage & { state: string }>(
        "SELECT m.*, r.state FROM ledger_recipients r JOIN ledger_messages m " +
          "ON m.message_id = r.message_id WHERE r.agent_id = ? AND r.seq > ? " +
          "AND r.state != 'failed' " +
          "ORDER BY r.seq LIMIT ?", reader, cursor, limit,
      ).toArray();
      const ids = JSON.stringify(rows.map((r) => r.message_id));
      const stored = new Map(sql.exec<{ message_id: string; body: string;
                                        content_id: string | null; body_bytes: number }>(
        "SELECT message_id, body, content_id, body_bytes FROM message_bodies WHERE " +
          "message_id IN (SELECT value FROM json_each(?))", ids,
      ).toArray().map((b) => [b.message_id, b]));
      const messages: ReadMail[] = [];
      let used = jsonBytes({ reader, messages: [], more: true });
      let padded = 0;
      let bodyBytes = 0;
      let cut = false;
      for (const row of rows) {
        if (messages.length === 0) {
          readsOn(row.message_id, bodyOffset, bodyMessage);
        }
        const kept = stored.get(row.message_id);
        const window = kept === undefined ? undefined : kept.content_id === null
          ? inlineWindow(kept.body, messages.length === 0 ? bodyOffset : 0)
          : placed.get(kept.content_id);
        bodyBytes += row.body_bytes;
        // A placed body the door did not read first ends the page there: it reads again.
        // Past the first, a body larger than the page cannot fit it whole.
        if ((messages.length && bodyBytes > pageBytes)
            || (window === undefined && kept !== undefined)) {
          cut = true;
          break;
        }
        const [text, integrity] = checked(row, kept, window);
        const message: Mail = {
          seq: row.seq, message_id: row.message_id, room_id: row.room_id,
          sender_kind: row.sender_kind, sender_id: row.sender_id, parent_id: row.parent_id,
          chain_depth: row.chain_depth, created_at: row.created_at,
          reply_s: row.reply_s, body: null, integrity,
        };
        const comma = messages.length ? 1 : 0;
        const room = pageBytes - used - comma;
        const fit = room <= 0 ? null : text === null ? asIs(message, room)
          : bodied(message, text, room, messages.length === 0);
        if (fit === null || fit.bytes > room) {
          if (messages.length === 0) {
            throw new Error("a page's first message is always answered");
          }
          cut = true;
          break;
        }
        padded += (padBytes as number) + fit.bytes;
        if (messages.length && maxBytes !== null && padded > (maxBytes as number)) {
          break;
        }
        used += comma + fit.bytes;
        messages.push(fit.item);
        if (["queued", "held_cap", "woken"].includes(row.state)) {
          this.#restate("UPDATE ledger_recipients SET state = 'read', changed_at = ?, " +
                          "read_at = ? WHERE message_id = ? AND agent_id = ?", now, now,
                        row.message_id, reader);
        }
      }
      return { reader, messages, more: cut || messages.length < rows.length };
    });
  }

  /**
   * The placed bodies (ADR-035) the next read of `limit` would return, by content id, in
   * order, while their bytes fit a page (`pageBytes`; the first always), and the first
   * message's own when it is placed (the one `body_offset` reads from): a read, for the
   * door to read their windows from R2 before its read's unit (`Bodies.locate` in the same
   * turn).
   */
  placedNext(origin: Actor, limit: unknown, pageBytes: number = PAGE_BYTES):
      { contents: string[]; first: string | null } {
    const maxRead = LEDGER_LIMITS.maxRead;
    if (!whole(limit, 1, maxRead)) {
      throw new Refusal("invalid", `limit is 1 to ${maxRead}`);
    }
    const reader = this.#reader(origin);
    const rows = this.#sql.exec<{ body_bytes: number; content_id: string | null }>(
      "SELECT b.body_bytes, b.content_id FROM ledger_recipients r JOIN message_bodies b " +
        "ON b.message_id = r.message_id WHERE r.agent_id = ? AND r.seq > ? " +
        "AND r.state != 'failed' " +
        "ORDER BY r.seq LIMIT ?", reader, this.#cursor(reader), limit,
    ).toArray();
    const wanted: string[] = [];
    let bytes = 0;
    for (const [index, row] of rows.entries()) {
      bytes += row.body_bytes;
      if (index > 0 && bytes > pageBytes) {
        break;
      }
      if (row.content_id !== null) {
        wanted.push(row.content_id);
      }
    }
    return { contents: wanted, first: rows[0]?.content_id ?? null };
  }

  #cursor(reader: string): number {
    return this.#sql.exec<{ through_seq: number }>(
      "SELECT through_seq FROM ledger_readers WHERE reader = ?", reader,
    ).toArray()[0]?.through_seq ?? 0;
  }

  /** The newest seq of this reader's own mail: never another reader's count. */
  #newest(reader: string): number {
    return this.#sql.exec<{ top: number }>(
      "SELECT COALESCE(MAX(seq), 0) AS top FROM ledger_recipients WHERE agent_id = ?", reader,
    ).one().top;
  }

  ack(origin: Actor, through: unknown, now: number = clock()):
      { reader: string; through: number } {
    if (!whole(through, 0)) {
      throw new Refusal("invalid", "through is a ledger seq");
    }
    return this.#storage.transactionSync(() => {
      const reader = this.#reader(origin);
      const before = this.#cursor(reader);
      // At or behind the cursor is a retry: a no-op success, even after the acked mail
      // was evicted. The reader's row holds the ack: its cursor and when it last moved.
      if (through <= before) {
        return { reader, through: before };
      }
      if (through > this.#newest(reader)) {
        throw new Refusal("refused", "ack is past this reader's mail");
      }
      const sql = this.#sql;
      sql.exec("INSERT INTO ledger_readers (reader, through_seq, acked_at) VALUES (?, ?, ?) " +
                 "ON CONFLICT (reader) DO UPDATE SET through_seq = excluded.through_seq, " +
                 "acked_at = excluded.acked_at", reader, through, now);
      // Each newly acked recipient row stops holding its message (an index range of this
      // reader's unacked mail); its triggers free the mailbox and the sender's share.
      sql.exec("UPDATE ledger_recipients SET unacked = 0 WHERE agent_id = ? AND unacked = 1 " +
                 "AND seq <= ?", reader, through);
      return { reader, through };
    });
  }

  /**
   * A client's one enabled agent in a command center whose wake kind its client subscribes
   * (MCP Events), or none.
   */
  subscriber(origin: Origin, commandCenter: string): Agent | undefined {
    const agent = this.#sql.exec<Agent>(
      "SELECT * FROM outside_agents WHERE command_center_id = ? AND outside_client = ? " +
        "AND outside_family = ? AND disabled_reason IS NULL", commandCenter,
      origin.client, origin.family,
    ).toArray()[0];
    return agent !== undefined && kindFor(agent.delivery_method)?.push?.callback === "subscribe"
      ? agent : undefined;
  }

  /**
   * Store one doorbell subscription: from an agent's own client (`origin`, MCP
   * Events, after the binder verified its callback), for its one enabled agent in the
   * command center it names, whose wake kind its client subscribes; or from the owner
   * (`origin` null), for the agent and the kind it pasted a token for, which must be the
   * agent's own kind and one whose record has the owner hand it over. Keyed by the id the
   * binder derived (never the caller's): a repeat refreshes it (the blob replaced, the
   * replaced one signing beside it for the record's rotation window, its lifetime
   * re-granted, its last answer forgotten); another caller's id is refused. At most
   * `SUBSCRIPTIONS_PER_AGENT` an agent (`subscription_limit`), its lapsed ones let go first.
   * The agent's id and the expiry granted.
   */
  subscribe(origin: Origin | null, request: Subscription, now: number = clock()):
      { agent_id: string; expires_at: number | null } {
    if (typeof request.subscription_id !== "string"
        || !SUBSCRIPTION_ID.test(request.subscription_id)) {
      throw new Refusal("invalid", "invalid subscription id");
    }
    const expires = request.expires_at;
    if (expires !== null && (typeof expires !== "number" || !Number.isFinite(expires)
                             || expires <= now)) {
      throw new Refusal("invalid", "expires_at is a time after now, or null");
    }
    const follow = follows({ board: request.board, rooms: request.rooms });
    if (typeof request.blob !== "string" || !request.blob || typeof request.kid !== "string"
        || !whole(request.version, 1)) {
      throw new Refusal("invalid", "invalid sealed subscription");
    }
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      const agent = origin === null
        ? (typeof request.agent_id === "string" ? this.#agent(request.agent_id) : undefined)
        : this.subscriber(origin, request.command_center_id ?? "");
      const kind = agent === undefined ? null : kindFor(agent.delivery_method);
      const push = kind?.push ?? null;
      const mine = origin === null ? push?.callback === "owner" && request.kind === kind!.id
        : push?.callback === "subscribe";
      if (agent === undefined || agent.disabled_reason !== null || push === null || !mine) {
        throw new Refusal("refused", origin === null ? "not an agent whose doorbell the owner sets"
          : "not this caller's subscribing agent");
      }
      const principal = origin === null ? OWNER : origin.client;
      const held = sql.exec<CallbackRow>(
        "SELECT * FROM wake_callbacks WHERE subscription_id = ?", request.subscription_id,
      ).toArray()[0];
      if (held !== undefined && (held.principal !== principal || held.agent_id !== agent.agent_id)) {
        throw new Refusal("refused", "not this caller's subscription");
      }
      // The agent's lapsed subscriptions are let go, so none holds a place it no longer uses.
      sql.exec("DELETE FROM wake_callbacks WHERE agent_id = ? AND expires_at IS NOT NULL " +
                 "AND expires_at <= ?", agent.agent_id, now);
      // The schema's trigger holds the same bound; this answers it as a refusal.
      if (held === undefined && sql.exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM wake_callbacks INDEXED BY wake_callbacks_by_agent " +
          "WHERE agent_id = ?", agent.agent_id).one().n >= SUBSCRIPTIONS_PER_AGENT) {
        throw new Refusal("subscription_limit",
                          `subscription_limit: ${SUBSCRIPTIONS_PER_AGENT} doorbell ` +
                          "subscriptions an agent; end one first",
                          { facts: { limit: "subscriptions", max: SUBSCRIPTIONS_PER_AGENT } });
      }
      const grace = push.events?.rotation_grace_s ?? 0;
      const previous = held === undefined || grace === 0 ? [null, null, null]
        : [held.blob, held.version, now + grace];
      sql.exec(
        "INSERT INTO wake_callbacks (subscription_id, agent_id, principal, kind, board, rooms, " +
          "blob, kid, version, previous_blob, previous_version, previous_until, expires_at, " +
          "created_at, refreshed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT (subscription_id) DO UPDATE SET board = excluded.board, " +
          "rooms = excluded.rooms, blob = excluded.blob, kid = excluded.kid, " +
          "version = excluded.version, previous_blob = excluded.previous_blob, " +
          "previous_version = excluded.previous_version, " +
          "previous_until = excluded.previous_until, expires_at = excluded.expires_at, " +
          "refreshed_at = excluded.refreshed_at, status = NULL",
        request.subscription_id, agent.agent_id, principal, kind!.id, follow.board ? 1 : 0,
        JSON.stringify(follow.rooms), request.blob, request.kid, request.version,
        ...previous, expires, now, now,
      );
      return { agent_id: agent.agent_id, expires_at: expires };
    });
  }

  /**
   * The caller that holds a subscription ends it (MCP Events `events/unsubscribe`, keyed by
   * the id the binder derived from its name, arguments and URL). Repeating it is harmless.
   */
  unsubscribe(origin: Origin | null, subscriptionId: unknown): boolean {
    if (typeof subscriptionId !== "string" || !SUBSCRIPTION_ID.test(subscriptionId)) {
      throw new Refusal("invalid", "invalid subscription id");
    }
    return this.#storage.transactionSync(() => this.#sql.exec(
      "DELETE FROM wake_callbacks WHERE subscription_id = ? AND principal = ? " +
        "RETURNING subscription_id", subscriptionId, origin === null ? OWNER : origin.client,
    ).toArray().length > 0);
  }

  /**
   * The agent's subscriptions the doorbell may send to now: its current kind's, unexpired,
   * while the agent is enabled. A read, so the doorbell rechecks them right before it sends.
   */
  callbacks(agentId: string, now: number): LiveCallback[] {
    return this.#sql.exec<CallbackRow>(
      "SELECT c.*, a.delivery_method FROM wake_callbacks c INDEXED BY wake_callbacks_by_agent " +
        "JOIN outside_agents a ON a.agent_id = c.agent_id WHERE c.agent_id = ? " +
        "AND a.disabled_reason IS NULL AND (c.expires_at IS NULL OR c.expires_at > ?) " +
        "ORDER BY c.subscription_id", agentId, now,
    ).toArray().filter((row) => kindFor(row.delivery_method)?.id === row.kind).map((row) => ({
      subscription_id: row.subscription_id, agent_id: row.agent_id, principal: row.principal,
      kind: row.kind, board: row.board === 1, rooms: JSON.parse(row.rooms) as string[],
      blob: row.blob, kid: row.kid, version: row.version,
      previous: row.previous_blob !== null && row.previous_until !== null
          && row.previous_until > now
        ? { blob: row.previous_blob, version: row.previous_version! } : null,
      rung: row.rung, status: row.status,
    }));
  }

  /** These subscriptions are sent `wake` (`<wake_id>.<fold>`): marked before the byte. */
  rung(subscriptionIds: readonly string[], wake: string): void {
    for (const id of subscriptionIds) {
      this.#sql.exec("UPDATE wake_callbacks SET rung = ? WHERE subscription_id = ?", wake, id);
    }
  }

  /**
   * A subscription's answer to `wake`, recorded as its own: a 429 leaves it owed the wake
   * again (its mark cleared), anything else settles it for that wake.
   */
  answered(subscriptionId: string, wake: string, status: number): void {
    this.#sql.exec(
      "UPDATE wake_callbacks SET status = ?, rung = CASE WHEN ? = 429 AND rung = ? THEN NULL " +
        "ELSE rung END WHERE subscription_id = ?", status, status, wake, subscriptionId,
    );
  }

  /**
   * A subscription's blob resealed under the gateway's active kid (`ringDoorbell`, or the
   * platform's sweep), stored only over the blob and version it was resealed from: a refresh
   * meanwhile stores its own secret at `DOORBELL_VERSION` again, so the version alone would
   * let the old secret's reseal overwrite it. Whether it was stored.
   */
  resealed(subscriptionId: string, from: { readonly version: number; readonly blob: string },
           to: Resealed): boolean {
    return this.#sql.exec("UPDATE wake_callbacks SET blob = ?, kid = ?, version = ? " +
                            "WHERE subscription_id = ? AND version = ? AND blob = ?",
                          to.blob, to.kid, to.version, subscriptionId, from.version,
                          from.blob).rowsWritten > 0;
  }

  /**
   * Every subscription's sealed blob, for the platform's sweep before a gateway kid leaves
   * the ring (`Doorbell.reseal`): its version, kid and blob, and the secret a refresh
   * replaced while it still signs (`previous_until` past `now`), else null. A read.
   */
  sealedCallbacks(now: number): { subscription_id: string; version: number; kid: string;
                                  blob: string; previous: string | null }[] {
    return this.#sql.exec<{ subscription_id: string; version: number; kid: string; blob: string;
                            previous: string | null }>(
      "SELECT subscription_id, version, kid, blob, CASE WHEN previous_until > ? " +
        "THEN previous_blob END AS previous FROM wake_callbacks ORDER BY subscription_id", now,
    ).toArray();
  }

  /**
   * The agents a board or room write rings: each enabled ringing agent with a live
   * subscription that follows `collection` (`board`, or the room named), with its client
   * and command center, for the object to hold to its grant.
   */
  followers(collection: string, board: boolean, now: number):
      { agent_id: string; client: string; command_center_id: string }[] {
    return this.#sql.exec<{ agent_id: string; client: string; command_center_id: string }>(
      "SELECT DISTINCT a.agent_id, a.outside_client AS client, a.command_center_id " +
        "FROM wake_callbacks c JOIN outside_agents a ON a.agent_id = c.agent_id " +
        "WHERE a.disabled_reason IS NULL AND (c.expires_at IS NULL OR c.expires_at > ?) AND " +
        (board ? "c.board = 1" : "EXISTS (SELECT 1 FROM json_each(c.rooms) WHERE value = ?)") +
        " ORDER BY a.agent_id", ...(board ? [now] : [now, collection]),
    ).toArray().filter((agent) => rings(this.#agent(agent.agent_id)!));
  }

  /**
   * A board or room row changed (`after` the clock's cursor before it): each agent named
   * (the object's `followers`, held to their grants) has it in its open wake, opened if
   * none is.
   */
  changed(change: Exclude<Change, "mail">, after: number, agentIds: readonly string[],
          now: number = clock()): void {
    this.#storage.transactionSync(() => this.#open(agentIds, CHANGE_BIT[change], after, now));
  }

  /**
   * Fold `bit` and `after` into each agent's open wake, or open one that waits out the
   * agent's batch window, so a burst rings once.
   */
  #open(agentIds: readonly string[], bit: number, after: number, now: number): void {
    const sql = this.#sql;
    for (const agentId of agentIds) {
      if (sql.exec(
        "UPDATE ledger_wakes SET changes = changes | ?, after = MIN(after, ?), " +
          `fold = fold + 1 WHERE agent_id = ? AND ${OPEN} RETURNING wake_id`, bit, after, agentId,
      ).toArray().length) {
        continue;
      }
      sql.exec(
        "INSERT INTO ledger_wakes (wake_id, agent_id, state, due, changes, after, created_at) " +
          "SELECT ?, agent_id, 'pending', ? + batch_window_s, ?, ?, ? FROM outside_agents " +
          "WHERE agent_id = ?",
        "wake_" + randomHex(16), now, bit, after, now, agentId,
      );
    }
  }

  /**
   * A changed or revoked grant: every agent of that outside client has its
   * open wakes suppressed and its client's own subscriptions erased, so it subscribes again
   * under the new grant. The owner's pasted tokens stay: the client did not hand them over,
   * and each send still rechecks the client's grant. Its ids; an index range.
   */
  suppressClient(client: string, now: number): string[] {
    return this.#storage.transactionSync(() => {
      const agents = this.#sql.exec<Agent>(
        "SELECT * FROM outside_agents WHERE outside_client = ?", client,
      ).toArray();
      for (const agent of agents) {
        this.#suppress(agent.agent_id, "grant", now);
        this.#erase(agent.agent_id, false);
      }
      return agents.map((agent) => agent.agent_id);
    });
  }

  // -- the schedule: wakes ---------------------------------------------------------

  #suppress(agentId: string, reason: string, now: number): void {
    this.#sql.exec(
      "UPDATE ledger_wakes SET state = 'suppressed', receipt_json = ?, settled_at = ? " +
        `WHERE agent_id = ? AND ${OPEN}`, canonical({ reason }), now, agentId,
    );
    this.#prune();
  }

  /**
   * Erase the agent's subscriptions in the caller's transaction: every one, or (`owners`
   * false) its client's own, leaving the owner's pasted tokens.
   */
  #erase(agentId: string, owners: boolean): void {
    this.#sql.exec("DELETE FROM wake_callbacks WHERE agent_id = ?" +
                     (owners ? "" : " AND principal != 'owner'"), agentId);
  }

  /** Settled schedule rows past the newest `maxSettledWakes`. */
  #prune(): void {
    const sql = this.#sql;
    const over = this.#usage().settled_wakes - LEDGER_LIMITS.maxSettledWakes;
    if (over > 0) {
      sql.exec(
        "DELETE FROM ledger_wakes WHERE wake_id IN (SELECT wake_id FROM ledger_wakes " +
          "WHERE settled_at IS NOT NULL ORDER BY settled_at, rowid LIMIT ?)", over,
      );
    }
  }

  /**
   * Open wakes that are due, oldest first: what the `wakes` lane's claim pass takes.
   * The object is its owner, so there is no cross-owner fairness pass.
   */
  dueOpen(now: number, limit: number): Wake[] {
    return this.#sql.exec<Wake>(
      "SELECT wake_id, agent_id, state, due, claim_id FROM ledger_wakes " +
        `WHERE ${OPEN} AND due <= ? ORDER BY due LIMIT ?`, now, limit,
    ).toArray();
  }

  /** Claims whose lease has lapsed, oldest first: what the lane's recover pass takes. */
  lapsedClaims(now: number, limit: number): Wake[] {
    return this.#sql.exec<Wake>(
      "SELECT wake_id, agent_id, state, due, claim_id FROM ledger_wakes " +
        "WHERE state = 'sending' AND due <= ? ORDER BY due LIMIT ?", now, limit,
    ).toArray();
  }

  /**
   * Before any byte: the claimed agent's IDs, mailbox cursor and changes.
   *
   * A wake whose agent is gone, disabled or no longer rings, or whose client's grant no
   * longer stands, is suppressed instead. A wake past the owner's hourly cap for its agent
   * waits until the cap allows it (GCRA with no burst: one ring each `3600 / cap` seconds,
   * so never more than `cap` in any hour), its queued mail held at `held_cap`; with no
   * cap, none counts.
   * The claim is unmarked: the in-process sender calls `mark()` before its first byte.
   * Nothing is claimed while the owner is not admitted (`require_work`, read in the claim's
   * own unit): the row waits, `held`, for the owner's readmission.
   */
  claim(wakeId: unknown, now: number): Claim {
    if (typeof wakeId !== "string") {
      throw new Refusal("invalid", "wake_id is a wake id");
    }
    const sql = this.#sql;
    return this.#storage.transactionSync((): Claim => {
      const wake = sql.exec<StoredWake>(
        `SELECT * FROM ledger_wakes WHERE wake_id = ? AND ${OPEN} AND due <= ?`, wakeId, now,
      ).toArray()[0];
      if (wake === undefined) {
        return { outcome: "not_due" };
      }
      if (!this.#admitted()) {
        return { outcome: "held" };
      }
      const agent = this.#agent(wake.agent_id);
      const live = agent !== undefined && rings(agent);
      if (!live || !this.#grants.live(agent.outside_client)) {
        this.#suppress(wake.agent_id, live ? "grant" : "agent", now);
        return { outcome: "suppressed", agent_id: wake.agent_id };
      }
      const cap = agent.max_wakes_per_hour;
      if (cap !== null) {
        const tat = agent.wake_tat ?? now;
        if (tat > now) {
          sql.exec("UPDATE ledger_wakes SET due = MAX(due, ?) WHERE wake_id = ?", tat, wakeId);
          this.#restate("UPDATE ledger_recipients SET state = 'held_cap', changed_at = ? " +
                          "WHERE agent_id = ? AND state = 'queued'", now, agent.agent_id);
          return { outcome: "capped", due: tat };
        }
        sql.exec("UPDATE outside_agents SET wake_tat = ? WHERE agent_id = ?", now + HOUR_S / cap,
                 agent.agent_id);
      }
      const claimId = "claim_" + randomHex(16);
      const cursor = this.#cursor(agent.agent_id);
      const through = this.#newest(agent.agent_id);
      sql.exec(
        "UPDATE ledger_wakes SET state = 'sending', claim_id = ?, attempts = attempts + 1, " +
          "due = ?, marked = 0, through_seq = ? WHERE wake_id = ?",
        claimId, now + WAKE_LEASE_S, through, wakeId,
      );
      return {
        outcome: "claimed",
        target: {
          wake_id: wakeId, claim_id: claimId, agent_id: agent.agent_id,
          command_center_id: agent.command_center_id, client: agent.outside_client,
          family: agent.outside_family, cursor, through,
          changes: CHANGES.filter((change) => (wake.changes & CHANGE_BIT[change]) !== 0),
          after: wake.after, after_cursor: changeCursor(sql, wake.after), at: wake.created_at,
          fold: wake.fold,
        },
      };
    });
  }

  /**
   * A row whose pass failed in process, held back to `until` (never earlier than it was),
   * so a row that keeps failing waits in its own row instead of looping the alarm.
   */
  defer(wakeId: string, until: number): void {
    this.#sql.exec("UPDATE ledger_wakes SET due = MAX(due, ?) WHERE wake_id = ? AND state IN " +
                     "('pending', 'rate_limited', 'sending')", until, wakeId);
  }

  /** The durable may-have-sent mark, written before the doorbell's first byte. */
  mark(wakeId: string, claimId: string): boolean {
    return this.#sql.exec(
      "UPDATE ledger_wakes SET marked = 1 WHERE wake_id = ? AND claim_id = ? " +
        "AND state = 'sending' RETURNING wake_id", wakeId, claimId,
    ).toArray().length > 0;
  }

  /** A claim abandoned past its lease: unknown if a byte may have left, else due again. */
  recover(wakeId: string, now: number): string | null {
    const wake = this.#sql.exec<StoredWake>(
      "SELECT * FROM ledger_wakes WHERE wake_id = ? AND state = 'sending' AND due <= ?",
      wakeId, now,
    ).toArray()[0];
    if (wake === undefined || wake.claim_id === null) {
      return null;
    }
    const state = wake.marked ? "unknown" : "pending";
    this.settle(wake.wake_id, wake.claim_id, { state, reason: "recovered" }, now);
    return state;
  }

  /**
   * A claimed wake's outcome, on its row: its messages `woken` once accepted. A
   * rate-limited wake waits exactly its `Retry-After` (`retryAfter`).
   *
   * Only the claim that holds the row settles it, so a sender whose lease lapsed cannot
   * overwrite a later claim.
   */
  settle(wakeId: unknown, claimId: unknown, answer: Settle, now: number): boolean {
    if (typeof wakeId !== "string" || typeof claimId !== "string") {
      throw new Refusal("invalid", "invalid wake settle");
    }
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      const wake = sql.exec<StoredWake>(
        "SELECT * FROM ledger_wakes WHERE wake_id = ? AND claim_id = ? AND state = 'sending'",
        wakeId, claimId,
      ).toArray()[0];
      if (wake === undefined) {
        return false;
      }
      let state: string = answer.state;
      let detail: Record<string, unknown> = { ...answer, through: wake.through_seq };
      delete detail["state"];
      let due = now;
      if (state === "rate_limited") {
        due = now + retryAfter(answer.state === "rate_limited" ? answer.retry_after : null,
                               wake.attempts);
        detail = { ...detail, retry_after: due - now };
      }
      // A wake opened for the agent meanwhile: fold into that one, which then waits out
      // any Retry-After.
      if ((state === "pending" || state === "rate_limited") && sql.exec(
        "UPDATE ledger_wakes SET due = MAX(due, ?), state = CASE WHEN ? = 'rate_limited' " +
          "THEN 'rate_limited' ELSE state END, changes = changes | ?, after = MIN(after, ?), " +
          "fold = fold + 1, created_at = MIN(created_at, ?) " +
          `WHERE agent_id = ? AND ${OPEN} RETURNING wake_id`,
        due, state, wake.changes, wake.after, wake.created_at, wake.agent_id,
      ).toArray().length) {
        state = "suppressed";
        detail = { ...detail, folded: true };
      }
      const settled = SETTLED.includes(state);
      // Its mail is woken once any subscription took the wake, a rate-limited one's too.
      const woke = state === "sent" || (answer.state === "rate_limited" && answer.accepted === true);
      sql.exec(
        "UPDATE ledger_wakes SET state = ?, due = ?, receipt_json = ?, settled_at = ? " +
          "WHERE wake_id = ?", state, due, canonical(detail), settled ? now : null, wakeId,
      );
      if (woke) {
        this.#restate(
          "UPDATE ledger_recipients SET state = 'woken', changed_at = ? WHERE agent_id = ? " +
            "AND seq <= ? AND state IN ('queued', 'held_cap')",
          now, wake.agent_id, wake.through_seq ?? 0,
        );
      }
      this.#prune();
      return true;
    });
  }

  /**
   * When the `wakes` lane next has work, never before `now`; null for none.
   *
   * A claim's lease always counts: its recovery needs no sender. Open rows count only
   * when `ringing` (the owner is admitted and the object has a doorbell); otherwise they
   * stay pending and give the lane no job, so no alarm fires for work it cannot do. Work
   * already due arms at `now`, which every pass shrinks.
   */
  nextDue(now: number, ringing: boolean): number | null {
    const sql = this.#sql;
    const earliest = (where: string) => sql.exec<{ due: number | null }>(
      `SELECT MIN(due) AS due FROM ledger_wakes WHERE ${where}`).one().due;
    const times = [earliest("state = 'sending'"), ringing ? earliest(OPEN) : null]
      .filter((due): due is number => due !== null);
    return times.length ? Math.max(Math.min(...times), now) : null;
  }
}

export interface DisableRequest {
  readonly agent_id: string;
  readonly reason: string;
}
export interface AgentRequest {
  readonly agent_id: string;
}
export interface WakeLimitsRequest {
  readonly agent_id: string;
  /** The owner's hourly cap on the agent's wakes, or null for none (the default). */
  readonly max_wakes_per_hour: number | null;
  readonly batch_window_s: number;
  readonly expected_generation: number;
}
/** The owner's apply of a held registration: the card and the digest it was shown. */
export interface CardApply {
  readonly card_id: string;
  readonly digest: string;
}
export interface PostRequest {
  readonly room_id: string;
  readonly client_message_id: string;
  readonly body: string;
  readonly parent_id: string | null;
}
/** An agents list's page: after the cursor a `next` an answer gave (`outsideAgents`). */
export interface AgentsRequest {
  readonly after?: string;
}
export interface ReadRequest {
  readonly limit: number;
  readonly max_bytes?: number;
  readonly pad_bytes?: number;
  /** The first message's body from this byte: a `body_next_offset` an answer gave. */
  readonly body_offset?: number;
  /** With `body_offset`, the message it reads on: refused when the first is another. */
  readonly message_id?: string;
}
/** A mail chain the owner reads, from one of its messages (`mailChain`). */
export interface ChainRequest {
  readonly message_id: string;
  readonly limit: number;
  readonly after?: number;
  readonly body_offset?: number;
  readonly body_message_id?: string;
}
export interface AckRequest {
  readonly through: number;
}
/**
 * What changed for a main agent: its unread mail, and its rooms' rows past the cursor `after`
 * (from the start when it is left out).
 */
export interface InboxDigestRequest {
  readonly limit: number;
  readonly after?: string;
  readonly max_bytes?: number;
  readonly head_chars?: number;
}
/**
 * An agent's client's MCP Events subscription, as the MCP door hands it once it verified
 * the callback and the gateway sealed it: the id the door derived (from the caller, URL,
 * event and arguments; never the client's), the event, the arguments (its command center,
 * and the board or rooms it follows), the sealed blob, and when it lapses (seconds, or null).
 */
export interface SubscribeRequest {
  readonly subscription_id: string;
  readonly name: string;
  readonly arguments: { readonly command_center_id: string; readonly board?: boolean;
                        readonly rooms?: readonly string[] };
  readonly blob: string;
  readonly kid: string;
  readonly version: number;
  readonly expires_at: number | null;
}
/** The caller that holds a subscription ending it: the id the door derived. */
export interface UnsubscribeRequest {
  readonly subscription_id: string;
}
/**
 * The owner setting an agent's doorbell: the kind it pasted a token for, the id the door
 * derived, what it follows, and the blob the gateway sealed the token and URL into.
 */
export interface AgentDoorbellRequest {
  readonly agent_id: string;
  readonly kind: string;
  readonly subscription_id: string;
  readonly board: boolean;
  readonly rooms: readonly string[];
  readonly blob: string;
  readonly kid: string;
  readonly version: number;
}

/**
 * A read of the archive that the lane's moves and rewrites changed under each of its
 * `READ_TRIES`: retried soon, never an internal error.
 */
export function archiveMoving(): Refusal {
  return new Refusal(STORAGE_BUSY, `${STORAGE_BUSY}: the archive moved this mail under each ` +
    `of ${READ_TRIES} reads`, { retryAfterS: 1 });
}

/**
 * A post's parent, hot at its gate, moved to the archive before its unit (`roomPost`): read
 * again, up to `READ_TRIES` times.
 */
function parentMoved(): Refusal {
  return new Refusal("archive_changed", "a post's parent moved to the archive before its unit");
}

// -- THE DOORS: the `ledger` rows' handlers (`owner/doors.json`) ----------------------------------

/**
 * What the `ledger` doors reach: the ledger; the archive's reads of archived mail; the
 * bodies placed and reread; the collections a room's change tells; the owner's connected
 * apps; and, in the owner's session, the policy change of an agent's wake limits and the held
 * registration an agent registers from.
 */
export interface LedgerDoorNeeds extends Pick<DoorUnits, "door" | "sync">,
                                         Pick<ObjectReads, "storage"> {
  readonly ledger: Ledger;
  readonly archive: Pick<Archive, "archived" | "archivedParent" | "chain">;
  readonly bodies: Pick<Bodies, "placing" | "rereadingPage">;
  readonly collections: Pick<Collections, "changed">;
  readonly grants: { apps(): ConnectedApp[] };
  readonly policy: {
    changed(session: LiveSession, expectedGeneration: unknown, kind: "wake_limits",
            request: unknown, rule: string, now: number): number;
  };
  readonly registrations: {
    take(session: LiveSession, cardId: unknown, shown: unknown):
        { readonly origin: Origin; readonly source: Source;
          readonly request: Readonly<Record<string, unknown>> };
  };
}

/** The agents a caller sees, a page of them (`outsideAgents`). */
function agentsListed(o: LedgerDoorNeeds, { account, r }: Call):
    { agents: Roomed<Agent>[]; owner_agents: Roomed<NativeAgent>[]; apps: ConnectedApp[];
      connect_page: string; next?: string } {
  const own = account.origin === null && account.run === null;
  let natives = o.ledger.natives(own);
  const grant = account.grant;
  if (!own && grant !== null && grant.mode === "scoped") {
    // Where it acts: a run's stamp's universe, or the command center of a client's one
    // enabled agent; none (no agent registered yet) covers none of them.
    const mine = account.origin === null ? [] : o.ledger.agents(account.origin)
      .filter((agent) => agent.disabled_reason === null);
    const universe = account.run !== null ? account.run.stamp?.universe ?? null
      : mine.length === 1 ? mine[0]!.command_center_id : null;
    natives = natives.filter((native) => may(grant, "converse",
                                             { universe, agent: native.agent }));
  }
  // The owner's connected AI apps, to every caller, a narrowed grant's and a run's too:
  // names and dates, no data, so any agent can offer an
  // app that is not connected yet.
  const after = (r["after"] ?? null) as string | null;
  // Each agent's `room_id`: the room the caller reaches it in (`room_post`), named before its
  // first post. An outside identity that is not one enabled agent has no room to list.
  const actor = actorOf(account);
  return agentsPage({ agents: o.ledger.withRooms(actor, o.ledger.agents(account.origin)),
                      owner_agents: o.ledger.withRooms(actor, natives),
                      apps: o.grants.apps() }, after);
}

/**
 * A post's caller checked, in each of its units: the first places nothing for a post the
 * checks refuse, and the second commits only what they still allow.
 */
function poster(o: LedgerDoorNeeds, call: Call):
    { actor: Actor; authority: MailAuthority | null } {
  const actor = actorOf(call.account);
  const authority = mailAuthority(call);
  const to = o.ledger.recipient(actor, call.r["room_id"]);
  if (to.native !== null) {
    mailsAgent(call, authority, to.native);
  }
  return { actor, authority };
}

/** Who a caller is in the ledger: a run, its agent; else the owner or the outside client. */
export function actorOf(account: Account): Actor {
  return account.run !== null ? { native: account.run.agent } : account.origin;
}

/**
 * The authority a caller's mail goes under: none for the owner's own work (the owner's,
 * or an owner-started run's), else the client's grant at its generation, as the binding
 * verified it or the run's stamp holds it, and where a scoped grant acts.
 */
function mailAuthority({ account, binding, universeOf }: Call): MailAuthority | null {
  if (account.run !== null) {
    const stamp = account.run.stamp;
    return stamp === null || account.origin === null ? null
      : { client: stamp.client, family: account.origin.family, generation: stamp.generation,
          authenticated_at: stamp.authenticated_at, universe: stamp.universe };
  }
  if (account.origin === null || account.grant === null) {
    return null;
  }
  return { client: account.origin.client, family: account.origin.family,
           generation: account.grant.generation,
           authenticated_at: binding.authenticated_at ?? null,
           universe: universeOf() };
}

/**
 * That a caller may start `agent`'s run by mail: a run holds `converse` among its scopes;
 * a client's scoped grant (a run's stamp's too) holds `converse` for that agent where it
 * acts. The owner's own work may.
 */
function mailsAgent({ account, scope }: Call, authority: MailAuthority | null,
                    agent: string): void {
  if (account.run !== null) {
    scope("converse");
  }
  if (authority === null || account.grant?.mode !== "scoped") {
    return;
  }
  if (!may(account.grant, "converse", { universe: authority.universe, agent })) {
    throw new Refusal("not_granted", NOT_GRANTED);
  }
}

export const ledgerDoors = Object.freeze({
  /**
   * What changed for this agent since its cursor, in one read: its unacknowledged mail
   * (`mailboxRead`'s page, from its own acknowledged cursor) and the owner's rooms' rows
   * (`room:<app>:<room>`) written past `after`, an owner-wide cursor, each as its head.
   * Held to its grant as the mailbox and the collections are: `read_graph`, and a private
   * row only to its writer. Its mail part is a mailbox read, so a run is refused it
   * (`run_no_mailbox`), as at `mailboxRead`; a run reads the board's digest.
   */
  async inboxDigest(o: LedgerDoorNeeds, door: Door<InboxDigestRequest>):
      Promise<{ mail: MailPage; rooms: Heads }> {
    // Its placed bodies (ADR-035), mail and rows, are read from R2 between its units, as a
    // mailbox read's; the read's unit marks only the mail it returns. One answer holds
    // both: each part fits half of it (`INBOX_PART`, `pages.ts`), so neither starves.
    const { mail, rooms, windows, chars } = await o.bodies.rereadingPage(() => {
      const { account, r } = door.check();
      const chars = headChars(r["head_chars"]);
      const mail = new Set(o.ledger.placedNext(account.origin, r["limit"], INBOX_PART)
        .contents);
      return { contents: [...mail, ...contentsOf(o.collections.changed(
        account.caller, { prefix: ROOM_PREFIX }, r["after"], r["limit"]).rows)],
               maxOf: (contentId) => mail.has(contentId) ? INBOX_PART : headWindow(chars) };
    }, (windows) => {
      const { account, r } = door.check();
      const changes = o.collections.changed(account.caller, { prefix: ROOM_PREFIX },
                                                r["after"], r["limit"]);
      return {
        mail: o.ledger.read(account.origin, r["limit"], r["max_bytes"] ?? null, 0, clock(),
                                windows, 0, INBOX_PART),
        rooms: changes, windows, chars: headChars(r["head_chars"]),
      };
    }, ({ mail: page }) => page.messages.length === 0 && page.more);
    return { mail, rooms: heads(rooms, chars, windows, INBOX_PART) };
  },
  /**
   * A mailbox page. Its placed bodies (ADR-035) are read from R2 first, located in a unit
   * of their own; the read's unit then marks only what it returns, and ends the page before
   * a placed body it was not handed (one that arrived between), which a further read of
   * the bodies picks up.
   */
  async mailboxRead(o: LedgerDoorNeeds, door: Door<ReadRequest>): Promise<MailPage> {
    return o.bodies.rereadingPage(() => {
      const { account, r } = door.check();
      const offset = bodyOffset(r["body_offset"]);
      const next = o.ledger.placedNext(account.origin, r["limit"]);
      return { contents: next.contents,
               offsetOf: (contentId) => contentId === next.first ? offset : 0 };
    }, (windows) => {
      const { account, r } = door.check();
      return o.ledger.read(account.origin, r["limit"], r["max_bytes"] ?? null,
                               r["pad_bytes"] ?? 0, clock(), windows,
                               bodyOffset(r["body_offset"]), PAGE_BYTES, r["message_id"] ?? null);
    }, (page) => page.messages.length === 0 && page.more);
  },
  mailboxAck(o: LedgerDoorNeeds, { account, r }: Call<AckRequest>): { reader: string; through: number } {
    return o.ledger.ack(account.origin, r["through"]);
  },
  /**
   * A post in a pair's room (`ledger.ts`), as the owner, an outside client's agent, or a
   * run's own agent (never the owner or client that started it). Its authority is the
   * caller's: none for the owner's own work, a client's grant at its generation, or the
   * run's stamp. Mail to one of the owner's own agents starts that agent's run (the `runs`
   * lane, which this door's unit rings), so its caller holds `converse` there too, as a
   * `converse` call would.
   */
  async roomPost(o: LedgerDoorNeeds, door: Door<PostRequest>): Promise<Posted> {
    // A parent archived (acked, moved to a segment) is read from R2 before the units: its
    // seq, from its id, in the gate; then its record, outside. One the lane moved after the
    // gate found it hot is read so in a post again, never refused as no
    // parent: archived mail never returns hot, so a second post finds it archived.
    const gated = await o.door(() => {
      door.bound();
      return o.archive.archivedParent(door.request);
    });
    for (let tries = 0; ; tries++) {
      const parent = tries === 0 ? gated : await o.door(() => {
        door.bound();
        return o.archive.archivedParent(door.request);
      });
      const archived = parent === null ? null : await o.archive.archived(parent.seq, parent.id);
      // In each unit: the parent the gate found hot is hot still.
      const kept = () => {
        if (archived === null && o.archive.archivedParent(door.request) !== null) {
          throw parentMoved();
        }
      };
      try {
        return await o.bodies.placing((): { body: unknown; writer: string } | { done: Posted } => {
          const call = door.check();
          const { r, account } = call;
          const { actor } = poster(o, call);
          kept();
          if (handedRun(typeof r["client_message_id"] === "string" ? r["client_message_id"]
            : null) !== null) {
            throw new Refusal("reserved_message_id", RESERVED_MESSAGE_ID);
          }
          // The room, the sender, the parent, the caps and a resend, before any byte is placed.
          const resend = o.ledger.prepare(actor, r["room_id"], r["client_message_id"],
                                              r["body"], r["parent_id"], archived);
          return resend !== null ? { done: resend }
            : { body: r["body"], writer: filerOf(account) };
        }, (placed) => {
          const call = door.check();
          const { r, account } = call;
          const { actor, authority } = poster(o, call);
          kept();
          return o.ledger.post(actor, r["room_id"], r["client_message_id"], r["body"],
                                   r["parent_id"], clock(), authority, placed,
                                   filerOf(account), archived);
        });
      } catch (error) {
        const moved = error instanceof Refusal && error.code === "archive_changed";
        if (!moved || tries + 1 >= READ_TRIES) {
          throw moved ? archiveMoving() : error;
        }
      } finally {
        // The schedule synced whatever came of it: a post that rang an agent, or one held at
        // the hot ceiling (`storage_busy`), which rings the lane so it moves. (When the archive
        // cannot move for the storage figure, the ledger answers the one wall itself,
        // `storage_full`: `Ledger.#roomForOne`, the same for every poster.)
        await o.sync();
      }
    }
  },
  /**
   * The owner sees every outside agent; an outside caller only its own identity's. Beside
   * them, the owner's own agents, each a ledger identity while its `agent.json` exists:
   * every one for the owner; for anyone else, the live ones its grant covers (a scoped
   * grant, or a run's under one, only those it holds `converse` on where it acts: the ones
   * it may mail). One answer holds a page (`pages.ts`): its agents, the owner's
   * agents and the apps, in that order, each by its stable key, while they fit; when some
   * are left, `next` is where the next page starts, for `after` on the next read. Each agent
   * carries the room the caller reaches it in (`withRooms`).
   */
  async outsideAgents(o: LedgerDoorNeeds, door: Door<AgentsRequest>):
      Promise<{ agents: Roomed<Agent>[]; owner_agents: Roomed<NativeAgent>[];
                apps: ConnectedApp[]; connect_page: string; next?: string }> {
    return o.door(() => agentsListed(o, door.check()));
  },
  /**
   * Owner policy: an agent's hourly wake cap and batch window, kept on its registry
   * row where the ledger reads them, and changed like any policy write: in the owner's
   * session, against the policy generation, receipted.
   */
  policyWakeLimits(o: LedgerDoorNeeds, { session, r, request }: Call<WakeLimitsRequest, "session">):
      { agent: Agent; generation: number } {
    return o.storage.transactionSync(() => {
      const agent = o.ledger.setWakeLimits(request.agent_id, r["max_wakes_per_hour"],
                                               r["batch_window_s"]);
      const limits = { agent_id: agent.agent_id, max_wakes_per_hour: agent.max_wakes_per_hour,
                       batch_window_s: agent.batch_window_s };
      const generation = o.policy.changed(session, r["expected_generation"], "wake_limits",
                                              limits, agent.agent_id, clock());
      return { agent, generation };
    });
  },
  /**
   * The owner applies an outside client's held registration in its protected session: the
   * card the client, an app or an API key, filed on its own verified call, which captured its
   * origin (`registerPropose`). No outside origin reaches this door: its call never carries
   * the owner's session (`OwnerDO.#account`).
   */
  registerAgent(o: LedgerDoorNeeds, { session, r }:
                  Call<DoorRequests["registerAgent"], "session">): Agent {
    return o.storage.transactionSync(() => {
      const card = o.registrations.take(session, r["card_id"], r["digest"]);
      return o.ledger.register(card.origin, card.source, card.request as unknown as Registration);
    });
  },
  /** Only the owner itself, in its session, turns an agent off. */
  disableAgent(o: LedgerDoorNeeds, { r, request }: Call<DisableRequest>): Agent {
    return o.ledger.disable(request.agent_id, r["reason"]);
  },
  /**
   * Only the owner itself, in its session, sets an agent's doorbell where its wake kind's
   * record has the owner hand it over (`callback: owner`: Claude's `/fire`, Grok's webhook
   * routine), for the agent's own kind: the blob the gateway sealed the pasted token and
   * URL into (`sealDoorbell`, from the owner surface), under the id the door derived, and
   * what it follows. A repeat refreshes it. The object never sees the token; a refusal's
   * receipt holds only its request's digest.
   */
  agentDoorbell(o: LedgerDoorNeeds, { r }: Call<AgentDoorbellRequest>):
      { agent_id: string; subscription_id: string } {
    const stored = o.ledger.subscribe(null, {
      subscription_id: r["subscription_id"] as string, agent_id: r["agent_id"] as string,
      kind: r["kind"] as string, board: r["board"] as boolean,
      rooms: r["rooms"] as readonly string[], blob: r["blob"] as string,
      kid: r["kid"] as string, version: r["version"] as number, expires_at: null,
    });
    return { agent_id: stored.agent_id, subscription_id: r["subscription_id"] as string };
  },
  /** Only the owner itself, in its session, ends a doorbell it pasted, by its id. */
  agentDoorbellEnd(o: LedgerDoorNeeds, { r }: Call<UnsubscribeRequest>): { unsubscribed: boolean } {
    return ({ unsubscribed: o.ledger.unsubscribe(null, r["subscription_id"]) });
  },
  /** Only the owner itself, in its session, deletes an agent. */
  deleteAgent(o: LedgerDoorNeeds, { request }: Call<AgentRequest>):
      { agent_id: string; messages: number } {
    return o.ledger.remove(request.agent_id);
  },
  /**
   * The owner's view of a mail chain (agents' mail to each other included), from any of its
   * messages, such as the mail a run's receipt names: oldest first, after `after`.
   */
  async mailChain(o: LedgerDoorNeeds, door: Door<ChainRequest>):
      Promise<{ root: string; messages: ChainMail[]; more: boolean }> {
    const { r } = await o.door(() => door.check());
    return o.archive.chain(door, r);
  },
  /**
   * The events this caller's client may subscribe (MCP Events `events/list`): each
   * subscribing wake kind's, to an outside client (never a run) whose grant reads somewhere.
   * Asked for a command center (`events/subscribe`, before the door sends its callback a
   * byte), only its one enabled subscribing agent's there, where it holds `read_graph`; a
   * caller with none is refused.
   */
  wakeEvents(o: LedgerDoorNeeds, { account, held, request: commandCenter }: Call<string | undefined>):
      { events: Events[] } {
    const grant = account.grant;
    if (account.origin === null || account.run !== null || grant === null) {
      if (commandCenter !== undefined) {
        throw new Refusal("refused", "only an agent's own client subscribes its doorbell");
      }
      return { events: [] };
    }
    if (commandCenter === undefined) {
      const reads = may(grant, "read_graph", "anywhere");
      return { events: reads ? wakeKinds().flatMap((kind) => kind.push?.events ?? []) : [] };
    }
    if (typeof commandCenter !== "string") {
      throw new Refusal("invalid", "invalid subscription arguments");
    }
    held(commandCenter);
    const agent = o.ledger.subscriber(account.origin, commandCenter);
    if (agent === undefined) {
      throw new Refusal("refused", "not this caller's subscribing agent");
    }
    return { events: [kindFor(agent.delivery_method)!.push!.events!] };
  },
  /**
   * An agent's own client subscribes (MCP Events `events/subscribe`), once the MCP door
   * verified its callback and the gateway sealed it: for its one enabled agent in the command
   * center its arguments name, where a scoped client needs `read_graph`. A run is refused.
   * The subscription is stored under the id the door derived, its lifetime as granted. The
   * answer never holds the callback.
   */
  wakeSubscribe(o: LedgerDoorNeeds, { account, r, held, request }: Call<SubscribeRequest>):
      { subscription_id: string; agent_id: string; expires_at: number | null } {
    if (account.origin === null || account.run !== null) {
      throw new Refusal("refused", "only an agent's own client subscribes its doorbell");
    }
    if (eventKind(request.name) === null) {
      throw new Refusal("invalid", "unknown event");
    }
    const args = r["arguments"] as Readonly<Record<string, unknown>>;
    const follow = follows(args, ["command_center_id"]);
    const center = args["command_center_id"];
    if (typeof center !== "string") {
      throw new Refusal("invalid", "invalid subscription arguments");
    }
    held(center);
    const stored = o.ledger.subscribe(account.origin, {
      subscription_id: r["subscription_id"] as string, command_center_id: center,
      board: follow.board, rooms: follow.rooms, blob: r["blob"] as string,
      kid: r["kid"] as string, version: r["version"] as number,
      expires_at: r["expires_at"] as number | null,
    });
    return { subscription_id: r["subscription_id"] as string, ...stored };
  },
  /**
   * The caller that holds a subscription ends it (MCP Events `events/unsubscribe`), by the
   * id the door derived; repeating it is harmless. A run is refused.
   */
  wakeUnsubscribe(o: LedgerDoorNeeds, { account, r }: Call<UnsubscribeRequest>):
      { unsubscribed: boolean } {
    if (account.origin === null || account.run !== null) {
      throw new Refusal("refused", "only the client that holds a subscription ends it");
    }
    return { unsubscribed: o.ledger.unsubscribe(account.origin, r["subscription_id"]) };
  },
});
