/**
 * Runs in the owner's object (ADR-034 decision 4; `engines-replan.md` §2): the unit of work
 * is a run, one engine invocation, a provider's CLI in the owner's sandbox. This module
 * keeps the runs' rows (migration 12) and decides on them; the run launcher (`launch.ts`)
 * reads the agent's file and calls the sandbox around its units, and the run doors' handlers
 * (`runsDoors`, below) relay the events.
 *
 * **Admit, in one gate unit** (`admit`), each refusal a fixed code:
 * 1. the owner is admitted for work (`owner_suspended`, `owner_erased`), before anything
 *    is written;
 * 2. the agent is enabled (`agent.json`, `AGENT_DISABLED`);
 * 3. the initiator's stamp stands: the owner's own, or a client's grant at the generation it
 *    was stamped with, rechecked (`Grants.standing`; `AUTHORITY_CHANGED`);
 * 4. a retry of the same request is the same run (its `request` key), never a second one;
 * 5. a conversation continued is the caller's own and of this agent (`NO_CONVERSATION`).
 *    One engine session runs one invocation at a time (a technical ceiling), so an input to
 *    a conversation whose run is live, or that has inputs waiting, is written `waiting`
 *    with its input (`run_inputs`; `QUEUE_FULL` past `QUEUE_ROWS` or `QUEUE_BYTES`), and
 *    the lane starts it, in order, once the run before it settles (`nextWaiting`);
 * 6. the run is placed (`choose`, ADR-040 decisions 2 and 3): the first place of its order
 *    (the owner's, else `contract/placement.json`, holding the places its name may use and
 *    whose kind can do what its work `needs`) that can run an acceptable source, and there
 *    the strongest acceptable source by the one ranking (`auto.ts`: the owner's ranking file,
 *    else the platform's). Every subscription signed in there comes before any metered
 *    source, and a key is acceptable only by the owner's policy: a pin, or a fallback when no
 *    subscription can take the run at any place now. What `agent.json` names is a preference
 *    among those. A sandbox can take it with room (ADR-040 decision 6): its authority's live
 *    one, which it joins and which counts nothing new, or one more of the owner's tier's
 *    simultaneous sandboxes, from the numbers the control record holds and the owner's own
 *    tier (`admission.ts`). A paired device is a place once present and reported at its
 *    attach (`devices.ts`), with room while its live runs are fewer than its report's
 *    capacity, its sign-ins its own report's, the conversation's warm one first
 *    (`warm_first`); its run's lease is its own row's. A vendor's own agent that is this
 *    agent (`RunHost.mains`: the owner's outside agent on a full grant naming it) takes an
 *    owner's run as its agent's mail, held until it acks it (`handOff`), its reply the run's
 *    result (`replied`), and the mail withdrawn and the run offered on if still unread at its
 *    due (`HANDOFF_S`, or the work's own sooner: `offerOn`). For an unattended run (a
 *    schedule's, a run's own launch, an inbound event's, mail the owner did not post) only a
 *    credential its record allows unattended at that place, and a schedule's run that still
 *    waits is its one catch-up (`caughtUp`). No place able to take it now is never a refusal:
 *    the run is written `waiting`, unplaced, held for room at a place that would take it
 *    (`TIER_SANDBOXES`, `DEVICE_BUSY`, rung by migration 40's triggers and a device's arrival)
 *    or until what could place it changes (`PLACE_WAITING`, rung by `placeHeldRung`'s rings;
 *    `KEY_OFFERED` when a key could take it), and the owner is told why and which key could
 *    take it. A source the agent's runs met their vendor's limit on is tried after every other
 *    acceptable one, until its stated reset or a run served there; for a run a person waits on
 *    (the app's, `converse`'s, a `run_start` made outside a run, a mail the owner posted) only
 *    while a stated reset stands, and at most a week after the refusal (`VENDOR_WINDOW_S`)
 *    (`#atLimit`, ADR-040 decision 2's "A subscription at its limit"); a schedule's run that
 *    only such a source would take is held at its fire instead (`held`, ADR-034 decision 7);
 * 7. every run is given its model (the agent's on its own engine's plan or a key that lists
 *    it, else its source's strongest by the same ranking), never its engine's own default;
 * 8. the owner's own limits hold (`OWNER_LIMIT`): an API-key run's source and the owner's
 *    day and month spend under their caps (the policy's, off by default). A signed-in run
 *    spends on the vendor's plan, which TinyAssets never sees; the vendor's limits hold.
 * Then, in the same unit: the conversation made or touched, the run written `queued`, its
 * authority's sandbox lease opened, or joined while one is live (one sandbox an authority:
 * the owner's own work shares the owner's, and each outside client's runs share that
 * client's own, so runs of different authority never share a VM), and the run grant
 * minted: the stamp and origin, the scopes (the agent's, or for a client's run their
 * intersection with what that client's grant holds where it acts), the run's own
 * connection (none on the vendor's own sign-in), its connectors (the services' keys its
 * agent's MCP servers are bound to) and the SHA-256 of the run's own 256-bit secret, which
 * only its CLI's environment holds (its URLs carry it). Every call of a run's (its MCP door,
 * its model and server calls) presents that secret, so a run id alone authorizes nothing,
 * and the egress door holds each call to its own run's connections (`egress.ts`). A run
 * given a model its agent does not name tells the owner which (`MODEL_CHOSEN`); the owner
 * reads which its own next run would be given, the same pick telling nothing (`agentModel`).
 * The runner's own doors (its events, the sign-in report) take the runner's secret, which
 * no CLI holds.
 *
 * **Settle** (`settle`), once, in a unit: `succeeded` from the runner's end with exit 0, no
 * error event, no device quit and an answer its engine said finished or a deferred stop
 * (`ending`), or a hand-off's reply that is an answer; `failed` otherwise (`no_answer` for no
 * answer alone, `unfinished` for one its engine never said finished; a cancelled
 * run's is `cancelled`, whatever failed it after the cancel; a revoked or changed client
 * grant's `revoked`, at once), `unknown` when the runner was lost (its lease lapsed, its own
 * heartbeat lapsed, or a start whose answer never came). A device's run whose heartbeat lapsed
 * is `away` instead, unsettled, and is settled `unknown` only by its device's report without
 * it, a revoke, a Stop, the owner's own bound on away, or its device's own word that
 * TinyAssets quit there (ADR-040 decision 7; `lost`, `deviceReported`): a run whose device
 * said so (`QUIT_FRAME`) is `failed` (`device_quit`) at its end, or `unknown` once its
 * heartbeat lapses, never `away`. Unknown is never replayed. The run grant goes with it (a
 * cancel revokes it at once), and the lease when no live run holds it any more; every settle
 * prunes the receipts to `RUNS_KEPT`. The batch that reports its vendor's limit keeps it as a
 * row of its own, one an agent, authority, source, credential and place (`vendor_limits`,
 * `#limited`), whatever the run's end, and every end of a row (a run served there, its reset
 * passed, the ceiling, its sandbox's client, computer or key gone) tells its notice again from
 * the rows (`#end`), so no prune of the runs ends a limit and no notice outlives its row.
 * There is no platform deadline: a run's lease's tokens live while its heartbeat renews it
 * (`ROW_LIVED`), so its only time bound is the sandbox's own, the vendor's.
 *
 * **Mail** (slice ID): mail to one of the owner's own agents starts that agent's run, through
 * the same admission, its input the mail, its conversation the mail thread's (one a thread,
 * agent and authority, its id that triple's digest: `mailConversation`), its authority the
 * mail's, attended only when a person sent it, and its result the agent's reply in that
 * thread when a person or client sent it (`RunHost.answer`, before the settle). Its mail stays
 * held until it settles (`RunHost.mailSettled`).
 *
 * **The `runs` lane** (`lane`): a schedule's due time, a waiting run's turn, mail no run has
 * taken, or a live run's lease expiry while runs are live, never a poll: with none the lane
 * has no job.
 */
import type { HookKind } from "../../contract/src/acts";
import { CONVERSATION_ID, randomHex, RUN_ID, SCHEDULE_ID } from "../../contract/src/ids";
import { sha256Hex } from "../../contract/src/digest";
import { whole } from "../../contract/src/checks";

import { fallbacksMost } from "../../sources/src/catalog";
import {
  placesAt, planProvider, served, servedRecord, signsIn, tierCovers,
} from "../../sources/src/served";
import {
  answerAfter, definitionDirs, EVENTS_RACED, type Frame, FRAME_VERSION, QUIT_FRAME, readEvent,
  RUN_REFUSALS, type RunRefusalCode, SESSION_ID, VENDOR_LIMIT,
} from "../../contract/src/run-events";
import type { CliSpec, Sources } from "../../sources/src/schema";

import {
  AGENT_DISABLED, type AgentFile, agentOfFile, AUTO, carriesHooks,
} from "../../contract/src/agent-definition";
import type { PlacesPolicy } from "../../contract/src/policy-document";
import type { Can } from "../../contract/src/can";
import {
  KEY_OFFERED, mayUse, orderFor, PLACE_KINDS, placeCan, type PlaceKind, platformOrders,
} from "../../contract/src/placement";
import { AGENTS_DIR, RANKING, WORKSPACE } from "../../contract/src/paths";
import type { RunCapability } from "../../contract/src/capabilities";
import { AUTHORITY_CHANGED, may, OWNER, type StandingGrant, type Stamped } from "./authority";
import { LEASE_TTL_S } from "../../contract/src/lease";
import {
  CONVERSATION_ID_CHARS, CONVERSATIONS_KEPT, ERROR_BYTES, INPUT_BYTES, MAX_LIST, PLACE_BYTES,
  QUEUE_BYTES, QUEUE_ROWS, RESULT_BYTES, RUN_WAIT_MS, SCHEDULE_ERROR_CHARS,
} from "../../contract/src/limits";
import { type Candidate, type Plan, ranked, type Usable } from "./auto";
import { pickable, type Ranking } from "../../sources/src/ranking";
import { nextOccurrence, parseCron } from "./cron";
import { Refusal } from "../../contract/src/refusal";
import type { DoorRequests } from "../../contract/src/requests";
import type { FileReaction } from "./files";
import type { OwnerStorage } from "./gate";
import { periods } from "./money";
import { heldAtMost } from "./egress";
import { joins } from "../../sources/src/routers";
import { refuseRestoring } from "./restore";
import { LIVE_STATES } from "./run-states";
import type { RunMeter } from "./sandbox-time";
import { SIGNIN_OFF, switchedOn } from "./signins";
import type { TierName, Tiers } from "../../contract/src/control";
import { agentId, utf8Bytes } from "../../contract/src/text";
import type { Account, Call, Door, DoorUnits, ObjectReads } from "./door";
import type { OwnerEnv } from "./env";
import type { Launcher } from "./launch";
import type { PostGate } from "../../contract/src/run-events";
import type { Notices } from "./notices";
import type { Relay } from "./relay";
import type { Binding, Origin } from "../../contract/src/binding";
import type { RunLimit } from "../../contract/src/owner";
import type { VendorLimit } from "../../contract/src/gateway";
import type { Bodies, Placed } from "./bodies";
import {
  AWAY_BOUND, DEVICE_LOST, DEVICE_QUIT, DEVICE_REVOKED, type ReportedRun,
} from "../../contract/src/device";
import { clock } from "./clock";
import { fittedRun } from "./pages";
import { placedAs } from "./bodies";
import { eventsRequest } from "./reports";
import {
  type CredentialKind, type EnginePlace, type NetworkPlan, type RunConfig, SANDBOX_WAITING,
} from "../../contract/src/sandbox";

/**
 * Settled runs kept as receipts, the newest first: an older run's status is gone, never
 * its effects (its transcript is the engine's own file in the owner's files). A technical
 * ceiling of the owner's database (`limits-audit.md`).
 */
export const RUNS_KEPT = 2000;

/**
 * The most vendor limits that stand at once (`vendor_limits`, `#keep`): each an agent,
 * authority, source, credential and place refused and neither reset nor served since, kept
 * apart from the runs, which are pruned by count. The five's product is no bound the owner's
 * database holds (a thousand agents at a hundred and one places is 101,000 rows a source,
 * every outside client's authority as many again, `vendor-limit-move-2.md`), so a technical
 * ceiling of it (`limits-audit.md`): past it the oldest refusal's goes with its notice
 * (`#end`), and the owner is told (`VENDOR_LIMITS_FULL`), its source tried again and its next
 * refusal kept. A backup carries every row (`export.ts`), at most this many.
 */
export const VENDOR_LIMITS_KEPT = 2000;

/** The notice that the oldest standing vendor limit went past `VENDOR_LIMITS_KEPT`. */
export const VENDOR_LIMITS_FULL = "vendor_limits_full";

/**
 * Why a run waits: every sandbox the owner's tier runs at once is in use, and the run's own
 * authority has none live to join (ADR-040 decision 6). It is a waiting run's code, never a
 * refusal anyone is answered with: a waiting run's turn that finds no room keeps it waiting.
 */
export const TIER_SANDBOXES = "tier_sandboxes: every sandbox the owner's tier runs at once " +
  "is in use";
export const NO_CONVERSATION = "no_conversation: no such conversation of the caller's";
const CONVERSATION_BUSY = "conversation_busy: a run in this conversation is still live";
/** The inputs waiting for their conversations are at their ceiling (`QUEUE_ROWS`, `QUEUE_BYTES`). */
export const QUEUE_FULL = `run_inputs_full: ${QUEUE_ROWS} inputs or ${QUEUE_BYTES} bytes wait ` +
  "already; let a run settle first";
/** An engine's sign-in lapsed: `auto` no longer picks it, and never falls back silently. */
/** The owner's notice of a run refused before its sandbox started, or its engine did. */
export const RUN_REFUSED = "run_refused";
/** Why a run waits: no place it may use can take it now (`choose`); the owner is told why. */
export const PLACE_WAITING = "place_waiting";
/** The tier's wait's code (`TIER_SANDBOXES`). */
const TIER_SANDBOXES_CODE = "tier_sandboxes";
/**
 * Why a run waits: a computer of the owner's would take it, but runs as many runs as its
 * owner lets it at once (its report's `capacity`). Held for room as the tier's wait is.
 */
export const DEVICE_BUSY = "device_busy";
/**
 * Why a sandbox's run settled `unknown` (`lost`): which of `Runs.lost`'s rules found it, fixed
 * text naming no id and no secret. It leads the run's error, read by its owner and by the
 * canary; the error its batches left, if any, follows it, and the whole is cut to
 * `ERROR_BYTES`, as every error is.
 */
export const LOST_WHY = Object.freeze({
  cancelled: "it was cancelled, and its runner never ended it",
  silent: `no report of its runner's was ever taken, in the ${LEASE_TTL_S} s after its ` +
    "admission",
  stopped: `its runner's reports stopped: none was taken for ${LEASE_TTL_S} s`,
  lease: "its sandbox's lease lapsed: no report from its sandbox was taken within the lease's " +
    "life",
});
/**
 * The notice of a run whose agent's file names an engine or a model no source the owner's
 * policy makes acceptable can run now: it runs on the strongest acceptable one.
 */
export const PREFERENCE_UNMET = "preference_unmet";
/**
 * The notice of an agent whose run the rule placed on a source, or a place as the owner is told
 * it (`#placeWords`), the last run it placed was not on (never a run the owner moved).
 */
export const SOURCE_MOVED = "source_moved";
/** The notice of a run given a model no entry of the ranking ranks. */
export const MODEL_UNRANKED = "model_unranked";
/** The notice of a place whose files have names that do not sync (`unnamedNotice`). */
export const SYNC_UNNAMED = "sync_unnamed";
const UNRANKED_DETAIL = "no entry of the model ranking ranks it, so it ranked below every " +
  `ranked model; rank it in ${RANKING}`;
/**
 * The notice of a run given a model its agent does not name: told once for each agent, model
 * and connection or sign-in, so the owner knows what each agent runs, and pays for, without
 * reading every run's line.
 */
export const MODEL_CHOSEN = "model_chosen";
const CHOSEN_DETAIL = "chosen for it because its agent.json names no model; name a model in " +
  "agent.json to pin one";
const OWNER_LIMIT = "owner_limit";
export const NO_RUN = "no_run: no such run of the caller's";
export const RUN_ENDED = "run_ended: the run is no longer live";
export const NO_SCHEDULE = "no_schedule: no such schedule of the caller's";
/** A scheduled run's whole answer when it has nothing to tell its owner: nothing is posted. */
export const NO_REPLY = "NO_REPLY";

/**
 * A run's state. `away` is a device's run whose heartbeat lapsed (its device asleep, or its
 * link down): live and unsettled, its grant kept, until its device comes back with it or
 * without it, is revoked, or the owner stops it (ADR-040 decision 7).
 */
export type RunState = "waiting" | "queued" | "running" | "away" | "succeeded" | "failed"
  | "unknown";
type Initiator = "owner" | "client" | "schedule" | "mail";

/** The owner's own spending caps, in µ$, as the model policy leaves them. */
export interface SpendCaps {
  readonly daily_cost: number | null;
  readonly monthly_cost: number | null;
  readonly sources: { readonly [source: string]: { readonly daily_cost?: number | null;
                                                   readonly monthly_cost?: number | null } };
}

/** A sandbox's live lease, as the runs read it (`Files.sandboxLease`). */
export interface LiveLease {
  /** Whose sandbox: the owner's own work's (`OWNER`), or an outside client's id. */
  readonly authority: string;
  readonly lease_id: string;
  readonly epoch: number;
  readonly expires_at: number;
}

/** A lease the admission opened: its two tokens, for the start that configures the sandbox. */
export interface OpenedTokens {
  readonly sync_token: string;
  /** The runner's own secret, for its events and sign-in reports: never a CLI's. */
  readonly runner_token: string;
}

/**
 * What Runs reaches past its own rows: one narrow interface, which the run launcher serves
 * (`launch.ts`, `Launcher`). Runs reads the rest itself, from the storage it is handed: the
 * switched-on sign-ins (`signins.ts`) and the served CLI records (`servedRecord`). The
 * owner's admission, tier and kept tier numbers are the admission module's, which only the
 * object reads (the policy-boundary guard), so the launcher hands them on from the object's
 * state; the connections, the grants, the model policy's caps and the spend are their
 * modules', each read in the unit it is asked in.
 */
export interface RunHost {
  /** The owner's `require_work` refusal, or null while it is admitted. */
  unadmitted(): Refusal | null;
  /** The owner's own tier (`admission.ts`). */
  tier(): TierName;
  /** The kept record's tier numbers (`admission.ts`), or null when it holds none. */
  tiers(): Tiers | null;
  /** The owner's active connections the sandbox may reach (a stored egress scope), with their models. */
  reachable(): readonly Usable[];
  /** A client's grant, standing at its stamp's generation; refused otherwise. */
  standing(stamp: Stamped): StandingGrant;
  /** The owner's own spending caps, as the model policy leaves them. */
  caps(): SpendCaps;
  /** The owner policy's `places` table, or none: where the owner's agents run. */
  places(): PlacesPolicy | undefined;
  /** What the owner spent in `period`, on `source` or (null) on every source. */
  spent(period: string, source: string | null): number;
  /** `authority`'s live lease (the owner's own work's, or one outside client's). */
  lease(now: number, authority: string): LiveLease | null;
  /** Every live lease. */
  leases(now: number): readonly LiveLease[];
  /** In the unit: `authority`'s new lease, its tokens minted; refused while one is held. */
  openLease(now: number, authority: string): { readonly lease: Omit<LiveLease, "authority">;
                                               readonly tokens: OpenedTokens;
                                               readonly network: NetworkPlan };
  /**
   * In the unit, once no live run holds it: the lease given back, unless a sign-in holds it,
   * and then every stream under it ended and its sandbox paused once the unit is over.
   */
  releaseLease(leaseId: string, epoch: number): void;
  renewLease(leaseId: string, epoch: number): void;
  /** In the unit: every lapsed lease's row gone, once its runs were settled. */
  leasesLapsed(now: number): void;
  /** In the unit, once a run settled: its streams ended (`egress.ts`), its waiters woken. */
  ended(run: string): void;
  /**
   * In the unit, before a mail's run that succeeded with a result settles: its agent's
   * reply to that mail (`ledger.ts` decides whether the mail is one a result answers).
   */
  answer(answer: MailAnswer): void;
  /** In the unit, once a mail's run settled, however: its mail no longer held for it. */
  mailSettled(mail: string, agent: string): void;
  /**
   * In the unit: whether a sync report of `place`, its sync started `at` on that place's
   * clock, is newer than the last the place applied; and if so, the place marks it applied:
   * a sandbox's under `lease`, the run's, a device's its own (`device_syncs`).
   */
  syncReported(place: string, lease: LiveLease, at: number): boolean;
  /**
   * Device `device`'s notices' key, fixed in form whatever its name, and how they name it
   * (`devices.ts` `noticeKey`, `noticeSubject`); null once it is gone.
   */
  deviceSubject(device: string): { key: string; named: string } | null;
  /** In the unit: the owner's notice of an event that recurs (`Notices.once`). */
  noticeOnce(type: string, detail: string): void;
  /** Whether the owner's files hold a file at `path` (a skill's manifest a refusal names). */
  held(path: string): boolean;
  /** In the unit: the same, with data beside it (`Notices.refused`). */
  noticeBeside(type: string, detail: string, said: string): void;
  /**
   * In the unit: the notice of a vendor's limit on `subject` kept as `detail`, `said` beside
   * it, or let go with none (`Notices.limitNotice`, the one way to that notice). Only
   * `Runs.#letGo` calls it (`guards/vendor-notices.test.ts`).
   */
  noticeVendorLimit(subject: string, detail: string | null, said: string | null): void;
  /** In the unit: the owner's notice of a state `subject` is in, or null (`Notices.state`). */
  noticeState(type: string, subject: string, detail: string | null): void;
  /** In the unit: a run settled lost or revoked, whose CLI the sandbox stops, once over. */
  stop(runs: readonly string[]): void;
  /**
   * The owner's devices that are places now (`devices.ts` `DeviceLink.places`): present, and
   * reported at their current attach, each with the runs it takes at once; latest attached
   * first.
   */
  devices(now: number): readonly DevicePlace[];
  /** The kinds of the owner's rules on a tool `engine`'s CLI's hook matches; none, not ruled. */
  ruledKinds(engine: string): readonly HookKind[];
  /** In the unit: the next lease epoch, from the one counter every lease takes (`files.ts`). */
  nextEpoch(): number;
  /**
   * The vendors' own agents that are the owner's agent `agent` (ADR-040 decision 1): each an
   * enabled outside agent whose client's grant is full and names it (`grants.ts` `actsAs`).
   */
  mains(agent: string, now: number): readonly MainPlace[];
  /**
   * In the unit: `run`'s input handed to the vendor's own agent `main` as its agent's mail,
   * held until that agent acks it, once (a client message id of the run's). The mail's id.
   */
  handOff(run: string, agent: string, main: string, body: string, now: number): string;
  /**
   * In the unit: the hand-off `mail` withdrawn from `main` while unread (`ledger.ts`
   * `withdraw`); whether it was.
   */
  withdraw(mail: string, main: string, now: number): boolean;
  /**
   * The AI app of the vendor's own agent `main`: its client's vendor as its sign-in knew it, by
   * `apps.json`'s name, and whether its CIMD host verified it; never the delivery method it
   * registered, which it chose. Null when its sign-in named none, or the agent is gone. A read.
   */
  appOf(main: string): MainApp | null;
  /**
   * Whether `main` has read the hand-off `mail`, by the mailbox's own record; null once it
   * replied, the hand-off answered. A read.
   */
  read(mail: string, main: string): boolean | null;
}

/**
 * A vendor's own agent that is one of the owner's agents: a place (`main:<agent_id>`) of kind
 * `main_push` when a push to it stands (its delivery method's record pushes, and a
 * subscription to ring is live), else `main_pull`, which takes work at its own pass; what it
 * can do is its wake record's (`wake-records.ts` `canOf`).
 */
export interface MainPlace {
  readonly agent_id: string;
  readonly kind: "main_push" | "main_pull";
  /** What it runs on, as a run's engine names it: its wake record, or `pull`. */
  readonly engine: string;
  readonly can: readonly Can[];
  /** Its hand-offs withdrawn unread since it last read any mail (`ledger.ts` `misses`). */
  readonly misses: number;
}

/** The AI app of a vendor's own agent, and whether its sign-in's host verified it. */
export interface MainApp {
  readonly name: string;
  readonly verified: boolean;
}

/**
 * How long a run handed to a vendor's own agent waits to be read before it is offered on to
 * its next place (ADR-040 decision 3), when its own due is not sooner: a push agent starts in
 * about a minute (ADR-040 decision 1), so fifteen minutes is many of its starts, and short
 * enough that a run whose agent never reads it (a vendor's woken run that cannot reach the
 * door, as claude-code #106037 reports of Claude's) waits little before its next place. A
 * pull agent takes a run only when its own pass comes within it.
 */
export const HANDOFF_S = 15 * 60;
/**
 * The hand-offs in a row a vendor's own agent may leave unread before the rule hands it no
 * more until it reads any mail (`MainPlace.misses`), so an agent that cannot reach the door
 * adds `HANDOFF_S` to no more than this many runs.
 */
export const HANDOFF_MISSES = 3;

/** The vendor's own agent whose place `place` is, or null for another place or none. */
export function mainOf(place: string | null): string | null {
  return place !== null && place.startsWith(MAIN_PLACE) ? place.slice(MAIN_PLACE.length) : null;
}
const MAIN_PLACE = "main:";

/**
 * Whether a run at `place` holds a lease of its own (its row's id and epoch): a device's,
 * renewed by its heartbeat, and a vendor's own agent's, which has none; never a sandbox's.
 */
function ownLease(place: string | null): boolean {
  return atDevice(place) || mainOf(place) !== null;
}

/**
 * The mail a run's input is handed to a vendor's own agent in (ADR-040 decision 3): the run
 * named, how it is answered, and the input. One inline body (`PLACE_BYTES`), so a longer
 * input is not handed (owed: `untangle/place-handoff-body`).
 */
function handOffBody(run: string, prompt: string): string {
  return `TinyAssets run ${run}: do this as this agent, then reply to this mail with the ` +
    `result (your reply is the run's result) and ack it.\n\n${prompt}`;
}

/** A device that is a place now, and how many runs it takes at once (its report's). */
export interface DevicePlace {
  readonly device: string;
  readonly capacity: number;
  /** The engines installed there, and whether it carries a run's hooks: what it takes. */
  readonly installed: readonly string[];
  readonly hooks: boolean;
  /** The engines whose policy tier holds there (`placesAt`'s `policyTier`). */
  readonly parent_tier: readonly string[];
  /**
   * Whether it keeps each run to its own paths (its report's `confined` is `held`): one that
   * does not takes no run (`device-confine.md`).
   */
  readonly confined: boolean;
}

/** Whether `place` is a device's (`device:<id>`), where a run's lease is its own. */
export function atDevice(place: string | null): boolean {
  return deviceOf(place) !== null;
}

/** The device whose place `place` is, or null for another place or none. */
export function deviceOf(place: string | null): string | null {
  return place !== null && place.startsWith(DEVICE_PLACE) ? place.slice(DEVICE_PLACE.length)
    : null;
}

/** A device's place, as a run's `place` holds it. */
export function devicePlace(device: string): string {
  return `${DEVICE_PLACE}${device}`;
}
const DEVICE_PLACE = "device:";

/** An engine's sign-in, as the runner last reported it: presence only, never a credential. */
export interface SignIn {
  readonly engine: string;
  readonly signed_in: boolean;
  readonly checked_at: number;
  readonly changed_at: number;
}

/** What an admission asks for. */
export interface Ask {
  readonly initiator: Initiator;
  /** A client's stamp (null for the owner's own work), and that client's origin. */
  readonly stamp: Stamped | null;
  readonly origin: { readonly client: string; readonly family: string } | null;
  readonly agent: string;
  readonly file: AgentFile;
  /** What `auto` ranks the sources by: the owner's ranking file, else the platform's. */
  readonly ranking: Ranking;
  /**
   * The records a key's engines are read from: the platform's, and the owner's own of each
   * declared endpoint connected, as the admission read them (`launch.ts` `readAgent`).
   */
  readonly sources: Sources;
  /** The conversation continued, or null for a new one. */
  readonly conversation: string | null;
  /** The retry key (a hash of the client and its send id), or null. */
  readonly request: string | null;
  readonly tiers: Tiers;
  readonly unattended: boolean;
  /**
   * When its work is due, seconds since the epoch (a schedule's `due_s` after its fire), or
   * null: a run with one takes the `unattended_due` order, and none past it is handed to a
   * vendor's own agent (ADR-040 decision 3).
   */
  readonly due: number | null;
  /** The input: kept only while the run waits for its conversation's live run. */
  readonly prompt: string;
  /** The mail it answers, and its thread's conversation id, when mail started it; else null. */
  readonly mail: { readonly message: string; readonly conversation: string } | null;
  /** The connectors its agent's MCP servers are bound to (`network.ts` `connectorsOf`). */
  readonly connectors: readonly string[];
  /** Whether its agent's definition carries hooks (`hooks.json`), read with its file. */
  readonly hooked: boolean;
}

/** An admitted run, as the object starts it. */
export interface Admitted {
  readonly run: string;
  readonly conversation: string;
  readonly existing: false;
  readonly engine: string;
  readonly credential: CredentialKind;
  readonly connection: string | null;
  readonly model: string;
  /** The models its vendor may serve a call on instead (`Source.fallbacks`). */
  readonly fallbacks: readonly string[];
  readonly session_id: string | null;
  /** Whether its session was written at another place than its own (`SandboxStart`). */
  readonly session_moved: boolean;
  readonly lease: { readonly lease_id: string; readonly epoch: number };
  /** Whose sandbox it runs in. */
  readonly authority: string;
  /** The run's own secret: its URLs carry it, and no other run's CLI holds it. */
  readonly secret: string;
  readonly tokens: OpenedTokens | null;
  /** The owner's network, with the egress token in its transform, when this run opened it. */
  readonly network: NetworkPlan | null;
  readonly scopes: readonly RunCapability[];
  /** The run's whole environment, made before anything was written. */
  readonly config: RunConfig;
  /** The input it starts on (a waiting run's, as it was kept). */
  readonly prompt: string;
}

/** The source a run is given at its place (`choose`): its engine, credential, connection, model. */
interface Source {
  readonly engine: string;
  readonly credential: CredentialKind;
  readonly connection: string | null;
  /** A key's source record; null on the vendor's own sign-in. */
  readonly source: string | null;
  readonly model: string;
  /**
   * The models its vendor may serve a call on instead, in order, when `model` is refused
   * (`#pick`, `model-fallbacks.md`): none on a plan.
   */
  readonly fallbacks: readonly string[];
  /** Where it runs (`runs.place`, ADR-040 decision 1). */
  readonly place: string;
}

/**
 * A source a place could give a run, before its fallbacks are read (`#pick`); `refused`: a key
 * whose owner's record no longer fits, refused where it is the one placed.
 */
type Offered = Omit<Source, "fallbacks"> & { readonly unranked: Candidate | null;
                                             readonly refused?: Refusal };

/** `#pick`'s answer where the source it would place a run on is refused (`Offered.refused`). */
interface Misfit {
  readonly refused: Refusal;
}

/**
 * A source an agent's runs met their vendor's limit on (`#atLimit`): its engine, credential
 * and place, the reset its vendor stated, if any, and whose limit its refused calls said it
 * was (`kind`).
 */
type Limit = {
  readonly source: string;
  readonly credential: CredentialKind;
  readonly place: string;
  readonly reset: number | null;
  readonly kind: RunLimit | null;
};

/**
 * Whose vendor's limit one notice tells (`vendorSubject`): an agent, its authority (an outside
 * client's, or null, the owner's), and the engine and credential refused.
 */
type Subject = Pick<RunRow, "agent" | "client" | "source" | "credential">;

/** What a run's placing reads of its admission (`choose`, `held`): `#pick`'s, and its tiers. */
type Placing = Pick<Ask, "agent" | "file" | "ranking" | "sources" | "unattended" | "origin"
                         | "tiers" | "conversation" | "hooked" | "due" | "prompt">;

/** The limits of `limits` on the source `offer` gives at its place. */
function limitsOn(limits: readonly Limit[],
                  offer: Pick<Source, "engine" | "credential" | "place">): Limit[] {
  return limits.filter((one) => one.source === offer.engine
    && one.credential === offer.credential && one.place === offer.place);
}

/**
 * The owner's "Move to…" of one waiting run (ADR-040 decision 2: "that run, once"), taken at
 * its turn now (`Launcher.move`): its places only `place`, a place its name may use, when one
 * is named; and with `key`, a connected key acceptable for it once no plan can take it, as a
 * fallback is. Only that a move placed the run is kept (`runs.moved`, so the notices of where
 * the agent's runs go read the rule's placements alone): a run it cannot place now waits again
 * as before.
 */
export interface Moved {
  readonly place: PlaceKind | null;
  readonly key: boolean;
}

/** A waiting run the lane, or the owner's move, admits at its turn now (`admit`). */
export interface Turn {
  readonly run: string;
  readonly moved: Moved | null;
}

/** Why no place can take a run now (`choose`): its waiting code, and the owner's words. */
export interface Unplaced {
  readonly code: typeof TIER_SANDBOXES_CODE | typeof DEVICE_BUSY | typeof PLACE_WAITING
    | typeof KEY_OFFERED;
  readonly why: string;
}

/**
 * What holds a waiting run until a ring: `room`, a place that would take it is full (rung by
 * a sandbox lease's row going, a device's run settling or a device arriving, the tier's
 * numbers or the owner's tier changing: migration 40's triggers and `placeHeldRung`); `place`,
 * no place it may use can take it (`placeHeldRung`'s rings).
 */
function heldFor(code: Unplaced["code"]): "room" | "place" {
  return code === TIER_SANDBOXES_CODE || code === DEVICE_BUSY ? "room" : "place";
}

/**
 * Whether a run waits for a place (its code says what for), not for its conversation's run:
 * only such a run moves (`runMove`), and only it has the owner's choices (`Choices`).
 */
export function waitsForPlace(run: Pick<RunRow, "state" | "code">): boolean {
  return run.state === "waiting" && run.code !== null;
}

/** A place a run may be offered to now (`choose`), and the engines signed in there. */
interface Spot {
  /** Its name, as a run's `place` holds it. */
  readonly place: string;
  /**
   * Its kind, as an engine record's verdicts are keyed; `main` for a vendor's own agent, which
   * runs no engine of ours.
   */
  readonly kind: EnginePlace | "main";
  /** The vendor's own agent it is, which takes the run itself; null for another place. */
  readonly main: MainPlace | null;
  /** Whether it has room for the run now: a sandbox to join, or one more of the tier's. */
  readonly room: boolean;
  /** Each engine signed in there, and when its sign-in last changed. */
  readonly signedIn: ReadonlyMap<string, number>;
  /** Whether `engine`'s sign-in there is known, reported in or out. */
  known(engine: string): boolean;
  /**
   * Whether the run asked can run on `engine` there: its CLI installed, what the run carries
   * (its hooks) carried there, and, at a device, each run kept to its own paths. Each place's
   * own data: a device's report, and the sandbox, whose template installs every engine and
   * carries every hook, and whose runs are their own users.
   */
  takes(engine: string, credential: CredentialKind): boolean;
}

/** The engines `reported` signed in, each with when its sign-in last changed. */
function signedInOf(reported: readonly SignIn[]): ReadonlyMap<string, number> {
  return new Map(reported.filter((signin) => signin.signed_in)
    .map((signin) => [signin.engine, signin.changed_at] as const));
}

/**
 * What a run would be given now (`preview`): its engine, model, source (`#sourceLabel`) and
 * place, or why it would wait and its code (`Unplaced`).
 */
export type ModelPreview = { readonly engine: string; readonly model: string;
                             readonly source: string; readonly place: string;
                             readonly app: string | null;
                             readonly app_verified: boolean | null }
  | { readonly waits: string; readonly code: Unplaced["code"] }
  // A run it would refuse (its key's owner's record no longer fits, `Misfit`): never a wait.
  | { readonly refused: string; readonly code: Refusal["code"] };

/** The source a run was given, its id and secret: what its environment is made from. */
interface Chosen {
  readonly run: string;
  readonly engine: string;
  readonly credential: CredentialKind;
  readonly connection: string | null;
  /** The model it is given: the agent's, else the one its source was ranked by. */
  readonly model: string;
  readonly secret: string;
}

/**
 * A request admitted before (its run, nothing new written), a run that waits for its
 * conversation's live run (written `waiting`, its input kept), or one handed to a vendor's own
 * agent in its admission: nothing to start now.
 */
interface Retried {
  readonly existing: true;
  readonly run: string;
  readonly conversation: string;
}

/** A run's receipt, as the status doors show it. */
export interface RunReceipt {
  readonly run_id: string;
  readonly conversation_id: string;
  readonly agent: string;
  /**
   * Its engine: `auto` while it waits, not placed yet, its source chosen at its turn. Its
   * credential and place are none until then.
   */
  readonly engine: string;
  readonly credential: CredentialKind | null;
  /** Where it runs (`runs.place`, ADR-040 decision 1). */
  readonly place: string | null;
  /**
   * The AI app of its place's vendor's own agent (`RunHost.appOf`), by `apps.json`'s name; null
   * at any other place, or when its sign-in named none.
   */
  readonly app: string | null;
  /** Whether that app's sign-in host verified it; null when `app` is. */
  readonly app_verified: boolean | null;
  /**
   * While its input is handed to a vendor's own agent and it is not settled, whether that agent
   * has read it (`RunHost.read`); null otherwise, and once that agent replied, between its reply
   * and the run's settle.
   */
  readonly handoff_read: boolean | null;
  readonly model: string | null;
  readonly state: RunState;
  readonly initiator: Initiator;
  readonly code: string | null;
  readonly result: string | null;
  readonly result_cut: boolean;
  readonly error: string | null;
  readonly exit_code: number | null;
  readonly requests: number;
  readonly tokens: number;
  readonly cost: number;
  readonly created_at: number;
  readonly started_at: number | null;
  readonly settled_at: number | null;
  /** The mail it answers, when mail started it: the owner reads its chain (`mailChain`). */
  readonly mail: string | null;
  /**
   * How long its sandbox ran between its start and its settle, in seconds, from the
   * sandbox Worker's own log (`sandbox-time.ts`); null until that log is read past its
   * settle. The founder's cost view: it limits nothing.
   */
  readonly sandbox_s: number | null;
  /**
   * Whose limit its vendor refused its calls for, as its egress door settled them
   * (`RunLimit`; `vendor_limit`); null, none refused. A single run's read alone: a
   * list leaves it out, as it does the result.
   */
  readonly limit: RunLimit | null;
}

/**
 * A move of a waiting run the owner could make now: the kind of place it names (`runMove`'s
 * `place`), the place its turn's own rule would choose given it, and that place's AI app
 * (`RunReceipt`'s `app` and `app_verified`), so the app names where the move hands the run
 * from the rule that will place it.
 */
export interface Move extends Pick<RunReceipt, "app" | "app_verified"> {
  readonly kind: PlaceKind;
  readonly place: string;
}

/**
 * The owner's choices for a run now (ADR-040 decision 2), as the run doors the owner's app
 * reads show them (`agentStatus`, `runMove`, `runList`; `Launcher.chosen`): `movable`, each
 * move to one kind of place that would place the run now (`Runs.choices`, its turn's own rule
 * given that move), and `key_offer`, whether their key is offered for it (`KEY_OFFERED`).
 * Empty and false for a run that does not wait for a place, and for an outside client's read,
 * which moves nothing (`runMove` is the owner's).
 */
export interface Choices {
  readonly movable: readonly Move[];
  readonly key_offer: boolean;
}

/** The choices of a run with none. */
export const NO_CHOICES: Choices = Object.freeze({ movable: Object.freeze([]), key_offer: false });

/** A run grant, as the run-scoped door and egress read it. */
interface RunGrant {
  readonly run: string;
  /** Its agent: who the run acts as in the ledger. */
  readonly agent: string;
  /** Its conversation: where a held call of the run's resumes (`actions.ts`). */
  readonly conversation: string;
  /** The lease its run runs under (the run's row's). */
  readonly lease_id: string;
  readonly epoch: number;
  readonly stamp: Stamped | null;
  readonly origin: { readonly client: string; readonly family: string } | null;
  readonly scopes: readonly RunCapability[];
  readonly connection: string | null;
  /** The connectors its calls may name (`egress.ts`), each a service's key. */
  readonly connectors: readonly string[];
}

/**
 * A run's result posted for it: a mail's run's, its agent's reply to that mail; a scheduled
 * run's of the owner's own schedule (`mail` null), its agent's post in the owner's room with
 * it, since no one is waiting on a scheduled run. Under the run's authority either way.
 */
export interface MailAnswer {
  readonly run: string;
  readonly agent: string;
  readonly mail: string | null;
  readonly result: string;
  readonly stamp: Stamped | null;
  readonly origin: { readonly client: string; readonly family: string } | null;
}

/** A frame as the runner posts it: its number, its time and the CLI's raw event. */
export interface PostedFrame {
  readonly seq: number;
  readonly at: number;
  readonly event: unknown;
}

export interface RunSchedule {
  readonly schedule_id: string;
  readonly agent: string;
  readonly trigger: "at" | "cron";
  readonly cron: string | null;
  readonly next_at: number | null;
  readonly last_run: string | null;
  readonly last_error: string | null;
  /** How long after each fire its work is due, or null for none. */
  readonly due_s: number | null;
}

type RunRow = {
  id: string; agent: string; conversation: string; source: string | null;
  credential: CredentialKind | null; place: string | null; model: string | null; state: RunState;
  initiator: Initiator; client: string | null;
  lease_id: string | null; epoch: number | null; beat_at: number | null;
  stamp: string | null; request: string | null; unattended: number; cancel_requested: number;
  mail: string | null;
  requests: number; tokens: number; cost: number; last_seq: number; result: string | null;
  result_cut: number; error: string | null; code: string | null; exit_code: number | null;
  created_at: number; started_at: number | null; settled_at: number | null;
  sandbox_ms: number | null; held: "line" | "place" | "room" | null;
  /** The latest reset its vendor stated, by its engine or at its egress door (`latest`). */
  vendor_reset: number | null;
  /**
   * Whose limit its vendor refused its model calls for, as its egress door settled each
   * (`vendorRefused`, `whoseLimit`); null, none refused. The run's own record, its receipt's
   * and the canary's; the hold reads its key's standing row (`vendor_limits`, `#keep`).
   */
  vendor_limit: RunLimit | null;
  /** 1 where the owner's "Move to…" placed it (`Turn.moved`), else 0. */
  moved: number;
  /**
   * The facts its batches read that its end decides by, each kept apart, 1 once read (`batch`):
   * its device said TinyAssets quit there, its engine stopped at a deferred call, its engine
   * reported its vendor's limit. `ending` alone makes its code of them.
   */
  quit: number;
  deferred: number;
  limited: number;
  /**
   * 1 while its answer read last has no word from its engine that it finished, as `result`
   * is replaced or continued by each answer read (`answerAfter`).
   */
  unfinished: number;
};

type GrantRow = {
  run: string; agent: string; conversation: string; lease_id: string; epoch: number;
  stamp: string | null;
  origin: string | null; scopes: string; connection: string | null; connectors: string;
  secret: string;
};

type ScheduleRow = {
  id: string; agent: string; input: string; trigger: RunSchedule["trigger"]; cron: string | null;
  next_at: number | null; client: string | null; stamp: string | null;
  origin: string | null; last_run: string | null; last_error: string | null;
  due_s: number | null;
};

/**
 * A run not settled and placed (queued, running, or a device's away), as SQL: built when
 * asked, since its list's mapping is a call, which no module runs at load
 * (`ci/kit/module-state.ts`).
 */
function liveState(): string {
  return `state IN (${LIVE_STATES.map((state) => `'${state}'`).join(", ")})`;
}
/**
 * A live run whose heartbeat is still read: every live one but an away one, and one handed to
 * a vendor's own agent, which has none (its reply settles it).
 */
const BEATING = "state IN ('queued', 'running') AND place NOT GLOB 'main:?*'";
/** A live run's grant row, with its agent, its conversation and the lease it runs under. */
const GRANTS = "SELECT g.*, r.agent, r.conversation, r.lease_id, r.epoch FROM run_grants g " +
  "JOIN runs r ON r.id = g.run";
/** A run not settled: live, or waiting for its conversation. */
const UNSETTLED = "settled_at IS NULL";
function id(prefix: string): string {
  return `${prefix}${randomHex(16)}`;
}

/** A secret's SHA-256 hex: all the object keeps of one. */
/** Whose sandbox a run of `ask` runs in: the client it came through, else the owner's. */
/**
 * The subject of an ask's placement states (`Notices.state`): its agent, whether attended,
 * and an outside client's sandbox, each of which `choose` decides apart (`preview`), so an
 * agent's attended and unattended runs are each told, and kept, on their own.
 */
function runsOf(ask: Pick<Ask, "agent" | "unattended" | "origin">): string {
  const authority = authorityOf(ask.origin);
  return `${ask.agent} (${ask.unattended ? "unattended" : "attended"}${
    authority === OWNER ? "" : `, in ${authority}'s sandbox`}):`;
}

function authorityOf(origin: { readonly client: string } | null): string {
  return origin?.client ?? OWNER;
}

/**
 * The run's error when its engine named a session id outside its shape (`SESSION_ID`): a
 * fixed code, the id never kept, so never handed to SQLite to fail the runner's whole post.
 */
export const SESSION_REFUSED = "session_id_refused: the engine named a session id outside " +
  "its shape, so this conversation does not resume";
/**
 * The code a run settles with when its engine stopped at a tool call it deferred (its
 * record's `deferred` matcher, R5 P-resume): it ended, and its call waits on the owner's
 * card, so its result is no reply. Kept on the row as it is read (`deferred`).
 */
export const TOOL_DEFERRED = "tool_deferred";
/**
 * The code a run fails with when it ended with no answer, though its CLI exited 0 and its
 * engine reported no error: no final text its record reads, or a blank one (`answered`), and
 * no deferred stop. Its asker would get nothing, so it never stands as a success (Fact 8).
 */
export const NO_ANSWER = "no_answer";
/**
 * The code a run fails with when it answered, though its CLI exited 0 and its engine reported
 * no error, but its engine never said that answer finished (its record's `finished`): its
 * model's output cap stopped it, or its CLI exited before its output drained, so its asker
 * would get part of an answer as the whole (Fact 8).
 */
export const UNFINISHED = "unfinished";

/**
 * Whether a run's result is an answer: some text that is not blank. A blank result posts
 * nothing to its asker; a run with nothing to tell says `NO_REPLY`.
 */
function answered(result: string | null): result is string {
  return result !== null && result.trim() !== "";
}

/**
 * How a run ends at its runner's end, by what its batches read (`batch`): failed when it was
 * stopped before its end (its CLI exited other than 0, its owner cancelled it, or its device
 * said TinyAssets quit there), whatever it said before the stop, when its engine reported an
 * error, or when it did not stop at a deferred call and either answered nothing or never said
 * its answer finished. Its code is the first that holds of the vendor's limit, its device's
 * quit, the exit, the error, the deferred stop, no answer and an unfinished one (`settle`
 * makes a cancelled one's `cancelled`). A vendor's limit only names a failed run's code, never
 * fails one: its engine may be served after it, by a retry or a fallback. `events` settles by
 * it, and `answering` reads it ahead.
 */
function ending(row: RunRow, exit: number | null, read: ReturnType<typeof batch>):
    { failed: boolean; code: string | null } {
  const stopped = exit !== 0 || row.cancel_requested === 1 || read.quit;
  const unanswered = read.deferred ? null : !answered(read.result) ? NO_ANSWER
    : read.unfinished ? UNFINISHED : null;
  const failed = stopped || read.error !== null || unanswered !== null;
  return { failed, code: failed && read.limited ? VENDOR_LIMIT
    : read.quit ? DEVICE_QUIT : exit !== 0 ? "exit"
      : read.error !== null ? "engine_error" : read.deferred ? TOOL_DEFERRED : unanswered };
}

/**
 * A schedule's `last_error` once the vendor's limit held its fire (`Runs.held`), a fixed text,
 * so the owner reads why it waits; its next fire that starts a run clears it (`ran`).
 */
export const VENDOR_HELD = "vendor_limit: the vendor refused one of this agent's runs for " +
  "its own rate limit, quota or billing; its schedules wait for the vendor";

/**
 * A runner's batch read against its run's record: the frames past the last one kept (a
 * retried batch's are relayed already), the result and the error they leave (an engine's error
 * withdrawn by its own retry of that call), the engine's
 * session id, and the frames to relay. Pure; `events` writes what it reads, and `answering`
 * reads it ahead of the batch's unit.
 */
function batch(row: RunRow, cli: CliSpec, frames: readonly PostedFrame[],
               held: (path: string) => boolean): {
  last: number; result: string | null; resultCut: boolean; unfinished: boolean;
  error: string | null; session: string | null; deferred: boolean;
  limit: { reset: number | null } | null; limited: boolean; quit: boolean; relayed: Frame[];
} {
  let last = row.last_seq;
  let result = row.result;
  let resultCut = row.result_cut === 1;
  let unfinished = row.unfinished === 1;
  let error = row.error;
  let session: string | null = null;
  let deferred = row.deferred === 1;
  // Its device's word that TinyAssets quit there, from its runner alone: a VM's never quits so.
  let quit = row.quit === 1;
  // The vendor's refusals in this batch, and the latest reset they state.
  let limit: { reset: number | null } | null = null;
  const relayed: Frame[] = [];
  for (const frame of frames) {
    if (frame.seq <= last) {
      continue;  // a retried batch's frames, relayed already
    }
    last = frame.seq;
    const read = readEvent(cli.engine.events, frame.event);
    if (read.session_id !== null && SESSION_ID.test(read.session_id)) {
      session = read.session_id;
    } else if (read.session_id !== null && error === null) {
      error = SESSION_REFUSED;  // its frames still relayed; the id is never kept
    }
    const answer = answerAfter({ text: result, cut: resultCut, unfinished }, read);
    // Measured to its bound only when a text was read: one that was not leaves it as it was.
    const kept = answer.text === null || read.text === null ? null
      : cut(answer.text, RESULT_BYTES);
    result = kept === null ? answer.text : kept.text;
    resultCut = answer.cut || kept?.cut === true;
    unfinished = answer.unfinished;
    if (read.error !== null && error === null) {
      error = cut(read.error, ERROR_BYTES).text;
    }
    const refused = refusedOf(frame.event, cli, row.agent, held);
    if (refused !== null && error === null) {
      error = refused.error;
    }
    // The engine retries the call it reported failed, so that call has not failed yet; the
    // object's own refusal of a session id is not the engine's to withdraw.
    if (read.retry && error !== SESSION_REFUSED) {
      error = null;
    }
    deferred ||= read.deferred;
    quit ||= atDevice(row.place) && (frame.event as { type?: unknown } | null)?.type === QUIT_FRAME;
    if (read.vendor_limit !== null) {
      const resets: number[] = [limit?.reset, read.vendor_limit.reset]
        .filter((reset): reset is number => typeof reset === "number");
      limit = { reset: resets.length === 0 ? null : Math.max(...resets) };
    }
    relayed.push(Object.freeze({ v: FRAME_VERSION, run: row.id, seq: frame.seq, at: frame.at,
                                 kind: read.kind, event: frame.event }));
  }
  return { last, result, resultCut, unfinished, error, session, deferred, limit,
           limited: limit !== null || row.limited === 1, quit, relayed };
}

/**
 * Whether `path` is one a runner's refusal `code` could name for a run of `agent` on `cli`,
 * derived from data alone: a file of the record's for that code (`definition`) in the run's
 * cwd, its agent's folder (`sandbox/runner/core/engine.ts` `agentDir`), or an ancestor under
 * `/workspace`. An env file's name is none: the scan reads any settings JSON or `.env` file a
 * CLI keeps, so its name is the VM's own text, which the app shows in the run's events.
 */
function refusable(code: RunRefusalCode, path: string, cli: CliSpec, agent: string,
                   held: (path: string) => boolean): boolean {
  const { instructions, native } = cli.definition;
  // A skill of the agent's, by its manifest: one the owner's files hold, in a folder its skill
  // union reads (`skillUnion`), so what the owner is told of it is the owner's own name.
  if (code === "skill_refused") {
    return skillOf(path, agent) !== null && held(path);
  }
  const names = code === "instructions_shadowed" ? instructions.shadowed_by
    : code === "engine_settings_refused" ? native.refuses
    : code === "instructions_too_large" ? [instructions.file] : [];
  return definitionDirs(WORKSPACE, `${AGENTS_DIR}/${agent}`)
    .some((dir) => names.some((name) => path === `${dir}/${name}`));
}

/** The skill a `SKILL.md` path names, in a folder `agent`'s skill union reads; else null. */
function skillOf(path: string, agent: string): string | null {
  for (const source of [`${AGENTS_DIR}/${agent}/.agents/skills`, `${WORKSPACE}/.agents/skills`,
                        `${WORKSPACE}/skills`]) {
    const name = path.startsWith(`${source}/`) && path.endsWith("/SKILL.md")
      ? path.slice(source.length + 1, -"/SKILL.md".length) : null;
    if (name !== null && name !== "" && !name.includes("/") && !name.startsWith(".")) {
      return name;
    }
  }
  return null;
}

/**
 * A runner's refusal of a run before its CLI started (`ta.refused`: a file its engine would
 * read beside its agent's definition or in place of its `AGENTS.md`, instructions past what
 * the engine reads, an env file setting what the run never takes) as the run's error: its
 * code, one of the runner's (`RUN_REFUSALS`), and the files it names that it could name
 * (`refusable`, derived from data alone), each once, in order, never its other text (round
 * 8, R8-1): the VM is untrusted. Null for any other event, or one not of that shape. The app
 * says each in words (`doors/app/view.js`).
 */
function refusedOf(event: unknown, cli: CliSpec, agent: string,
                   held: (path: string) => boolean):
    { readonly code: RunRefusalCode; readonly error: string; readonly skill: string | null }
      | null {
  if (typeof event !== "object" || event === null
      || (event as Record<string, unknown>)["type"] !== "ta.refused") {
    return null;
  }
  const { code, path, paths } = event as { code?: unknown; path?: unknown; paths?: unknown };
  const known = RUN_REFUSALS.find((each) => each === code);
  if (known === undefined) {
    return null;
  }
  const named = [...new Set([path, ...(Array.isArray(paths) ? paths : [])]
    .filter((each): each is string => typeof each === "string"
                                      && refusable(known, each, cli, agent, held)))]
    .sort();
  return { code: known, error: cut(named.length === 0 ? known
    : `${known}: ${named.map((each) => `"${each}"`).join(", ")}`, ERROR_BYTES).text,
           skill: known === "skill_refused" && named.length > 0
             ? skillOf(named[0]!, agent) : null };
}

/**
 * How far ahead of the object's clock a sync's start may be, once it is on the object's clock
 * (`syncStart`). A start past it is no clock's, so it changes nothing: one report could
 * otherwise set its place's mark past every later one (`syncReported`). On the object's clock,
 * a start is behind it by the sync's own time and its post's, so one lease's TTL, the time
 * the platform already lets a sandbox go unheard (`LEASE_TTL_S`), is a sanity bound only.
 */
const SYNC_AHEAD_MS = LEASE_TTL_S * 1000;

/**
 * The longest a reset its vendor stated holds a run a person waits on (`#atLimit`'s attended
 * run) off a source at its limit, from the refusal: the longest window a vendor states for a
 * plan's limit, a week (Claude's weekly limits "reset every seven days"; Codex's five-hour
 * window, and "weekly limits may also apply"; read 2026-12-13, `limits-audit.md`). The reset
 * is the untrusted VM's report (`run-events.ts` `resetAt`, any `Date`), so one past this is
 * tried again, as a limit with no reset stated is.
 */
export const VENDOR_WINDOW_S = 7 * 86_400;

/**
 * A sync's start (`at`, on its sender's clock) on the object's clock: shifted by how far the
 * sender's clock at its post (`sent`, the post's `sent_at`) is from the object's (`now`, in
 * seconds), so a place's clock, a sandbox's host's or the owner's own computer's, however far
 * off, orders its reports on one clock. A post without its sender's clock (a runner or a
 * device from before `sent_at`) is judged on its sender's clock, as it was. Null where the
 * shifted start is no time at all (before the epoch), which changes nothing.
 */
function syncStart(at: number, sent: number | null, now: number): number | null {
  const start = sent === null ? at : at + Math.round(now * 1000) - sent;
  return start >= 0 ? start : null;
}

/**
 * A sync-out's report, a sandbox's or a device's, of its files or folders whose names are not
 * UTF-8, which never sync (`ta.sync_unnamed`, zero included): how many, and when the sync
 * started on its place's clock (null from a runner that does not say, which never reports
 * none), each a whole number; null for any other event, or a count of no such shape. The VM is
 * untrusted (round 8, R8-1), so only whether the count is none or some reaches the owner's
 * notice: the count and the paths are the VM's, and the run's events, which the app shows,
 * keep them.
 */

function unnamedReport(event: unknown): { count: number; at: number | null } | null {
  if (typeof event !== "object" || event === null) {
    return null;
  }
  const { type, count, synced_at: at } = event as Record<string, unknown>;
  const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  return type === "ta.sync_unnamed" && whole(count)
    ? { count, at: whole(at) ? at : null } : null;
}

/**
 * The owner's notice of a place whose files or folders have names that are not UTF-8: a state
 * of the place's workspace, which every agent's run there syncs. A sandbox's subject is the
 * authority's (`Your sandbox:`, `<client>'s sandbox:`), its files in it; a device's is its
 * notices' own (`Your computer <key id> (<name>):`), its files in its TinyAssets folder.
 */
function unnamedNotice(subject: string, folder: string): string {
  return `${subject} files or folders ${folder} have names that are not UTF-8, which do not ` +
    "sync to your files. The runs that find them name them in their events; rename them to " +
    "sync them.";
}

/** `text` cut to at most `bytes` UTF-8 bytes on a character boundary, and whether it was. */
export function cut(text: string, bytes: number): { text: string; cut: boolean } {
  const encoded = new TextEncoder().encode(text);
  if (encoded.byteLength <= bytes) {
    return { text, cut: false };
  }
  let end = bytes;
  while (end > 0 && (encoded[end]! & 0xc0) === 0x80) {
    end--;  // never inside a character
  }
  return { text: new TextDecoder().decode(encoded.subarray(0, end)), cut: true };
}

/**
 * A run the sandbox meter counts: one in a sandbox, or one that never ran. A device's ran in
 * no sandbox, so no span of the owner's sandbox is its time.
 */
const SANDBOXED = "(place IS NULL OR place = 'sandbox')";

/** The runs' side of the sandbox meter (`sandbox-time.ts`), over the object's storage. */
export function runMeter(sql: OwnerStorage["sql"]): RunMeter {
  return {
    unmetered: () => sql.exec("SELECT 1 FROM runs WHERE settled_at IS NOT NULL AND " +
                                `sandbox_ms IS NULL AND ${SANDBOXED} LIMIT 1`).toArray().length > 0,
    settledBy: (readAt) => sql.exec<{ id: string; client: string | null;
                                      started_at: number | null; settled_at: number }>(
      "SELECT id, client, started_at, settled_at FROM runs WHERE settled_at IS NOT NULL " +
        `AND sandbox_ms IS NULL AND ${SANDBOXED} AND settled_at * 1000 <= ?`, readAt).toArray()
      .map((run) => ({ id: run.id, authority: authorityOf(run.client === null ? null
                                                            : { client: run.client }),
                       started_at: run.started_at, settled_at: run.settled_at })),
    metered: (id, ms) => {
      sql.exec("UPDATE runs SET sandbox_ms = ? WHERE id = ? AND sandbox_ms IS NULL", ms, id);
    },
    oldestUnmetered: () => sql.exec<{ at: number | null }>(
      "SELECT MIN(started_at) AS at FROM runs WHERE sandbox_ms IS NULL AND " +
        `started_at IS NOT NULL AND ${SANDBOXED}`).one().at,
  };
}

/**
 * In a unit: every run held for a place (`held` `place`) looked at again at the lane's next
 * pass. The schema rings them itself on a write of one row that can change where a run may go
 * (migration 40's triggers: the policy, a sign-in, the control record); the rest rings here:
 * an agent's `agent.json` (`placeRung`), the object's start (`objectStarted`), whose code (a
 * record's verdicts, the platform's orders) may be a new deploy's, and every change to a
 * connection (`Connections` `#changed`), whose models read keeps a row for each model.
 */
export function placeHeldRung(sql: OwnerStorage["sql"]): void {
  sql.exec("UPDATE runs SET held = NULL WHERE held = 'place'");
}

/** The owner's notice of a sign-in let go as the object started (`objectStarted`). */
export const SIGNIN_UNCHECKED = "signin_unchecked";

/**
 * In the object's start's unit, whose code may be a new deploy's: every sign-in kept of an
 * engine whose record no longer signs in let go (the owner's places' and each client's
 * sandbox's), so they stay one an engine that does, the owner told once an engine of its own
 * that went (`SIGNIN_UNCHECKED`); then every run held for a place rung.
 */
export function objectStarted(sql: OwnerStorage["sql"], notices: Pick<Notices, "once">,
                              now: number): void {
  for (const table of ["engine_signins", "client_signins"]) {
    for (const { engine } of sql.exec<{ engine: string }>(
      `SELECT DISTINCT engine FROM ${table}`).toArray()) {
      if (!signsIn(servedRecord(engine))) {
        sql.exec(`DELETE FROM ${table} WHERE engine = ?`, engine);
        if (table === "engine_signins") {
          notices.once(SIGNIN_UNCHECKED, `${engine}: this version of TinyAssets no longer ` +
            "runs it on a sign-in, so its sign-in is no longer counted; check your sign-ins " +
            "under Model sources", now);
        }
      }
    }
  }
  placeHeldRung(sql);
}

/**
 * The agents' own files' reaction (`FileReaction`, the files' table): an agent's `agent.json`
 * written or gone rings every run held for a place, as what its work `needs` may have changed.
 */
export function placeRung(storage: OwnerStorage): FileReaction {
  return (path) => {
    if (agentOfFile(path) !== null) {
      placeHeldRung(storage.sql);
    }
  };
}

/** Where a run is beyond its place: its app's, and its hand-off's state (`Runs.#placed`). */
type OnApp = Pick<RunReceipt, "app" | "app_verified" | "handoff_read">;

function receipt(row: RunRow, placed: OnApp):
    Omit<RunReceipt, "limit"> {
  return {
    run_id: row.id, conversation_id: row.conversation, agent: row.agent,
    engine: row.source ?? AUTO,
    credential: row.credential, place: row.place, ...placed, model: row.model,
    state: row.state,
    initiator: row.initiator, code: row.code, result: row.result,
    result_cut: row.result_cut === 1, error: row.error,
    exit_code: row.exit_code, requests: row.requests, tokens: row.tokens, cost: row.cost,
    created_at: row.created_at, started_at: row.started_at, settled_at: row.settled_at,
    mail: row.mail, sandbox_s: row.sandbox_ms === null ? null : row.sandbox_ms / 1000,
  };
}

function grantOf(row: GrantRow): RunGrant {
  return {
    run: row.run, agent: row.agent, conversation: row.conversation, lease_id: row.lease_id,
    epoch: row.epoch,
    stamp: row.stamp === null ? null : JSON.parse(row.stamp) as Stamped,
    origin: row.origin === null ? null : JSON.parse(row.origin) as RunGrant["origin"],
    scopes: JSON.parse(row.scopes) as RunCapability[], connection: row.connection,
    connectors: JSON.parse(row.connectors) as string[],
  };
}

function scheduleOf(row: ScheduleRow): RunSchedule {
  return { schedule_id: row.id, agent: row.agent, trigger: row.trigger, cron: row.cron,
           next_at: row.next_at, last_run: row.last_run, last_error: row.last_error,
           due_s: row.due_s };
}

/**
 * The agents of `storage`'s runs under the lease taken at `epoch`, at most `most`, by name: a
 * read, which names a sync's writer to the owner (`files.ts` `syncIgnoreReaction`).
 */
export function agentsAt(storage: OwnerStorage, epoch: number, most: number): string[] {
  return storage.sql.exec<{ agent: string }>(
    "SELECT DISTINCT agent FROM runs WHERE epoch = ? ORDER BY agent LIMIT ?", epoch, most)
    .toArray().map((row) => row.agent);
}

export class Runs {
  readonly #storage: OwnerStorage;
  readonly #host: RunHost;
  // A start and its reply live in this instance. A ring between them is already
  // the run's permission to retry. Commit that fact with its input, before eviction.
  #ring = Symbol();

  get sandboxRing(): symbol {
    return this.#ring;
  }

  constructor(storage: OwnerStorage, host: RunHost) {
    this.#storage = storage;
    this.#host = host;
  }

  /**
   * Whether a run of `authority` has a sandbox now (ADR-040 decision 6): its authority's live
   * one to join, which counts nothing new, or room for one more of the owner's tier's
   * simultaneous sandboxes (`tiers`, the numbers as kept; none kept, and no room). Every live
   * lease is a sandbox in use, a sign-in's among them.
   */
  #sandboxFor(authority: string, tiers: Tiers | null, now: number): boolean {
    return this.#host.lease(now, authority) !== null
      || (tiers !== null && this.#host.leases(now).length < tiers[this.#host.tier()].sandboxes);
  }

  /**
   * The sources `agent`'s runs under `client`'s authority met their vendor's limit on (ADR-034
   * decision 7): each engine, credential and place a run's engine reported the limit on, with
   * no run of theirs served there since, while the reset its vendor stated is ahead: the
   * limits that stand (`vendor_limits`), one a key, each kept when its run reported it
   * (`#limited`) and ended by `#end` alone, so no prune of runs ends one.
   * With no reset
   * stated, only for an unattended run (a schedule's, a run's own launch, an inbound event's,
   * mail the owner did not post): an attended one, a run a person waits on (the app's,
   * `converse`'s, a `run_start` made outside a run, a mail the owner posted), is the try that
   * tells whether the limit is cleared (`vendor-limit-stop.md` decision 4), and its success
   * ends it. A stated reset holds an attended run at most `VENDOR_WINDOW_S` past the latest
   * refusal:
   * the reset is the untrusted VM's report, so one past the longest window a vendor states is
   * no hold of theirs but a try again.
   *
   * Only a limit that holds its source (`limitHolds`, of its row's record of whose it was,
   * `kind`): a key's only where its refused model calls named one of the key's own, not an
   * upstream provider's and not none. A settled run keeps
   * no connection (its grant goes), so a key is told apart by its engine and place. Each with
   * the latest reset its vendor stated, or null. A read.
   */
  #atLimit(agent: string, client: string | null, unattended: boolean, now: number):
      readonly Limit[] {
    return this.#sql.exec<Limit>(
      "SELECT source, credential, place, reset, kind FROM vendor_limits WHERE agent = ? AND " +
        "client = ? AND (reset > ? OR (reset IS NULL AND ? = 1)) AND (? = 1 OR at > ?)",
      agent, client ?? "", now, unattended ? 1 : 0, unattended ? 1 : 0, now - VENDOR_WINDOW_S)
      .toArray().filter((row) => limitHolds(row.credential, row.kind));
  }

  /**
   * In a unit: what `run`'s settle ends of the vendors' limits (`vendor_limits`, `#end`): every
   * limit whose stated reset has passed, and, where its vendor served it, its key's (its agent,
   * authority, source, credential and place), with or without a reset, its subject's notice let
   * go where no other place's limit holds it (`#letGo`). A refused run's limit was kept when its
   * engine reported it (`#limited`), so its end, refused, cancelled, lost or revoked, changes
   * none. A run never placed has no key.
   */
  #standing(run: Pick<RunRow, "agent" | "client" | "source" | "credential" | "place">,
            state: RunState, now: number): void {
    this.resetsPassed(now);
    if (run.source === null || run.credential === null || run.place === null
        || state !== "succeeded") {
      return;
    }
    this.#end(now, "agent = ? AND client = ? AND source = ? AND credential = ? AND place = ?",
              run.agent, run.client ?? "", run.source, run.credential, run.place);
    this.#letGo(run, now, null);
  }

  /**
   * In a unit: every vendor's limit whose stated reset has passed ended (`#end`), at each
   * settle (`#standing`) and each pass of the runs lane, which wakes at the earliest such reset
   * while a run waits held for a place (`next`): so a schedule's waiting run held to the reset
   * (`#vendorHeld`) is rung then, with no other write.
   */
  resetsPassed(now: number): void {
    this.#end(now, "reset <= ?", now);
  }

  /**
   * In a unit: `run`'s limit kept at its key, merged with the one standing there (its reset
   * ahead or none; one whose reset passed is none, and a refusal replaces it): whose limit,
   * by `whoseLimit`, and its latest reset (`latest`), the refusal's time the latest where it
   * is one (`refused`), else as it was. Only a refusal writes a key none stands at, and past
   * `VENDOR_LIMITS_KEPT` the oldest refusal's goes with its notice (`#end`) and the owner is
   * told: a later refused call's settle (`vendorRefused`) changes a limit that stands and never
   * starts one, so a limit a served run ended stays ended. The limit standing there now, or
   * null, none (or a run never placed, which has no key).
   */
  #keep(run: Pick<RunRow, "agent" | "client" | "source" | "credential" | "place"
                           | "vendor_reset" | "vendor_limit">,
        now: number, refused: boolean): Standing | null {
    if (run.source === null || run.credential === null || run.place === null) {
      return null;
    }
    // The limit standing at the key: its reset ahead or none (one whose reset passed is none).
    const kept = this.#sql.exec<Standing>(
      "SELECT kind, reset, at FROM vendor_limits WHERE agent = ? AND client = ? AND source = ? " +
        "AND credential = ? AND place = ? AND (reset IS NULL OR reset > ?)", run.agent,
      run.client ?? "", run.source, run.credential, run.place, now).toArray()[0];
    if (kept === undefined && !refused) {
      return null;
    }
    if (kept === undefined && this.#sql.exec<{ n: number }>(
      "SELECT COUNT(*) AS n FROM vendor_limits").one().n >= VENDOR_LIMITS_KEPT) {
      this.#end(now, "(agent, client, source, credential, place) = (SELECT agent, client, " +
                  "source, credential, place FROM vendor_limits ORDER BY at, agent LIMIT 1)");
      this.#host.noticeOnce(VENDOR_LIMITS_FULL, `More than ${VENDOR_LIMITS_KEPT} of your ` +
                              "agents' sources are at their vendor's limit at once, the most " +
                              "kept: the oldest refusal's was let go, so a run may go to its " +
                              "source and be refused there again, which keeps it again.");
    }
    const row = standing(kept, run, refused ? now : null);
    // An upsert, never a replace: the table is exported, and a replace's delete is no
    // delete its capture trigger sees (`guards/migrations.test.ts`).
    this.#sql.exec("INSERT INTO vendor_limits (agent, client, source, credential, place, kind, " +
                     "reset, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (agent, client, " +
                     "source, credential, place) DO UPDATE SET kind = excluded.kind, reset = " +
                     "excluded.reset, at = excluded.at", run.agent, run.client ?? "", run.source,
                   run.credential, run.place, row.kind, row.reset, row.at ?? now);
    return row;
  }

  /**
   * In a unit: the one way a vendor's limit ends (`vendor_limits`): the rows `where` names
   * gone, and each subject that lost one told again from the rows that remain (`#letGo`), its
   * holding notice kept, with its latest reset, while another place's limit holds it, else let
   * go. So no notice says a fire is held once its row is gone, however the row went
   * (`guards/vendor-notices.test.ts`). And every run held for a place rung (`placeHeldRung`):
   * a source a gone row held a schedule's waiting run off may take it now (`#vendorHeld`).
   */
  #end(now: number, where: string, ...args: SqlStorageValue[]): void {
    const gone = this.#sql.exec<{ agent: string; client: string; source: string;
                                  credential: CredentialKind }>(
      `DELETE FROM vendor_limits WHERE ${where} RETURNING agent, client, source, credential`,
      ...args).toArray();
    if (gone.length > 0) {
      placeHeldRung(this.#sql);
    }
    const told = new Set<string>();
    for (const one of gone) {
      const key = JSON.stringify([one.agent, one.client, one.source, one.credential]);
      if (!told.has(key)) {
        told.add(key);
        this.#letGo({ ...one, client: one.client === "" ? null : one.client }, now, null);
      }
    }
  }



  /** How many runs are live at `place` (a device's away ones among them). A read. */
  #at(place: string): number {
    return this.#sql.exec<{ n: number }>(
      `SELECT COUNT(*) AS n FROM runs WHERE place = ? AND ${liveState()}`, place).one().n;
  }

  /**
   * Whether `engine`'s vendor sign-in is switched on by the control record the object keeps
   * (`switchedOn`, none with no record kept): a run never uses a switched-off source's vendor
   * login.
   */
  #signinOn(engine: string): boolean {
    return switchedOn(this.#storage)?.has(engine) === true;
  }

  get #sql(): OwnerStorage["sql"] {
    return this.#storage.sql;
  }

  #run(runId: string): RunRow | undefined {
    return this.#sql.exec<RunRow>("SELECT * FROM runs WHERE id = ?", runId).toArray()[0];
  }

  /** How many runs are live now. A read. */
  live(): number {
    return this.#sql.exec<{ n: number }>(
      `SELECT COUNT(*) AS n FROM runs WHERE ${liveState()}`).one().n;
  }

  // -- ADMISSION ---------------------------------------------------------------------

  /**
   * In a unit: the run admitted, written, its lease opened or joined and its grant minted;
   * or, for a conversation whose run is live (or that has runs waiting already), written
   * `waiting` with its input, to start in order as the one before it settles. `turn` names a
   * waiting run the lane, or the owner's move, starts now: it is admitted whole again, with the
   * owner's move, if any; refused `conflict` if another took it meanwhile.
   */
  admit(ask: Ask, now: number, prepare: (chosen: Chosen) => RunConfig,
        turn: Turn | null = null): Admitted | Retried {
    const waiting = turn?.run ?? null;
    const unadmitted = this.#host.unadmitted();
    if (unadmitted !== null) {
      throw unadmitted;
    }
    if (!ask.file.enabled) {
      throw new Refusal("agent_disabled", AGENT_DISABLED);
    }
    const held = this.#held(ask);
    const prior = waiting === null ? undefined : this.#run(waiting);
    if (waiting !== null && prior?.state !== "waiting") {
      throw new Refusal("conflict", "conflict: this waiting run was taken meanwhile");
    }
    if (waiting === null && ask.request !== null) {
      const same = this.#sql.exec<RunRow>("SELECT * FROM runs WHERE request = ?", ask.request)
        .toArray()[0];
      if (same !== undefined) {
        if (same.client !== (ask.origin?.client ?? null) || same.agent !== ask.agent) {
          throw new Refusal("conflict", "conflict: this request id named another run");
        }
        return { existing: true, run: same.id, conversation: same.conversation };
      }
    }
    // A run whose runner was lost (its lease gone) holds no slot: it is settled `unknown`
    // first, so the tier counts only the runs that still run.
    this.lost(now);
    const conversation = ask.conversation === null ? null : this.#conversation(ask, waiting);
    if (conversation?.busy === true) {
      if (waiting !== null) {
        throw new Refusal("conversation_busy",
                          CONVERSATION_BUSY);  // not its turn yet: it keeps waiting
      }
      return this.#wait(ask, conversation.id, now, null);
    }
    const authority = authorityOf(ask.origin);
    // A schedule's waiting run is decided at its turn by its fire's rule (`#vendorHeld`), but
    // it is written already: held, it waits for a place, rung by what could place it, by its
    // limit's end and at the reset (`#end`, `next`). It repeats where its cron's row stands and
    // names it; a run whose schedule no longer repeats (a one-off's row gone with its fire, a
    // cron cancelled) is decided as a one-off. The owner's move places it once.
    const scheduled = waiting !== null && turn!.moved === null && ask.initiator === "schedule";
    const cron = !scheduled ? undefined : this.#sql.exec<{ id: string }>(
      "SELECT id FROM run_schedules WHERE last_run = ? AND trigger = 'cron'", waiting)
      .toArray()[0];
    const chosen = scheduled
      && this.#vendorHeld(ask, now, cron?.id ?? null, cron !== undefined) !== null
      ? { code: PLACE_WAITING } as const : this.choose(ask, now, turn?.moved ?? null);
    if ("code" in chosen) {
      // Never refused for want of a place: the run waits, in its conversation (made now for a
      // new one, on the engine its agent names until a run is placed), held for room or for
      // what could place it to change (`heldFor`); a waiting run's turn holds it again.
      if (waiting !== null) {
        this.#sql.exec("UPDATE runs SET held = ?, code = ? WHERE id = ?", heldFor(chosen.code),
                       chosen.code, waiting);
        return { existing: true, run: waiting, conversation: conversation!.id };
      }
      return this.#wait(ask, conversation?.id ?? this.#newConversation(ask, ask.file.engine, now),
                        now, chosen.code);
    }
    // A queued joiner can keep a cold lease alive after its opener found no room.
    // A retry cannot configure that lease. Wait for proof of a running sandbox
    // (nextWaiting), or lease deletion (runs_rung_by_lease_gone), before another try.
    if (prior?.code === SANDBOX_WAITING && chosen.place === "sandbox") {
      const current = this.#host.lease(now, authority);
      if (current !== null && !this.#sql.exec(
        "SELECT 1 FROM runs WHERE lease_id = ? AND state = 'running' LIMIT 1",
        current.lease_id).toArray().length) {
        this.#sql.exec("UPDATE runs SET held = 'room' WHERE id = ?", prior.id);
        return { existing: true, run: prior.id, conversation: prior.conversation };
      }
    }
    if (chosen.credential === "api_key") {
      this.#limits(chosen.source!, now);
    }
    const runId = waiting ?? id("run_");
    const secret = randomHex(32);
    // A vendor's own agent runs no environment of ours: the run's input is handed to it as its
    // agent's mail (ADR-040 decision 3), kept beside the run until it settles, so it can be
    // offered on (`offerOn`). Else the run's environment. Either before anything else is
    // written: a run its record refuses, or whose hand-off the ledger refuses, writes nothing.
    const main = mainOf(chosen.place);
    const kept = ask.mail === null ? ask.prompt : "";
    if (main !== null && !this.queueRoom(utf8Bytes(kept))) {
      throw new Refusal("run_inputs_full", QUEUE_FULL);
    }
    const handed = main === null ? null
      : this.#host.handOff(runId, ask.agent, main, handOffBody(runId, ask.prompt), now);
    const config = main !== null ? null
      : prepare({ run: runId, engine: chosen.engine, credential: chosen.credential,
                  connection: chosen.connection, model: chosen.model, secret });
    // Written from here: nothing above refused. A device's run's lease is its own (its row's
    // id and epoch, renewed by its heartbeat), as a vendor's own agent's is (it has none); a
    // sandbox's run joins its authority's.
    const own = ownLease(chosen.place);
    const live = own ? null : this.#host.lease(now, authority);
    const opened = own || live !== null ? null : this.#host.openLease(now, authority);
    const lease = own ? { lease_id: randomHex(16), epoch: this.#host.nextEpoch() }
      : opened?.lease ?? live!;
    let conversationId: string;
    let session: string | null = null;
    let moved = false;
    if (conversation === null) {
      conversationId = this.#newConversation(ask, chosen.engine, now);
    } else {
      conversationId = conversation.id;
      // Another engine cannot resume this one's session: it starts a new one. So does an id
      // outside the shape, kept before it narrowed or brought back by a restore (the
      // table's CHECK is wider); the update below clears it, and where it was written.
      const kept = conversation.session_id;
      session = conversation.source === chosen.engine && kept !== null && SESSION_ID.test(kept)
        ? kept : null;
      // Moved where the run's events named it at another place: a run that ended before its
      // engine named one (refused before its CLI started) leaves it where it was.
      moved = session !== null && conversation.session_place !== chosen.place;
      this.#sql.exec("UPDATE conversations SET source = ?, session_id = ?, session_place = ?, " +
                       "last_at = ? WHERE id = ?", chosen.engine, session,
                     session === null ? null : conversation.session_place, now, conversationId);
    }
    this.#sql.exec("UPDATE conversations SET last_run = ? WHERE id = ?", runId, conversationId);
    let prompt = ask.prompt;
    if (waiting !== null) {
      // Its turn: its source as chosen now, and whether the owner's move placed it, its kept
      // input taken.
      this.#sql.exec("UPDATE runs SET state = 'queued', source = ?, credential = ?, place = ?, " +
                       "model = ?, lease_id = ?, epoch = ?, beat_at = ?, held = NULL, " +
                       "code = NULL, moved = ? WHERE id = ? AND state = 'waiting'",
                     chosen.engine, chosen.credential, chosen.place, chosen.model,
                     lease.lease_id, lease.epoch, now, turn?.moved ? 1 : 0, waiting);
      const kept = this.#sql.exec<{ prompt: string }>(
        "DELETE FROM run_inputs WHERE run = ? RETURNING prompt", waiting).one().prompt;
      // A mail's run kept its mail's reference: its input is the mail as read again now.
      prompt = ask.mail === null ? kept : ask.prompt;
    } else {
      this.#sql.exec(
        "INSERT INTO runs (id, agent, conversation, source, credential, place, model, state, " +
          "initiator, client, stamp, request, unattended, mail, created_at, lease_id, epoch, " +
          "beat_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        runId, ask.agent, conversationId, chosen.engine, chosen.credential, chosen.place,
        chosen.model,
        ask.initiator, ask.origin?.client ?? null,
        ask.stamp === null ? null : JSON.stringify(ask.stamp), ask.request,
        ask.unattended ? 1 : 0, ask.mail?.message ?? null, now, lease.lease_id, lease.epoch,
        now);
    }
    const scopes = ask.file.scopes.filter((scope) => held(scope));
    this.#sql.exec(
      "INSERT INTO run_grants (run, secret, stamp, origin, scopes, connection, connectors, " +
        "created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      runId, sha256Hex(secret), ask.stamp === null ? null : JSON.stringify(ask.stamp),
      ask.origin === null ? null : JSON.stringify(ask.origin), JSON.stringify(scopes),
      chosen.connection, JSON.stringify(ask.connectors), now);
    // Every hand-off is due within `HANDOFF_S`, or sooner by its work's own due.
    this.#offer(runId, handed === null ? ask.due : Math.min(ask.due ?? Infinity, now + HANDOFF_S),
                handed);
    if (handed !== null) {
      this.#sql.exec("INSERT INTO run_inputs (run, prompt, bytes, origin) VALUES (?, ?, ?, NULL)",
                     runId, kept, utf8Bytes(kept));
      this.started(runId, now);
    }
    // Where the agent's runs of this kind go, told of the rule's placements alone: a run the
    // owner moved ("Move to…", `turn.moved`) is that run, once (ADR-040 decision 2), so it
    // tells neither notice and is no run the next one is read against.
    const as = runsOf(ask);
    // A state of the agent's runs of this kind, read at every run: told when its model,
    // source or place moves.
    if (!turn?.moved) {
      this.#host.noticeState(MODEL_CHOSEN, as, ask.file.model !== null ? null
        : `${as} its runs are given ${chosen.model} on ${
          this.#sourceLabel(chosen.engine, chosen.connection)}, in ${
          this.#placeWords(chosen.place)}, ${CHOSEN_DETAIL}`);
    }
    // The agent's runs of this kind moved off what the last run the rule placed was told on (a
    // newly connected plan takes every agent with no pin at its next input; a source at its
    // vendor's limit sends it to another plan, place or a key, `#atLimit`): an event, read
    // against the last such run of the same kind, as `#pick` decides each kind apart, by the
    // notice's own words for the place (`#placeWords`), so a spill from one of the owner's
    // computers to another is no move they are told of. A settled run keeps no connection, so
    // a move between two keys of one engine is not read as one.
    const before = turn?.moved ? undefined : this.#sql.exec<{
      source: string; credential: CredentialKind; place: string }>(
      "SELECT source, credential, place FROM runs WHERE agent = ? AND unattended = ? AND " +
        "client IS ? AND place IS NOT NULL AND moved = 0 AND id != ? ORDER BY seq DESC LIMIT 1",
      ask.agent, ask.unattended ? 1 : 0, ask.origin?.client ?? null, runId).toArray()[0];
    const where = this.#placeWords(chosen.place);
    if (before !== undefined && (before.source !== chosen.engine
        || before.credential !== chosen.credential || this.#placeWords(before.place) !== where)) {
      this.#host.noticeOnce(SOURCE_MOVED, `${as} its runs now run on your ${
        chosen.credential === "vendor_login" ? `${chosen.engine} plan`
          : `${this.#sourceLabel(chosen.engine, chosen.connection)} key`}, in ${where}.`);
    }
    this.#prune();
    if (config === null) {
      return { existing: true, run: runId, conversation: conversationId };
    }
    return { run: runId, conversation: conversationId, existing: false, engine: chosen.engine,
             credential: chosen.credential, connection: chosen.connection, model: chosen.model,
             fallbacks: chosen.fallbacks, session_id: session, session_moved: moved,
             lease: { lease_id: lease.lease_id, epoch: lease.epoch },
             authority, secret, tokens: opened?.tokens ?? null,
             network: opened?.network ?? null, scopes, config, prompt };
  }

  /**
   * In a unit: a run of `ask` written `waiting` in its conversation, behind the live run and
   * any that wait already, its input kept (`run_inputs`, refused past `QUEUE_ROWS` or
   * `QUEUE_BYTES`), not placed: its source and place are chosen when its turn comes. `code`
   * says why it waits beyond its conversation, if it does, as the owner's app shows it: held
   * for room at a place that would take it (`tier_sandboxes`, `device_busy`), or until what
   * could place it changes (`place_waiting`).
   */
  #wait(ask: Ask, conversation: string, now: number, code: Unplaced["code"] | null): Retried {
    // A mail's run keeps only its mail's reference (its `mail`): its input is read again
    // from the mail, held until the run settles, as it starts (ADR-035).
    const runId = this.#waiting({
      agent: ask.agent, conversation, initiator: ask.initiator,
      client: ask.origin?.client ?? null,
      stamp: ask.stamp === null ? null : JSON.stringify(ask.stamp), request: ask.request,
      unattended: ask.unattended ? 1 : 0, mail: ask.mail?.message ?? null, code,
      held: code === null ? null : heldFor(code),
    }, ask.mail === null ? ask.prompt : "",
                                ask.origin === null ? null : JSON.stringify(ask.origin), now);
    this.#offer(runId, ask.due, null);
    return { existing: true, run: runId, conversation };
  }

  /**
   * In a unit: `run` written `waiting` in its conversation, behind any live or waiting one,
   * its `input` and `origin` kept beside it (`run_inputs`, refused past `QUEUE_ROWS` or
   * `QUEUE_BYTES`); the conversation touched, and the receipts pruned. Its id.
   */
  #waiting(run: Pick<RunRow, "agent" | "conversation" | "initiator" | "client" | "stamp"
    | "request" | "unattended" | "mail" | "code" | "held">,
           input: string, origin: string | null, now: number): string {
    if (!this.queueRoom(utf8Bytes(input))) {
      throw new Refusal("run_inputs_full", QUEUE_FULL);
    }
    const runId = id("run_");
    this.#sql.exec(
      "INSERT INTO runs (id, agent, conversation, state, initiator, client, stamp, request, " +
        "unattended, mail, code, held, created_at) " +
        "VALUES (?, ?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      runId, run.agent, run.conversation, run.initiator, run.client, run.stamp, run.request,
      run.unattended, run.mail, run.code, run.held, now);
    this.#sql.exec("INSERT INTO run_inputs (run, prompt, bytes, origin) VALUES (?, ?, ?, ?)",
                   runId, input, utf8Bytes(input), origin);
    this.#sql.exec("UPDATE conversations SET last_at = ? WHERE id = ?", now, run.conversation);
    this.#prune();
    return runId;
  }

  /**
   * In a unit: the conversation of `heldRun`, a run whose held call the owner said yes to
   * (`actions.ts`), resumed: a run written `waiting` there, behind any live or waiting one, on
   * the input the yes names, under the held run's authority as its receipt keeps it (its
   * agent, initiator, client, stamp and unattended, and its origin's `family`, which the held
   * call kept), placed again when its turn comes. It answers no mail: a
   * mail's held run answered its own. Null when the held run's receipt or its conversation
   * is gone (past `RUNS_KEPT`, `CONVERSATIONS_KEPT`): the yes still admits the call once,
   * made again. Refused past the inputs' queue, so the yes is not written either.
   */
  resume(heldRun: string, family: string | null, prompt: string, now: number): string | null {
    const held = this.#run(heldRun);
    if (held === undefined || this.#sql.exec("SELECT 1 FROM conversations WHERE id = ?",
                                             held.conversation).toArray().length === 0) {
      return null;
    }
    const origin = held.client === null || family === null ? null
      : JSON.stringify({ client: held.client, family });
    return this.#waiting({ ...held, request: null, mail: null, code: null, held: null }, prompt,
                         origin, now);
  }

  /** The engine `runId` runs on (its source), or null for a run this object has no row of. */
  engineOf(runId: string): string | null {
    return this.#run(runId)?.source ?? null;
  }

  /**
   * The waiting run whose turn it is, oldest first: the first waiting in a conversation with
   * no live run, and not one held until a ring (`held`: the platform's line's, room at a place
   * that would take it, or a change of what could place it); none while no tier numbers are
   * kept, which a sandbox's room is counted against. A turn that still finds no room holds the
   * run again (`admit`). A cold lease becomes joinable when the start reply or the runner's
   * first report proves it running. A read; null for none.
   */
  nextWaiting(_now: number): RunRow | null {
    if (this.#host.tiers() === null) {
      return null;
    }
    return this.#sql.exec<RunRow>(
      "SELECT w.* FROM runs w WHERE w.state = 'waiting' AND NOT EXISTS (SELECT 1 FROM runs r " +
        `WHERE r.conversation = w.conversation AND r.${liveState()}) AND NOT EXISTS ` +
        "(SELECT 1 FROM runs e WHERE e.conversation = w.conversation AND e.state = 'waiting' " +
        "AND e.seq < w.seq) AND (w.held IS NULL OR (w.held = 'room' AND w.code = ? AND " +
        "EXISTS (SELECT 1 FROM runs p WHERE p.client IS w.client AND p.place = 'sandbox' " +
        "AND p.state = 'running'))) ORDER BY w.seq LIMIT 1", SANDBOX_WAITING).toArray()[0] ?? null;
  }

  /**
   * In a unit: a run the sandbox had no room to start (`SANDBOX_WAITING`: E2B runs as many
   * sandboxes as its plan allows) put back to `waiting`, never refused, and unplaced: its
   * input kept again, its grant revoked and its lease given back as a settle would (it never
   * ran), and its start tried again once the platform's line rings the owner (`sandboxRung`),
   * admitted whole and placed again. The app reads it as
   * waiting to start (`code` `sandbox_waiting`). False when it was no longer queued.
   */
  waitForSandbox(runId: string, prompt: string, sent: symbol): boolean {
    return this.#unplace(runId, prompt, sent === this.#ring ? "line" : null, SANDBOX_WAITING);
  }

  /**
   * In a unit: a device's run whose launch could not go down its link (its socket gone since
   * the rule placed it) put back to `waiting`, unplaced, as `waitForSandbox` puts one back, and
   * placed again at the lane's next pass: it never started, so it is not away. False when it
   * was no longer queued.
   */
  launchUnsent(runId: string, prompt: string): boolean {
    return this.#unplace(runId, prompt, null, null);
  }

  /**
   * In a unit: a queued run that never started, or one handed to a vendor's own agent that
   * never read it, made `waiting` again, unplaced, held by `held` with `code`: its input kept
   * again (`prompt`; null when a handed run's is kept already), its grant revoked and a
   * sandbox's lease given back as a settle would. False when it was no longer either.
   */
  #unplace(runId: string, prompt: string | null, held: "line" | null, code: string | null):
      boolean {
    const row = this.#sql.exec<{ conversation: string; lease_id: string | null;
                                 epoch: number | null; place: string | null }>(
      "SELECT conversation, lease_id, epoch, place FROM runs WHERE id = ? AND (state = 'queued' " +
        "OR (state = 'running' AND place GLOB 'main:?*'))", runId).toArray()[0];
    if (row === undefined) {
      return false;
    }
    const origin = this.#sql.exec<{ origin: string | null }>(
      "SELECT origin FROM run_grants WHERE run = ?", runId).toArray()[0]?.origin ?? null;
    this.#sql.exec("UPDATE runs SET state = 'waiting', lease_id = NULL, epoch = NULL, " +
                     "beat_at = NULL, started_at = NULL, held = ?, code = ? WHERE id = ?", held,
                   code, runId);
    // Waiting, it is not placed (a run's place changes only while it waits).
    this.#sql.exec("UPDATE runs SET source = NULL, credential = NULL, place = NULL, " +
                     "model = NULL WHERE id = ?", runId);
    if (prompt !== null) {
      this.#sql.exec("INSERT INTO run_inputs (run, prompt, bytes, origin) VALUES (?, ?, ?, ?)",
                     runId, prompt, utf8Bytes(prompt), origin);
    }
    this.#sql.exec("DELETE FROM run_grants WHERE run = ?", runId);
    if (row.lease_id !== null && !ownLease(row.place) && !this.holds(row.lease_id)) {
      this.#host.releaseLease(row.lease_id, row.epoch!);
    }
    return true;
  }

  /**
   * In a unit: `run`'s offer (ADR-040 decision 3): when its work is due, and the mail its input
   * was handed to a vendor's own agent in; none when it has neither.
   */
  #offer(run: string, due: number | null, handed: string | null): void {
    if (due === null && handed === null) {
      this.#sql.exec("DELETE FROM run_offers WHERE run = ?", run);
      return;
    }
    this.#sql.exec("INSERT INTO run_offers (run, due, handed) VALUES (?, ?, ?) ON CONFLICT " +
                     "(run) DO UPDATE SET due = excluded.due, handed = excluded.handed", run, due,
                   handed);
  }

  /**
   * The run not settled whose input was handed in the mail `mail` (its offer's), or null. A
   * read: a hand-off acked and archived before its reply is no longer read hot.
   */
  handedIn(mail: string): string | null {
    return this.#sql.exec<{ run: string }>("SELECT run FROM run_offers WHERE handed = ?", mail)
      .toArray()[0]?.run ?? null;
  }

  /**
   * `runId` while it is live and its input handed in the mail `parent` to the vendor's own
   * agent `sender`: the run that agent's reply to that mail answers. A read.
   */
  #handedTo(runId: string, parent: string, sender: string): RunRow | undefined {
    return this.#sql.exec<RunRow>(
      "SELECT r.* FROM runs r JOIN run_offers o ON o.run = r.id WHERE r.id = ? AND " +
        `o.handed = ? AND r.place = ? AND r.${liveState()}`, runId, parent,
      `${MAIN_PLACE}${sender}`)
      .toArray()[0];
  }

  /**
   * The answer a reply `result` to `runId`'s hand-off `parent` from `sender` would post
   * (`#answerOf`), or null: none while the run is not live and handed to that sender. A read,
   * so a long one is placed in R2 first (ADR-035), as a runner's end is.
   */
  replyAnswer(runId: string, parent: string, sender: string, result: string):
      MailAnswer | null {
    const row = this.#handedTo(runId, parent, sender);
    return row === undefined ? null : this.#answerOf(row, false, cut(result, RESULT_BYTES).text);
  }

  /**
   * In a unit: a reply `result` from the vendor's own agent `sender` to `runId`'s hand-off
   * `parent` (ADR-040 decision 3): while the run is live and handed to that agent, its result,
   * posted as any run's answer is, and the run settled `succeeded`, or `failed` (`no_answer`)
   * for a blank reply. False otherwise: a reply to a hand-off after its run settled, was
   * offered on or was stopped settles nothing.
   */
  replied(runId: string, parent: string, sender: string, result: string, now: number):
      boolean {
    const row = this.#handedTo(runId, parent, sender);
    if (row === undefined) {
      return false;
    }
    const kept = cut(result, RESULT_BYTES);
    this.#sql.exec("UPDATE runs SET result = ?, result_cut = ? WHERE id = ?", kept.text,
                   kept.cut ? 1 : 0, runId);
    const answer = this.#answerOf(row, false, kept.text);
    if (answer !== null) {
      this.#host.answer(answer);
    }
    return answered(kept.text) ? this.settle(runId, "succeeded", null, null, now)
      : this.settle(runId, "failed", NO_ANSWER, null, now);
  }

  /**
   * In a unit: each live run handed to a vendor's own agent whose due has come (ADR-040
   * decision 3): its hand-off withdrawn while still unread there, read from the mailbox's own
   * record, never an elapsed window, and the run put back to `waiting`, unplaced, its input
   * kept, for its turn to offer it on to its next place; one read stays with that agent, its
   * due spent. How many were offered on.
   */
  offerOn(now: number): number {
    let offered = 0;
    for (const row of this.#sql.exec<{ run: string; handed: string; place: string }>(
      "SELECT o.run, o.handed, r.place FROM run_offers o JOIN runs r ON r.id = o.run WHERE " +
        `o.handed IS NOT NULL AND o.due <= ? AND r.${liveState()} ORDER BY o.due`, now).toArray()) {
      if (this.#host.withdraw(row.handed, mainOf(row.place)!, now)) {
        this.#unplace(row.run, null, null, null);
        this.#sql.exec("UPDATE run_offers SET handed = NULL WHERE run = ?", row.run);
        offered++;
      } else {
        this.#sql.exec("UPDATE run_offers SET due = NULL WHERE run = ?", row.run);
      }
    }
    return offered;
  }

  /** A start can already be in the line before its wait reply. A run woken
   * by an earlier ring keeps its position until the lane tries it again. */
  needsSandboxTurn(): boolean {
    // A fresh hold still needs its ring. Once woken, a suspended owner retains
    // its input but cannot use the head of the line.
    const admitted = this.#host.unadmitted() === null && this.#host.tiers() !== null;
    return this.#sql.exec(
      "SELECT 1 FROM runs WHERE held = 'line' OR (state = 'queued' AND place = 'sandbox') OR " +
        "(? AND state = 'waiting' AND code = ? AND held IS NULL) LIMIT 1",
      Number(admitted), SANDBOX_WAITING).toArray().length > 0;
  }

  /**
   * In a unit: the platform's line rang the owner (a sandbox freed): every run waiting for
   * a sandbox may start again, oldest first, through its whole admission. How many there
   * were. With none, recheck before leaving the line.
   */
  sandboxRung(): number {
    this.#ring = Symbol();
    return this.#sql.exec("UPDATE runs SET held = NULL WHERE held = 'line' RETURNING id")
      .toArray().length;
  }


  /**
   * A waiting run's admission as it was asked, its input kept: the lane admits it again
   * whole (`admit` with its id) when its turn comes. Null when it no longer waits. A read.
   */
  waitingAsk(runId: string):
      Omit<Ask, "file" | "ranking" | "sources" | "tiers" | "connectors" | "hooked"> | null {
    const row = this.#sql.exec<RunRow & { prompt: string; origin: string | null;
                                          due: number | null }>(
      "SELECT r.*, i.prompt, i.origin, o.due FROM runs r JOIN run_inputs i ON i.run = r.id " +
        "LEFT JOIN run_offers o ON o.run = r.id WHERE r.id = ? AND r.state = 'waiting'",
      runId).toArray()[0];
    if (row === undefined) {
      return null;
    }
    return { initiator: row.initiator, agent: row.agent, conversation: row.conversation,
             request: row.request, unattended: row.unattended === 1, prompt: row.prompt,
             due: row.due,
             stamp: row.stamp === null ? null : JSON.parse(row.stamp) as Stamped,
             origin: row.origin === null ? null : JSON.parse(row.origin) as Ask["origin"],
             mail: row.mail === null ? null
               : { message: row.mail, conversation: row.conversation } };
  }

  /**
   * The owner's "Move to…" of a run (`runMove`), checked: one of theirs that waits for a place
   * (its code says what for), never one that runs or that waits behind its conversation's live
   * run (ADR-040 decision 1: a run is placed once, at its turn). Where it goes is its turn's
   * own rule's (`#pick` given the move): a place it cannot take there leaves it waiting. Its
   * id. A read.
   */
  movable(runId: unknown): string {
    const row = typeof runId === "string" && RUN_ID.test(runId) ? this.#run(runId) : undefined;
    if (row === undefined) {
      throw new Refusal("no_run", NO_RUN);
    }
    if (!waitsForPlace(row)) {
      throw new Refusal("run_not_movable", "only a run waiting for a place moves: a run is " +
        "placed once, so one that runs stays where it runs, and one waiting for the run before " +
        "it in its conversation starts after it");
    }
    return row.id;
  }

  /**
   * The platform's move of a canary owner's run (`probeRunMove`), checked: one `movable` that
   * waits for the key its turn offered (`KEY_OFFERED`) alone, never one waiting for room, for
   * a preference or for a plan it is pinned to (`canary-key-choice.md`). Its id. A read.
   */
  keyOffered(runId: unknown): string {
    const run = this.movable(runId);
    if (this.#run(run)!.code !== KEY_OFFERED) {
      throw new Refusal("run_not_movable", "the platform moves only a run waiting for the " +
        "key its turn offered: this one waits for something only its owner chooses");
    }
    return run;
  }

  /**
   * The owner's choices for the waiting run `turn` is the turn of (`waitingAsk`, with its
   * agent's definition and its input read as its turn reads them): each kind of place a move
   * to it alone would place it at now, with the place its turn's own rule chooses there and
   * that place's AI app (`#pick` given that move, so what its work needs, its due, its input's
   * length, the owner's settings and what is there now all count, as they would at the move),
   * and whether their key is offered for it, as its last turn found (`KEY_OFFERED`). None once
   * it no longer waits for a place. A read.
   */
  choices(run: string,
          turn: Pick<Ask, "agent" | "file" | "ranking" | "sources" | "unattended" | "origin"
                      | "conversation" | "hooked" | "due" | "prompt">,
          now: number): Choices {
    const row = this.#run(run);
    if (row === undefined || !waitsForPlace(row)) {
      return NO_CHOICES;
    }
    const tiers = this.#host.tiers();
    return {
      movable: PLACE_KINDS.flatMap((kind) => {
        const picked = this.#pick(turn, tiers, now, { place: kind, key: false });
        return "code" in picked || "refused" in picked ? []
          : [{ kind, place: picked.place, ...this.#appAt(picked.place) }];
      }),
      key_offer: row.code === KEY_OFFERED,
    };
  }

  /**
   * Whether the conversation `id` (a mail thread's, `mailConversation`) is kept already, of
   * `agent` under `client`'s authority (none: the owner's own). A read of its key.
   */
  kept(id: string, agent: string, client: string | null): boolean {
    return this.#sql.exec(
      "SELECT 1 FROM conversations WHERE id = ? AND agent = ? AND coalesce(client, '') = ?",
      id, agent, client ?? "").toArray().length === 1;
  }

  /** Whether the inputs' queue has room for one more of `bytes`. A read. */
  queueRoom(bytes: number): boolean {
    const queued = this.#sql.exec<{ n: number; bytes: number }>(
      "SELECT COUNT(*) AS n, coalesce(SUM(bytes), 0) AS bytes FROM run_inputs").one();
    return queued.n < QUEUE_ROWS && queued.bytes + bytes <= QUEUE_BYTES;
  }

  /**
   * In a unit: a waiting run its turn refused (its grant no longer stands, its agent was
   * disabled, no source serves it): settled `failed` with the refusal's code, the refusal as
   * its error. False when it no longer waits.
   */
  refuseWaiting(runId: string, refusal: Refusal, now: number): boolean {
    if (this.#sql.exec("SELECT 1 FROM runs WHERE id = ? AND state = 'waiting'", runId)
          .toArray().length === 0) {
      return false;
    }
    this.#sql.exec("UPDATE runs SET error = ? WHERE id = ?",
                   cut(refusal.message, ERROR_BYTES).text, runId);
    return this.settle(runId, "failed", refusal.code, null, now);
  }

  /** A run's requests, tokens and cost so far, as egress caps it. A read. */
  usage(runId: string): { requests: number; tokens: number; cost: number } {
    return this.#sql.exec<{ requests: number; tokens: number; cost: number }>(
      "SELECT requests, tokens, cost FROM runs WHERE id = ?", runId).toArray()[0]
      ?? { requests: 0, tokens: 0, cost: 0 };
  }

  /**
   * What the initiator holds, as a test of each capability: everything for the owner's own
   * work; for a client's, what its grant, standing at its stamp's generation, holds where
   * the run acts (a full grant every capability a run can hold).
   */
  #held(ask: Ask): (capability: RunCapability) => boolean {
    if (ask.stamp === null) {
      return () => true;
    }
    const stamp = ask.stamp;
    let grant: StandingGrant;
    try {
      grant = this.#host.standing(stamp);
    } catch (error) {
      if (error instanceof Refusal && !error.invalid) {
        throw new Refusal("authority_changed", AUTHORITY_CHANGED);
      }
      throw error;
    }
    return (capability) => may(grant, capability, stamp);
  }

  /**
   * The conversation `ask` continues: the caller's own, of this agent; busy while a run in
   * it is live, or (for a new input) while any waits, or (for a waiting run) while one older
   * than it waits.
   */
  #conversation(ask: Ask, waiting: string | null):
      { id: string; source: string; session_id: string | null; session_place: string | null;
        busy: boolean } {
    const found = typeof ask.conversation === "string" && CONVERSATION_ID.test(ask.conversation)
      ? this.#sql.exec<{ id: string; agent: string; source: string; client: string | null;
                         session_id: string | null; session_place: string | null }>(
        "SELECT id, agent, source, client, session_id, session_place FROM conversations " +
          "WHERE id = ?", ask.conversation).toArray()[0] : undefined;
    if (found === undefined || found.agent !== ask.agent
        || found.client !== (ask.origin?.client ?? null)) {
      throw new Refusal("no_conversation", NO_CONVERSATION);
    }
    const busy = this.#sql.exec(
      `SELECT 1 FROM runs WHERE conversation = ? AND (${liveState()} OR (state = 'waiting' AND ` +
        "seq < coalesce((SELECT seq FROM runs WHERE id = ?), 9223372036854775807)))",
      found.id, waiting).toArray().length > 0;
    return { ...found, busy };
  }

  /** A new conversation, the least recently run idle one forgotten first at the bound. */
  #newConversation(ask: Ask, engine: string, now: number): string {
    const count = this.#sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM conversations")
      .one().n;
    if (count >= CONVERSATIONS_KEPT) {
      this.#sql.exec("DELETE FROM conversations WHERE id IN (SELECT c.id FROM conversations c " +
                       "WHERE NOT EXISTS (SELECT 1 FROM runs r WHERE r.conversation = c.id " +
                       `AND r.${UNSETTLED}) ORDER BY c.last_at, c.id LIMIT ?)`,
                     count - CONVERSATIONS_KEPT + 1);
    }
    const conversation = ask.mail?.conversation ?? id("cv_");
    this.#sql.exec("INSERT INTO conversations (id, agent, source, client, created_at, " +
                     "last_at) VALUES (?, ?, ?, ?, ?, ?)", conversation, ask.agent, engine,
                   ask.origin?.client ?? null, now, now);
    return conversation;
  }

  /**
   * Where a run of `file` runs and on what (ADR-040 decisions 2 and 3; ADR-034 decision 4.1):
   * the first place in its order that can run an acceptable source, and the strongest
   * acceptable source there, by the one ranking (`ask.ranking`, `auto.ts`); or, when no place
   * can take it now, why it waits (`Unplaced`), never a refusal for that. Its order is the
   * owner's own for its kind of work, else the platform's (`placement.ts` `orderFor`), holding
   * only the places its name may use, whose kind can do what its work `needs`; a device and a
   * vendor's own agent take only the owner's own authority. Every subscription comes before
   * any metered source: a key is acceptable only by the owner's own policy, a pin to it
   * (`places.sources`), or a fallback (`places.metered`) when no subscription can take the run
   * at any place now. A pin to a subscription runs only it. What `agent.json` names (an engine,
   * a model) is a preference among the acceptable sources, never a pin and never a reason a
   * key is acceptable: any full-grant run can write that file. Every run is given its model,
   * never its engine's own default: the one the agent names on its own engine's plan or on a
   * key that lists it, else the plan's (`cli.login.model`) or the key's strongest that a run
   * can call turn by turn and the key can pay for (`pickable`), with the rest of that key's,
   * as fallbacks its vendor may serve a refused call on (`Source.fallbacks`). An unattended
   * run takes only a credential its record allows unattended at that place. The sign-ins read
   * are the place's own: the owner's own sandbox's (`engine_signins`), or an outside client's,
   * as its runner last reported them, kept past its lease (`clientSignins`), so a login is
   * never copied. Tells the owner, as states keyed per kind of run (told when they change,
   * let go when read gone), of a model no entry ranks, of a preference no acceptable source
   * meets, and of why a run waits. The owner's move of one run (`moved`) places it now or is
   * refused, saying why, before anything is told or written: the run waits on as it waited
   * (ADR-040 decision 2: that run, once).
   */
  choose(ask: Placing, now: number, moved: Moved | null): Source | Unplaced {
    const picked = this.#pick(ask, ask.tiers, now, moved);
    if ("refused" in picked) {
      throw picked.refused;
    }
    if ("code" in picked && moved !== null) {
      throw new Refusal("run_not_movable", picked.why);
    }
    // Each a state of the agent's runs of this kind (`runsOf`), read at every placement and
    // told when it changes (`Notices.state`): why its run waits, until one is placed; the
    // model `auto` gives it that no entry ranks, until `auto` gives it a ranked one or its
    // agent names its own; a preference no acceptable source meets, while it is unmet.
    const as = runsOf(ask);
    if ("code" in picked) {
      // A wait for room (its computer busy, the tier's sandboxes in use) has a place.
      this.#host.noticeState(PLACE_WAITING, as,
                             heldFor(picked.code) === "place" ? `${as} ${picked.why}` : null);
      return picked;
    }
    this.#host.noticeState(PLACE_WAITING, as, null);
    const { unranked, ...chosen } = picked;
    // A model the ranking does not rank is run only after every ranked one of its group.
    this.#host.noticeState(MODEL_UNRANKED, as, unranked === null ? null
      : `${as} its runs are given ${unranked.model} (${
        this.#sourceLabel(unranked.source, unranked.connection)}): ${UNRANKED_DETAIL}`);
    const { engine, model } = ask.file;
    const named = [engine === AUTO || engine === chosen.engine ? null : `engine ${engine}`,
                   model === null || model === chosen.model ? null : `model ${model}`]
      .filter((one) => one !== null);
    this.#host.noticeState(PREFERENCE_UNMET, as, named.length === 0 ? null
      : `${as} its agent.json names ${named.join(" and ")}, which no source your policy ` +
        `allows can run now, so it runs ${this.#onWhat(chosen)}`);
    return chosen;
  }

  /**
   * What the owner's own run of `file` on `prompt` would be given now (`agentModel`),
   * attended and unattended: `choose`'s pick, each its engine, model, source and place, why
   * it would wait, or the refusal its run would meet (`Misfit`), each with its code. A read:
   * it tells nothing.
   */
  preview(agent: string, file: AgentFile, ranking: Ranking, sources: Sources, hooked: boolean,
          prompt: string, now: number): { attended: ModelPreview; unattended: ModelPreview } {
    const one = (unattended: boolean): ModelPreview => {
      const picked = this.#pick({ agent, file, ranking, sources, unattended, origin: null,
                                  conversation: null, hooked, due: null, prompt },
                                this.#host.tiers(), now, null);
      return "refused" in picked
        ? { refused: picked.refused.message, code: picked.refused.code }
        : "code" in picked ? { waits: picked.why, code: picked.code }
        : { engine: picked.engine, model: picked.model,
            source: this.#sourceLabel(picked.engine, picked.connection), place: picked.place,
            ...this.#appAt(picked.place) };
    };
    return { attended: one(false), unattended: one(true) };
  }

  /**
   * The source a run runs on, as the owner's notices and its app name it: a key's connection
   * by its name and id, else `engine`'s sign-in.
   */
  #sourceLabel(engine: string, connection: string | null): string {
    return connection === null ? `${engine}'s sign-in`
      : `${this.#host.reachable().find((key) => key.connection === connection)!.display_name} (${
        connection})`;
  }

  /** What a placed run runs on and where, in the owner's notices' words. */
  #onWhat(chosen: Source): string {
    return `${chosen.engine} (${chosen.model}) on ${
      this.#sourceLabel(chosen.engine, chosen.connection)}, in ${this.#placeWords(chosen.place)}`;
  }

  /**
   * `choose`'s pick, telling nothing and throwing nothing: the source at its place, and the
   * candidate picked when no entry ranks its model and the agent names none (`unranked`); the
   * refusal of the key it would place the run on, whose owner's record no longer fits
   * (`Misfit`); or why no place can take the run now. `tiers` are the numbers its sandbox's
   * room is counted against (none kept: no room). A read.
   */
  #pick(ask: Pick<Ask, "agent" | "file" | "ranking" | "sources" | "unattended" | "origin"
                 | "conversation" | "hooked" | "due" | "prompt">,
        tiers: Tiers | null, now: number, moved: Moved | null):
      (Source & { readonly unranked: Candidate | null }) | Misfit | Unplaced {
    const { agent, file, unattended } = ask;
    const policy = this.#host.places();
    const authority = authorityOf(ask.origin);
    const client = authority !== OWNER;
    const { sources } = ask;
    const keys = this.#host.reachable();
    const fits = (can: readonly Can[]) => file.needs.every((need) => can.includes(need));
    const abilities = placeCan();
    // The places of its order its name may use, or the one the owner moved it to (a device
    // and a vendor's own agent take only the owner's own authority), each a place of that kind
    // that can do what its work needs.
    const kinds = (moved === null || moved.place === null
      ? orderFor(policy, agent, !unattended ? "attended"
        : ask.due === null ? "unattended" : "unattended_due")
      : [moved.place].filter((kind) => mayUse(policy, agent, kind)))
      .filter((kind) => !client || kind === "sandbox");
    // The vendors' own agents that are this agent. One takes a run only before its due, as
    // mail it reads and answers at the door (so it reaches the door), in one inline body, and
    // never for an agent the owner pinned to a source.
    const pin = policy?.sources?.[agent] ?? null;
    const pastDue = ask.due !== null && now >= ask.due;
    const handable = pin === null && !pastDue
      && utf8Bytes(handOffBody(id("run_"), ask.prompt)) <= PLACE_BYTES;
    const mains = kinds.some((kind) => kind === "main_push" || kind === "main_pull")
      ? this.#host.mains(agent, now) : [];
    // The devices, the conversation's warm one first when the order says so (ADR-040
    // decision 3, `warm_first`): the place of its last placed run.
    const warm = (policy?.order?.warm_first ?? platformOrders().warm_first)
      && ask.conversation !== null ? this.#sql.exec<{ place: string }>(
        "SELECT place FROM runs WHERE conversation = ? AND place IS NOT NULL ORDER BY seq DESC " +
          "LIMIT 1", ask.conversation).toArray()[0]?.place ?? null : null;
    // Whether a device that carries hooks (`hooks`, its report's) carries what a run of
    // `engine` carries: its agent's own hooks and the owner's rules on its tool calls, each as
    // the engine's record places them at a device (`placesAt`).
    // The device's tier counts only for a run on a sign-in it covers (`tierCovers`).
    const carriedAt = (engine: string, credential: CredentialKind, hooks: boolean,
                       tier: readonly string[]): boolean => {
      const cli = servedRecord(engine)?.cli;
      const reported = tier.includes(engine);
      return cli !== undefined
        && (!ask.hooked || (hooks && placesAt(cli.definition.hooks, "device", [],
          tierCovers(cli.definition.hooks, credential, reported))))
        && (this.#host.ruledKinds(engine).length === 0
          || (hooks && placesAt(cli.decide, "device", this.#host.ruledKinds(engine),
                                tierCovers(cli.decide, credential, reported))));
    };
    const devices = [...this.#host.devices(now)].sort((a, b) =>
      Number(devicePlace(b.device) === warm) - Number(devicePlace(a.device) === warm));
    const places: Spot[] = kinds.flatMap((kind): Spot[] => {
      if (kind === "main_push" || kind === "main_pull") {
        return !handable ? [] : mains.filter((main) => main.kind === kind && fits(main.can)
          && main.can.includes("tinyassets") && main.misses < HANDOFF_MISSES).map((main) => ({
          place: `${MAIN_PLACE}${main.agent_id}`, kind: "main", main, room: true,
          signedIn: new Map(), known: () => true, takes: () => false }));
      }
      if (kind === "device" && fits(abilities.device)) {
        // A device's report names every engine whose record signs in, so an engine it does
        // not name is known not signed in there: each engine's sign-in there is known. One
        // that does not keep runs to their own paths takes none (`confined`).
        return devices.map(({ device, capacity, installed, hooks, parent_tier, confined }) => {
          const place = devicePlace(device);
          return { place, kind: "device", main: null, room: this.#at(place) < capacity,
                   signedIn: signedInOf(this.signins(place)), known: () => true,
                   takes: (engine, credential) => confined && installed.includes(engine)
                     && carriedAt(engine, credential, hooks, parent_tier) };
        });
      }
      if (kind !== "sandbox" || !fits(abilities.sandbox)) {
        return [];
      }
      // The sandbox's sign-ins, each engine's as that sandbox's own runner last reported it:
      // the owner's own sandbox's, or an outside client's, never another's.
      const reported = client ? this.clientSignins(authority) : this.signins("sandbox");
      return [{
        place: "sandbox", kind: "sandbox", main: null,
        room: this.#sandboxFor(authority, tiers, now),
        signedIn: signedInOf(reported),
        known: (engine) => reported.some((signin) => signin.engine === engine),
        takes: () => true,
      }];
    });
    const keyPin = pin?.connection ?? null;
    // A key is acceptable pinned, by a fallback for a name with no pin, or by the owner's
    // one-run move onto a key (ADR-040 decision 2: that run, once), which a pin to a
    // subscription does not hold back: the owner chose it, in their session, for that run, or
    // the platform did for a canary owner's own (`probeRunMove`).
    const metered = keyPin !== null || moved?.key === true
      || (pin === null && (policy?.metered?.fallback === true
        || (policy?.metered?.fallback_agents ?? []).includes(agent)));
    const allows = (engine: string, credential: CredentialKind, spot: Spot): boolean => {
      const cli = servedRecord(engine)?.cli;
      // A switched-off source's login is never used, even where it is signed in (review H1).
      return cli !== undefined && spot.kind !== "main" && cli.credential.includes(credential)
        && (credential !== "vendor_login" || this.#signinOn(engine))
        && (!unattended || cli.unattended[spot.kind][credential]?.allowed === true)
        && spot.takes(engine, credential);
    };
    // How far a source is from what the agent's file names: its engine, then its model.
    const unmet = (source: Offered) =>
      (file.engine !== AUTO && source.engine !== file.engine ? 2 : 0)
      + (file.model !== null && source.model !== file.model ? 1 : 0);
    const unranked = (candidate: Candidate) =>
      candidate.rank === null && file.model === null ? candidate : null;
    // Each subscription signed in at `spot` that may run there, strongest first. A sandbox's
    // sign-ins are known only from its runner's reports, so the one engine the owner's pin or
    // the agent's file names is tried where its sign-in is not known, and the sandbox's start
    // checks it there (`SIGNIN_REQUIRED`): a subscription spends nothing of the owner's.
    const named = pin?.connection === undefined ? pin?.source ?? file.engine : null;
    // A vendor's own agent is a subscription by what it is: it runs the run itself, on the
    // vendor's model.
    const plansAt = (spot: Spot) => [...(spot.main === null ? [] : [{
      engine: spot.main.engine, credential: "vendor_login" as const, connection: null,
      source: null, place: spot.place, model: AUTO, unranked: null }]), ...ranked([], [
      ...spot.signedIn,
      ...(named === null || spot.signedIn.has(named) || spot.known(named) ? []
        : [[named, 0] as const]),
    ].flatMap(([engine, since]) => {
      const record = servedRecord(engine);
      return signsIn(record) && (pin === null || (keyPin === null && pin.source === engine))
        && allows(engine, "vendor_login", spot)
        ? [{ engine, provider: planProvider(record), model: record.cli.login.model.id, since }]
        : [];
    }), ask.ranking).map((candidate) => ({
      engine: candidate.source, credential: "vendor_login" as const, connection: null,
      source: null, place: spot.place,
      model: (candidate.source === file.engine ? file.model : null) ?? candidate.model,
      unranked: unranked(candidate) }))];
    // Each connected key's model a run at `spot` may take, strongest first: a model its source
    // record marks `not_interactive` answers no run's turn, and a key that pays for nothing is
    // served only its source's free models, so neither is taken unless the agent names it.
    const pays = new Map(keys.map((key) => [key.connection, key.pays]));
    // On the key the owner pinned, the engine the agent names, whose run's environment then
    // refuses it if it runs no key of that provider; else one its source record lists. A key
    // whose owner's record no longer fits (`sources.refused`) is offered on each engine that
    // runs a key of its provider, as a record that fits might list, and refuses the run, in
    // the check's words, only where it is the one placed (`first`), never one another takes.
    const keysAt = (spot: Spot) => ranked(keys.filter((key) =>
      keyPin === null || key.connection === keyPin), [], ask.ranking).flatMap((candidate) => {
      const refused = sources.refused(candidate.source);
      const listed = refused === undefined ? sources.get(candidate.source)?.engines ?? []
        : [...served().values()].filter((record) =>
          record.cli.api_key_env?.[candidate.provider] !== undefined).map((record) => record.id);
      const engines = [...(keyPin === null || file.engine === AUTO ? [] : [file.engine]),
                       ...listed]
        .filter((engine) => allows(engine, "api_key", spot));
      const engine = engines.includes(file.engine) ? file.engine : engines[0];
      return engine === undefined || (candidate.model !== file.model
        && !pickable(sources.get(candidate.source), candidate.model,
                     pays.get(candidate.connection!) ?? null)) ? []
        : [{ engine, credential: "api_key" as const, connection: candidate.connection,
             source: candidate.source, place: spot.place, model: candidate.model,
             unranked: unranked(candidate), ...refused === undefined ? {} : { refused } }];
    });
    // The models a key's model `auto` chose may be served on instead when its own is refused
    // (`model-fallbacks.md`): the rest of that connection's that it may pick there (`offered`,
    // `auto`'s order), each a call on which is charged no more than one reserved for the
    // chosen, as many as its source's vendor takes in a request (`most`; none where it names
    // no list), and none its record says may not share the request with the chosen or another
    // kept (`joins`); none on a plan, or for a model the agent names, its own choice. The door
    // holds a mate wider than the chosen only while the owner sets no `run_tokens`
    // (`#reserve`, at each call), so the slots go first to the mates no wider, then to the
    // wider, and are listed in `auto`'s order: a cap never leaves a call fewer mates than the
    // narrow ones.
    const fallbacksOf = (chosen: Offered, offered: readonly Offered[]): string[] => {
      if (chosen.connection === null || file.model !== null) {
        return [];
      }
      const key = keys.find((one) => one.connection === chosen.connection)!;
      const record = sources.get(key.source);
      const most = fallbacksMost(record);
      const modelOf = (id: string) => key.models.find((model) => model.id === id)!;
      const window = modelOf(chosen.model).contextWindow;
      const narrow: Offered[] = [];
      const wide: Offered[] = [];
      for (const other of offered) {
        if (other !== chosen && other.connection === chosen.connection
            && heldAtMost(record, key.models, modelOf(other.model), modelOf(chosen.model))) {
          (modelOf(other.model).contextWindow <= window ? narrow : wide).push(other);
        }
      }
      const kept: Offered[] = [];
      for (const other of [...narrow, ...wide]) {
        if (kept.length === most) {
          break;
        }
        if (joins(record, [chosen.model, ...kept.map((one) => one.model)], other.model)) {
          kept.push(other);
        }
      }
      return offered.filter((other) => kept.includes(other)).map((other) => other.model);
    };
    // The first place that can run an acceptable source; one that would, but has no room for
    // it now, makes the run wait for a sandbox.
    let roomless: Spot | null = null;
    const first = (at: (spot: Spot) => Offered[]) => {
      for (const spot of places) {
        const offered = at(spot);
        const [best] = [...offered].sort((a, b) => unmet(a) - unmet(b));
        if (best?.refused !== undefined && spot.room) {
          return { refused: best.refused };
        }
        if (best !== undefined && spot.room) {
          return { ...best, fallbacks: fallbacksOf(best, offered) };
        }
        roomless ??= best === undefined ? null : spot;
      }
      return null;
    };
    // A source this agent's runs met their vendor's limit on (`#atLimit`) is tried after every
    // other acceptable one, and after waiting for room at a place another would take: the run
    // goes to another subscription, or a key once no plan can take it, by the owner's policy,
    // else to that source as before (ADR-040 decision 2, "A subscription at its limit").
    const limits = this.#atLimit(agent, ask.origin?.client ?? null, unattended, now);
    const at = (offers: (spot: Spot) => Offered[], limited: boolean) => (spot: Spot) =>
      offers(spot).filter((offer) => (limitsOn(limits, offer).length > 0) === limited);
    const placed = (keyPin === null ? first(at(plansAt, false)) : null)
      ?? (metered ? first(at(keysAt, false)) : null)
      ?? (roomless === null && keyPin === null ? first(at(plansAt, true)) : null)
      ?? (roomless === null && metered ? first(at(keysAt, true)) : null);
    if (placed !== null) {
      return placed;
    }
    if (roomless !== null) {
      return (roomless as Spot).kind === "device"
        ? { code: DEVICE_BUSY, why: `${agent} waits for your computer: it runs as many runs at ` +
            "once as you let it, and this one starts there as soon as one ends" }
        : { code: TIER_SANDBOXES_CODE, why: TIER_SANDBOXES };
    }
    // Why no place can take it, place by place, and the offer of a key that could.
    const alone = unattended ? " unattended" : "";
    const needs = file.needs.join(", ");
    const why = kinds.map((kind) =>
      kind === "device" ? !fits(abilities.device)
        ? `your computer cannot do all its work needs (${needs})`
        : devices.length === 0 ? "no computer of yours is on to take it"
        : keyPin !== null ? `the key it is pinned to (${keyPin}) is not connected, or runs no ` +
          `engine on your computer${alone}`
        : pin !== null ? `the plan it is pinned to (${pin.source}) is not signed in on your ` +
          `computer, or may not run there${alone}`
        : `no plan signed in on your computer runs it${alone}${metered
          ? ", nor a key you let it use" : ""}`
        : kind === "sandbox" ? !fits(abilities.sandbox)
          ? `the sandbox cannot do all its work needs (${needs})`
          : keyPin !== null ? `the key it is pinned to (${keyPin}) is not connected, or runs no ` +
            `engine there${alone}`
          : pin !== null ? `the plan it is pinned to (${pin.source}) is not signed in there, or ` +
            `may not run there${alone}`
          : client && !places.some((spot) => spot.signedIn.size > 0)
            ? `no plan is known signed in inside ${authority}'s sandbox${alone} (its runner ` +
              "reports them only while a run is there; an engine its agent.json names is tried " +
              "there, and its start checks it)"
          : `no plan you connected runs it in the sandbox${alone} (a sign-in check under ` +
            `Model sources finds one signed in there)${metered
            ? ", nor a key you let it use (a key may list only models an agent names)" : ""}`
        : `no ${kind === "main_push" ? "" : "pull-only "}main agent of yours ${
          pastDue ? "took it before its due"
          : !mains.some((main) => main.kind === kind) ? `is ${agent} (connect your AI app as it)`
          : mains.every((main) => main.kind !== kind || main.misses >= HANDOFF_MISSES)
            ? `left the last ${HANDOFF_MISSES} runs handed to it unread, so it is skipped ` +
              "until it reads its mail again"
          : pin !== null ? "runs it, since you pinned it to a source"
          : !handable ? "takes an input this long"
          : `can do all its work needs (${needs}) at the door`}`);
    // The key offered is for a name with no pin: a pin to a plan is the owner's one source.
    // A key whose owner's record no longer fits is not offered, and the wait says why.
    const offered = metered || pin !== null ? undefined : places.flatMap(keysAt)[0];
    const offer = offered?.refused === undefined ? offered : undefined;
    const misfit = offered?.refused === undefined ? "" : ` Your ${
      this.#sourceLabel(offered.engine, offered.connection)} key is not offered: ${
      offered.refused.message}`;
    return { code: offer === undefined ? PLACE_WAITING : KEY_OFFERED,
             why: `${agent} waits for a place that can run it: ${
      why.length === 0 ? "none of its places is in your order for this work" : why.join("; ")
    }.${offer === undefined ? misfit : ` Your ${this.#sourceLabel(offer.engine, offer.connection)
    } key could run it: let it whenever no plan can (places.metered.fallback_agents), or pin ` +
      "it to this agent (places.sources)."}` };
  }

  /** The owner's own spending caps, for an API-key run on `source`: off unless set. */
  #limits(source: string, now: number): void {
    const caps = this.#host.caps();
    const { day, month } = periods(now);
    const own = caps.sources[source];
    const checks: [string, number | null | undefined, string, string | null][] = [
      ["daily_cost", caps.daily_cost, `d:${day}`, null],
      ["monthly_cost", caps.monthly_cost, `m:${month}`, null],
      ["source_daily_cost", own?.daily_cost, `d:${day}`, source],
      ["source_monthly_cost", own?.monthly_cost, `m:${month}`, source],
    ];
    for (const [rule, cap, period, by] of checks) {
      if (cap !== null && cap !== undefined && this.#host.spent(period, by) >= cap) {
        throw new Refusal("owner_limit", `${OWNER_LIMIT}: ${rule} is spent`);
      }
    }
  }

  // -- SIGN-INS: each engine's, as the runner reports it --------------------------------

  /** Every engine's sign-in at `place` (`sandbox`, or a device's) as last reported. A read. */
  signins(place: string): SignIn[] {
    return this.#sql.exec<{ engine: string; signed_in: number; checked_at: number;
                            changed_at: number }>(
      "SELECT engine, signed_in, checked_at, changed_at FROM engine_signins WHERE place = ? " +
        "ORDER BY engine", place)
      .toArray()
      .map((row) => ({ engine: row.engine, signed_in: row.signed_in === 1,
                       checked_at: row.checked_at, changed_at: row.changed_at }));
  }

  /**
   * Every engine's sign-in inside the outside client `client`'s own sandbox, as its runner
   * last reported it: kept past its lease and through a change of its grant, as that sandbox
   * keeps its logins, and gone with its revoke (`clientRevoked`). A login is never copied
   * between sandboxes. A read.
   */
  clientSignins(client: string): SignIn[] {
    return this.#sql.exec<{ engine: string; signed_in: number; checked_at: number;
                            changed_at: number }>(
      "SELECT engine, signed_in, checked_at, changed_at FROM client_signins WHERE client = ? " +
        "ORDER BY engine", client)
      .toArray()
      .map((row) => ({ engine: row.engine, signed_in: row.signed_in === 1,
                       checked_at: row.checked_at, changed_at: row.changed_at }));
  }

  /**
   * In the revoke's unit: what `client`'s sandbox reported of its sign-ins, and the vendors'
   * limits its runs met there, gone with it (`#end`), as a change of its grant keeps both.
   */
  clientRevoked(client: string, now: number): void {
    this.#sql.exec("DELETE FROM client_signins WHERE client = ?", client);
    this.#end(now, "client = ?", client);
  }

  /**
   * In a unit: the vendors' limits on the owner's keys of the engines `engines` ended
   * (`#end`), as its connection `connectionRevoke` revoked feeds them: a key's limit is its
   * billing's. Another key that feeds one is tried again, and its next refusal kept.
   */
  keyRevoked(engines: readonly string[], now: number): void {
    for (const engine of engines) {
      this.#end(now, "source = ? AND credential = 'api_key'", engine);
    }
  }

  /**
   * In a restore's fence: every run loaded live at a computer or handed to a vendor's own
   * agent settled `unknown`, never replayed, as a revoked computer's are (`endPlace`): the
   * fence revokes every computer, so none reports again, and a hand-off's record is not in a
   * backup (`run_offers`), so nothing withdraws or answers one. A computer's `DEVICE_REVOKED`,
   * a hand-off's `lost`. A sandbox's is the runs lane's to settle lost (`lost`), its lease held
   * by no one. And the vendors' limits of every outside client's sandbox and every computer
   * ended (`#end`), as the fence revokes each, to pair again.
   */
  fenced(now: number): void {
    for (const { id, place } of this.#sql.exec<{ id: string; place: string }>(
      `SELECT id, place FROM runs WHERE ${liveState()} AND (place GLOB ? OR place GLOB ?) ` +
        "ORDER BY seq",
      `${devicePlace("")}?*`, `${MAIN_PLACE}?*`).toArray()) {
      this.settle(id, "unknown", atDevice(place) ? DEVICE_REVOKED : "lost", null, now);
    }
    this.#end(now, "client <> '' OR place GLOB ?", `${devicePlace("")}*`);
  }

  /**
   * In a unit: the report of `engine`'s sign-in inside `client`'s own sandbox (its record's
   * `status_argv`, run there); whether it lapsed (was signed in, now is not).
   */
  reportClientSignin(client: string, engine: string, signedIn: boolean, now: number):
      { lapsed: boolean } {
    const before = this.#sql.exec<{ signed_in: number }>(
      "SELECT signed_in FROM client_signins WHERE client = ? AND engine = ?", client, engine)
      .toArray()[0];
    this.#sql.exec("INSERT INTO client_signins (client, engine, signed_in, checked_at, " +
                     "changed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (client, engine) DO UPDATE " +
                     "SET signed_in = excluded.signed_in, checked_at = excluded.checked_at, " +
                     "changed_at = CASE WHEN signed_in = excluded.signed_in THEN changed_at " +
                     "ELSE excluded.changed_at END", client, engine, signedIn ? 1 : 0, now, now);
    return { lapsed: before?.signed_in === 1 && !signedIn };
  }

  /**
   * In a unit: the report of `engine`'s sign-in at `place` (its record's `status_argv`, run
   * there); whether it lapsed (was signed in, now is not).
   */
  reportSignin(engine: string, place: string, signedIn: boolean, now: number):
      { lapsed: boolean } {
    const before = this.#sql.exec<{ signed_in: number }>(
      "SELECT signed_in FROM engine_signins WHERE engine = ? AND place = ?", engine, place)
      .toArray()[0];
    this.#sql.exec("INSERT INTO engine_signins (engine, place, signed_in, checked_at, " +
                     "changed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (engine, place) DO UPDATE " +
                     "SET signed_in = excluded.signed_in, " +
                     "checked_at = excluded.checked_at, changed_at = CASE WHEN " +
                     "signed_in = excluded.signed_in THEN changed_at ELSE excluded.changed_at " +
                     "END", engine, place, signedIn ? 1 : 0, now, now);
    return { lapsed: before?.signed_in === 1 && !signedIn };
  }

  /**
   * In a unit: a device's report of its sign-ins, whole: each engine it names as it says, and
   * every other engine's row there gone, since an engine it does not name is not signed in on
   * it. Its rows go with its device's row (migration 40).
   */
  reportDeviceSignins(device: string, reports: readonly { engine: string; signed_in: boolean }[],
                      now: number): void {
    const place = devicePlace(device);
    this.#sql.exec("DELETE FROM engine_signins WHERE place = ? AND engine NOT IN (SELECT value " +
                     "FROM json_each(?))", place, JSON.stringify(reports.map((r) => r.engine)));
    for (const report of reports) {
      this.reportSignin(report.engine, place, report.signed_in, now);
    }
  }

  /**
   * Settled runs past the newest `RUNS_KEPT` by their settle (review round 2), after every
   * write of a run (each admission, each input that waits) and every settle: so the rows are
   * at most `RUNS_KEPT`, the live ones and the waiting ones, however runs are queued,
   * cancelled or settled, and a long run's receipt outlives its settle.
   */
  #prune(): void {
    // The newest `RUNS_KEPT` by when they settled: never the one settling now, nor a live or
    // a waiting one, however long it ran or waited.
    this.#sql.exec("DELETE FROM runs WHERE settled_at IS NOT NULL AND seq NOT IN (SELECT seq " +
                     "FROM runs WHERE settled_at IS NOT NULL ORDER BY settled_at DESC, seq DESC " +
                     "LIMIT ?)", RUNS_KEPT);
  }

  // -- SANDBOX TIME: the meter's side of the runs (`sandbox-time.ts`) -----------------

  /** The runs' side of the sandbox meter: its reads and its one write, here alone. */
  meter(): RunMeter {
    return runMeter(this.#sql);
  }

  // -- A RUN'S LIFE ------------------------------------------------------------------

  /** In a unit: the sandbox took the run's start. */
  started(runId: string, now: number): void {
    this.#sql.exec("UPDATE runs SET state = 'running', started_at = ? WHERE id = ? " +
                     "AND state = 'queued'", now, runId);
  }

  /** The live run's grant, or null (none once it is cancelled or settled). A read. */
  grant(runId: string): RunGrant | null {
    const row = this.#sql.exec<GrantRow>(`${GRANTS} WHERE g.run = ? AND r.${liveState()}`, runId)
      .toArray()[0];
    return row === undefined ? null : grantOf(row);
  }

  /**
   * The grant of a call from the live run `runId` under `lease`, presenting `secret` (the
   * SHA-256 of what its path carried), or null: a run id alone authorizes nothing, and a
   * cancelled run's grant is gone. A read.
   */
  grantFor(runId: unknown, secret: string | undefined, lease: LiveLease): RunGrant | null {
    if (typeof runId !== "string" || !RUN_ID.test(runId) || secret === undefined) {
      return null;
    }
    const row = this.#sql.exec<GrantRow>(`${GRANTS} WHERE g.run = ? AND r.${liveState()}`, runId)
      .toArray()[0];
    return row !== undefined && row.secret === secret && row.lease_id === lease.lease_id
      && row.epoch === lease.epoch ? grantOf(row) : null;
  }

  /**
   * The stamp an outside client's live run in its sandbox holds, or null when none is live:
   * what that sandbox's sync is held to (its grant standing at that stamp). A read.
   */
  authorityStamp(client: string): Stamped | null {
    const row = this.#sql.exec<{ stamp: string }>(
      `SELECT g.stamp FROM run_grants g JOIN runs r ON r.id = g.run WHERE r.${liveState()} ` +
        "AND r.client = ? AND g.stamp IS NOT NULL ORDER BY r.seq LIMIT 1", client).toArray()[0];
    return row === undefined ? null : JSON.parse(row.stamp) as Stamped;
  }

  /** Whether `runId` is live under `lease`: the runner's own report of it. A read. */
  liveUnder(runId: unknown, lease: LiveLease): boolean {
    return typeof runId === "string" && RUN_ID.test(runId) && this.#sql.exec(
      `SELECT 1 FROM runs WHERE id = ? AND ${liveState()} AND lease_id = ? AND epoch = ?`, runId,
      lease.lease_id, lease.epoch).toArray().length === 1;
  }

  /**
   * In a unit: the run settled, once: its state, why (`code`) and the runner's exit; its
   * grant revoked; its streams ended; and the lease given back when no live run holds it.
   * A run the owner cancelled that fails is `cancelled`, whatever failed it after the cancel
   * (its runner's end, its late start's answer, a revocation): the owner asked first, and
   * reads their own ask. False for a run not live.
   */
  settle(runId: string, state: "succeeded" | "failed" | "unknown", code: string | null,
         exitCode: number | null, now: number): boolean {
    const settled = this.#sql.exec<Pick<RunRow, "conversation" | "lease_id" | "epoch" | "mail"
                                              | "agent" | "place" | "client" | "source"
                                              | "credential">>(
      "UPDATE runs SET state = ?, code = CASE WHEN cancel_requested = 1 AND ? = 'failed' " +
        "THEN 'cancelled' ELSE ? END, exit_code = ?, settled_at = ?, held = NULL WHERE " +
        `id = ? AND ${UNSETTLED} RETURNING conversation, lease_id, epoch, mail, agent, place, ` +
        "client, source, credential",
      state,
      state,
      code, exitCode, now, runId).toArray();
    if (settled.length === 0) {
      return false;
    }
    const lease = settled[0]!;
    if (lease.mail !== null) {
      this.#host.mailSettled(lease.mail, lease.agent);
    }
    this.#sql.exec("DELETE FROM run_inputs WHERE run = ?", runId);
    this.#sql.exec("DELETE FROM run_grants WHERE run = ?", runId);
    this.#sql.exec("DELETE FROM run_offers WHERE run = ?", runId);
    this.#sql.exec("UPDATE conversations SET last_at = ? WHERE id = ?", now,
                   lease.conversation);
    this.#standing(lease, state, now);
    this.#host.ended(runId);
    // A device's or a vendor's own agent's run's lease is its own row's, gone with its settle;
    // a sandbox's is given back with its last run.
    if (lease.lease_id !== null && !ownLease(lease.place) && !this.holds(lease.lease_id)) {
      this.#host.releaseLease(lease.lease_id, lease.epoch!);
    }
    this.#prune();
    return true;
  }

  /**
   * A read, before an events batch's unit: the reply its settle would post
   * (`RunHost.answer`), or null, so the door can place a long one in R2 first (ADR-035).
   */
  answering(runId: string, lease: LiveLease, frames: readonly PostedFrame[],
            end: { readonly exit_code: number | null } | null): MailAnswer | null {
    const row = end !== null && this.liveUnder(runId, lease) ? this.#run(runId) : undefined;
    const cli = row === undefined ? undefined : servedRecord(row.source!)?.cli;
    if (row === undefined || end === null || cli === undefined) {
      return null;
    }
    const read = batch(row, cli, frames, (path) => this.#host.held(path));
    return this.#answerOf(row, ending(row, end.exit_code, read).failed || read.deferred,
                          read.result);
  }

  /**
   * The post a settled run's result makes: its reply to the mail it answers, or a scheduled
   * run's to its owner's room with its agent; null for none (a failed run, one stopped at a
   * deferred call, a blank result).
   */
  #answerOf(row: RunRow, unanswered: boolean, result: string | null): MailAnswer | null {
    const grant = this.#sql.exec<GrantRow>(`${GRANTS} WHERE g.run = ?`, row.id).toArray()[0];
    if (unanswered || !answered(result) || grant === undefined
        || (row.mail === null && row.initiator !== "schedule")) {
      return null;
    }
    const granted = grantOf(grant);
    // A schedule's result posts only for the owner's own schedule, and not when the run said
    // there is nothing to tell (`NO_REPLY`). A client's schedule's result is that client's,
    // read through its `run_status`, never posted into the owner's rooms (review M1).
    if (row.mail === null && (granted.stamp !== null || result.trim() === NO_REPLY)) {
      return null;
    }
    return { run: row.id, agent: row.agent, mail: row.mail, result, stamp: granted.stamp,
             origin: granted.origin };
  }

  /**
   * In a unit: the runner's frames for a live run under the live lease, renewing it (each
   * batch is the runner's heartbeat); each new frame (`seq` past the last) read by the run's
   * record, its session id, result and error kept; the frames to relay, and the settle the
   * runner's `end` brings. A mail's run that succeeded with a result answers it before it
   * settles, while its mail is still held (`RunHost.answer`).
   */
  events(runId: string, lease: LiveLease, frames: readonly PostedFrame[],
         end: { readonly exit_code: number | null } | null, sent: number | null, now: number):
      { conversation: string; frames: Frame[]; settled: RunState | null } {
    const row = this.liveUnder(runId, lease) ? this.#run(runId) : undefined;
    if (row === undefined) {
      throw new Refusal("run_ended", RUN_ENDED);
    }
    if (!atDevice(row.place)) {
      this.#host.renewLease(lease.lease_id, lease.epoch);
    }
    const record = servedRecord(row.source!);
    if (record === undefined) {
      throw new Error(`run ${runId}'s engine ${row.source} has no record`);
    }
    const read = batch(row, record.cli, frames, (path) => this.#host.held(path));
    const { last, result, resultCut, unfinished, error, session, deferred, limit, limited, quit,
            relayed } = read;
    // A state of the run's place, a sandbox or a device, which each sync-out reports, zero
    // included (`unnamedReport`): some tells it, none lets it go, each only when newer by its
    // sync's start than the last its place applied, as another run's sync there can land first,
    // an away run's batches after a reattach, and a refused batch is posted again
    // (`syncReported`), its start on the object's clock (`syncStart`). A batch with no such
    // report (a fenced or failed sync) leaves it as it is (Fact 8), as does an older runner's,
    // which says no start: only some, which it tells; and one whose start is past the object's
    // clock (`SYNC_AHEAD_MS`). Each place's notice has a key of its own, which no name makes a
    // prefix of another's (`Notices.state`): a sandbox's its authority's, a device's its key
    // id's (`noticeKey`), its name after it.
    const device = deviceOf(row.place);
    const shown = device === null ? null : this.#host.deviceSubject(device);
    const sandbox = row.client === null ? "Your sandbox:" : `${row.client}'s sandbox:`;
    const at = row.place === "sandbox" ? { key: sandbox, named: sandbox, folder: "in it" }
      : shown === null ? null
        : { key: shown.key, named: `${shown.named}:`, folder: "in its TinyAssets folder" };
    const report = at === null ? undefined : frames
      .filter((frame) => frame.seq > row.last_seq).map((frame) => unnamedReport(frame.event))
      .filter((each) => each !== null).at(-1);
    const start = report?.at == null ? null : syncStart(report.at, sent, now);
    if (at !== null && report !== undefined && (report.at === null ? report.count > 0
      : start !== null && start <= now * 1000 + SYNC_AHEAD_MS
        && this.#host.syncReported(row.place!, lease, start))) {
      this.#host.noticeState(SYNC_UNNAMED, at.key, report.count === 0 ? null
        : unnamedNotice(at.named, at.folder));
    }
    // A run tells the owner its first refusal, whatever its batches hold, keyed on its agent
    // and the code alone: at most four notices an agent while they are kept, however many
    // runs, so a schedule refused each hour is one notice, dated its newest refusal. Its files
    // are the run's error.
    const refused = row.error !== null ? null : frames.filter((frame) => frame.seq > row.last_seq)
      .map((frame) => refusedOf(frame.event, record.cli, row.agent,
                                (path) => this.#host.held(path)))
      .find((each) => each !== null) ?? null;
    // A computer's refusal is its state changed after its report placed the run there (a
    // hook it does not carry, an engine gone): its next report says so, and the next run of
    // the agent goes where it can run.
    if (refused !== null && refused.code === "skill_refused") {
      // Which skill and why, wherever it ran: the skill's name is the owner's own (a folder
      // the owner's files hold), never the VM's text.
      this.#host.noticeOnce(RUN_REFUSED, `${row.agent}: a run was refused before its engine ` +
        `started (skill_refused): ${refused.skill === null ? "one of its skills"
          : `its skill ${refused.skill}`} names hooks in its frontmatter, which its engine ` +
        "would run outside your rules, or its frontmatter can't be read. Move the skill's " +
        "hooks into the agent's hooks.json, or fix its frontmatter; every run of the agent is " +
        "refused until then.");
    } else if (refused !== null) {
      this.#host.noticeOnce(RUN_REFUSED, atDevice(row.place)
        ? `${row.agent}: a run on your computer was refused before its engine started (${
          refused.code}): the computer could not run it as its report said. The run says why.`
        : `${row.agent}: a run was refused before its engine started (${refused.code}), as ` +
          "every run of it is until that changes. The run says which file, why, and what to " +
          "change.");
    }
    const reset = latest(row.vendor_reset, limit?.reset ?? null);
    // The batch is this run's own heartbeat, as it renews the lease; an away run's, its device
    // back under its lease (its outbox's frames, ADR-040 decision 7).
    this.#sql.exec("UPDATE runs SET last_seq = ?, result = ?, result_cut = ?, unfinished = ?, " +
                     "error = ?, quit = ?, deferred = ?, limited = ?, vendor_reset = ?, " +
                     "state = CASE WHEN state IN ('queued', 'away') THEN 'running' ELSE " +
                     "state END, " +
                     "started_at = coalesce(started_at, ?), beat_at = ? WHERE id = ?",
                   last, result, resultCut ? 1 : 0, unfinished ? 1 : 0, error,
                   quit ? 1 : 0, deferred ? 1 : 0, limited ? 1 : 0, reset,
                   now, now, runId);
    // The vendor's limit is kept at its key, and the owner told, from the batch that brings
    // it, with the run's reset (a refused call's settle may have stated one first), and again
    // where a later batch states the vendor's reset, as a later settle does (`vendorRefused`):
    // so however the run then ends, cancelled, lost or revoked, its limit stands.
    if (limit !== null && (row.limited !== 1 || limit.reset !== null)) {
      this.#limited({ ...row, vendor_reset: reset }, now, true);
    }
    // A session is the place's that named it: a run elsewhere is told it moved.
    if (session !== null) {
      this.#sql.exec("UPDATE conversations SET session_id = ?, session_place = ? WHERE id = ?",
                     session, row.place, row.conversation);
    }
    let settled: RunState | null = null;
    if (end !== null) {
      const { failed, code } = ending(row, end.exit_code, read);
      settled = failed ? "failed" : "succeeded";
      const answer = this.#answerOf(row, failed || deferred, result);
      if (answer !== null) {
        this.#host.answer(answer);
      }
      this.settle(runId, settled, code, end.exit_code, now);
    }
    return { conversation: row.conversation, frames: relayed, settled };
  }

  /**
   * In a unit: a live run marked cancelled and its grant revoked at once, so its MCP and
   * model calls are refused from this unit on and its streams end; the live run's id, for the
   * sandbox's cancel. It settles `failed` (`cancelled`) from the runner's end, or
   * `unknown` when its heartbeat lapses. A waiting run is settled `failed` (`cancelled`) at
   * once: it never started.
   */
  cancel(runId: string, now: number): string | null {
    if (this.#sql.exec("SELECT 1 FROM runs WHERE id = ? AND state = 'waiting'", runId)
          .toArray().length === 1) {
      this.settle(runId, "failed", "cancelled", null, now);
      return null;
    }
    // A run handed to a vendor's own agent has no runner to stop: the owner's Stop settles it
    // at once, its hand-off withdrawn while unread (`failed`); one read is `unknown`, never
    // replayed, as an away run's is.
    const handed = this.#sql.exec<{ handed: string; place: string }>(
      "SELECT o.handed, r.place FROM run_offers o JOIN runs r ON r.id = o.run WHERE r.id = ? " +
        `AND o.handed IS NOT NULL AND r.${liveState()}`, runId).toArray()[0];
    if (handed !== undefined) {
      this.settle(runId, this.#host.withdraw(handed.handed, mainOf(handed.place)!, now)
        ? "failed" : "unknown", "cancelled", null, now);
      return null;
    }
    // An away run's device cannot be told now: the owner's Stop settles it `unknown` at once,
    // never replayed (ADR-040 decision 7), and its device's next report is answered its cancel.
    if (this.#sql.exec("SELECT 1 FROM runs WHERE id = ? AND state = 'away'", runId).toArray()
          .length === 1) {
      this.settle(runId, "unknown", "cancelled", null, now);
      return null;
    }
    const live = this.#sql.exec<{ run: string }>(
      `UPDATE runs SET cancel_requested = 1 WHERE id = ? AND ${liveState()} RETURNING id AS run`,
      runId).toArray()[0];
    if (live === undefined) {
      return null;
    }
    if (this.#sql.exec("DELETE FROM run_grants WHERE run = ? RETURNING run", runId).toArray()
          .length === 1) {
      this.#host.ended(runId);
    }
    return live.run;
  }

  /**
   * In a unit: the client's runs ended (a grant change or revoke ends them, ADR-034
   * decision 6): each settled `failed` (`revoked`) at once, live or waiting, so its grant
   * is gone, its tier slot and conversation free and its lease given back with the last;
   * and the client's schedules removed. The live ones' ids, to stop in the sandbox.
   */
  endClient(client: string, now: number): string[] {
    const ended = this.#sql.exec<{ id: string; state: RunState }>(
      `SELECT id, state FROM runs WHERE client = ? AND ${UNSETTLED}`, client).toArray();
    for (const row of ended) {
      this.settle(row.id, "failed", "revoked", null, now);
    }
    this.#sql.exec("DELETE FROM run_schedules WHERE client = ?", client);
    return ended.filter((row) => row.state !== "waiting").map((row) => row.id);
  }

  /**
   * In a unit: every live run at `place` settled `unknown` with `code`, never replayed: its
   * place is gone (a device revoked, ADR-040 decision 7), so what it did is not known; and the
   * vendors' limits its runs met there with it (`#end`). Their ids.
   */
  endPlace(place: string, code: string, now: number): string[] {
    const ended = this.#sql.exec<{ id: string }>(
      `SELECT id FROM runs WHERE place = ? AND ${liveState()} ORDER BY seq`, place).toArray()
      .map(({ id }) => id);
    for (const run of ended) {
      this.settle(run, "unknown", code, null, now);
    }
    this.#end(now, "place = ?", place);
    return ended;
  }

  /**
   * In a unit: every live run under the lease `leaseId` settled `failed` with `code` at once,
   * its grant gone, so its runner's next post is refused and stops its CLI; the lease given
   * back with the last unless a sign-in holds it. Their ids, to stop in the sandbox.
   */
  endLease(leaseId: string, code: string, now: number): string[] {
    const ended = this.#sql.exec<{ id: string }>(
      `SELECT id FROM runs WHERE lease_id = ? AND ${liveState()} ORDER BY seq`, leaseId).toArray()
      .map(({ id }) => id);
    for (const run of ended) {
      this.settle(run, "failed", code, null, now);
    }
    return ended;
  }

  /** Every live run's id. A read. */
  liveRuns(): string[] {
    return this.#sql.exec<{ id: string }>(`SELECT id FROM runs WHERE ${liveState()} ORDER BY seq`)
      .toArray().map(({ id }) => id);
  }

  /**
   * Whether a live run holds `leaseId`: the lease stays while one does. A lease's id is
   * minted with its one epoch (`files.ts` `sandboxLease`), so the id alone names it. A read.
   */
  holds(leaseId: string): boolean {
    return this.#sql.exec(`SELECT 1 FROM runs WHERE lease_id = ? AND ${liveState()}`, leaseId)
      .toArray().length > 0;
  }

  /**
   * In a unit: every live run marked cancelled, its grant revoked; their ids, to cancel in the
   * sandbox.
   */
  endAll(now: number): string[] {
    return this.liveRuns().map((run) => this.cancel(run, now)).filter((run) => run !== null);
  }

  /** The caller's run's receipt, or refused: a client sees its own runs only. A read. */
  receipt(runId: unknown, client: string | null): RunReceipt {
    const row = typeof runId === "string" && RUN_ID.test(runId) ? this.#run(runId) : undefined;
    if (row === undefined || (client !== null && row.client !== client)) {
      throw new Refusal("no_run", NO_RUN);
    }
    return { ...receipt(row, this.#placed(row)), limit: row.vendor_limit };
  }

  /**
   * The app of the vendor's own agent a run is at (`appOf`), and whether that agent has read
   * the hand-off it holds while live (its offer's `handed`, gone at its settle). A read.
   */
  #placed(row: RunRow): OnApp {
    const main = mainOf(row.place);
    const handed = main === null ? undefined : this.#sql.exec<{ handed: string | null }>(
      "SELECT handed FROM run_offers WHERE run = ?", row.id).toArray()[0]?.handed;
    return { ...this.#appAt(row.place),
             handoff_read: handed == null ? null : this.#host.read(handed, main!) };
  }

  /** The AI app of the vendor's own agent at `place` (`appOf`), else none. A read. */
  #appAt(place: string | null): Pick<RunReceipt, "app" | "app_verified"> {
    const main = mainOf(place);
    const app = main === null ? null : this.#host.appOf(main);
    return { app: app?.name ?? null, app_verified: app?.verified ?? null };
  }

  /**
   * A place in the owner's words: never a device's name, which the device chose, nor a vendor's
   * own agent's, which its app chose; that agent by its AI app (`#appAt`), when one is known.
   */
  #placeWords(place: string): string {
    const { app, app_verified: verified } = this.#appAt(place);
    return place === "sandbox" ? "your sandbox" : atDevice(place) ? "your computer"
      : app === null ? "your own AI app's agent"
        : `your ${app} agent${verified ? "" : " (its own name, not verified)"}`;
  }

  /**
   * The caller's runs, newest first (by `seq`), `limit` a page (at most `MAX_LIST`, the
   * object's own most a listing pages), from before `before`: the owner's every run
   * (`client` null), an outside client's its own. Each its receipt without its result. A
   * read.
   */
  list(client: string | null, before: unknown, limit: unknown):
      { runs: (Omit<RunReceipt, "result" | "limit"> & { seq: number })[];
        next: number | null } {
    const most = limit === undefined ? MAX_LIST : limit;
    if (typeof most !== "number" || !Number.isSafeInteger(most) || most < 1 || most > MAX_LIST
        || (before !== undefined && (typeof before !== "number" || !Number.isSafeInteger(before)
                                     || before < 1))) {
      throw new Refusal("invalid",
                        `a run list's limit is 1 to ${MAX_LIST}, its before a run's seq`);
    }
    const rows = this.#sql.exec<RunRow & { seq: number }>(
      "SELECT * FROM runs WHERE (? IS NULL OR client = ?) AND (? IS NULL OR seq < ?) " +
        "ORDER BY seq DESC LIMIT ?", client, client, before ?? null, before ?? null, most + 1)
      .toArray();
    const page = rows.slice(0, most);
    return {
      runs: page.map((row) => {
        const { result: _result, ...rest } = receipt(row, this.#placed(row));
        return { ...rest, seq: row.seq };
      }),
      next: rows.length > most ? page.at(-1)!.seq : null,
    };
  }

  /** The agents of an outside client's live runs: what its sandbox always reads. A read. */
  liveAgents(client: string): string[] {
    return this.#sql.exec<{ agent: string }>(
      `SELECT DISTINCT agent FROM runs WHERE client = ? AND ${liveState()} ORDER BY agent`, client)
      .toArray().map((row) => row.agent);
  }

  /** The conversation's live runs, oldest first. A read. */
  liveIn(conversation: string): string[] {
    return this.#sql.exec<{ id: string }>(
      `SELECT id FROM runs WHERE conversation = ? AND ${liveState()} ORDER BY seq`, conversation)
      .toArray().map((row) => row.id);
  }

  /** Whether the conversation is the caller's own. A read. */
  owns(conversation: unknown, client: string | null): boolean {
    if (typeof conversation !== "string" || !CONVERSATION_ID.test(conversation)) {
      return false;
    }
    const row = this.#sql.exec<{ client: string | null }>(
      "SELECT client FROM conversations WHERE id = ?", conversation).toArray()[0];
    return row !== undefined && row.client === client;
  }

  /**
   * In a unit: the live runs whose runner was lost settled `unknown`, never replayed: each
   * sandbox run whose lease is gone (no heartbeat of the sandbox's within the lease's life),
   * and each whose own heartbeat lapsed (no report of its own within `LEASE_TTL_S`, while other
   * runs keep the lease) or whose grant a cancel revoked and whose runner never ended it; then
   * the lapsed leases' rows gone. A device's run whose heartbeat lapsed is not lost but `away`
   * (ADR-040 decision 7): it goes on when its device comes back with it, and is settled only by
   * its device's report without it, a revoke, a Stop, or the owner's own bound on away
   * (`places.away_s`, off by default), past which it is settled `unknown` (`away_bound`); one
   * whose device said TinyAssets quit there is settled `unknown` (`device_quit`) at once. It
   * finds them by the runs' own rows; only choosing the reason reads a grant, so a run whose
   * grant is gone is still found. Each lost one's error says which rule found it (`LOST_WHY`),
   * then the error its batches left, if any, cut as every error is. The lost sandbox runs' ids,
   * to stop in the sandbox.
   */
  lost(now: number): string[] {
    const leases = new Set(this.#host.leases(now)
      .map((lease) => `${lease.lease_id}/${lease.epoch}`));
    const beating = this.#sql.exec<{ run: string; lease_id: string; epoch: number;
                                     beat_at: number; place: string; cancel_requested: number;
                                     quit: number; error: string | null }>(
      "SELECT id AS run, lease_id, epoch, beat_at, place, cancel_requested, quit, error " +
        `FROM runs WHERE ${BEATING} ORDER BY seq`).toArray();
    const lost = beating.filter((row) => !atDevice(row.place)
      && (!leases.has(`${row.lease_id}/${row.epoch}`) || row.beat_at + LEASE_TTL_S <= now));
    for (const row of lost) {
      const why = this.#lostWhy(row, now);
      this.#sql.exec("UPDATE runs SET error = ? WHERE id = ?",
                     cut(row.error === null ? why : `${why}; ${row.error}`, ERROR_BYTES).text,
                     row.run);
      this.settle(row.run, "unknown", "lost", null, now);
    }
    // A device's run the owner stopped, whose runner never ended it: settled as a Stop of an
    // away one is (`cancel`), since its device cannot post its end with its grant gone. One
    // whose device said TinyAssets quit there, whose end never came (the quit's bound passed,
    // or the system's shutdown cut it): settled for that, since its device is not asleep.
    for (const row of beating) {
      if (atDevice(row.place) && row.beat_at + LEASE_TTL_S <= now) {
        if (row.cancel_requested === 1) {
          this.settle(row.run, "unknown", "cancelled", null, now);
        } else if (row.quit === 1) {
          this.settle(row.run, "unknown", DEVICE_QUIT, null, now);
        } else {
          this.#sql.exec("UPDATE runs SET state = 'away' WHERE id = ?", row.run);
        }
      }
    }
    const bound = this.#host.places()?.away_s;
    if (bound !== undefined) {
      for (const { id } of this.#sql.exec<{ id: string }>(
        "SELECT id FROM runs WHERE state = 'away' AND beat_at + ? <= ? ORDER BY seq", bound,
        now).toArray()) {
        this.settle(id, "unknown", AWAY_BOUND, null, now);
      }
    }
    this.#host.leasesLapsed(now);
    const stopped = lost.map(({ run }) => run);
    if (stopped.length > 0) {
      this.#host.stop(stopped);
    }
    return stopped;
  }

  /**
   * Which of `lost`'s rules found `row` (`LOST_WHY`). Its grant was written at its admission,
   * as its heartbeat was, so a heartbeat still at that time is a runner never heard; a
   * cancelled run's grant is gone, and its cancel says why.
   */
  #lostWhy(row: { run: string; beat_at: number; cancel_requested: number }, now: number):
      string {
    if (row.cancel_requested === 1) {
      return LOST_WHY.cancelled;
    }
    if (row.beat_at + LEASE_TTL_S > now) {
      return LOST_WHY.lease;
    }
    const admitted = this.#sql.exec<{ created_at: number }>(
      "SELECT created_at FROM run_grants WHERE run = ?", row.run).toArray()[0]?.created_at;
    return admitted !== undefined && row.beat_at > admitted ? LOST_WHY.stopped
      : LOST_WHY.silent;
  }

  /**
   * In the unit of a device's report (`deviceReport`), the answer to its attach's check at
   * lease epoch `checked`: each of its live runs launched at or before that epoch that it holds
   * under the epoch it was launched with goes on (`running`, its heartbeat renewed), and each it
   * does not is settled `unknown` (`device_lost`), never replayed: the device came back without
   * it (ADR-040 decision 7). A run launched after the check is not judged: the report may not
   * hold it yet. A run the owner stopped is never renewed by it, so it settles once its
   * heartbeat lapses (`lost`). Its arrival as a place rings every run held for a place or for
   * room. The runs it holds that the object holds live there no longer, or stopped, to cancel
   * down its link.
   */
  deviceReported(device: string, checked: number, held: readonly ReportedRun[], now: number):
      string[] {
    const place = devicePlace(device);
    const kept = new Map(held.map((run) => [run.run_id, run.epoch]));
    const live = this.#sql.exec<{ id: string; epoch: number; cancel_requested: number }>(
      `SELECT id, epoch, cancel_requested FROM runs WHERE place = ? AND ${liveState()} ` +
        "ORDER BY seq",
      place).toArray();
    for (const run of live) {
      if (run.cancel_requested === 1 && kept.get(run.id) === run.epoch) {
        continue;  // stopped: told again below, never renewed, settled once its heartbeat lapses
      }
      if (kept.get(run.id) === run.epoch) {
        this.#sql.exec("UPDATE runs SET state = CASE WHEN state = 'away' THEN 'running' ELSE " +
                         "state END, beat_at = ? WHERE id = ?", now, run.id);
      } else if (run.epoch <= checked) {
        this.settle(run.id, "unknown", run.cancel_requested === 1 ? "cancelled" : DEVICE_LOST,
                    null, now);
      }
    }
    // Its arrival as a place may place what waits for a place or for room (ADR-040 decision 3).
    this.#sql.exec("UPDATE runs SET held = NULL WHERE held IN ('place', 'room')");
    const standing = new Set(live.filter((run) => kept.get(run.id) === run.epoch
      && run.cancel_requested === 0).map((run) => run.id));
    return held.map((run) => run.run_id).filter((run) => !standing.has(run));
  }

  /**
   * The lease of the live run at the device `device` (`runId`, or with no id the one whose
   * grant holds the secret hashed `secret`) whose grant holds that secret, as a device's call
   * resolves it (`device-egress.md`): its row's own lease, the owner's authority, expiring a
   * lease's life past its last heartbeat. Null for none: the secret alone reaches nothing at
   * another place, nor the device's key alone any run. A read.
   */
  deviceLease(device: string, runId: string | null, secret: string):
      LiveLease | null {
    const row = this.#sql.exec<{ lease_id: string; epoch: number; beat_at: number }>(
      "SELECT r.lease_id, r.epoch, r.beat_at FROM runs r JOIN run_grants g ON g.run = r.id " +
        `WHERE r.place = ? AND r.${liveState()} AND g.secret = ? AND (? IS NULL OR r.id = ?)`,
      devicePlace(device), secret, runId, runId).toArray()[0];
    return row === undefined ? null
      : { authority: OWNER, lease_id: row.lease_id, epoch: row.epoch,
          expires_at: row.beat_at + LEASE_TTL_S };
  }

  /** Where `runId` runs (its `place`), or null while it waits or for no row. A read. */
  placeOf(runId: string): string | null {
    return this.#run(runId)?.place ?? null;
  }

  // -- THE RUNS LANE: schedules ---------------------------------------------------------

  /** In a unit: a schedule of `agent`'s input: at a time, or on a cron. */
  schedule(request: { agent: string; input: string; at: number | null; cron: string | null;
                      due_s: number | null; stamp: Stamped | null;
                      origin: { client: string; family: string } | null }, now: number):
      RunSchedule {
    if (utf8Bytes(request.input) > INPUT_BYTES) {
      throw new Refusal("invalid", `a scheduled input is at most ${INPUT_BYTES} bytes`);
    }
    if (request.due_s !== null && !whole(request.due_s, 1)) {
      throw new Refusal("invalid", "due_s is a whole number of seconds after each fire");
    }
    if ((request.at === null) === (request.cron === null)) {
      throw new Refusal("invalid", "a schedule is one of at or cron");
    }
    let next: number | null;
    let trigger: RunSchedule["trigger"];
    if (request.cron !== null) {
      next = nextOccurrence(parseCron(request.cron), now);
      trigger = "cron";
    } else {
      if (!Number.isFinite(request.at) || request.at! <= now) {
        throw new Refusal("invalid", "at is a time still ahead, in seconds since the epoch");
      }
      next = request.at!;
      trigger = "at";
    }
    const scheduleId = id("sch_");
    this.#sql.exec(
      "INSERT INTO run_schedules (id, agent, input, trigger, cron, next_at, client, " +
        "stamp, origin, created_at, due_s) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      scheduleId, request.agent, request.input, trigger, request.cron,
      next, request.origin?.client ?? null,
      request.stamp === null ? null : JSON.stringify(request.stamp),
      request.origin === null ? null : JSON.stringify(request.origin), now, request.due_s);
    return this.scheduleView(scheduleId, request.origin?.client ?? null);
  }

  /** The caller's schedule, or refused. A read. */
  scheduleView(scheduleId: unknown, client: string | null): RunSchedule {
    const row = typeof scheduleId === "string" && SCHEDULE_ID.test(scheduleId)
      ? this.#sql.exec<ScheduleRow>("SELECT * FROM run_schedules WHERE id = ?", scheduleId)
        .toArray()[0] : undefined;
    if (row === undefined || (client !== null && row.client !== client)) {
      throw new Refusal("no_schedule", NO_SCHEDULE);
    }
    return scheduleOf(row);
  }

  /** In a unit: the caller's schedule removed. */
  unschedule(scheduleId: unknown, client: string | null): { schedule_id: string } {
    const found = this.scheduleView(scheduleId, client);
    this.#sql.exec("DELETE FROM run_schedules WHERE id = ?", found.schedule_id);
    return { schedule_id: found.schedule_id };
  }

  /**
   * When the lane next has work: the earliest due schedule, only while the owner is
   * admitted (`require_work`: a suspended owner's schedules wait), a waiting run's turn, each
   * live lease's expiry while a run is held for room (a lapsed lease's row going rings it),
   * each reset ahead of a vendor's limit of an agent with a schedule's run held for a place
   * (the pass ends it, `resetsPassed`, which rings the run), each live run's lease expiry or
   * own heartbeat's lapse (a lost runner is settled then, a device's run goes away), and each
   * away run's end by the owner's own bound, when set. Null for none: with no run live and none
   * due, the lane is disarmed. A read.
   */
  next(now: number, admitted: boolean): number | null {
    const due = !admitted ? null : this.#sql.exec<{ at: number | null }>(
      "SELECT MIN(next_at) AS at FROM run_schedules WHERE next_at IS NOT NULL").one().at;
    const times = due === null ? [] : [Math.max(now, due)];
    const live = this.#host.leases(now);
    if (admitted && this.nextWaiting(now) !== null) {
      times.push(now);  // a waiting run's turn has come
    } else if (admitted && this.#sql.exec("SELECT 1 FROM runs WHERE held = 'room' LIMIT 1")
                 .toArray().length > 0) {
      // A run held for room may start once any lease lapses, a sign-in's among them.
      times.push(...live.map((lease) => Math.max(now, lease.expires_at)));
    }
    if (admitted) {
      for (const { agent, client } of this.#sql.exec<{ agent: string; client: string | null }>(
        "SELECT DISTINCT agent, client FROM runs WHERE held = 'place' AND initiator = 'schedule'")
        .toArray()) {
        times.push(...this.#atLimit(agent, client, true, now).flatMap(({ reset }) =>
          reset === null ? [] : [reset]));
      }
    }
    // A live run is looked at again when its lease or its own heartbeat would lapse.
    const leases = new Map(live
      .map((lease) => [`${lease.lease_id}/${lease.epoch}`, lease.expires_at]));
    for (const row of this.#sql.exec<{ lease_id: string; epoch: number; beat_at: number;
                                       place: string }>(
      `SELECT lease_id, epoch, beat_at, place FROM runs WHERE ${BEATING}`).toArray()) {
      const expires = atDevice(row.place) ? Infinity
        : leases.get(`${row.lease_id}/${row.epoch}`) ?? now;
      times.push(Math.max(now, Math.min(expires, row.beat_at + LEASE_TTL_S)));
    }
    // A handed run is looked at again at its due, to offer it on if its mail is unread.
    const offered = this.#sql.exec<{ at: number | null }>(
      "SELECT MIN(o.due) AS at FROM run_offers o JOIN runs r ON r.id = o.run WHERE o.handed IS " +
        `NOT NULL AND r.${liveState()}`).one().at;
    if (offered !== null) {
      times.push(Math.max(now, offered));
    }
    const bound = this.#host.places()?.away_s;
    if (bound !== undefined) {
      const away = this.#sql.exec<{ at: number | null }>(
        "SELECT MIN(beat_at) AS at FROM runs WHERE state = 'away'").one().at;
      if (away !== null) {
        times.push(Math.max(now, away + bound));
      }
    }
    return times.length === 0 ? null : Math.min(...times);
  }

  /** The next due schedule, as it stands, not yet claimed; null when none is due. A read. */
  due(now: number): ScheduleRow | null {
    return this.#sql.exec<ScheduleRow>(
      "SELECT * FROM run_schedules WHERE next_at IS NOT NULL AND next_at <= ? " +
        "ORDER BY next_at, id LIMIT 1", now).toArray()[0] ?? null;
  }

  /** Whether `row`, as `due` read it, still stands: not cancelled, nor claimed. A read. */
  stands(row: ScheduleRow): boolean {
    return this.#sql.exec("SELECT 1 FROM run_schedules WHERE id = ? AND next_at = ?", row.id,
                          row.next_at).toArray().length === 1;
  }

  /**
   * In a unit: `row`, as `due` read it, claimed: its next time moved on (a cron's next
   * occurrence; an `at` removed), so it fires once. False when it no longer stands as read
   * (cancelled, or claimed already): nothing changes.
   */
  claim(row: ScheduleRow, now: number): boolean {
    if (!this.stands(row)) {
      return false;
    }
    if (row.trigger === "at") {
      this.#sql.exec("DELETE FROM run_schedules WHERE id = ?", row.id);
    } else {
      this.#sql.exec("UPDATE run_schedules SET next_at = ? WHERE id = ?",
                     nextOccurrence(parseCron(row.cron), now), row.id);
    }
    return true;
  }

  /**
   * In a unit: `row`, as `due` read it, claimed with no new run while its last run still waits
   * to be placed (its one place away, as a computer asleep): that run stands as the one
   * catch-up, for the newest time missed (as Claude Desktop's own scheduled tasks catch up),
   * its due moved to this fire's. False when its last run does not wait, or it no longer
   * stands: nothing changes.
   */
  caughtUp(row: ScheduleRow, now: number): boolean {
    if (row.last_run === null || this.#sql.exec(
      "SELECT 1 FROM runs WHERE id = ? AND state = 'waiting'", row.last_run).toArray()
      .length === 0 || !this.claim(row, now)) {
      return false;
    }
    this.#offer(row.last_run, row.due_s === null ? null : row.next_at! + row.due_s, null);
    return true;
  }

  /**
   * In a unit: `row`, as `due` read it, held by its vendor's limit (`#vendorHeld`, the one rule
   * a waiting run's turn is decided by too): a cron's fire claimed with no run, its next one
   * decided again; a one-off moved to the latest reset its vendor stated, decided again there
   * (with none stated it cannot wait for one, so it fires). False, writing nothing, where it
   * fires: wherever the rule places it, or waiting for room, as any run. So no fire starts a
   * run on that source before the reset, nor, with none stated, a cron's before a run is
   * served there (`#atLimit`), and another plan takes it at its time; the one exception is a
   * one-off with no reset stated, which fires on that source.
   */
  held(row: ScheduleRow, ask: Placing, now: number): boolean {
    const holds = this.#vendorHeld(ask, now, row.id, row.trigger === "cron");
    if (holds === null) {
      return false;
    }
    if (row.trigger === "cron") {
      this.claim(row, now);
    } else {
      this.#sql.exec("UPDATE run_schedules SET next_at = ? WHERE id = ?", holds.reset, row.id);
    }
    return true;
  }

  /**
   * In a unit: whether a scheduled run of `ask` is held now by its vendor's limit (ADR-034
   * decision 7): the place rule would place it (`#pick`, which tries such a source after every
   * other acceptable one, a key only by the owner's policy) only on a source its agent's runs
   * met that limit on (`#atLimit`). A run that `repeats` (a cron's) is held with no reset
   * stated too, as its schedule fires again; one that does not is held only to a stated
   * reset, as it cannot wait for none. Held, its `schedule`, where one stands, keeps
   * `VENDOR_HELD`, and the notice of the limit it held on is told again (`#letGo`, from the
   * rows alone, so in the holding words its limit's refusal told), which writes only a change:
   * a run the limit holds always says why, whatever let the notice go meanwhile (the notices'
   * bound, `NOTICES_KEPT`, or migration 55's change of their key). The latest reset its limits
   * stated (null: none), or null where it is not held. The one rule of a schedule's fire
   * (`held`) and of a schedule's waiting run's turn (`admit`).
   */
  #vendorHeld(ask: Placing, now: number, schedule: string | null, repeats: boolean):
      { readonly reset: number | null } | null {
    const picked = this.#pick(ask, ask.tiers, now, null);
    // Placed nowhere, or refused (its admission refuses it as `choose` does): held by nothing.
    const on = "code" in picked || "refused" in picked ? []
      : limitsOn(this.#atLimit(ask.agent, ask.origin?.client ?? null, ask.unattended, now),
                 picked);
    const reset = on.length === 0 ? undefined : on.map((one) => one.reset).reduce(latest);
    if (reset === undefined || (reset === null && !repeats)) {
      return null;
    }
    if (schedule !== null) {
      this.ran(schedule, null, VENDOR_HELD);
    }
    this.#letGo({ agent: ask.agent, client: ask.origin?.client ?? null, source: on[0]!.source,
                  credential: on[0]!.credential }, now, null);
    return { reset };
  }

  /** In a unit: what came of a schedule's run: the run, or why it was refused. */
  ran(scheduleId: string, run: string | null, error: string | null): void {
    this.#sql.exec("UPDATE run_schedules SET last_run = coalesce(?, last_run), last_error = ? " +
                     "WHERE id = ?", run,
                   error === null ? null : error.slice(0, SCHEDULE_ERROR_CHARS), scheduleId);
  }

  /** The latest reset `runId`'s vendor stated (`latest`), or null; undefined for no run. A read. */
  resetOf(runId: string): number | null | undefined {
    return this.#run(runId)?.vendor_reset;
  }

  /** Whose limit `runId`'s vendor refused its calls for (`vendor_limit`), or null. A read. */
  limitOf(runId: string): RunLimit | null | undefined {
    return this.#run(runId)?.vendor_limit;
  }

  /**
   * In a unit: a model call of `runId` its vendor refused, as the egress door settled it
   * (`egress.ts` `egressSettle`), for `limit`, whose limit the gateway named (null, none),
   * kept on the run with its others (`whoseLimit`), and the reset it stated, if any, kept on
   * the run where it is its latest; and the limit at the run's key kept, the owner told again
   * in the words of whose limit stands there (`#limited`), as a later batch does: a live run's
   * where its engine has reported the vendor's limit (`limited`), as a refusal;
   * a run that ended unserved, however (refused, cancelled, lost, revoked), only where a limit
   * still stands there, which it changes and never starts (a run served there since, or another
   * end, ended it). So a settle and the batch that reports the limit leave the same row, notice
   * and reset in either order, and no prune changes any.
   */
  vendorRefused(runId: string, stated: number | null, limit: VendorLimit | null,
                now: number): void {
    const row = this.#run(runId);
    if (row === undefined) {
      return;
    }
    const reset = latest(row.vendor_reset, stated);
    const kind = whoseLimit(row.vendor_limit, limit ?? "unknown");
    if (reset !== row.vendor_reset || kind !== row.vendor_limit) {
      this.#sql.exec("UPDATE runs SET vendor_reset = ?, vendor_limit = ? WHERE id = ?", reset,
                     kind, runId);
    }
    const live = LIVE_STATES.includes(row.state);
    if (live ? row.limited === 1 : row.state === "failed" || row.state === "unknown") {
      this.#limited({ ...row, vendor_reset: reset, vendor_limit: kind }, now, live);
    }
  }

  /**
   * In a unit: the one way a vendor's limit is told: kept at `run`'s key first (`#keep`, as a
   * refusal where `refused`, else only as a change to the limit standing there), and only then
   * the owner told of it (`#letGo`) in the words of whose limit stands there, so no notice is
   * told before its row, and none where no limit stands. Its schedules are decided at each
   * fire (`held`).
   */
  #limited(run: RunRow, now: number, refused: boolean): void {
    const kept = this.#keep(run, now, refused);
    if (kept !== null) {
      this.#letGo(run, now, { limit: kept.kind });
    }
  }

  /**
   * In a unit: the one way the notice of a vendor's limit on `subject` is kept or let go
   * (`RunHost.noticeVendorLimit`), one a `vendorSubject` (an agent, authority, engine and
   * credential), read from its limits' rows alone (`#atLimit`; a limit is a place's, and the
   * notice names none). Where one holds its source (`limitHolds`), the holding words, beside
   * them the latest reset of every such row, which is what a held fire waits for (`held`), so
   * a five-hour window after a seven-day one leaves the seven days' reset. Else the words of
   * `told`, a limit just kept (`#limited`) that holds nothing (an upstream provider's, or no
   * refused call of its key on record); or, with none told (a row's end, `#end`, or a run
   * served), the notice let go. So no notice says a fire is held that no row holds, nor that
   * none is held where one is (Fact 8), and a telling that changes nothing keeps its date
   * (`Notices.limitNotice`).
   */
  #letGo(subject: Subject, now: number,
         told: { readonly limit: RunLimit | null } | null): void {
    const holding = this.#atLimit(subject.agent, subject.client, true, now).filter((one) =>
      one.source === subject.source && one.credential === subject.credential);
    const resets = holding.map(({ reset }) => reset).filter((reset) => reset !== null);
    this.#host.noticeVendorLimit(
      vendorSubject(subject),
      holding.length > 0 ? vendorNotice(subject, holding[0]!.kind)
        : told !== null && !limitHolds(subject.credential, told.limit)
          ? vendorNotice(subject, told.limit) : null,
      resets.length === 0 ? null : new Date(Math.max(...resets) * 1000).toISOString());
  }
}

/**
 * A run's reset: the later of the two its vendor stated, by its engine's report or at its
 * egress door, whichever it stated; null, neither.
 */
function latest(one: number | null, other: number | null): number | null {
  return one === null ? other : other === null ? one : Math.max(one, other);
}

/** A vendor's limit standing at a key (`vendor_limits`): whose, its reset, its refusal's time. */
type Standing = { readonly kind: RunLimit | null; readonly reset: number | null;
                  readonly at: number | null };

/**
 * The limit standing at a key once `run`, refused there (at `at`; null, no new refusal), is
 * merged with `kept`, the one standing there (none, undefined): whose by `whoseLimit`; and
 * the reset and the refusal's time of whichever holds its source (`limitHolds`), the latest of
 * the two where both do or neither does. So a refusal whose limit holds nothing (an upstream
 * provider's on a key) never moves the reset or the week of one that holds, and one that holds
 * replaces one that held nothing (`Runs.#keep`).
 */
function standing(kept: Standing | undefined,
                  run: Pick<RunRow, "credential" | "vendor_reset" | "vendor_limit">,
                  at: number | null): Standing {
  const kind = whoseLimit(kept?.kind ?? null, run.vendor_limit);
  if (kept === undefined) {
    return { kind, reset: run.vendor_reset, at };
  }
  const was = limitHolds(run.credential, kept.kind);
  const is = limitHolds(run.credential, run.vendor_limit);
  return was === is
    ? { kind, reset: latest(kept.reset, run.vendor_reset),
        at: at === null ? kept.at : latest(kept.at, at) }
    : was ? { kind, reset: kept.reset, at: kept.at }
      : { kind, reset: run.vendor_reset, at: at ?? kept.at };
}

/**
 * Whose limit a vendor refused model calls for, of two records of it: a run's so far and the
 * call now refused (`unknown` where the gateway named none), or a key's standing limit and a
 * run refused there (`#keep`). The account's where either says so, else unknown where either
 * names none, else an upstream provider's where either says so; null where neither has a
 * refused model call on record.
 */
function whoseLimit(one: RunLimit | null, other: RunLimit | null): RunLimit | null {
  return one === "account" || other === "account" ? "account"
    : one === "unknown" || other === "unknown" ? "unknown"
      : one === "upstream" || other === "upstream" ? "upstream" : null;
}

/**
 * Whether a vendor's limit on a source with `credential` holds it (ADR-034 decision 7),
 * `limit` whose its refused model calls said it was (a key's standing limit, `vendor_limits`,
 * or a run's own, `vendor_limit`): a sign-in's always, its vendor's own; a key's only where
 * they name one of the key's own. An upstream provider's holds nothing, and with no refused
 * model call of the key's (a batch's report alone) nothing says whose it was, so it holds
 * nothing either: the key is tried again, and its next refusal is kept. The one rule:
 * `Runs.#atLimit` holds by it, `standing` merges by it, and `#letGo` tells by it from the rows
 * alone: holding words while a row that holds stands, words that hold nothing only where none
 * does. Every end of a row (its reset, a run served there, the ceiling `VENDOR_LIMITS_KEPT`,
 * its client, computer or key gone) tells again (`#end`), so no notice says a fire is held
 * that is not, or not held that is.
 */
function limitHolds(credential: string | null, limit: RunLimit | null): boolean {
  return credential !== "api_key" || (limit !== null && limit !== "upstream");
}

/**
 * The owner's notice that the vendor's limit met `row`, in the object's own words (the
 * vendor's own are the run's error, from the untrusted sandbox): which agent, which engine on
 * which credential, and what its limit does. Where it holds nothing (`limitHolds`), that none
 * of its runs is kept off it, and why: an upstream provider was busy (`limit`), or no refused
 * call of its key is on record. Else where the agent's runs go until the reset or a run
 * served on the refused source (`#atLimit`), and, where none can take them, what its
 * schedules and their waiting runs do (`#vendorHeld`), what holds first and detail last.
 * Each stays whole within `NOTICE_DETAIL` for the widest subject derived from its parts, not
 * picked (`place-rule.test.ts` "is told whole, never cut"): the agent's and an engine's id
 * grammars, a client's id, each credential, an engine no record serves, and every served
 * record with its own name, not the bound a record's name may reach (`TEXT_MAX`), at which
 * the words would not fit: the test fails when such a record is added. Were one to overflow,
 * the store marks the cut (`Notices` `CUT_SHORT`). Exported for that test alone. The reset,
 * a time the platform parsed from the VM's report (`resetAt`), is data beside the notice once
 * a batch states it, never its words: one notice an agent, sandbox, engine and credential,
 * however many runs and batches meet the limit.
 */
export function vendorNotice(row: Subject, limit: RunLimit | null): string {
  // An engine no record serves any more (a deploy dropped it, or a restore brought back its
  // row) is named by its id.
  const refused = `${vendorSubject(row)} ${
    servedRecord(row.source!)?.display_name ?? row.source} refused a run`;
  if (!limitHolds(row.credential, limit) && limit !== "upstream") {
    return `${refused}: its report named a limit, but no call of its key that its vendor ` +
      "refused is on record, so nothing says whose limit it was and none of its runs is kept " +
      "off it. A run may be refused again; its next refused call is kept on record.";
  }
  if (!limitHolds(row.credential, limit)) {
    return `${refused}: its vendor said the model's provider was busy, a limit of the ` +
      "provider's, not of this key or its billing, so nothing needs clearing and none of its " +
      "runs is kept off it. A run may be refused again while the provider is busy.";
  }
  return `${refused} for the vendor's own rate limit, usage limit, quota or billing. ` +
    "Until its reset (beside this notice, if stated) or a run served on it, its runs go to " +
    "another plan, or to a key only where you let one when no plan can. Where none can, a " +
    "schedule's fire starts no run before the reset: a repeating one next fires after it, a " +
    "waiting run of it starts at it. With none stated, a repeating schedule waits for a run " +
    "served on it; only a one-off's run and a run someone waits on go to it, the latter also " +
    "a week after the refusal whatever the reset. Runs started before then, or waiting ones " +
    "no schedule started, may be refused again.";
}

/**
 * What `vendorNotice`'s words of `row` start with, whatever its limit, and so the one key its
 * telling and its letting go meet by (`Notices.limitNotice`): its agent and its authority's
 * sandbox, its engine's id and its credential. No record's name, which the words carry after
 * it: a notice told while a record named its engine is let go once none does.
 */
function vendorSubject(row: Subject): string {
  const on = row.credential === "api_key" ? "its API key" : "its plan's sign-in";
  return `${row.agent}${row.client === null ? "" : ` (in ${row.client}'s sandbox)`}, ${
    row.source} on ${on}:`;
}

/** A schedule row's stamp and origin, as the lane admits its run. */
export function scheduleAuthority(row: ScheduleRow): {
  stamp: Stamped | null; origin: { client: string; family: string } | null } {
  return { stamp: row.stamp === null ? null : JSON.parse(row.stamp) as Stamped,
           origin: row.origin === null ? null : JSON.parse(row.origin) as {
             client: string; family: string } };
}

export type { ScheduleRow };

/** A mail thread's conversation id's prefix, before its digest's hex. */
const MAIL_CONVERSATION = "cv_";

/**
 * The conversation id of a mail thread to `agent` under `client`'s authority (none: the
 * owner's own): one a thread, agent and authority, its key the triple's digest, so no index
 * finds it.
 */
export function mailConversation(agent: string, thread: string, client: string | null):
    string {
  return MAIL_CONVERSATION + sha256Hex(
    `tinyassets-mail-conversation\0${agent}\0${thread}\0${client ?? ""}`)
    .slice(0, CONVERSATION_ID_CHARS - MAIL_CONVERSATION.length);
}

/** A run's input: well-formed text, at least a character; its size is the door's bound. */
function runText(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0 || /\p{Cs}/u.test(value)) {
    throw new Refusal("invalid", `${what} is well-formed text`);
  }
  return value;
}

/** A move's place and key (`MoveRequest`'s): a kind of place, a key, or both; never neither. */
function movedOf(r: Readonly<Record<string, unknown>>): Moved {
  const place = PLACE_KINDS.find((kind) => kind === r["place"]) ?? null;
  if ((r["place"] !== undefined && place === null) || (place === null && r["key"] !== true)) {
    throw new Refusal("invalid", `a move names a place (${PLACE_KINDS.join(", ")}), a key, ` +
                      "or both");
  }
  return { place, key: r["key"] === true };
}

/**
 * A platform door's call checked, and refused while a restore holds the owner: the hold the
 * bind step skips for the platform's class (`probeRunMove`).
 */
function unrestored<R>(o: Pick<RunsDoorNeeds, "storage">, door: Door<R, "reserved">):
    Call<R, "reserved"> {
  const call = door.check();
  refuseRestoring(o.storage);
  return call;
}

/**
 * A run door's wait: none when omitted, else at most `RUN_WAIT_MS`. A longer one is served at
 * the bound, never refused: a client may list the tools from before the bound was lowered
 * (Claude's and ChatGPT's connectors cache the list) and ask the old one.
 */
function waitOf(value: unknown): number {
  if (value === undefined) {
    return 0;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Refusal("invalid", "wait_ms is a whole number of ms, 0 or more");
  }
  return Math.min(value, RUN_WAIT_MS);
}

const SEND_ID = /^[A-Za-z0-9_-]+$/;

/** A request's retry key: the caller and its send id, hashed, so a retry is the same run. */
function requestKey(client: string | null, sendId: unknown): string {
  if (typeof sendId !== "string" || !SEND_ID.test(sendId)) {
    throw new Refusal("invalid", "client_send_id is letters, digits, - and _");
  }
  return sha256Hex(`${client ?? OWNER}\0${sendId}`);
}

/** A message to an agent: a run in a conversation, new or continued (`agentSubmit`). */
export interface SubmitRequest {
  readonly message: string;
  readonly client_send_id: string;
  readonly agent_id?: string;
  readonly conversation_id?: string;
  readonly wait_ms?: number;
}
/** A launch of an agent: now, at a time, or on a cron (`agentRun`). */
export interface LaunchRequest {
  readonly agent: string;
  readonly input: string;
  readonly at?: number;
  readonly cron?: string;
  readonly due_s?: number;
}
/** A run or a schedule, by its id, exactly one of the two (`agentStatus`, `agentCancel`). */
export interface RunRequest {
  readonly run_id?: string;
  readonly schedule_id?: string;
}
/** The owner's "Move to…" of one waiting run (`runMove`): to a place, onto a key, or both. */
export interface MoveRequest {
  readonly run_id: string;
  readonly place?: string;
  readonly key?: boolean;
}
/** What a run door answers: the run as it stands. */
export type RunView = RunReceipt;
/** What a run door the owner's app moves runs from answers: the run and the owner's choices. */
export type RunChosen = RunReceipt & Choices;
/**
 * The runner's report (`runEvents`): its new frames, its end once the CLI exited, and its
 * clock when it posted them (`syncStart`).
 */
export interface EventsRequest {
  readonly frames: PostedFrame[];
  readonly end?: { readonly exit_code: number | null };
  readonly sent_at?: number;
}
export interface RunListRequest {
  readonly before?: number;
  readonly limit?: number;
}
/**
 * One of the owner's agents, whose next run's model is read (`agentModel`), and the input that
 * run would take, which its place depends on (a vendor's own agent takes one it can hand over).
 */
export interface ModelRequest {
  readonly agent_id: string;
  readonly message?: string;
}
/**
 * A past run in the caller's list: its receipt without its result (its own door's), and the
 * owner's choices for it.
 */
export type RunListed = Omit<RunReceipt, "result" | "limit"> & Choices &
  { readonly seq: number };

// -- THE DOORS: the `runs` rows' handlers (`owner/doors.json`) ------------------------------------
//
// Each door's body, which the object's runner (`owner-do.ts`, `#call`) hands what its
// doors reach (`RunsDoorNeeds`) once the row's steps held: the bind, the account, the scope
// and the fields.
//
// A run door starts, reads or cancels a run. Starting one is two units around the agent's
// file read: the first checks the call and reads what it asks; then `agent.json` is read
// (its bytes may cross to `FILES`); then one unit binds the call again and admits the run
// whole (`Launcher.launch`), so nothing between the two can widen what the admission saw. A run's
// own MCP door never converses (`RUN_STARTS_NONE`): work between agents is mail. It may
// launch and schedule its owner's agents, and read and cancel runs and schedules, as its
// initiator: an owner-started or scheduled run as the owner, a client's run as that client,
// held to that client's grant; whatever it launches runs unattended.

/**
 * Who starts a run: the owner, or a client, with its stamp and origin. A run's own launch
 * is its initiator's: the owner's for an owner-started or scheduled run, else the stamp
 * its client's run holds, for the agent it launches.
 */
function initiated(binding: Binding, account: Account, agent: string):
    { initiator: "owner" | "client"; stamp: Stamped | null; origin: Origin | null } {
  if (account.run !== null) {
    const stamp = account.run.stamp;
    return stamp === null || account.origin === null
      ? { initiator: "owner", stamp: null, origin: null }
      : { initiator: "client", origin: account.origin, stamp: { ...stamp, agent } };
  }
  if (account.origin === null || account.grant === null) {
    return { initiator: "owner", stamp: null, origin: null };
  }
  return { initiator: "client", origin: account.origin,
           stamp: { client: account.origin.client, generation: account.grant.generation,
                    authenticated_at: binding.authenticated_at ?? null, agent } };
}

/**
 * What the `runs` doors reach: the runs, and the launcher that starts, waits on and cancels
 * them; the tier numbers a launch is held to, and the storage a restore's hold is read from,
 * which the platform's move is held to; the runners' events (their posts held at once,
 * their placed replies, the app sockets they go to); and the sandbox Worker the line's ring
 * reaches.
 */
export interface RunsDoorNeeds extends Pick<DoorUnits, "door" | "synced" | "sync">,
                                       Pick<ObjectReads, "gone" | "sandbox" | "storage"> {
  readonly runs: Runs;
  readonly launcher: Pick<Launcher, "beginReply" | "cancel" | "chosen" | "launch" | "move"
    | "readAgent" | "seeded" | "settledWithin" | "withReply">;
  readonly admission: { numbers(): Tiers };
  readonly bodies: Pick<Bodies, "release" | "send">;
  readonly posts: Pick<PostGate, "enter" | "leave">;
  readonly relay: Pick<Relay, "relay" | "settled">;
}

/** The `runs` doors' handlers, by door. */
export const runsDoors = Object.freeze({
  /**
   * A message to one of the owner's agents (`converse`): a run in a new conversation, or in
   * one of the caller's own (`conversation_id`), resuming its engine's session. A retry with
   * the same `client_send_id` is the same run. Waits up to `wait_ms` for the run to settle,
   * then answers the run as it stands; its status is `agentStatus`'s.
   */
  async agentSubmit(o: RunsDoorNeeds, door: Door<SubmitRequest>): Promise<RunView> {
    const asked = await o.door(() => {
      const { account, r, agent } = door.check();
      const client = account.origin?.client ?? null;
      return { agent, client, prompt: runText(r["message"], "a message"),
               waitMs: waitOf(r["wait_ms"]),
               conversation: (r["conversation_id"] ?? null) as string | null,
               request: requestKey(client, r["client_send_id"]) };
    });
    await o.launcher.seeded();
    const read = await o.launcher.readAgent(asked.agent);
    const run = await o.launcher.launch(read, () => {
      const { account, binding } = door.check();
      return { ...initiated(binding, account, asked.agent),
               agent: asked.agent, conversation: asked.conversation, request: asked.request,
               tiers: o.admission.numbers(), unattended: false, due: null,
               prompt: asked.prompt, mail: null };
    });
    return fittedRun(await o.launcher.settledWithin(run, asked.waitMs, asked.client));
  },
  /**
   * A launch of one of the owner's agents on an input (`run_start`), in a fresh conversation
   * of its own: now, or as a schedule of the `runs` lane, at a time (`at`) or at each time a
   * cron names (`cron`). A schedule's run is unattended: its source must allow that
   * (ADR-033 decision 3). An agent answers mail by being mailed itself (`roomPost`).
   */
  async agentRun(o: RunsDoorNeeds, door: Door<LaunchRequest>): Promise<RunView | RunSchedule> {
    const asked = await o.synced(() => {
      const { account, binding, r, agent } = door.check();
      const input = runText(r["input"], "an input");
      const client = account.origin?.client ?? null;
      const at = door.request.at ?? null;
      const cron = door.request.cron ?? null;
      const dueS = door.request.due_s ?? null;
      if (at === null && cron === null) {
        if (dueS !== null && !whole(dueS, 1)) {
          throw new Refusal("invalid", "due_s is a whole number of seconds after the launch");
        }
        return { now: true as const, agent, input, client, dueS };
      }
      const { stamp, origin } = initiated(binding, account, agent);
      return { now: false as const, schedule: o.runs.schedule({
        agent, input, at, cron, due_s: dueS, stamp, origin }, clock()) };
    });
    if (!asked.now) {
      return asked.schedule;
    }
    await o.launcher.seeded();
    const read = await o.launcher.readAgent(asked.agent);
    const run = await o.launcher.launch(read, () => {
      const { account, binding } = door.check();
      // A run's own launch has no person at it: unattended, as a schedule's run is.
      return { ...initiated(binding, account, asked.agent),
               agent: asked.agent, conversation: null, request: null,
               tiers: o.admission.numbers(), unattended: account.run !== null,
               due: asked.dueS === null ? null : clock() + asked.dueS,
               prompt: asked.input, mail: null };
    });
    return fittedRun(await o.launcher.settledWithin(run, 0, asked.client));
  },
  /**
   * A run of the caller's, from its receipt, with the owner's choices for it
   * (`Launcher.chosen`); or a schedule of the caller's.
   */
  async agentStatus(o: RunsDoorNeeds, door: Door<RunRequest>):
      Promise<RunChosen | RunSchedule> {
    const found = await o.door(() => {
      const { account, r } = door.check();
      const client = account.origin?.client ?? null;
      if (("run_id" in r) === ("schedule_id" in r)) {
        throw new Refusal("invalid", "a status names a run_id or a schedule_id");
      }
      return "run_id" in r ? { client, run: o.runs.receipt(r["run_id"], client) }
        : { schedule: o.runs.scheduleView(r["schedule_id"], client) };
    });
    if ("schedule" in found) {
      return found.schedule;
    }
    const [run] = await o.launcher.chosen([found.run], found.client);
    return fittedRun(run!);
  },
  /**
   * Cancel a run of the caller's: marked, its CLI stopped through the sandbox; it settles
   * `failed` (`cancelled`) from the runner's end, or `unknown` if the runner is lost. Or a
   * schedule of the caller's removed. A settled run cancels nothing.
   */
  async agentCancel(o: RunsDoorNeeds, door: Door<RunRequest>):
      Promise<RunView | { schedule_id: string; cancelled: true }> {
    const found = await o.synced(() => {
      const { account, r } = door.check();
      const client = account.origin?.client ?? null;
      if (("run_id" in r) === ("schedule_id" in r)) {
        throw new Refusal("invalid", "a cancel names a run_id or a schedule_id");
      }
      if ("schedule_id" in r) {
        return { schedule: o.runs.unschedule(r["schedule_id"], client).schedule_id };
      }
      const run = o.runs.receipt(r["run_id"], client).run_id;
      return { run, client, live: o.runs.cancel(run, clock()) };
    });
    if ("schedule" in found) {
      return { schedule_id: found.schedule, cancelled: true };
    }
    if (found.live !== null) {
      await o.launcher.cancel(found.live);
    }
    return o.door(() => fittedRun(o.runs.receipt(found.run, found.client)));
  },
  /**
   * The owner's "Move to…" of one run that waits for a place (ADR-040 decision 2: "that run,
   * once"), in their session: its turn taken now, at the place named and, with `key`, on a
   * connected key once no plan can take it (`Moved`). Answers the run as it stands: placed
   * and started, or waiting again as it waited; only that a move placed it is kept
   * (`runs.moved`).
   */
  async runMove(o: RunsDoorNeeds, door: Door<MoveRequest, "session">): Promise<RunChosen> {
    const asked = await o.door(() => door.within(({ r }) => {
      const moved = movedOf(r);
      return { run: o.runs.movable(r.run_id), moved };
    }));
    await o.launcher.move(asked.run, asked.moved, () => {
      door.check();
    });
    const [run] = await o.launcher.chosen([await o.door(() => o.runs.receipt(asked.run, null))],
                                          null);
    return fittedRun(run!);
  },
  /**
   * The platform's "This run" for a canary owner's run that waits for a key it offered
   * (`canary.move`, `doors/src/operator.ts`, which takes it only for an owner the control
   * record names a canary owner), and for no other wait (`Runs.keyOffered`: one waiting for
   * room, a preference or a pinned plan is the owner's alone to move), refused
   * `run_not_movable` otherwise: its turn taken now onto a connected key, as the owner's
   * own move onto a key is (`Moved`), so the place rules see no other caller, and its launch is
   * admitted as every one is (`Runs.admit`: none while the owner is not admitted). Its class
   * skips the bind step's restore hold, so it holds that itself, as the owner's own move is
   * held: no move while a restore holds the owner. Both checks run again in the admission's
   * unit, so a run whose wait changed after the door read it is refused there. Answers where
   * the run went.
   */
  async probeRunMove(o: RunsDoorNeeds, door: Door<DoorRequests["probeRunMove"], "reserved">):
      Promise<{ run_id: string; state: string; place: string | null }> {
    const run = await o.door(() => o.runs.keyOffered(unrestored(o, door).r["run_id"]));
    await o.launcher.move(run, { place: null, key: true }, () => {
      o.runs.keyOffered(unrestored(o, door).r["run_id"]);
    });
    const moved = await o.door(() => o.runs.receipt(run, null));
    return { run_id: moved.run_id, state: moved.state, place: moved.place };
  },
  /**
   * The runner's report for its run (`EventsRequest`), on the egress host by the egress
   * token and the run its path names: each new frame read by the run's record (its session
   * id, result and error kept), relayed to the app sockets on the run's conversation, and
   * never committed; the batch renews the lease (the runner's heartbeat); the runner's
   * `end` settles the run.
   */
  async runEvents(o: RunsDoorNeeds, door: Door<EventsRequest, "run">):
      Promise<{ accepted: number; settled: string | null }> {
    // A reply this batch's settle would post, past `PLACE_BYTES`, is placed in R2 first, in
    // the gate's own first unit (ADR-035): the settle's unit then posts it by reference, so a
    // crash between leaves only an orphan upload for the sweep, never a lost reply.
    const placing = await o.door(() => {
      // At most `EVENTS_IN_FLIGHT` posts held at once, whatever the tier: one more is
      // refused before anything is written, and its runner posts it again.
      o.posts.enter();
      try {
        const call = door.check();
        const lease = call.lease!;
        const r = eventsRequest(call.r);
        const reply = o.runs.answering(call.binding.run, lease, r.frames, r.end);
        return reply === null || utf8Bytes(reply.result) <= PLACE_BYTES ? null
          : { placing: o.launcher.beginReply(reply) };
      } catch (error) {
        o.posts.leave();
        throw error;
      }
    });
    let placed: Placed | null = null;
    try {
      placed = placing?.placing == null ? null : await o.bodies.send(placing.placing);
      const done = await o.door(() => {
        const call = door.check();
        const lease = call.lease!;
        const r = eventsRequest(call.r);
        // Another batch landed between the units (a runner's retry): the reply this settle
        // would post is not the one placed, so the batch is posted again, never dropped. A
        // reply whose writer's files refused it (no placing) settles with a notice instead.
        const reply = o.runs.answering(call.binding.run, lease, r.frames, r.end);
        if (reply !== null && utf8Bytes(reply.result) > PLACE_BYTES
            && !placedAs(placed, reply.result)
            && !(placing !== null && placing.placing === null)) {
          throw new Refusal("events_raced", EVENTS_RACED);
        }
        return { run: call.binding.run, ...o.launcher.withReply(placed, () =>
          o.runs.events(call.binding.run, lease, r.frames, r.end, r.sent, clock())) };
      });
      o.relay.relay(done.conversation, done.frames);
      if (done.settled !== null) {
        o.relay.settled(done.run);
        await o.sync();
      }
      return { accepted: done.frames.length, settled: done.settled };
    } finally {
      await o.bodies.release(placed);
      o.posts.leave();
    }
  },
  /**
   * The caller's past runs, newest first, a page at a time (`before`, the last page's
   * `next`): the owner's every run, an outside client's its own alone, as their receipts show
   * them (the result is the run's own door's, `agentStatus`).
   */
  async runList(o: RunsDoorNeeds, door: Door<RunListRequest>):
      Promise<{ runs: RunListed[]; next: number | null }> {
    const listed = await o.door(() => {
      const { account, r } = door.check();
      const client = account.origin?.client ?? null;
      return { client, ...o.runs.list(client, r["before"], r["limit"]) };
    });
    return { runs: await o.launcher.chosen(listed.runs, listed.client), next: listed.next };
  },
  /**
   * Which model the owner's own next run of one of its agents would be given, attended and
   * unattended (`Runs.preview`), from its `agent.json` and ranking as its admission reads them.
   * A read: no notice is told and nothing is refused but the agent's read.
   */
  async agentModel(o: RunsDoorNeeds, door: Door<ModelRequest>):
      Promise<{ attended: ModelPreview; unattended: ModelPreview }> {
    const asked = await o.door(() => {
      const { r } = door.check();
      return { agent: agentId(r["agent_id"]),
               prompt: "message" in r ? runText(r["message"], "a message") : "" };
    });
    const read = await o.launcher.readAgent(asked.agent);
    return o.door(() => {
      door.check();
      return o.runs.preview(asked.agent, read.file, read.ranking, read.sources,
                            carriesHooks(read.hooks), asked.prompt, clock());
    });
  },
  /**
   * The platform's line rang this owner (slice S; `sandbox/src/slots.ts`, through the doors
   * Worker's ring consumer): a sandbox freed, so each run waiting for one starts again
   * through its whole admission, oldest first (`held = 'line'` cleared). It takes no binding
   * and grants nothing, and answers how many were held: the doors reach it only through the
   * binder's `sandboxRungBy`, from a message of the ring queue's batch, which only the sandbox
   * Worker puts, and drop that answer. If no work still needs this turn, release
   * the observed registration so the next owner is rung.
   * An erased or erasing owner does nothing (its erasure takes it out of the line).
   */
  async sandboxRung(o: RunsDoorNeeds, door: Door<undefined, "none">):
      Promise<{ waiting: number }> {
    if (o.gone()) {
      return { waiting: 0 };
    }
    const waiting = await o.door(() => o.runs.sandboxRung());
    await o.sync();
    if (waiting === 0) {
      // Observe before checking for new work. Registration after the check
      // invalidates the ticket even when the owner's FIFO position is unchanged.
      const ticket = await o.sandbox.waitTicket();
      if (ticket !== null && await o.door(() => !o.gone() && !o.runs.needsSandboxTurn())) {
        await o.sandbox.unwait(ticket);
      }
    }
    return { waiting };
  },
});
