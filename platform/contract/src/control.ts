/**
 * The platform's control record: one record, `c:control`, in a KV namespace of its own
 * (`CONTROL`), which the founder edits with no deploy. The doors read it on every outside and
 * owner call, and hand the record read fresh in the binding (`doors/src/binder.ts`,
 * `withAccount`); the owner's object at a code-mode script's tool
 * calls and its lanes' passes (`owner/src/control-gate.ts`); the sandbox Worker once per start
 * and once per look (`sandbox/src/control.ts`); and a first deploy writes it closed
 * (`deploy/deploy.ts`). Each reads it here, by this module's key, parse and gates, and
 * nowhere else.
 *
 * **When it can't be read, or reads malformed** (the founder's call 13, 2026-11-21, and the
 * founder's answer of 2026-11-29 to review 6102040904, "Keep last copy + page", recorded in
 * `docs/decisions/untangle-2026-11/control-last-good.md`): a reader serves its last good copy,
 * of any age, kept by the keeper it hands (`ControlKeeper`), and refuses only the acts that
 * need the record fresh (`FRESH_ONLY`). A malformed record is read a part at a time
 * (`servedOf`): each gate and switch it holds readable applies, a close as much as an open, and
 * each it does not reads closed, so a kill flip beside a bad part takes effect and no stale
 * open copy stands in for a gate or switch the operator wrote; each number it does not hold
 * readable is the copy's. A text that is no record at all (not JSON, or too long) holds no part
 * to read, so the copy serves whole, its gates as they were, as in an outage. Every such read
 * is logged, and the doors' clock pages the founder (`doors/src/control.ts` `controlWatch`).
 *
 * It holds:
 * - **the gates:** `outside`, the outside kill switch; `ordinary`, the maintenance gate (all
 *   owners, the `canary` owners only, or none); `inbound`, the hooks gate (`/hooks/inbound`
 *   serves nothing unless it is on);
 * - **the tier numbers** (`tiers`, ADR-034 decision 8);
 * - **each source's vendor sign-in switch** (`signins`), or every one off;
 * - **the sandbox's platform numbers**.
 *
 * Every field but the gates is optional. A record any part of which is malformed, or that
 * holds a key no reader knows, is never read fresh (`read`): the kit writes only a record
 * read whole (`controlOf`), and a reader names each part it could not read. A flip reaches
 * every location within KV's 60 s; no revoke depends on it.
 */

import { keyed, object, whole } from "./checks.ts";
import { Refusal } from "./refusal.ts";
import { principal, SOURCE_ID } from "./text.ts";

/** The record's key in its namespace. */
export const CONTROL_KEY = "c:control";
/** Canary owners the maintenance gate admits; far past a real canary. */
const MAX_CANARY = 100;

/** The outside gate's refusal, a 503 at the doors. */
export const OUTSIDE_OFF = "outside access is switched off";
/** The maintenance gate's refusal, a 503 at the doors. */
export const MAINTENANCE = "TinyAssets is in maintenance";
/**
 * The maintenance gate's refusal of an owner it does not admit while it admits the canary
 * owners: on the live stage every account but the stage accounts (d3 §H), and on production
 * every account from the cutover's opening to the canary owners until it opens to all
 * (`deploy/checklist.md`). So it names no account and no host: true on either.
 */
export const CANARY_ONLY = "this account can't use TinyAssets here yet: it is open only to " +
  "its test accounts right now, so sign in with one of them or try again later";

export const TIER_NAMES = Object.freeze(["free", "paid"] as const);
export type TierName = (typeof TIER_NAMES)[number];
/** The tier of an owner whose plan names none (the owner's schema's default). */
export const DEFAULT_TIER: TierName = "free";

/**
 * The most live runs the owner's object holds, and so the most sandboxes any tier record may
 * give (a lease is opened only for a live run or sign-in): what the owner-bound guard costs
 * the owner's database for. A frozen bound, which the owner's schema spells (the frozen-bounds
 * guard holds them equal). The sandbox template's run pool is this many users
 * (`sandbox/template/image.ts`).
 */
export const RUNS_CEILING = 1000;
/**
 * The most storage a tier record may give, in bytes, about 0.5 TB: the owner's archive fence
 * rows less one (`owner/src/segments.ts`, `ARCHIVE_SEGMENTS_MAX`), each a sealed segment's
 * least bytes (`SEGMENT_LEAST_BYTES`, 8 MiB), which the owner's limits audit holds equal. A
 * larger tier needs larger segments first (compaction): a redesign, recorded in
 * `limits-audit.md`.
 */
export const TIER_STORAGE_MAX = 59_605 * 8 * 1024 * 1024;

export interface TierNumbers {
  /**
   * Simultaneous sandboxes (ADR-040 decision 6): one an authority whose work is live, the
   * owner's own and each outside client's. Runs that join a live sandbox count none.
   */
  readonly sandboxes: number;
  /** Storage, in bytes. */
  readonly storage_bytes: number;
}

/**
 * Each tier's simultaneous sandboxes and storage, which the founder edits with no deploy
 * (free 5 sandboxes and 25 GB, paid 10 and 250 GB: founder, 2026-11-02, counted as sandboxes
 * 2026-11-28). No number is in code: a record without them refuses every run, never a
 * default.
 */
export type Tiers = Readonly<Record<TierName, TierNumbers>>;

/** The sandbox's numbers (`sandbox/src/control.ts`). */
export interface SandboxCeilings {
  /**
   * How long one sandbox may run before it is paused and resumed (Hobby's 1 hour, Pro's 24):
   * the vendor plan's own ceiling, which raising needs the plan raised first, or E2B refuses.
   */
  readonly runtime_ceiling_s: number;
  /** How many sandboxes the E2B team may run at once (Hobby 10, Pro 100 and more with add-ons). */
  readonly concurrency_ceiling: number;
  /**
   * How long before the runtime ceiling a renewal looks for a moment its CLIs are quiet: the
   * founder's choice of how long a turn may run on before a renewal cuts into it.
   */
  readonly renewal_window_s: number;
}

/** The record, parsed exactly. */
export interface Control {
  readonly outside: "on" | "off";
  readonly ordinary: "all" | "canary" | "none";
  readonly canary: readonly string[];
  readonly inbound: boolean;
  /** The tier numbers; null when the record holds none, and every run is then refused. */
  readonly tiers: Tiers | null;
  /**
   * The sandbox's numbers (the founder's rule of 2026-11-03), which the sandbox
   * Worker reads at each start: null when the record holds none, and it then starts nothing.
   */
  readonly sandbox: SandboxCeilings | null;
  /**
   * Each source's vendor sign-in, on or off, by source id: a source the record
   * does not name takes its record's verdict on the vendor's terms for hosted use
   * (`sources/src/signin.ts`, `signinsOn`). Null when the record names none; `false`, every
   * source's off, whatever its verdict: what a `signins` that does not read serves (`servedOf`).
   */
  readonly signins: Readonly<Record<string, boolean>> | false | null;
}

/**
 * The record as read: there and read whole, with the text it was read from; kept (served not
 * fresh, the record served first read at `read_at`, ms: the namespace could not be read,
 * `malformed` null, or held a text that is no record, `malformed` `"record"`, each the copy
 * served whole; or the record read malformed, `malformed` naming each part it did not hold
 * readable); missing; malformed (a text that is no record, not JSON or too long, and no copy
 * kept); or unreadable (an outage, with no copy kept). The gates tell them apart; all but the
 * first two are logged, and `kept` too.
 */
export type ControlRead =
  | { readonly kind: "read"; readonly control: Control; readonly text: string }
  | { readonly kind: "kept"; readonly control: Control; readonly read_at: number;
      readonly malformed: readonly string[] | "record" | null }
  | { readonly kind: "missing" }
  | { readonly kind: "malformed" }
  | { readonly kind: "unreadable" };

/** What the record is read from: its namespace, as each Worker binds it (`CONTROL`). */
export type ControlStore = Pick<KVNamespace, "get">;

/**
 * The most bytes the record's text may hold: what each reader's kept copy is costed for (the
 * owner's database bound, `owner/guards/owner-bound.test.ts`), far past any record (a hundred
 * canary owners and every source's switch take a few KiB). A longer text is malformed.
 */
export const CONTROL_TEXT_MAX = 64 * 1024;

/** The record's text as a reader last read it well formed, and when it first read that text. */
export interface Kept {
  readonly text: string;
  /** Epoch ms. */
  readonly read_at: number;
}

/**
 * Where a reader keeps its last good copy of the record: the record it last served, which
 * `readControl` writes at every read that finds one (a malformed record's as served, its
 * readable gates in it) and reads when the namespace can't be read or the record reads
 * malformed. Each reader hands its own:
 * the doors the isolate's memory and the location's cache (`doors/src/control.ts`), the
 * owner's and the sandbox's objects their own SQLite (`SqlKeeper`). Neither shares KV's
 * backend, as R2 or a second namespace would.
 */
export interface ControlKeeper {
  /** The copy kept, or null when none is. */
  kept(): Kept | null | Promise<Kept | null>;
  /**
   * `text`, a record read whole or served at `at`, kept: written only when it is not the copy
   * kept, and whether it was. Null, a read that found no record, drops the copy.
   */
  keep(text: string | null, at: number): boolean | Promise<boolean>;
}

/**
 * A keeper in an object's own SQLite (the owner's and the sandbox's): one row of its table
 * `control_kept` (`only`, `text`, `read_at`), which each object's own migrations make.
 */
export class SqlKeeper implements ControlKeeper {
  readonly #sql: Pick<SqlStorage, "exec">;

  constructor(sql: Pick<SqlStorage, "exec">) {
    this.#sql = sql;
  }

  kept(): Kept | null {
    const row = this.#sql.exec<{ text: string; read_at: number }>(
      "SELECT text, read_at FROM control_kept").toArray()[0];
    return row === undefined ? null : { text: row.text, read_at: row.read_at };
  }

  /**
   * As `ControlKeeper.keep`. Whether it wrote matters here: a change is what rings a run held
   * for a place or a room (the owner's triggers on `control_kept`), which the owner's keep
   * marks the owner changed for (`owner/src/control-gate.ts` `keepControl`).
   */
  keep(text: string | null, at: number): boolean {
    if ((this.kept()?.text ?? null) === text) {
      return false;
    }
    if (text === null) {
      this.#sql.exec("DELETE FROM control_kept");
    } else {
      this.#sql.exec("INSERT INTO control_kept (only, text, read_at) VALUES (1, ?, ?) " +
                       "ON CONFLICT (only) DO UPDATE SET text = excluded.text, " +
                       "read_at = excluded.read_at", text, at);
    }
    return true;
  }
}

/**
 * The acts a record served not fresh (`kept`) never admits, each by the words its refusal
 * names it in: each opens something that outlasts the outage or the bad write, on a record
 * that may have changed since the copy, or beside a part the bad write left unread, so it
 * waits for the record read whole. Writing the record's own numbers into another reader's
 * lasting state is the other such act: a read that is not fresh hands none (`freshRecord`).
 * Everything else runs on the record served.
 */
export const FRESH_ONLY = Object.freeze({
  /** An outside client's new authorization (`doors/src/authorize.ts`). */
  authorization: "a new authorization",
  /** A new owner's first admit, at its first sign-in (`doors/src/authorize.ts`). */
  admit: "a first sign-in",
  /** A new API key (`doors/src/app.ts`). */
  key: "a new API key",
  /** A vendor sign-in started under its source's switch (`owner/src/signins.ts`). */
  signin: "a vendor sign-in",
});
export type FreshAct = keyof typeof FRESH_ONLY;

/** The temporary refusal of `act` while the record can't be read fresh: a 503 to retry. */
export function staleRefusal(act: FreshAct): Refusal {
  return new Refusal("unavailable", `${FRESH_ONLY[act]} needs the platform's control record ` +
                     "read fresh, and it can't be read just now");
}

/** `act` refused when `read` is a kept copy (`staleRefusal`); any other read is the gates'. */
export function requireFresh(read: ControlRead, act: FreshAct): void {
  if (read.kind === "kept") {
    throw staleRefusal(act);
  }
}

/** The record's key for each of the sandbox's numbers, which it holds all or none of. */
const SANDBOX_KEYS = Object.freeze({
  runtime_ceiling_s: "sandbox_runtime_ceiling_s",
  concurrency_ceiling: "sandbox_concurrency_ceiling",
  renewal_window_s: "sandbox_renewal_window_s",
} as const satisfies Record<keyof SandboxCeilings, string>);
/**
 * Every key the record may hold but the sandbox's numbers': the gates', which it always holds,
 * and the optional rest.
 */
const KEYS: readonly string[] = Object.freeze(["canary", "inbound", "ordinary", "outside",
                                               "tiers", "signins"]);

/** The tier numbers exactly, or `invalid`. */
export function parseTiers(value: unknown): Tiers {
  if (!keyed(value, ["free", "paid"])) {
    throw new Refusal("invalid", "the tier record names free and paid");
  }
  const numbers = (tier: unknown): TierNumbers => {
    if (!keyed(tier, ["sandboxes", "storage_bytes"])) {
      throw new Refusal("invalid", "a tier is its sandboxes and its storage_bytes");
    }
    const { sandboxes, storage_bytes: bytes } = tier;
    if (!whole(sandboxes, 1, RUNS_CEILING) || !whole(bytes, 1, TIER_STORAGE_MAX)) {
      throw new Refusal("invalid", `a tier's sandboxes are 1 to ${RUNS_CEILING}, its storage ` +
                                   `whole bytes up to ${TIER_STORAGE_MAX}`);
    }
    return Object.freeze({ sandboxes, storage_bytes: bytes });
  };
  return Object.freeze({ free: numbers(value["free"]), paid: numbers(value["paid"]) });
}

/** The sandbox's three numbers checked: positive whole numbers, the window under the ceiling. */
function sandboxCeilings(runtime: unknown, concurrency: unknown,
                         window: unknown): SandboxCeilings {
  if (!whole(runtime, 1) || !whole(concurrency, 1) || !whole(window, 1) || window >= runtime) {
    throw new Error("the sandbox numbers are positive whole numbers, the renewal window " +
                    "shorter than the runtime ceiling");
  }
  return Object.freeze({ runtime_ceiling_s: runtime, concurrency_ceiling: concurrency,
                         renewal_window_s: window });
}

/** The hooks gate's part, as a malformed read names it unread (`inboundGate`). */
const INBOUND = "inbound";

/** The maintenance gate closed to all, as a gate that does not read is. */
const ADMITS_NONE = Object.freeze({ ordinary: "none", canary: Object.freeze([]) } as const);

/** The record a text serves (`servedOf`), and each part it did not hold readable. */
export interface Served {
  readonly control: Control;
  /** Empty when the record read whole; else each part, or unknown key, that did not read. */
  readonly unread: readonly string[];
}

/** The maintenance gate, `ordinary` with its `canary` owners, or undefined when it doesn't read. */
function maintenanceOf(ordinary: unknown, canary: unknown):
    Pick<Control, "ordinary" | "canary"> | undefined {
  return (ordinary === "all" || ordinary === "canary" || ordinary === "none")
      && Array.isArray(canary) && canary.length <= MAX_CANARY
    ? { ordinary, canary: Object.freeze(canary.map(principal)) } : undefined;
}

/** The sandbox's numbers: none when the record holds none of the three, undefined if some. */
function sandboxOf(value: Record<string, unknown>): SandboxCeilings | null | undefined {
  const { runtime_ceiling_s: runtime, concurrency_ceiling: concurrency,
          renewal_window_s: window } = SANDBOX_KEYS;
  const parts = [value[runtime], value[concurrency], value[window]];
  return parts.every((part) => part === undefined) ? null
    : parts.every((part) => part !== undefined) ? sandboxCeilings(parts[0], parts[1], parts[2])
    : undefined;
}

/** Each source's sign-in switch by its id, none when the record names none, or every one off. */
function signinsOf(signins: unknown): Control["signins"] | undefined {
  return signins === undefined ? null : signins === false ? false
    : object(signins) && Object.entries(signins).every(([id, on]) => SOURCE_ID.test(id)
                                                        && typeof on === "boolean")
    ? Object.freeze({ ...(signins as Record<string, boolean>) }) : undefined;
}

/** How much of a key the record holds and nothing reads is shown in what it names unread. */
const UNREAD_KEY_SHOWN = 64;

/**
 * The record `value` serves, each part read on its own (`servedOf`), or null when it is no
 * record (not a JSON object).
 */
function partsOf(value: unknown, copy: Control | null): Served | null {
  if (!object(value)) {
    return null;
  }
  const sandboxKeys: readonly string[] = Object.values(SANDBOX_KEYS);
  const unread = Object.keys(value)
    .filter((key) => !KEYS.includes(key) && !sandboxKeys.includes(key))
    .map((key) => `key ${JSON.stringify(key.slice(0, UNREAD_KEY_SHOWN))}`);
  /** The part `read` gives, or `otherwise` when it gives none or throws, the part named unread. */
  const part = <T>(name: string, read: () => T | undefined, otherwise: T): T => {
    let got: T | undefined;
    try {
      got = read();
    } catch {
      got = undefined;
    }
    if (got === undefined) {
      unread.push(name);
      return otherwise;
    }
    return got;
  };
  const outside = part("outside", () => value["outside"] === "on" || value["outside"] === "off"
    ? value["outside"] : undefined, "off" as const);
  const { ordinary, canary } = part("maintenance",
                                    () => maintenanceOf(value["ordinary"], value["canary"]),
                                    ADMITS_NONE);
  const inbound = part(INBOUND, () => typeof value["inbound"] === "boolean"
    ? value["inbound"] : undefined, false);
  const tiers = part("tiers", () => value["tiers"] === undefined ? null
    : parseTiers(value["tiers"]), copy?.tiers ?? null);
  const sandbox = part("sandbox", () => sandboxOf(value), copy?.sandbox ?? null);
  const signins = part("signins", () => signinsOf(value["signins"]), false as const);
  return { control: { outside, ordinary, canary, inbound, tiers, sandbox, signins },
           unread: Object.freeze(unread) };
}

/** The record parsed exactly, or null when it is anything else. */
export function parseControl(value: unknown): Control | null {
  const served = partsOf(value, null);
  return served !== null && served.unread.length === 0 ? served.control : null;
}

/** The value `text` holds, or undefined when it is longer than `CONTROL_TEXT_MAX` or not JSON. */
function valueOf(text: string): unknown {
  if (new TextEncoder().encode(text).byteLength > CONTROL_TEXT_MAX) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The record from its text, parsed exactly, or null when it is anything else: longer than
 * `CONTROL_TEXT_MAX`, not JSON, or out of shape. The kit's parser (it writes only a record
 * read whole) and the binding's.
 */
export function controlOf(text: string): Control | null {
  return parseControl(valueOf(text));
}

/**
 * The record `text` serves, each part read on its own, with the parts it did not hold
 * readable (none when it reads whole, as `controlOf`); null when it is no record at all:
 * longer than `CONTROL_TEXT_MAX`, not JSON, or not an object. Every reader's parser.
 * - **A gate** that does not read as one of its values reads closed: `outside` off, the
 *   maintenance gate (`ordinary` and its `canary`) admitting none, `inbound` off. So a close
 *   written beside a bad part always takes effect, and a stale open copy never stands in for
 *   a gate the operator wrote (Fact 8: a gate that can't be read is never taken as open).
 * - **The sign-in switches**, each an opening off by default, are read as a gate is: a
 *   `signins` that does not read switches every source off (`false`), never the copy's, so a
 *   switch turned off beside a typo is off.
 * - **The numbers** (the tiers, the sandbox's) that do not read are `copy`'s, the reader's last
 *   good copy (none with none kept): a schema move or a typo in one leaves the platform running
 *   on the numbers it ran on. A number opens nothing a gate closed: it sizes what the gates
 *   admit, a run past its tier waits, and the copy's are the operator's own last ones.
 * - **A key no reader knows** is named unread and otherwise left.
 */
export function servedOf(text: string, copy: Control | null): Served | null {
  return partsOf(valueOf(text), copy);
}

/** The record's text for `control`, as `controlOf` reads it back: what a served read keeps. */
function recordText(control: Control): string {
  const { outside, ordinary, canary, inbound, tiers, sandbox, signins } = control;
  return JSON.stringify({
    outside, ordinary, canary, inbound, ...tiers === null ? {} : { tiers },
    ...sandbox === null ? {} : Object.fromEntries(Object.entries(SANDBOX_KEYS).map(
      ([field, key]) => [key, sandbox[field as keyof SandboxCeilings]])),
    ...signins === null ? {} : { signins } });
}

/**
 * The record from its namespace, as read: read whole, its text kept in `keeper`; missing,
 * the copy dropped; malformed, served a part at a time over the copy (`servedOf`), the record
 * served kept; a text that is no record, or a namespace that throws, the copy `keeper` holds.
 * Never throws: with no copy, `malformed` or `unreadable`. A keeper that fails is reported and
 * is no copy: a good read stays good.
 */
export async function readControl(store: ControlStore,
                                  keeper: ControlKeeper): Promise<ControlRead> {
  let text: string | null;
  try {
    text = await store.get(CONTROL_KEY, { type: "text" });
  } catch (error) {
    return copyServed(keeper, { error });
  }
  if (text === null) {
    await keep(keeper, null, Date.now());
    return { kind: "missing" };
  }
  const fresh = servedOf(text, null);
  if (fresh === null) {
    return copyServed(keeper, null);
  }
  if (fresh.unread.length === 0) {
    await keep(keeper, text, Date.now());
    return { kind: "read", control: fresh.control, text };
  }
  const copy = await copyOf(keeper);
  const { control, unread } = servedOf(text, copy?.control ?? null)!;
  const served = recordText(control);
  const at = Date.now();
  await keep(keeper, served, at);
  console.error(`the control record is malformed (${unread.join(", ")} unread): its readable ` +
                "gates and switches apply, its unread ones are closed, its unread numbers " +
                `${copy === null ? "none, with no copy kept"
                  : `the copy's, first read at ${new Date(copy.read_at).toISOString()}`}; the ` +
                "acts that need it fresh are refused until it is mended");
  return { kind: "kept", control, read_at: copy?.text === served ? copy.read_at : at,
           malformed: unread };
}

/**
 * `text` kept in `keeper` as read at `at` (null drops its copy), a keeper that fails reported.
 * A served read keeps the time it served, so a read after it serves the same.
 */
async function keep(keeper: ControlKeeper, text: string | null, at: number): Promise<void> {
  try {
    await keeper.keep(text, at);
  } catch (error) {
    console.error("the control record's last good copy could not be kept", error);
  }
}

/** The copy `keeper` holds and the record it serves, or null with none (or a keeper failing). */
async function copyOf(keeper: ControlKeeper): Promise<(Kept & { control: Control }) | null> {
  let copy: Kept | null = null;
  try {
    copy = await keeper.kept();
  } catch (error) {
    console.error("the control record's last good copy could not be read", error);
  }
  const control = copy === null ? null : servedOf(copy.text, null)?.control ?? null;
  return copy === null || control === null ? null : { ...copy, control };
}

/**
 * The read when the namespace throws (`outage`) or holds a text that is no record (null): the
 * copy `keeper` holds, served whole, or with none `unreadable` or `malformed`.
 */
async function copyServed(keeper: ControlKeeper,
                          outage: { readonly error: unknown } | null): Promise<ControlRead> {
  const copy = await copyOf(keeper);
  const what = outage === null ? "no record (not a JSON object, or too long)" : "unreadable";
  const cause = outage === null ? [] : [outage.error];
  if (copy === null) {
    console.error(`the control record is ${what} and no copy is kept: every gate is closed`,
                  ...cause);
    return { kind: outage === null ? "malformed" : "unreadable" };
  }
  console.error(`the control record is ${what}: the copy first read at ${
    new Date(copy.read_at).toISOString()} is served whole, its gates as they were; the acts ` +
                "that need it fresh are refused", ...cause);
  return { kind: "kept", control: copy.control, read_at: copy.read_at,
           malformed: outage === null ? "record" : null };
}

/** The record a read gives the gates: as read, or as served (`kept`); null when it gives none. */
export function gating(read: ControlRead): Control | null {
  return read.kind === "read" || read.kind === "kept" ? read.control : null;
}

/**
 * Why the maintenance gate refuses `owner`, or null when it admits it: it admits every owner
 * (`all`), or the canary owners alone, so an owner not among them is told that only the
 * accounts the deployment is tested with get in (`CANARY_ONLY`); one that admits none is in
 * maintenance.
 */
export function ordinaryClosed(control: Control, owner: string): string | null {
  if (control.ordinary === "all"
      || (control.ordinary === "canary" && control.canary.includes(owner))) {
    return null;
  }
  return closedToAll(control) ? MAINTENANCE : CANARY_ONLY;
}

/** Which of the doors' gates a call passes: an outside client's, or the owner's own. */
export type Gate = "outside" | "owner";

/**
 * Why the record refuses `owner`'s call at `gate` (its refusal's message, the contract's
 * `unavailable`), or null when it admits it.
 * - **outside** (an MCP tool call, an `/api` call, an MCP authorization): only a record read
 *   whole or served (`kept`), with `outside` on, then the maintenance gate. Missing, or
 *   malformed or unreadable with no copy, refuses it: the kill switch is off unless it is
 *   provably on.
 * - **owner** (`/app/api/*`, the owner's sign-in, a run's or the owner's code-mode call): the
 *   maintenance gate alone. With no record at all it is open, so a fresh deployment's owner
 *   can reach their account; a record that is malformed or unreadable with no copy closes it,
 *   since a gate that cannot be read is never taken as open.
 */
export function gateClosed(read: ControlRead, owner: string, gate: Gate): string | null {
  const control = gating(read);
  if (gate === "outside" && control?.outside !== "on") {
    return OUTSIDE_OFF;
  }
  if (control === null) {
    return read.kind === "missing" ? null : MAINTENANCE;
  }
  return ordinaryClosed(control, owner);
}

/**
 * Whether the record admits nobody, so neither gate above opens for any owner: its maintenance
 * gate admits none (`none`, or `canary` naming none), as the dark record's does. The sign-in
 * probe runs only behind such a record (`deploy/deploy.ts`).
 */
export function closedToAll(control: Control): boolean {
  return control.ordinary === "none"
    || (control.ordinary === "canary" && control.canary.length === 0);
}

/**
 * The hooks gate (`/hooks/inbound`), before any route is read: the record read or served with
 * `inbound` on, by whose maintenance gate the event's owner is then held (`ordinaryClosed`);
 * `off` (the URL does not exist) when the record says so: missing, or holding `inbound` off
 * readable, whole or beside parts that did not read (a gate it holds readable applies, a close
 * as much as an open); else `unavailable`, a `503` the sender retries: an `inbound` that did
 * not read, or a copy (an outage, or a text that is no record) whose close may be stale, so an
 * event retried after the mend is not lost to a `404` that tells the sender the URL is gone.
 */
export function inboundGate(read: ControlRead): Control | "off" | "unavailable" {
  const control = gating(read);
  const readable = read.kind === "missing" || read.kind === "read"
    || (read.kind === "kept" && Array.isArray(read.malformed)
        && !read.malformed.includes(INBOUND));
  return control?.inbound === true ? control : readable ? "off" : "unavailable";
}

/**
 * The record a read hands the owner's object to keep as its one copy (`Binding.control`, its
 * `SqlKeeper`), which its tier numbers and sign-in switches are read from: the text when it
 * read whole; null when it found none (the object then drops its copy, refuses every run for
 * want of numbers and starts no sign-in); none (`undefined`) when it was not read fresh,
 * malformed included, so the object keeps its own (`FRESH_ONLY`).
 */
export function freshRecord(read: ControlRead): string | null | undefined {
  return read.kind === "read" ? read.text : read.kind === "missing" ? null : undefined;
}
