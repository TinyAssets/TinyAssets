/**
 * The owner's paired devices (ADR-040 decision 8; `untangle-2026-11/device-door.md`): their
 * pairing by a device code, their keys' rows, and their link, a hibernating socket a device.
 *
 * - **A pairing** (`devicePair`) is asked by the desktop app on the owner's first-party token:
 *   the device's name and system, the key its device holds (`PAIRING_KEY`), a device code (a
 *   `pair` routing-MAC token naming this owner, of which only its secret's SHA-256 is kept)
 *   and a user code. It has no life of its own: its row is its codes' life
 *   (`docs/decisions/untangle-2026-11/pairing-life.md`). The owner answers it in their own
 *   session (`devicePairAnswer`), seeing the name, the system and the code the device shows
 *   (RFC 8628 §5.4). The device polls with its device code, the hash of a key secret it made,
 *   and its key's proof over both (`devicePairClaim`, through the doors' token door), so a
 *   copy of the code claims nothing: pending, too soon (its interval grows by `SLOW_DOWN_S`,
 *   to `LINK_PING_S` at most), denied, gone, or approved, when the key id the doors offer
 *   becomes the device's in the claim's unit and the pairing is claimed. Every pairing not
 *   claimed ends by an event the owner sees or the device takes: the owner's withdrawal of
 *   it, pending or approved (each shown in the owner's list); its device's cancel
 *   (`devicePairCancel`, through the doors' cancel door); a new pairing past `MAX_PAIRINGS`,
 *   which takes the oldest one's slot; an erasure. The key's secret is the device's alone: it
 *   sends only its hash, which the doors write as the key's directory entry (as an API key's:
 *   ADR-028).
 * - **A claimed pairing** stays, naming its device, until the device's key is in its hands, so
 *   a claim whose answer was lost is answered again: a retry with the key's proof is the same
 *   device, answered as it was, and the doors write the same hash again, so it is answered the
 *   same key (`docs/decisions/untangle-2026-11/pairing-claim-retry.md`). It ends at the
 *   device's first attach, at the device's removal, at a retry that finds its device fenced by
 *   a restore (revoked, its row kept), or at the device's cancel, which then revokes the device
 *   its claim made: the device gives up a pairing whose device it never held (the app waits
 *   for a cancelled helper's claim first, and drops a device it answered: the helper forgets
 *   it, then it is revoked, Unpair's order reversed, so no link says it was removed).
 * - **A device's row** is its key: a call bound by the key (`device` binding) acts only while
 *   the row stands. A revoke (`deviceRevoke`) deletes the row, settles every live run at the
 *   device `unknown` (ADR-040 decision 7) and closes its socket `device_revoked`; the doors
 *   then delete the key's directory entry. The directory's ids of the owner's keys are both
 *   kinds' (`Keys.ids`), so an erasure and a restore's fence reach a device's too.
 * - **The link** is the sockets' `device` kind (`sockets.ts`): one socket a device, a newer
 *   one replacing it (`device_replaced`); the device's `LINK_PING` answered by the runtime's
 *   auto-response without waking the object; the device present while its socket is open and
 *   its last ping (or its attach) is within `LINK_PRESENT_S`. Down it go the link's frames,
 *   the first `attached`. Anything the device sends but its ping closes it `frame_refused`.
 */
import {
  type AttachedFrame, type CancelFrame, claimMessage, DEVICE_CLOSE, DEVICE_OSES, DEVICE_REVOKED,
  DEVICE_SHAPE_HEADERS, DEVICE_SOCKET_URL, type DeviceCloseKind, type DeviceReport,
  helperFingerprint, helperFingerprintFile, keySigned, type InstallState, reportMessage,
  type ConfinedState,
  type LaunchFrame, LINK_PING,
  LINK_PING_S, LINK_PRESENT_S, LINK_VERSION, newUserCode, PAIR_INTERVAL_S, PAIR_STATES,
  PAIRING_KEY, shownUserCode, type SigninCheckFrame, SLOW_DOWN_S, userCodeOf,
} from "../../contract/src/device";
import { HEX16, HEX64 } from "../../contract/src/ids";
import { KEY_NAME_MAX, MAX_DEVICES, MAX_PAIRINGS } from "../../contract/src/limits";
import { Refusal } from "../../contract/src/refusal";
import { mintToken, ROW_LIVED } from "../../contract/src/routing-mac";
import { BINDING_HEADER, SOCKET_FAILED } from "../../contract/src/socket-shape";
import { codePoints, isPrintable } from "../../contract/src/text";

import { clock } from "./clock";
import { type Call, type Door, type DoorUnits, type LiveSession, type ObjectReads, proven,
} from "./door";
import type { OwnerEnv } from "./env";
import type { OwnerStorage } from "./gate";
import type { Notices } from "./notices";
import { type DevicePlace, type Runs, SYNC_UNNAMED } from "./runs";
import { deviceReportRequest } from "./reports";
import { type Connection, NOT_BINDER_SHAPE, type SocketKind, type Sockets } from "./sockets";

/** How stale a device's `seen_at` may be before an attach marks it again. */
const SEEN_INTERVAL_S = 60;

export const TOO_MANY_DEVICES = `too many paired devices (${MAX_DEVICES}); remove one first`;
export const NOT_PAIRING = "no pairing in flight has this code";
export const NOT_DEVICE = "no paired device has this id";
/** A claim whose proof is not its pairing's key's: only the device holding that key claims it. */
export const NOT_DEVICES_CLAIM = "this pairing is its device's to claim, by its key's proof";
/** A helper-held device's report unsigned, or signed by another key: never taken. */
export const NOT_HELPERS_REPORT = "this device's reports are its helper's, signed by its key";
/**
 * A helper's pairing from a system with no protected copy (`helperFingerprintFile` null):
 * refused, as no root-owned file there shows the owner its key, so a key some program made could
 * be approved on the window's word alone (`device-root-install.md` §12, round 3).
 */
export function notHelpedOn(os: string): string {
  return `no protected copy of TinyAssets runs on ${os} yet`;
}
/** The notice a device with no helper's key holds while it reports (`deviceReport`). */
export const NOT_PROTECTED = "device_not_protected";

/** A paired device as the owner is shown it. */
export interface Device {
  readonly device_id: string;
  readonly name: string;
  readonly os: string;
  readonly paired_at: number;
  readonly seen_at: number | null;
  /** When a restore's fence revoked it: its key is gone, and it must pair again. */
  readonly revoked_at: number | null;
  readonly present: boolean;
  /**
   * Where its protected install stands, as its report at this attach said: null while it is
   * not present, or has not reported since it attached.
   */
  readonly install: InstallState | null;
  /**
   * Whether it keeps each run to its own paths, as its report at this attach said: null while
   * it is not present, or has not reported since it attached.
   */
  readonly confined: ConfinedState | null;
}

/** A pairing in flight as the owner is shown it, to answer or to withdraw. */
export interface Pairing {
  readonly user_code: string;
  readonly name: string;
  readonly os: string;
  readonly created_at: number;
  /** Waiting for the owner's answer, or approved and waiting for its device's claim. */
  readonly state: "pending" | "approved";
  /**
   * The fingerprint of the helper key it names (`helperFingerprint`), which the owner checks
   * against the one that computer shows before approving it; null when no helper asked it.
   */
  readonly fingerprint: string | null;
  /**
   * The root-owned file that computer shows the fingerprint in (`helperFingerprintFile`, by its
   * `os`, the only systems a helper's pairing is asked from); null when no helper asked it.
   */
  readonly fingerprint_file: string | null;
  /** The name of the device its claim replaces, revoked then; null for none. */
  readonly replaces: string | null;
}

/** A device's poll, as its claim answers it: RFC 8628's states, or the device it now is. */
export type Claimed =
  | { readonly state: (typeof PAIR_STATES)[keyof typeof PAIR_STATES] }
  | { readonly state: "paired"; readonly device_id: string; readonly name: string;
      /** The device this claim replaced, its row gone: its key's directory entry is next. */
      readonly replaced?: string };

/**
 * A device socket's attachment: whose, which device, when it attached, the lease epoch its
 * `signin-check` named (taken at the attach, so every run launched before it has a lower one
 * and every later one a higher), and, once its report answered that check, how many runs it
 * takes at once: from then on it is a place (`places`).
 */
export interface DeviceState {
  readonly v: number;
  readonly owner: string;
  readonly device: string;
  readonly name: string;
  readonly attached_at: number;
  readonly check: number;
  /** What the device takes, as its report of this attach's check said; null until then. */
  readonly capacity: number | null;
  readonly installed: readonly string[];
  readonly hooks: boolean;
  /** The engines whose policy tier holds there, as its report said (none until then). */
  readonly parent_tier: readonly string[];
  /** Where its protected install stands, as its report said (null until then). */
  readonly install?: InstallState | null;
  /**
   * Whether it keeps each run to its own paths, as its report said (`ConfinedState`). Absent
   * until then, or in a state kept from before it: not held, so it takes no run.
   */
  readonly confined?: ConfinedState;
}

interface PairingRow {
  code: string;
  user_code: string;
  name: string;
  os: string;
  state: "pending" | "approved" | "denied" | "claimed";
  created_at: number;
  polled_at: number | null;
  interval: number;
  key: string;
  /** 1 when `key` is the protected install's helper's, which then signs the device's reports. */
  helper: number;
  replaces: string | null;
  /** The device its claim made, while `claimed`; else null. */
  device: string | null;
}

function deviceName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || codePoints(name) > KEY_NAME_MAX || !isPrintable(name)) {
    throw new Refusal("invalid", `a device's name is required (at most ${KEY_NAME_MAX} ` +
                      "characters)");
  }
  return name;
}

function osOf(value: unknown): string {
  if (typeof value !== "string" || !DEVICE_OSES.includes(value)) {
    throw new Refusal("invalid", `a device's system is one of ${DEVICE_OSES.join(", ")}`);
  }
  return value;
}

export function deviceId(value: unknown): string {
  if (typeof value !== "string" || !HEX16.test(value)) {
    throw new Refusal("invalid", "device_id is 16 hex");
  }
  return value;
}

/** A claim's answer: the device it made, and the device it replaced, if any. */
function paired(device: string, name: string, replaces: string | null): Claimed {
  return { state: "paired", device_id: device, name,
           ...replaces === null ? {} : { replaced: replaces } };
}

export class Devices {
  readonly #storage: OwnerStorage;

  constructor(storage: OwnerStorage) {
    this.#storage = storage;
  }

  // -- pairings --------------------------------------------------------------------------

  /**
   * In a unit: a pairing in flight for the device code whose secret's hash is `code`, naming
   * the key its device holds, with a fresh user code unused by any other. Past `MAX_PAIRINGS`
   * the oldest pairing not claimed gives way (its device then hears `expired_token`), never
   * this one refused. A claimed one is no pairing in flight: it names a device's row, one a
   * device row at most, and ends with it (or at its retry, once a fence revoked it). Its user
   * code.
   */
  pair(code: string, name: string, os: string, now: number, held: PairingKey): string {
    const sql = this.#storage.sql;
    const over = sql.exec<{ n: number }>(
      "SELECT COUNT(*) AS n FROM device_pairings WHERE state != 'claimed'").one().n
      - MAX_PAIRINGS + 1;
    if (over > 0) {
      sql.exec("DELETE FROM device_pairings WHERE code IN (SELECT code FROM device_pairings " +
                 "WHERE state != 'claimed' ORDER BY rowid LIMIT ?)", over);
    }
    let user = newUserCode();
    while (sql.exec("SELECT 1 FROM device_pairings WHERE user_code = ?", user).toArray()
      .length > 0) {
      user = newUserCode();
    }
    sql.exec("INSERT INTO device_pairings (code, user_code, name, os, state, created_at, " +
               "interval, key, helper, replaces) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)",
             code, user, name, os, now, PAIR_INTERVAL_S, held.key, held.helper ? 1 : 0,
             held.replaces);
    return user;
  }

  /**
   * Every pairing not claimed, oldest first: each waiting for the owner's answer, or approved
   * and waiting for its device, which the owner may withdraw. A read.
   */
  pairings(): Pairing[] {
    return this.#storage.sql.exec<PairingRow & Record<string, SqlStorageValue>>(
      "SELECT * FROM device_pairings WHERE state IN ('pending', 'approved') " +
        "ORDER BY rowid").toArray()
      .map((row) => ({ user_code: shownUserCode(row.user_code), name: row.name,
                       os: row.os, created_at: row.created_at,
                       state: row.state === "approved" ? "approved" : "pending",
                       fingerprint: row.helper === 1 ? helperFingerprint(row.key) : null,
                       fingerprint_file: row.helper === 1 ? helperFingerprintFile(row.os) : null,
                       replaces: row.replaces === null ? null : this.named(row.replaces) }));
  }

  /**
   * In a unit, in the owner's session: the pairing of the user code `typed`, approved while it
   * waits for an answer, or denied while it is not claimed (a withdrawal of an approved one):
   * its device hears `access_denied` at its next poll. A code of no such pairing is not found.
   */
  answer(session: LiveSession, typed: unknown, approve: boolean): string {
    proven(session, "session");
    const user = userCodeOf(typed);
    const sql = this.#storage.sql;
    if (user === null || sql.exec(
      "SELECT 1 FROM device_pairings WHERE user_code = ? AND state IN ('pending', ?)", user,
      approve ? "pending" : "approved").toArray().length === 0) {
      throw new Refusal("not_found", NOT_PAIRING);
    }
    if (approve && this.#count() >= MAX_DEVICES) {
      throw new Refusal("refused", TOO_MANY_DEVICES);
    }
    sql.exec("UPDATE device_pairings SET state = ? WHERE user_code = ?",
             approve ? "approved" : "denied", user);
    return shownUserCode(user);
  }

  /**
   * In a unit: a device's poll by its device code's hash `code`, its key's proof already
   * checked, which claims the key `keyId` once its pairing is approved (the key's row is the
   * device's, and the pairing is claimed, naming it). A claimed pairing's poll is its device's
   * retry, its answer lost: answered as it was, `keyId` unused, while its device stands. RFC
   * 8628's answer otherwise: gone or unknown, denied (the pairing gone), pending, or polled
   * sooner than its interval, which grows by `SLOW_DOWN_S` to `LINK_PING_S` at most, the
   * device's own most (`devicePoll`), so a device that polls at its most is never held below it.
   */
  claim(code: string, keyId: string, now: number): Claimed {
    const sql = this.#storage.sql;
    const row = sql.exec<PairingRow & Record<string, SqlStorageValue>>(
      "SELECT * FROM device_pairings WHERE code = ?", code).toArray()[0];
    if (row === undefined) {
      return { state: PAIR_STATES.expired };
    }
    if (row.state === "claimed") {
      // Its device revoked by a restore's fence: it must pair again, as every device there.
      const name = this.named(row.device!);
      if (name === null) {
        sql.exec("DELETE FROM device_pairings WHERE code = ?", code);
        return { state: PAIR_STATES.expired };
      }
      return paired(row.device!, name, row.replaces);
    }
    if (row.state === "denied") {
      sql.exec("DELETE FROM device_pairings WHERE code = ?", code);
      return { state: PAIR_STATES.denied };
    }
    if (row.state === "pending") {
      const soon = row.polled_at !== null && now - row.polled_at < row.interval;
      sql.exec("UPDATE device_pairings SET polled_at = ?, interval = MIN(interval + ?, ?) " +
                 "WHERE code = ?", now, soon ? SLOW_DOWN_S : 0, LINK_PING_S, code);
      return { state: soon ? PAIR_STATES.slow : PAIR_STATES.pending };
    }
    if (this.#count() >= MAX_DEVICES) {
      throw new Refusal("refused", TOO_MANY_DEVICES);
    }
    sql.exec("INSERT INTO devices (key_id, name, os, paired_at) VALUES (?, ?, ?, ?)",
             keyId, row.name, row.os, Math.floor(now));
    if (row.helper === 1) {
      sql.exec("INSERT INTO device_helpers (key_id, helper_key) VALUES (?, ?)", keyId, row.key);
    }
    sql.exec("UPDATE device_pairings SET state = 'claimed', device = ? WHERE code = ?", keyId,
             code);
    return paired(keyId, row.name, row.replaces);
  }

  // -- devices ---------------------------------------------------------------------------

  #count(): number {
    return this.#storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM devices").one().n;
  }

  /**
   * The owner's devices, newest first, each present by `present`, its install and its
   * confinement as its latest report said (`said`). A read.
   */
  list(present: (device: string) => boolean,
       said: (device: string) => Pick<Device, "install" | "confined">): Device[] {
    return this.#storage.sql.exec<Omit<Device, "device_id" | "present"> & { key_id: string }
      & Record<string, SqlStorageValue>>(
      "SELECT key_id, name, os, paired_at, seen_at, revoked_at FROM devices " +
        "ORDER BY paired_at DESC, key_id").toArray()
      .map((row) => {
        const on = row.revoked_at === null && present(row.key_id);
        return { device_id: row.key_id, name: row.name, os: row.os, paired_at: row.paired_at,
                 seen_at: row.seen_at, revoked_at: row.revoked_at, present: on,
                 ...on ? said(row.key_id) : { install: null, confined: null } };
      });
  }

  /** The key the pairing of device code hash `code` names; null for no pairing. A read. */
  pairingKey(code: string): string | null {
    return this.#storage.sql.exec<{ key: string }>(
      "SELECT key FROM device_pairings WHERE code = ?", code).toArray()[0]?.key ?? null;
  }

  /**
   * In a unit: the pairing of device code hash `code` gone, its device's cancel. Null when none
   * stood; else the device its claim made, which its device gave up without its key (the
   * pairing would be gone at its first attach), or null when it was not claimed.
   */
  cancel(code: string): { readonly device: string | null } | null {
    return this.#storage.sql.exec<{ device: string | null }>(
      "DELETE FROM device_pairings WHERE code = ? RETURNING device", code).toArray()[0] ?? null;
  }

  /** The key of device `id`'s helper, the one its reports are taken from; null for none. */
  helperKey(id: string): string | null {
    return this.#storage.sql.exec<{ helper_key: string }>(
      "SELECT helper_key FROM device_helpers WHERE key_id = ?", id).toArray()[0]?.helper_key
      ?? null;
  }

  /** The device `id`'s name while it stands, or null once revoked (or never paired). A read. */
  named(id: string): string | null {
    return this.#storage.sql.exec<{ name: string }>(
      "SELECT name FROM devices WHERE key_id = ? AND revoked_at IS NULL", id).toArray()[0]
      ?.name ?? null;
  }

  /**
   * In a restore's fence: every device revoked, its row kept for the owner to see, since the
   * doors delete its key from the directory (`Keys.ids`): each must pair again. The owner's
   * revoke then removes its row.
   */
  fenced(now: number): void {
    this.#storage.sql.exec("UPDATE devices SET revoked_at = ? WHERE revoked_at IS NULL",
                           Math.floor(now));
  }

  /**
   * In a unit: the device attached, so its key is in its hands: the pairing that made it, if it
   * stands, gone (nothing is left to answer again), and the device seen, at most once a
   * `SEEN_INTERVAL_S`.
   */
  attached(id: string, now: number): void {
    this.#storage.sql.exec("DELETE FROM device_pairings WHERE device = ?", id);
    this.#storage.sql.exec(
      "UPDATE devices SET seen_at = ? WHERE key_id = ? AND revoked_at IS NULL AND " +
        "(seen_at IS NULL OR seen_at <= ?)",
      Math.floor(now), id, Math.floor(now) - SEEN_INTERVAL_S);
  }

  /**
   * In the caller's unit: whether device `id`'s sync report whose sync started `at` (its own
   * clock, ms) is newer than the last it applied, and if so, marks it the last
   * (`device_syncs`), as a sandbox's lease does (`Files.syncReported`): its runs' batches land
   * in any order, an away run's after a reattach. A device gone marks nothing.
   */
  syncReported(id: string, at: number): boolean {
    return this.named(id) !== null && this.#storage.sql.exec(
      "INSERT INTO device_syncs (key_id, unnamed_at) VALUES (?, ?) ON CONFLICT (key_id) DO " +
        "UPDATE SET unnamed_at = excluded.unnamed_at WHERE unnamed_at < excluded.unnamed_at " +
        "RETURNING 1", id, at).toArray().length > 0;
  }

  /** In a unit: the device's row gone, and what is kept beside it. Whether it stood. */
  remove(id: string): boolean {
    this.#storage.sql.exec("DELETE FROM device_pairings WHERE device = ?", id);
    this.#storage.sql.exec("DELETE FROM device_helpers WHERE key_id = ?", id);
    this.#storage.sql.exec("DELETE FROM device_syncs WHERE key_id = ?", id);
    return this.#storage.sql.exec("DELETE FROM devices WHERE key_id = ? RETURNING key_id", id)
      .toArray().length === 1;
  }

  /** The key ids of the owner's devices: what the directory may hold for them. */
  ids(): string[] {
    return this.#storage.sql.exec<{ key_id: string }>("SELECT key_id FROM devices").toArray()
      .map((row) => row.key_id);
  }
}

// -- THE LINK: the sockets' `device` kind --------------------------------------------------

interface LinkParts {
  /** In a unit: the attach's device, bound by its key, as its row stands. */
  admit(binding: unknown): Promise<DeviceState>;
  /** When the runtime last answered the socket's ping for it, in seconds, or null. */
  pinged(connection: Connection): number | null;
}

function tag(device: string): string {
  return `d:${device}`;
}

/** The binder's upgrade's binding; anything else refused. */
function deviceShape(request: Request): unknown {
  const upgrade = request.headers.get("upgrade");
  if (request.method !== "GET" || request.url !== DEVICE_SOCKET_URL
      || upgrade === null || upgrade.toLowerCase() !== "websocket"
      || [...request.headers.keys()].sort().join() !== [...DEVICE_SHAPE_HEADERS].sort().join()) {
    throw new Refusal("invalid", NOT_BINDER_SHAPE);
  }
  try {
    return JSON.parse(request.headers.get(BINDING_HEADER)!);
  } catch {
    throw new Refusal("invalid", NOT_BINDER_SHAPE);
  }
}

export class DeviceLink implements SocketKind {
  readonly url = DEVICE_SOCKET_URL;
  readonly #parts: LinkParts;
  readonly #sockets: Sockets;

  constructor(parts: LinkParts, sockets: Sockets) {
    this.#parts = parts;
    this.#sockets = sockets;
  }

  tags(state: object): readonly string[] {
    return [tag((state as DeviceState).device)];
  }

  /**
   * The object's `fetch` for a device's upgrade: attached, then handed to Lifecycle. A refusal
   * is answered with its code beside its message: `device_revoked`, a device whose row is gone
   * (revoked, or fenced by a restore), is this object's strongly consistent word that its key
   * is dead, which the doors say to the device in a close (`doors/src/device.ts`).
   */
  async serve(request: Request, accept: (upgrade: Request) => Promise<Response>):
      Promise<Response> {
    try {
      const state = await this.#parts.admit(deviceShape(request));
      return await this.#sockets.accept(request, "device", state, accept);
    } catch (error) {
      if (error instanceof Refusal) {
        return Response.json({ error: error.message, code: error.code },
                             { status: error.status });
      }
      console.error("a device socket's upgrade failed");  // no ids, no error text
      return Response.json({ error: SOCKET_FAILED }, { status: 500 });
    }
  }

  /** An accepted socket: the device's older one replaced, then the link's parameters sent. */
  async connected(connection: Connection): Promise<void> {
    const state = connection.state as DeviceState;
    for (const older of this.#sockets.connections("device", tag(state.device))) {
      if (older !== connection && older.id !== connection.id) {
        close(older, "replaced");
      }
    }
    const frame: AttachedFrame = { v: LINK_VERSION, type: "attached", device_id: state.device,
                                   name: state.name, ping: LINK_PING, ping_s: LINK_PING_S };
    send(connection, JSON.stringify(frame));
    const check: SigninCheckFrame = { v: LINK_VERSION, type: "signin-check", epoch: state.check };
    send(connection, JSON.stringify(check));
  }

  /**
   * A frame down `device`'s socket (`launch` from an admission, `cancel` from a cancel or a
   * report): whether a socket of it took it. Gone, the frame is not kept: each caller reads
   * what came of it from the records (an unsent launch waits again; a cancel is answered at the
   * device's next report).
   */
  command(device: string, frame: LaunchFrame | CancelFrame): boolean {
    const text = JSON.stringify(frame);
    return this.#sockets.connections("device", tag(device))
      .some((connection) => send(connection, text));
  }

  /**
   * The devices that are places now: present (`present`), and reported at their current
   * attach, each with the runs it takes at once; the latest attached first.
   */
  places(now: number): DevicePlace[] {
    return this.#sockets.connections("device")
      .map((connection) => connection.state as DeviceState | null)
      .filter((state): state is DeviceState & { capacity: number } => state !== null
        && state.capacity !== null && this.present(state.device, now))
      .sort((a, b) => b.attached_at - a.attached_at)
      .map((state) => ({ device: state.device, capacity: state.capacity,
                         installed: state.installed, hooks: state.hooks,
                         parent_tier: state.parent_tier ?? [],
                         confined: state.confined === "held" }));
  }

  /**
   * `device`'s report of its attach's check at `epoch` taken: its socket of that check marked
   * reported with what it takes (`capacity`, its engines `installed`, whether it carries
   * `hooks`, whether it keeps runs to their own paths, `confined`), so it is a place for the
   * runs it can take. Each check is answered once. False when no
   * socket of it holds that check unanswered (it attached again since, or went, or answered it
   * already): the report is stale, and the next check's comes.
   */
  reported(device: string, epoch: number,
           takes: Pick<DeviceState, "capacity" | "installed" | "hooks" | "parent_tier"
             | "install" | "confined">):
      boolean {
    const held = this.#sockets.connections("device", tag(device)).filter((connection) => {
      const state = connection.state as DeviceState | null;
      return state?.check === epoch && state.capacity === null;
    });
    for (const connection of held) {
      connection.setState({ ...connection.state as DeviceState, capacity: takes.capacity,
                            installed: takes.installed, hooks: takes.hooks,
                            parent_tier: takes.parent_tier, install: takes.install,
                            confined: takes.confined });
    }
    return held.length > 0;
  }

  /** Anything the device sends but its ping, which the runtime answers, closes its socket. */
  message(connection: Connection): Promise<void> {
    close(connection, "frame");
    return Promise.resolve();
  }

  /**
   * Where `device`'s protected install stands and whether it keeps runs to their own paths, as
   * its latest report said; each null if unsaid. A state kept from before `confined` reads
   * `runner_outdated`: not held.
   */
  said(device: string): Pick<Device, "install" | "confined"> {
    for (const connection of this.#sockets.connections("device", tag(device))) {
      const state = connection.state as DeviceState | null;
      if (state?.install !== undefined && state.install !== null) {
        return { install: state.install, confined: state.confined ?? "runner_outdated" };
      }
    }
    return { install: null, confined: null };
  }

  /** Whether `device` is present: its socket open, and its last ping within its window. */
  present(device: string, now: number): boolean {
    return this.#sockets.connections("device", tag(device)).some((connection) => {
      const state = connection.state as DeviceState | null;
      const alive = Math.max(state?.attached_at ?? 0, this.#parts.pinged(connection) ?? 0);
      return now - alive <= LINK_PRESENT_S;
    });
  }

  /** The device's socket closed, with why. */
  close(device: string, kind: DeviceCloseKind): void {
    for (const connection of this.#sockets.connections("device", tag(device))) {
      close(connection, kind);
    }
  }

  /** Every device's socket closed: an erasure, a suspension, a restore. */
  closeAll(kind: DeviceCloseKind): void {
    for (const connection of this.#sockets.connections("device")) {
      close(connection, kind);
    }
  }
}

/** Whether the socket took `text`: a peer gone refuses it, and its close follows. */
function send(connection: Connection, text: string): boolean {
  try {
    connection.send(text);
    return true;
  } catch {
    return false;
  }
}

function close(connection: Connection, kind: DeviceCloseKind): void {
  const [code, reason] = DEVICE_CLOSE[kind];
  try {
    connection.close(code, reason);
  } catch {
    // closed already
  }
}

// -- THE DOORS: the `devices` rows' handlers (`owner/doors.json`) ---------------------------

/** A pairing's ask: what the device names itself, and the key it holds. */
export interface PairRequest {
  readonly name: string;
  readonly os: string;
  /**
   * The public half of the key its device holds, whose proof claims it (`PAIRING_KEY`): one
   * with none is refused. Optional in the door's table only while the stage may serve the
   * doors' version before, which hands none.
   */
  readonly key?: string;
  /** Whether `key` is its protected install's helper's, which then claims it. */
  readonly helper?: boolean;
  /** The device this pairing replaces once claimed (its helper's), revoked then. */
  readonly replaces?: string;
}

/** The owner's answer to a pairing, by the user code its device shows. */
export interface AnswerRequest {
  readonly user_code: string;
  readonly approve: boolean;
}

/**
 * A device's poll, through the doors: its device code's hash, the id the doors made for its
 * key, and the hash of the key secret the device made, which the doors write as its key's.
 */
export interface ClaimRequest {
  readonly code: string;
  readonly key_id: string;
  readonly secret_hash: string;
  /**
   * Its pairing key's signature over the pairing's code hash and `secret_hash`
   * (`claimMessage`); none refused.
   */
  readonly proof?: string;
}

/** A device's cancel of its pairing, through the doors: its device code's hash. */
export interface CancelRequest {
  readonly code: string;
}

/** What the `devices` doors reach: the devices, their link, the runs at them, the ring. */
export interface DevicesDoorNeeds extends Pick<DoorUnits, "door" | "sync">,
                                          Pick<ObjectReads, "owner" | "gone"> {
  readonly env: Pick<OwnerEnv, "ROUTING_KEYRING">;
  readonly devices: Devices;
  readonly link: Pick<DeviceLink, "present" | "close" | "command" | "reported" | "said">;
  readonly runs: Pick<Runs, "endPlace" | "deviceReported" | "reportDeviceSignins">;
  readonly notices: Pick<Notices, "state">;
}

/**
 * A report answering a check no socket of the device holds now, or one answered already: the
 * next check's comes. So a device's reports ring the held runs once an attach at most.
 */
export const REPORT_STALE = "conflict: this report answers a check of an attach that " +
  "is gone, or one answered already; answer the newest check";

/** The key a pairing names, whether it is its helper's, and the device its claim replaces. */
export interface PairingKey {
  readonly key: string;
  readonly helper: boolean;
  readonly replaces: string | null;
}

/**
 * A pairing's key: the public half of one its device holds, the helper's when `helper`, and
 * the device its claim replaces, which must be one of the owner's standing devices. A
 * replacement names its helper.
 */
function pairingKeyOf(devices: Pick<Devices, "named">, os: string, key: unknown,
                      helper: unknown, replaces: unknown): PairingKey {
  if (typeof key !== "string" || !PAIRING_KEY.test(key)) {
    throw new Refusal("invalid", "a pairing's key is the 32 bytes of its public half, in " +
                      "base64url");
  }
  if (helper !== undefined && typeof helper !== "boolean") {
    throw new Refusal("invalid", "helper is true or false");
  }
  if (helper !== true) {
    if (replaces !== undefined) {
      throw new Refusal("invalid", "only a helper's pairing replaces a device");
    }
    return { key, helper: false, replaces: null };
  }
  // Only on a system whose protected copy keeps its key's fingerprint in a root-owned file,
  // which the approval page names for the owner to match it against.
  if (helperFingerprintFile(os) === null) {
    throw new Refusal("invalid", notHelpedOn(os));
  }
  if (replaces === undefined) {
    return { key, helper: true, replaces: null };
  }
  const replaced = deviceId(replaces);
  if (devices.named(replaced) === null) {
    throw new Refusal("not_found", NOT_DEVICE);
  }
  return { key, helper: true, replaces: replaced };
}

/**
 * The key of device `device`'s notices (`Notices.state` keys a state by its detail's start):
 * `Your computer` and its whole key id (16 hex, `deviceId`), so two computers keep their own
 * whatever their names or ids share. Fixed in form and length, its name after it, so one
 * device's key is another's only when they are the same device, and no name, a device's or
 * a sandbox's, makes one place's key a prefix of another's; and its key id's alone, so it is
 * let go whatever its row says (a restore's fence revokes every device, `Devices.fenced`).
 */
export function noticeKey(device: string): string {
  return `Your computer ${device}`;
}

/** How device `device`'s notices name it: their key, then its name; null once it is gone. */
export function noticeSubject(devices: Pick<Devices, "named">, device: string): string | null {
  const name = devices.named(device);
  return name === null ? null : `${noticeKey(device)} (${name})`;
}

/**
 * In a unit: device `device` revoked: its states let go (that no helper holds it, and that its
 * files have names that do not sync, `runs.ts` `unnamedNotice`), its row gone with what is kept
 * beside it, so its key opens nothing, every live run at it settled `unknown`
 * (`device_revoked`, ADR-040 decision 7), and its socket closed. The runs it settled, or null
 * when its row did not stand. The doors then delete its key's directory entry.
 */
function revoke(o: Pick<DevicesDoorNeeds, "notices" | "devices" | "runs" | "link">,
                device: string, now: number): string[] | null {
  o.notices.state(NOT_PROTECTED, noticeKey(device), null, now);
  o.notices.state(SYNC_UNNAMED, noticeKey(device), null, now);
  const ended = o.devices.remove(device)
    ? o.runs.endPlace(`device:${device}`, DEVICE_REVOKED, now) : null;
  o.link.close(device, "revoked");
  return ended;
}

/** A device code's hash, as the doors hand it from a poll or a cancel. */
function codeHash(request: unknown): string {
  return hash64((request as { code?: unknown } | null)?.code, "a device code's hash");
}

/** `value`, the SHA-256 hex it names as `what`; else refused. */
function hash64(value: unknown, what: string): string {
  if (typeof value !== "string" || !HEX64.test(value)) {
    throw new Refusal("invalid", `${what} is 64 hex`);
  }
  return value;
}

/** Whether `signed` is the helper key `key`'s over device `device`'s report of `epoch`. */
async function reportSigned(key: string, device: string, epoch: unknown, signed: unknown):
    Promise<boolean> {
  const { signature, body_sha256: body } = (signed ?? {}) as Record<string, unknown>;
  return typeof epoch === "number" && Number.isSafeInteger(epoch) && typeof signature === "string"
    && typeof body === "string" && HEX64.test(body)
    && keySigned(key, reportMessage(device, epoch, body), signature);
}

export const devicesDoors = Object.freeze({
  /**
   * A pairing asked for (`work`), on the owner's own token, which the desktop app holds,
   * naming the key its device holds: a device code, a `pair` routing-MAC token naming this
   * owner with no expiry of its own, live while the pairing's row stands (only its secret's
   * hash is kept), and the user code the device shows and the owner answers. Both once.
   */
  devicePair(o: DevicesDoorNeeds, { r }: Call<PairRequest>):
      { device_code: string; user_code: string; expires_at: number; interval: number } {
    const name = deviceName(r["name"]);
    const os = osOf(r["os"]);
    const held = pairingKeyOf(o.devices, os, r["key"], r["helper"], r["replaces"]);
    const minted = mintToken(o.env.ROUTING_KEYRING, "pair", o.owner(), ROW_LIVED);
    const user = o.devices.pair(minted.hash, name, os, Math.floor(clock()), held);
    // `expires_at` is the code's expiry as minted, none of its own (`ROW_LIVED`), answered
    // only while the stage may serve the doors' version before, which reads it (`unread`).
    return { device_code: minted.token, user_code: shownUserCode(user), expires_at: ROW_LIVED,
             interval: PAIR_INTERVAL_S };
  },
  /** The owner's devices, each present or not, and the pairings not claimed. */
  deviceList(o: DevicesDoorNeeds, _call: Call<undefined>):
      { devices: Device[]; pairings: Pairing[] } {
    const now = clock();
    return { devices: o.devices.list((device) => o.link.present(device, now),
                                     (device) => o.link.said(device)),
             pairings: o.devices.pairings() };
  },
  /**
   * The owner's answer to a pairing, in its own session: approved, or denied (a withdrawal,
   * once approved).
   */
  devicePairAnswer(o: DevicesDoorNeeds, { session, r }: Call<AnswerRequest, "session">):
      { user_code: string; approved: boolean } {
    if (typeof r["approve"] !== "boolean") {
      throw new Refusal("invalid", "approve is true or false");
    }
    return { user_code: o.devices.answer(session, r["user_code"], r["approve"]),
             approved: r["approve"] };
  },
  /**
   * A device's poll by its device code (no binding: the doors verified the code's MAC and
   * routed it here; the hash is checked against the pairing's own row), claiming the key id
   * the doors offer once the owner approved, its proof over the code's hash and the device's
   * secret hash (`claimMessage`), or answered again as its claim was (the device's own id,
   * whose entry the doors write with the same hash) when that answer was lost. An erased or
   * erasing owner pairs nothing.
   */
  async devicePairClaim(o: DevicesDoorNeeds, door: Door<ClaimRequest, "none">):
      Promise<Claimed> {
    const { key_id: keyId, secret_hash: secret, proof } =
      (door.request ?? {}) as Partial<ClaimRequest>;
    const code = codeHash(door.request);
    const key = deviceId(keyId);
    const secretHash = hash64(secret, "a device key's secret hash");
    if (o.gone()) {
      return { state: PAIR_STATES.expired };
    }
    // A pairing is claimed only with its key's proof over the pairing's own code hash, so a
    // process that copied the device code claims nothing, however long its row stands; and
    // over the hash of the secret the doors key it with, so a proof copied from a poll, its
    // claim's or a retry's, keys only a secret its device alone holds. Checked before the unit
    // (WebCrypto is async); a bad proof leaves it as it was.
    const held = await o.door(() => o.devices.pairingKey(code));
    if (held !== null && !(typeof proof === "string"
        && await keySigned(held, claimMessage(code, secretHash), proof))) {
      throw new Refusal("invalid", NOT_DEVICES_CLAIM);
    }
    const claimed = await o.door(() => {
      const now = clock();
      const done = o.devices.claim(code, key, now);
      // The device it replaces revoked in the same unit, so every copy of its old key opens
      // nothing from here on (a retry's finds it gone already).
      if (done.state === "paired" && done.replaced !== undefined) {
        revoke(o, done.replaced, now);
      }
      return done;
    });
    await o.sync();
    return claimed;
  },
  /**
   * A device's cancel of its pairing by its device code (no binding: the doors verified the
   * code's MAC and routed it here), as it gives the pairing up: its row gone, whatever its
   * state, so the owner is shown it no more and nothing claims it. A claimed one's device is
   * revoked with it (`revoked`, whose key's directory entry the doors delete): its claim's
   * answer was lost, and its device gave up without its key. Whether it stood.
   */
  async devicePairCancel(o: DevicesDoorNeeds, door: Door<CancelRequest, "none">):
      Promise<{ cancelled: boolean; revoked?: string }> {
    const code = codeHash(door.request);
    if (o.gone()) {
      return { cancelled: false };
    }
    const answer = await o.door(() => {
      const ended = o.devices.cancel(code);
      if (ended === null || ended.device === null) {
        return { cancelled: ended !== null };
      }
      revoke(o, ended.device, clock());
      return { cancelled: true, revoked: ended.device };
    });
    await o.sync();
    return answer;
  },
  /**
   * A device's report (`work`, the device's key), the answer to its attach's `signin-check`
   * (`deviceReportRequest`, each part bounded by data): its engines' sign-ins written whole
   * for its place (an engine it does not name is not signed in on it); each of its live runs
   * launched before the check gone on, or settled `unknown` when it does not hold it
   * (`device_lost`, ADR-040 decision 7); its socket of that check marked reported with its
   * capacity, so it is a place; and every run held for a place or for room rung, its arrival
   * able to place them. Then each run it holds that the object does not hold live there is
   * cancelled down its link. A report of a check no socket of it holds now is refused
   * (`REPORT_STALE`), writing nothing.
   */
  async deviceReport(o: DevicesDoorNeeds, door: Door<DeviceReport, "device">):
      Promise<{ runs: number; cancelled: number }> {
    // A helper-held device's report is taken only with its helper's signature, checked before
    // the unit (WebCrypto is async) against its key as its row stands, which the unit then
    // holds it to; any other device's report is taken as `missing` (`deviceReportRequest`).
    const said = await o.door(() => {
      const { binding, r } = door.check();
      const device = binding.device!;
      return { device, key: o.devices.helperKey(device), epoch: r["epoch"], signed: r["signed"] };
    });
    const helperHeld = said.key !== null;
    if (helperHeld && !await reportSigned(said.key!, said.device, said.epoch, said.signed)) {
      throw new Refusal("invalid", NOT_HELPERS_REPORT);
    }
    const answer = await o.door(() => {
      const { binding, r } = door.check();
      const device = binding.device!;
      if (o.devices.helperKey(device) !== said.key) {
        throw new Refusal("conflict", REPORT_STALE);
      }
      const report = deviceReportRequest(r, helperHeld);
      const now = clock();
      if (!o.link.reported(device, report.epoch, report)) {
        throw new Refusal("conflict", REPORT_STALE);
      }
      // A device no helper holds is told the owner while it reports, and let go once one does.
      const subject = noticeSubject(o.devices, device);
      if (subject !== null) {
        o.notices.state(NOT_PROTECTED, noticeKey(device), helperHeld ? null : `${subject} ` +
          "holds none of your rules there: install its protected copy, or approve the pairing " +
          "it asks for", now);
      }
      o.runs.reportDeviceSignins(device, report.signins, now);
      const cancel = o.runs.deviceReported(device, report.epoch, report.runs, now);
      return { device, cancel, runs: report.runs.length - cancel.length };
    });
    for (const run of answer.cancel) {
      o.link.command(answer.device, { v: LINK_VERSION, type: "cancel", run });
    }
    await o.sync();
    return { runs: answer.runs, cancelled: answer.cancel.length };
  },
  /**
   * A device revoked (`reduce`): its row gone, so its key opens nothing, every live run at it
   * settled `unknown` (`device_revoked`, ADR-040 decision 7), and its socket closed. The doors
   * then delete the key's directory entry.
   */
  async deviceRevoke(o: DevicesDoorNeeds, door: Door<{ device_id: string }>):
      Promise<{ device_id: string; revoked: boolean; runs: number }> {
    const answer = await o.door(() => {
      door.check();
      const device = deviceId(door.request?.device_id);
      const ended = revoke(o, device, clock());
      return { device_id: device, revoked: ended !== null, runs: ended?.length ?? 0 };
    });
    await o.sync();
    return answer;
  },
});
