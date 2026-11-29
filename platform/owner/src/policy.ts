/**
 * Owner policy (N10), in the owner's own object (ADR-032): one document of egress, action
 * rules and the owner's other settings, its generation, the owner's receipts, and the agents'
 * held proposals.
 *
 * Ported from `PolicyStore` in `tinyassets/broker/policy.py` (origin/main 1fd430857):
 * `read`, `write` (with a held proposal's one apply), `receipts`, `receipt_proposal`,
 * `proposal` (as `list`), `receipt_refusal` and `_validate`, whose rules it keeps. Only the owner,
 * in its own protected session (`sessions.ts`), writes policy; the object checks that
 * session itself before any write here runs.
 *
 * - The document is its `egress` table and the optional tables below
 *   (`policy-document.ts`), validated whole on every write and every read; its digest is
 *   `sha256:` over its canonical JSON and is rechecked on read, so a row changed around this
 *   module fails loudly. Every owner policy change, a per-agent
 *   wake-limit change included (`changed`), bumps the generation, which a write must
 *   name (`expected_generation`), so a change made against a stale view is refused.
 * - A fresh object starts from the default document at generation 1, put there by its
 *   migration: the Python's bootstrap, legacy upgrade and per-owner failure isolation
 *   have no counterpart, since the object is the account.
 * - An agent's proposal names only what it changes (`edited`), checked when filed onto the
 *   default policy, so its refusal depends on it alone, and is receipted and held for the owner as a card (its
 *   `request_id`, or one minted when it names none), which the owner answers on its app's page
 *   (`waitingPage`): the proposal's answer names it, and the `policy_proposal` notice
 *   names Home, where every card waits. The owner reads the pending cards (`list`), applies
 *   one at most once in its session (`apply`), made onto the policy as it stands then, or
 *   declines it (`decline`), a narrowing that needs no session. A held card never changes; a full pending set lets the
 *   oldest go.
 * - A refused owner-session call leaves a `refusal` receipt with the digest of what was
 *   asked, never the session proof, written after the refused change rolled back.
 * - The optional `actions` table holds the owner's action rules, each on an act (`acts.json`):
 *   ask first, or never, for every agent or one (`agent`). A rule holds where its act is seen,
 *   and one nothing sees is refused (d3 §N). The decision, its held calls, the owner's answers
 *   and their receipts are `actions.ts`'s.
 * - The document's optional `files` table sets the owner's own file bounds and history
 *   retention (`FILE_DEFAULTS`, plan §6, each off by default); what it leaves out keeps the
 *   defaults. It is ours, with no Python counterpart, so the default document leaves it out.
 * - The optional `models` table is the owner's model budget (`MODEL_DEFAULTS`, gateway
 *   research §4): per-run requests, tokens and cost (held per sandbox run at the egress
 *   door, `egress.ts`), and owner-wide and per-source daily and monthly cost ceilings.
 *   The Python's per-turn limits were code constants; here they are policy.
 * - The optional `codemode` table holds one switch: whether code mode scripts may run
 *   (`on`, off unless the owner turns it on, until its isolation probe passes;
 *   `CODEMODE_DEFAULTS`), their VMs in the codemode Worker. The MCP door's `code` tool
 *   refuses while it is off (slice M).
 * - The optional `tools` table is the owner's own tool profile (`custom`, slice M): the
 *   MCP door's tools a client whose grant names `custom` is served, each a tool of the
 *   table, none twice. Left out, `custom` is every tool (`contract/profiles.json`).
 *
 * The Python closed the owner's public egress tunnels before a write committed and
 * cancelled its live streams after. Here a policy write ends the owner's sandbox egress
 * streams (`egress.ts`): each sandbox request is admitted at open against the current
 * generation, and a write that moves it wakes the `runs` lane (`synced`), which re-applies
 * each live lease's network under it (`Launcher.reapply`); its calls are refused until then.
 *
 * Declared differences from the Python:
 * - An egress destination whose host the WHATWG URL parser reads as an IP address
 *   (`8.8.8.8`, `0x7f000001`, `0x7f.1`, `[::1]`) is refused (`EGRESS_IP_LITERAL`); the
 *   Python accepted a public one. Workers `fetch` shows no resolved address, so the
 *   gateway fetches strictly publicly, E2B filters the sandbox's CIDRs (its live probe is
 *   the sandbox slice's), and the sandbox's network admits names by SNI (G4). A host no
 *   URL can carry (a name ending in a number, a malformed `xn--` label) is invalid. Every
 *   other DNS name the Python accepted is accepted here.
 * - The document is bounded (`maxDocument`), and receipts are kept per bucket
 *   (`receiptsPerBucket`): owner changes, agent proposals and refusals each apart, so
 *   neither an agent nor a refused stranger can push the owner's changes out. The
 *   Python kept every receipt and listed two buckets.
 * - A held proposal is a change naming only what it changes, made onto the policy as it
 *   stands (`edited`); the Python's was a whole document at a generation, which replaced what
 *   an agent that reads no policy left out.
 * - One outside client holds at most `pendingPerClient` of the pending proposals, so it
 *   cannot fill the set the owner's agents propose into; the Python had one set.
 * - An entry's values are flat (strings, numbers, booleans, null), as every value the
 *   Python wrote is; it took any JSON there.
 * - The digest is this object's own (numbers as JavaScript prints them), so the cutover
 *   recomputes it for each imported document.
 * - The Python's rule tables (`rules`, `approval_grants`, `operation_kinds`, `review_on`,
 *   `review_off`), its `spend` caps and its egress `ask` mode have no counterpart: each was
 *   keyed to the broker's app connections or read by nothing here (d3 §N6). An action rule
 *   is the `actions` table's.
 *
 * Every change runs in one `transactionSync`, so a refusal leaves nothing behind.
 */
import { FILE_DEFAULTS, type FileDefaults } from "../../contract/src/file-defaults";
import { object, whole } from "../../contract/src/checks";
import { canonical } from "../../contract/src/canonical";
import {
  CODEMODE_DEFAULTS, DEFAULT_POLICY_DIGEST, DEFAULT_POLICY_JSON, edited, MODEL_DEFAULTS,
  type PlacesPolicy, policyDigest, type PolicyDocument, POLICY_LIMITS, type SourceCeilings,
  validate,
} from "../../contract/src/policy-document";
import { agentOfFile } from "../../contract/src/agent-definition";
import { bundledSources } from "../../sources/src/catalog";
import { servedRecord } from "../../sources/src/served";
import { switchedOn } from "./signins";
import { Refusal } from "../../contract/src/refusal";
import type { OwnerStorage } from "./gate";
import { profileNames } from "../../contract/src/doors";
import { codePoints } from "../../contract/src/text";
import { waitingPage } from "../../contract/src/identity";
import { randomHex } from "../../contract/src/ids";
import {
  type Call, type Door, type DoorUnits, type ImportLine, type LiveSession, proven,
} from "./door";
import { type ActionReceipt, type Actions, hookNote, type RuleNote, ruleNotes } from "./actions";
import type { Egress } from "./egress";
import type { FileReaction, Files } from "./files";
import { narrows } from "./network";
import { clock } from "./clock";
import { OWNER } from "./authority";
import { type Notices, WAITING_ON_HOME } from "./notices";

/**
 * The files settings a document leaves in force: its own, and the defaults for the rest;
 * `max_bytes` is the owner's own lower one, or null for the tier's storage alone.
 */
function fileSettings(document: PolicyDocument):
    FileDefaults & { readonly max_bytes: number | null } {
  return { ...FILE_DEFAULTS, max_bytes: null, ...document.files };
}

/**
 * The files limits the object holds: the document's settings, with `max_bytes` the tier's
 * storage (`storage`, the control record's figure for the owner's tier), or the owner's own
 * where it is lower. Null when the tier's figure is not known here, which refuses every
 * change that adds file bytes (`TIER_UNREAD`): never a figure of ours in its place.
 */
export function fileLimits(document: PolicyDocument, storage: number | null):
    FileDefaults & { readonly max_bytes: number | null } {
  const settings = fileSettings(document);
  return { ...settings, max_bytes: storage === null ? null
    : Math.min(storage, settings.max_bytes ?? storage) };
}

/** The code mode settings a document leaves in force: its own, and the defaults for the rest. */
export function codemodeSettings(document: PolicyDocument): { readonly on: boolean } {
  return { ...CODEMODE_DEFAULTS, ...document.codemode };
}

/** The tools the owner's `custom` profile serves: its own choice, else every tool. */
export function customTools(document: PolicyDocument): readonly string[] {
  return document.tools?.custom ?? profileNames("custom");
}

/** The model settings a document leaves in force. */
interface ModelSettings {
  readonly turn_requests: number | null;
  readonly turn_tokens: number | null;
  readonly turn_cost: number | null;
  readonly daily_cost: number | null;
  readonly monthly_cost: number | null;
  readonly sources: { readonly [source: string]: SourceCeilings };
}

/** The model settings a document leaves in force: its own, and the defaults for the rest. */
export function modelSettings(document: PolicyDocument): ModelSettings {
  const { sources = {}, ...caps } = document.models ?? {};
  return { ...MODEL_DEFAULTS, ...caps, sources };
}

/** A held proposal's change: the JSON object an agent filed. */
export type Change = { readonly [key: string]: string | number | boolean | null | object };

/**
 * A held proposal, as the owner is shown it (`policyProposals`): its card, the digest an
 * answer names, the client that filed it (null for the owner's own agents) and its change.
 */
export interface ProposalCard {
  readonly card_id: string;
  readonly digest: string;
  readonly filed_at: number;
  readonly client: string | null;
  readonly change: Change;
}

/** The pending cards' rows: not yet applied. */
const PENDING = "FROM policy_proposals WHERE applied_at IS NULL";

interface PolicyState {
  readonly generation: number;
  readonly digest: string;
  readonly document: PolicyDocument;
}

/**
 * What `read` shows the owner: the Python's `OwnerPolicy.projection()`, where each of its
 * action rules holds and can't (`ruleNotes`, d3 §N5), where its agents' own hooks run and
 * where they can't be held (`hookNote`), and the code mode settings in force
 * (`codemodeSettings`), so the app shows the switch with no copy of its default.
 */
export interface Projection {
  readonly owner: string;
  readonly generation: number;
  readonly digest: string;
  readonly policy: PolicyDocument;
  readonly notes: readonly RuleNote[];
  readonly hooks: RuleNote;
  readonly codemode: { readonly on: boolean };
}

/** The projection of `owner`'s policy as it stands. */
function projected(owner: string, { generation, digest, document }: PolicyState): Projection {
  return { owner, generation, digest, policy: document, notes: ruleNotes(document),
           hooks: hookNote(), codemode: codemodeSettings(document) };
}

type ReceiptKind = "write" | "wake_limits" | "outside_grant" | "proposal" | "refusal";

interface ReceiptFields {
  readonly session_id?: string | null;
  readonly old_digest?: string | null;
  readonly new_digest?: string | null;
  readonly request_digest?: string | null;
  readonly generation?: number;
  readonly rule?: string | null;
  readonly decision?: string | null;
  readonly outcome?: string | null;
}

export type Receipt = {
  readonly at: number;
  readonly kind: string;
  readonly old_digest: string | null;
  readonly new_digest: string | null;
  readonly request_digest: string | null;
  readonly generation: number;
  readonly rule: string | null;
  readonly decision: string | null;
  readonly outcome: string | null;
};

type Usage = {
  pending_proposals: number;
  applied_proposals: number;
  owner_receipts: number;
  agent_receipts: number;
  refusal_receipts: number;
};

const BUCKETS = Object.freeze(["owner", "agent", "refusal"] as const);
type Bucket = (typeof BUCKETS)[number];

function bucket(kind: ReceiptKind): Bucket {
  return kind === "proposal" ? "agent" : kind === "refusal" ? "refusal" : "owner";
}

/** A card id: 1 to 128 characters, as the Python's. */
function cardId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && codePoints(value) <= 128;
}

/** `expected_generation`: the policy generation the owner's change was made against. */
function expected(value: unknown): number {
  if (!whole(value, 1)) {
    throw new Refusal("invalid", "expected policy generation required");
  }
  return value;
}

export class Policy {
  readonly #storage: OwnerStorage;
  readonly #notices: Pick<Notices, "once">;

  constructor(storage: OwnerStorage, notices: Pick<Notices, "once">) {
    this.#storage = storage;
    this.#notices = notices;
  }

  get #sql(): OwnerStorage["sql"] {
    return this.#storage.sql;
  }

  #usage(): Usage {
    return this.#sql.exec<Usage>(
      "SELECT pending_proposals, applied_proposals, owner_receipts, agent_receipts, " +
        "refusal_receipts FROM policy_usage",
    ).one();
  }

  /** The policy generation as stored. */
  generation(): number {
    return this.#generation();
  }

  /**
   * The egress generation: moved by a write that changes the egress table, and by nothing
   * else, as a grant's authority generation moves apart from its revision. The sandbox's
   * network is made under it, and egress is admitted only under the current one.
   */
  /** The tools a custom profile serves: the owner's choice, or every tool (`customTools`). */
  customTools(): readonly string[] {
    return customTools(this.read().document);
  }

  /** Whether code mode is on (`codemode.on`, off by default). */
  codemode(): boolean {
    return codemodeSettings(this.read().document).on;
  }

  /** The model policy's settings, its caps among them (`modelSettings`). */
  models(): ModelSettings {
    return modelSettings(this.read().document);
  }

  egressGeneration(): number {
    return this.#sql.exec<{ egress_generation: number }>(
      "SELECT egress_generation FROM owner_policy").one().egress_generation;
  }

  #generation(): number {
    return this.#sql.exec<{ generation: number }>("SELECT generation FROM owner_policy").one()
      .generation;
  }

  #stored(): { generation: number; digest: string; document: string } {
    return this.#sql.exec<{ generation: number; digest: string; document: string }>(
      "SELECT generation, digest, document FROM owner_policy",
    ).one();
  }

  /** The policy as stored, its digest and its document rechecked. */
  read(): PolicyState {
    const row = this.#stored();
    const document: unknown = JSON.parse(row.document);
    if (policyDigest(document) !== row.digest) {
      throw new Error("policy digest mismatch");
    }
    return { generation: row.generation, digest: row.digest,
             document: validate(document) };
  }

  projection(owner: string): Projection {
    return projected(owner, this.read());
  }

  /** One receipt; each bucket keeps its newest `receiptsPerBucket`. */
  receipt(kind: ReceiptKind, fields: ReceiptFields, now: number): void {
    const sql = this.#sql;
    const into = bucket(kind);
    sql.exec(
      "INSERT INTO policy_receipts (bucket, kind, at, session_id, old_digest, new_digest, " +
        "request_digest, generation, rule, decision, outcome) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      into, kind, now, fields.session_id ?? null, fields.old_digest ?? null,
      fields.new_digest ?? null, fields.request_digest ?? null,
      fields.generation ?? this.#generation(), fields.rule ?? null,
      fields.decision ?? null, fields.outcome ?? null,
    );
    const over = this.#usage()[`${into}_receipts`] - POLICY_LIMITS.receiptsPerBucket;
    if (over > 0) {
      sql.exec("DELETE FROM policy_receipts WHERE seq IN (SELECT seq FROM policy_receipts " +
                 "WHERE bucket = ? ORDER BY seq LIMIT ?)", into, over);
    }
  }

  /** The last `receiptsListed` of each bucket, newest first; never a session id. */
  receipts(): Receipt[] {
    const listed = BUCKETS.flatMap((from) => this.#sql.exec<Receipt & { seq: number }>(
      "SELECT seq, at, kind, old_digest, new_digest, request_digest, generation, rule, " +
        "decision, outcome FROM policy_receipts WHERE bucket = ? ORDER BY seq DESC LIMIT ?",
      from, POLICY_LIMITS.receiptsListed,
    ).toArray());
    return listed.sort((a, b) => b.seq - a.seq).map(({ seq: _seq, ...receipt }) => receipt);
  }

  /**
   * The agents' own files' reaction (`FileReaction`, the files' table): when an agent's
   * `agent.json` is gone however it went (a door's delete, a rename away, or a sync whose
   * commit removes it: a commit names each path once, so its end state), what the owner's
   * `places` table holds for that name goes or stays by kind (ADR-040 decision 3). An
   * agent's file appearing changes nothing here: a recreated agent of the name has no grant
   * until the owner gives one.
   */
  readonly agentFiles: FileReaction = (path, present, now) => {
    const agent = agentOfFile(path);
    if (agent !== null && !present) {
      this.agentGone(agent, now);
    }
  };

  /**
   * In the file change's unit: `agent`'s `agent.json` is gone. Its grants go: a pin to a key,
   * a pin to a subscription the sandbox runs, by its record's own verdict for the sandbox
   * (`login.use.sandbox`) or the operator's switch turned on for it (`control.signins`, as
   * Codex's is turned on once OpenAI answers), so a switch an incident turns off never makes
   * a grant a restriction (cleared as a grant is, since nothing it keeps the agent from), and
   * its place among `fallback_agents`. Its restrictions stay with the
   * name until the owner removes them: its `places`, and a pin to a source the sandbox cannot
   * run, so a run that deletes, renames away or recreates the agent cannot move it into the
   * sandbox. Whatever went is a write the platform makes for the owner (`agent_gone`), and
   * the owner is told what went and what stays whenever the name held anything.
   */
  agentGone(agent: string, now: number): void {
    this.#storage.transactionSync(() => {
      const { generation, document } = this.read();
      const places = document.places;
      if (places === undefined) {
        return;
      }
      const named = (source: string) => bundledSources().get(source)?.display_name ?? source;
      const went: string[] = [];
      const stays: string[] = [];
      const pin = places.sources?.[agent];
      const sources = { ...places.sources };
      if (pin !== undefined) {
        if (pin.connection !== undefined) {
          delete sources[agent];
          went.push(`its pin to your ${named(pin.source)} key`);
        } else if (servedRecord(pin.source)?.cli.login?.use.sandbox.verdict === "allowed"
                   || switchedOn(this.#storage)?.has(pin.source) === true) {
          delete sources[agent];
          went.push(`its pin to your ${named(pin.source)} plan`);
        } else {
          stays.push(`its pin to your ${named(pin.source)} plan, which TinyAssets' sandbox ` +
                     "does not run, stays on the name");
        }
      }
      const fallback = places.metered?.fallback_agents ?? [];
      if (fallback.includes(agent)) {
        went.push("its use of a key whenever no plan can take its run");
      }
      const own = places.agents?.[agent]?.places;
      if (own !== undefined) {
        stays.push(`its places (${own.join(", ")}) stay on the name`);
      }
      if (went.length > 0) {
        const { sources: _sources, metered, ...rest } = places;
        const left = fallback.filter((each) => each !== agent);
        const kept: PlacesPolicy = {
          ...rest,
          ...(Object.keys(sources).length === 0 ? {} : { sources }),
          ...(metered === undefined ? {} : { metered: {
            ...(metered.fallback === undefined ? {} : { fallback: metered.fallback }),
            ...(left.length === 0 ? {} : { fallback_agents: left }) } }),
        };
        const { places: _places, ...others } = document;
        this.#write("agent_gone", generation,
                    Object.keys(kept).length === 0 ? others : { ...others, places: kept }, now);
      }
      if (went.length + stays.length > 0) {
        const gone = went.length === 0 ? "" : `: ${went.join(" and ")} went with it`;
        const staying = stays.map((each) => ` ${each[0]!.toUpperCase()}${each.slice(1)}.`).join("");
        this.#notices.once("agent_gone", `Your ${agent} agent is gone (deleted or renamed ` +
                           `away)${gone}.${staying}`, now);
      }
    });
  }

  /** The owner's write, in its session. */
  write(session: LiveSession, expectedGeneration: unknown, document: unknown,
        now: number): PolicyState {
    proven(session, "session");
    return this.#write(session.hash, expectedGeneration, document, now);
  }

  /**
   * The owner's yes, in its session, to the pending card shown: its change made onto the
   * policy as it stands (`edited`) and written, once, as the owner's write. One that no longer
   * makes a policy (an act since gone, a card filed before a change was a delta) is refused in
   * its words, and waits for the owner to decline it.
   */
  apply(session: LiveSession, card: unknown, shown: unknown, now: number): PolicyState {
    proven(session, "session");
    return this.#storage.transactionSync(() => {
      const { card_id: applied, change } = this.#shown(card, shown);
      const { generation, document } = this.read();
      const next = edited(document, change);
      this.#sql.exec("UPDATE policy_proposals SET applied_at = ? WHERE request_id = ?", now,
                     applied);
      return this.#write(session.hash, generation, next, now);
    });
  }

  /** The owner's no to the pending card shown: deleted, its proposer free to ask again. */
  decline(card: unknown, shown: unknown): string {
    return this.#storage.transactionSync(() => {
      const { card_id: declined } = this.#shown(card, shown);
      this.#sql.exec("DELETE FROM policy_proposals WHERE request_id = ?", declined);
      return declined;
    });
  }

  /** The pending card under `card` whose digest is the one shown, or refused. */
  #shown(card: unknown, shown: unknown): { card_id: string; change: Change } {
    const held = cardId(card) ? this.#sql.exec<{ digest: string; document: string }>(
      `SELECT digest, document ${PENDING} AND request_id = ?`, card).toArray()[0] : undefined;
    if (held === undefined || held.digest !== shown) {
      throw new Refusal("refused", "proposal is not the pending card shown");
    }
    return { card_id: card as string, change: JSON.parse(held.document) as Change };
  }

  /**
   * A write receipted under `sessionId`: the owner's session's, the import's, or the
   * platform's own for the owner when an agent's `agent.json` went (`agent_gone`).
   */
  #write(sessionId: string, expectedGeneration: unknown, document: unknown,
         now: number): PolicyState {
    validate(document);
    const generation = expected(expectedGeneration);
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      const row = this.#stored();
      if (row.generation !== generation) {
        throw new Refusal("refused", "policy generation changed");
      }
      const digest = policyDigest(document);
      // The egress generation moves only when the egress table does: the sandbox's network
      // is stale, and egress refused, only for a real network change (G4).
      const before = JSON.parse(row.document) as { egress?: unknown };
      const moved = canonical(before.egress) !== canonical((document as { egress?: unknown }).egress);
      sql.exec("UPDATE owner_policy SET generation = ?, digest = ?, document = ?, " +
                 "egress_generation = egress_generation + ?",
               generation + 1, digest, canonical(document), moved ? 1 : 0);
      this.receipt("write", { session_id: sessionId, old_digest: row.digest, new_digest: digest,
                              generation: generation + 1, outcome: "committed" }, now);
      return { generation: generation + 1, digest, document: document as PolicyDocument };
    });
  }

  /**
   * The cutover's import of the owner's old policy (`import.ts`), checked by the validator as
   * any write is, and receipted as one: set (true) only while the stored policy is the
   * default; nothing (false) once it is this document already; any other policy refused
   * loudly (`conflict`). Deleted at the cutover with the import doors.
   */
  imported(importing: ImportLine, document: unknown, now: number): boolean {
    proven(importing, "import");
    validate(document);
    const row = this.#stored();
    if (row.digest === policyDigest(document)) {
      return false;
    }
    if (row.digest !== DEFAULT_POLICY_DIGEST) {
      throw new Refusal("conflict",
                        "conflict: the owner's policy is neither the default nor the " +
                        "imported one");
    }
    this.#write("import", row.generation, document, now);
    return true;
  }

  /**
   * An owner policy change kept outside the document (an agent's wake limits, stored on
   * its registry row where the ledger reads them): it bumps the generation and is
   * receipted like a write, in the owner's session. Run inside the caller's transaction with
   * the change itself.
   */
  changed(session: LiveSession, expectedGeneration: unknown, kind: ReceiptKind,
          request: unknown, rule: string, now: number): number {
    proven(session, "session");
    const generation = expected(expectedGeneration);
    return this.#storage.transactionSync(() => {
      const row = this.#stored();
      if (row.generation !== generation) {
        throw new Refusal("refused", "policy generation changed");
      }
      this.#sql.exec("UPDATE owner_policy SET generation = ?", generation + 1);
      this.receipt(kind, { session_id: session.hash, old_digest: row.digest,
                           new_digest: row.digest, request_digest: policyDigest(request),
                           generation: generation + 1, rule, decision: "set",
                           outcome: "committed" }, now);
      return generation + 1;
    });
  }

  /**
   * An agent's proposal, a change naming only what it changes, refused unless it makes a
   * policy of the default one (`edited`), receipted and held for the owner under its card:
   * `requestId`, the proposer's own for its retries, or one minted. Refiling a held card with
   * another change
   * is refused (the same change again is a no-op); all but the newest applied ones are pruned
   * first, and a new card at a bound lets the oldest pending one go to make its room: the
   * proposer's own at its share, else the oldest of its class's (outside clients' or the
   * owner's), refused when its class has none; the owner told whose (`held_request_evicted`).
   * A new card is noticed with its page (`policy_proposal`).
   */
  propose(change: unknown, requestId: unknown, proposer: string, now: number):
      { card_id: string; request_digest: string } {
    if (!object(change) || codePoints(canonical(change)) > POLICY_LIMITS.maxChange) {
      throw new Refusal("invalid", "invalid policy proposal");
    }
    if (requestId !== null && !cardId(requestId)) {
      throw new Refusal("invalid", "invalid policy proposal");
    }
    const card = requestId ?? `pol_${randomHex(16)}`;
    const digest = policyDigest(change);
    const sql = this.#sql;
    return this.#storage.transactionSync(() => {
      // Checked onto the default, never the owner's: a refusal tells the agent nothing it set.
      edited(validate(JSON.parse(DEFAULT_POLICY_JSON)), change);
      const over = this.#usage().applied_proposals - POLICY_LIMITS.appliedProposals;
      if (over > 0) {
        sql.exec("DELETE FROM policy_proposals WHERE request_id IN (SELECT request_id " +
                   "FROM policy_proposals WHERE applied_at IS NOT NULL " +
                   "ORDER BY applied_at LIMIT ?)", over);
      }
      const held = sql.exec<{ digest: string }>(
        "SELECT digest FROM policy_proposals WHERE request_id = ?", card,
      ).toArray()[0];
      if (held !== undefined && held.digest !== digest) {
        throw new Refusal("refused", "a proposal is already held for this card");
      }
      if (held === undefined) {
        const share = sql.exec<{ pending: number }>(
          "SELECT pending FROM proposal_shares WHERE proposer = ?", proposer,
        ).toArray()[0]?.pending ?? 0;
        const own = proposer !== OWNER && share >= POLICY_LIMITS.pendingPerClient;
        if (own || this.#usage().pending_proposals >= POLICY_LIMITS.pendingProposals) {
          const gone = sql.exec<{ proposer: string }>(
            "DELETE FROM policy_proposals WHERE request_id = (SELECT request_id FROM " +
              "policy_proposals WHERE applied_at IS NULL AND proposer " +
              `${own || proposer === OWNER ? "=" : "!="} ? ORDER BY at, rowid LIMIT 1) ` +
              "RETURNING proposer", own ? proposer : OWNER).toArray()[0];
          if (gone === undefined) {
            throw new Refusal("refused", "too many pending policy proposals");
          }
          this.#notices.once("held_request_evicted", `a proposal of ${gone.proposer} was ` +
                             "let go to make room for a newer one", now);
        }
        sql.exec("INSERT INTO policy_proposals (request_id, digest, document, at, proposer) " +
                   "VALUES (?, ?, ?, ?, ?)", card, digest, canonical(change), now,
                 proposer);
        this.#notices.once("policy_proposal", `${proposer === OWNER ? "Your agent" : "An app " +
                           "you connected"} asks to change your settings: apply or decline ` +
                           `it ${WAITING_ON_HOME}`, now);
      }
      this.receipt("proposal", { request_digest: digest, rule: "owner_policy",
                                 decision: "ask", outcome: "requested" }, now);
      return { card_id: card, request_digest: digest };
    });
  }

  /** The pending proposals, oldest first, each as the owner is shown it. */
  list(): ProposalCard[] {
    return this.#sql.exec<{ request_id: string; digest: string; document: string; at: number;
                            proposer: string }>(
      `SELECT request_id, digest, document, at, proposer ${PENDING} ORDER BY at, rowid`,
    ).toArray().map((row) => ({
      card_id: row.request_id, digest: row.digest, filed_at: row.at,
      client: row.proposer === OWNER ? null : row.proposer,
      change: JSON.parse(row.document) as Change }));
  }

  /**
   * `receipt_refusal`: a denied call, by the digest of what was asked, under its rule: an
   * owner-session call's, or an outside client's tool call's (`authority.ts`).
   */
  refusal(action: string, request: unknown, now: number,
          rule = "interactive_owner_session"): void {
    this.#storage.transactionSync(() => this.receipt("refusal", {
      request_digest: policyDigest({ action, request }), rule, decision: "deny",
      outcome: "refused",
    }, now));
  }
}

export interface PolicyWriteRequest {
  readonly expected_generation: number;
  readonly policy: Readonly<Record<string, unknown>>;
}
export interface ProposeRequest {
  readonly change: Change;
  readonly request_id?: string;
}
/** The owner's answer to a held proposal: its card, and the digest it was shown. */
export interface ProposalAnswerRequest {
  readonly card_id: string;
  readonly digest: string;
}

// -- THE DOORS: the `policy` rows' handlers (`owner/doors.json`) ----------------------------------
//
// Each door's body, which the object's runner (`owner-do.ts`, `#call`) hands what its
// doors reach (`PolicyDoorNeeds`) once the row's steps held: the bind, the account, the
// scope and the fields.

/**
 * What the `policy` doors reach: the policy, the sandbox egress a write ends, the live leases
 * a narrowing write marks, and the action rules' receipts, listed beside the policy's own.
 */
export interface PolicyDoorNeeds extends Pick<DoorUnits, "door" | "synced"> {
  readonly policy: Policy;
  readonly egress: Pick<Egress, "end">;
  readonly files: Pick<Files, "leasesNarrowed">;
  readonly actions: Pick<Actions, "receipts">;
}

/**
 * The owner's write in its session (`write`), in the handler's synced unit. A new files
 * retention is applied to rows already kept by housekeeping, so the schedule is synced after
 * it (the `files` lane re-applies it). A write that lets out less marks every live lease in
 * its unit (`leasesNarrowed`): each sandbox's network is wider than the policy until a
 * re-apply lands, and its lease is given back if none lands in time (`Launcher.reapply`).
 * Once it committed, the handler ends the sandbox's in-flight egress streams; a call opened
 * after it is admitted under the new generation.
 */
function written(o: PolicyDoorNeeds, owner: string,
                 write: (now: number) => PolicyState): Projection {
  const before = o.policy.read().document.egress;
  const now = clock();
  const after = write(now);
  if (narrows(before, after.document.egress)) {
    o.files.leasesNarrowed(o.policy.egressGeneration(), now);
  }
  return projected(owner, after);
}

/** The `policy` doors' handlers, by door. */
export const policyDoors = Object.freeze({
  /**
   * An agent's proposal, the owner's or an admitted outside client's, held for the owner; its
   * answer names the owner app's page of the card, which the agent hands its user. A scoped
   * client proposes only with `propose_policy` granted where its agent is.
   */
  policyPropose(o: PolicyDoorNeeds, { account, r }: Call<ProposeRequest>):
      { card_id: string; request_digest: string; approve_url: string } {
    const filed = o.policy.propose(r["change"], r["request_id"] ?? null,
                                   account.origin?.client ?? OWNER, clock());
    return { ...filed, approve_url: waitingPage(filed.card_id) };
  },
  policyRead(o: PolicyDoorNeeds, { account: { owner } }: Call<undefined>): Projection {
    return o.policy.projection(owner);
  },
  /** The policy's receipts, each bucket's last `receiptsListed`, and the action rules'. */
  policyReceipts(o: PolicyDoorNeeds, _call: Call<undefined>):
      { receipts: Receipt[]; actions: ActionReceipt[] } {
    return { receipts: o.policy.receipts(), actions: o.actions.receipts() };
  },
  /** The owner's write, in its session. */
  async policyWrite(o: PolicyDoorNeeds, door: Door<PolicyWriteRequest, "session">):
      Promise<Projection> {
    const done = await o.synced(() => door.within(({ account: { owner }, session, r }) =>
      written(o, owner, (now) =>
        o.policy.write(session, r["expected_generation"], r["policy"], now))));
    await o.door(() => o.egress.end("policy"));
    return done;
  },
  /** The pending proposals the owner is shown, oldest first, each with its digest. */
  policyProposals(o: PolicyDoorNeeds, _call: Call<undefined>): { cards: ProposalCard[] } {
    return { cards: o.policy.list() };
  },
  /** The owner's yes, in its session: the held proposal applied once, as its write. */
  async policyApply(o: PolicyDoorNeeds, door: Door<ProposalAnswerRequest, "session">):
      Promise<Projection> {
    const done = await o.synced(() => door.within(({ account: { owner }, session, r }) =>
      written(o, owner, (now) => o.policy.apply(session, r["card_id"], r["digest"], now))));
    await o.door(() => o.egress.end("policy"));
    return done;
  },
  /** The owner's no, a narrowing that needs no session: the held proposal gone. */
  policyDecline(o: PolicyDoorNeeds, { r }: Call<ProposalAnswerRequest>):
      { card_id: string; declined: true } {
    return { card_id: o.policy.decline(r["card_id"], r["digest"]), declined: true };
  },
});
