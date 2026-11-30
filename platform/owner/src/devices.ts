/**
 * The owner's paired devices (ADR-040 decision 8; `untangle-2026-11/device-door.md`): their
 * pairing by a device code, their keys' rows, and their link, a hibernating socket a device.
 *
 * - **A pairing** (`devicePair`) is asked by the desktop app on the owner's first-party token:
 *   the device's name and system, a device code (a `pair` routing-MAC token naming this
 *   owner, of which only its secret's SHA-256 is kept) and a user code, both good for
 *   `PAIR_S`. The owner answers it in their own session (`devicePairAnswer`), seeing the name,
 *   the system and the code the device shows (RFC 8628 §5.4). The device polls with its
 *   device code (`devicePairClaim`, through the doors' token door): pending, too soon (its
 *   interval grows by `SLOW_DOWN_S`), denied, lapsed, or approved, when the doors' new key's
 *   id becomes the device's in the claim's unit and the pairing is gone. The key's secret is
 *   the doors' alone (its directory entry holds its hash, as an API key's: ADR-028).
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
  type AttachedFrame, type CancelFrame, DEVICE_CLOSE, DEVICE_OSES, DEVICE_SHAPE_HEADERS,
  DEVICE_SOCKET_URL, type DeviceCloseKind, type DeviceReport, type InstallState,
  type LaunchFrame, LINK_PING,
  LINK_PING_S, LINK_PRESENT_S, LINK_VERSION, newUserCode, PAIR_INTERVAL_S, PAIR_S, PAIR_STATES,
  shownUserCode, type SigninCheckFrame, SLOW_DOWN_S, userCodeOf,
} from "../../contract/src/device";
import { HEX16, HEX64 } from "../../contract/src/ids";
import { KEY_NAME_MAX, MAX_DEVICES, MAX_PAIRINGS } from "../../contract/src/limits";
import { Refusal } from "../../contract/src/refusal";
import { mintToken } from "../../contract/src/routing-mac";
import { BINDING_HEADER, SOCKET_FAILED } from "../../contract/src/socket-shape";
import { codePoints, isPrintable } from "../../contract/src/text";

import { clock } from "./clock";
import { type Call, type Door, type DoorUnits, type LiveSession, type ObjectReads, proven,
} from "./door";
import type { OwnerEnv } from "./env";
import type { OwnerStorage } from "./gate";
import type { DevicePlace, Runs } from "./runs";
import { deviceReportRequest } from "./reports";
import { type Connection, NOT_BINDER_SHAPE, type SocketKind, type Sockets } from "./sockets";

/** How stale a device's `seen_at` may be before an attach marks it again. */
const SEEN_INTERVAL_S = 60;

export const TOO_MANY_DEVICES = `too many paired devices (${MAX_DEVICES}); remove one first`;
export const TOO_MANY_PAIRINGS = "too many pairings in flight; let one finish first";
export const NOT_PAIRING = "no pairing in flight has this code";
export const NOT_DEVICE = "no paired device has this id";
/** The code a revoke settles a device's live runs with. */
export const DEVICE_REVOKED = "device_revoked";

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
}

/** A pairing in flight as the owner is shown it, to answer. */
export interface Pairing {
  readonly user_code: string;
  readonly name: string;
  readonly os: string;
  readonly created_at: number;
  readonly expires_at: number;
}

/** A device's poll, as its claim answers it: RFC 8628's states, or the device it now is. */
export type Claimed =
  | { readonly state: (typeof PAIR_STATES)[keyof typeof PAIR_STATES] }
  | { readonly state: "paired"; readonly device_id: string; readonly name: string };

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
}

interface PairingRow {
  code: string;
  user_code: string;
  name: string;
  os: string;
  state: "pending" | "approved" | "denied";
  created_at: number;
  expires_at: number;
  polled_at: number | null;
  interval: number;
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

export class Devices {
  readonly #storage: OwnerStorage;

  constructor(storage: OwnerStorage) {
    this.#storage = storage;
  }

  // -- pairings --------------------------------------------------------------------------

  /** In a unit: the pairings past their time gone. */
  #lapse(now: number): void {
    this.#storage.sql.exec("DELETE FROM device_pairings WHERE expires_at <= ?", now);
  }

  /**
   * In a unit: a pairing in flight for the device code whose secret's hash is `code`, with a
   * fresh user code unused by any other; refused past `MAX_PAIRINGS`. Its user code.
   */
  pair(code: string, name: string, os: string, now: number, expires: number): string {
    this.#lapse(now);
    const sql = this.#storage.sql;
    if (sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM device_pairings").one().n
        >= MAX_PAIRINGS) {
      throw new Refusal("refused", TOO_MANY_PAIRINGS);
    }
    let user = newUserCode();
    while (sql.exec("SELECT 1 FROM device_pairings WHERE user_code = ?", user).toArray()
      .length > 0) {
      user = newUserCode();
    }
    sql.exec("INSERT INTO device_pairings (code, user_code, name, os, state, created_at, " +
               "expires_at, interval) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)",
             code, user, name, os, now, expires, PAIR_INTERVAL_S);
    return user;
  }

  /** The pairings waiting for the owner's answer, oldest first. A read. */
  pairings(now: number): Pairing[] {
    return this.#storage.sql.exec<PairingRow & Record<string, SqlStorageValue>>(
      "SELECT * FROM device_pairings WHERE state = 'pending' AND expires_at > ? " +
        "ORDER BY created_at, user_code", now).toArray()
      .map((row) => ({ user_code: shownUserCode(row.user_code), name: row.name,
                       os: row.os, created_at: row.created_at,
                       expires_at: row.expires_at }));
  }

  /**
   * In a unit, in the owner's session: the pairing of the user code `typed`, approved or
   * denied. A code of no pairing waiting for an answer is not found.
   */
  answer(session: LiveSession, typed: unknown, approve: boolean, now: number): string {
    proven(session, "session");
    const user = userCodeOf(typed);
    this.#lapse(now);
    const sql = this.#storage.sql;
    if (user === null || sql.exec(
      "SELECT 1 FROM device_pairings WHERE user_code = ? AND state = 'pending'", user)
      .toArray().length === 0) {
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
   * In a unit: a device's poll by its device code's hash `code`, which claims the key `keyId`
   * once its pairing is approved (the key's row is the device's, and the pairing is gone).
   * RFC 8628's answer otherwise: lapsed or unknown, denied (the pairing gone), pending, or
   * polled sooner than its interval, which grows by `SLOW_DOWN_S`.
   */
  claim(code: string, keyId: string, now: number): Claimed {
    const sql = this.#storage.sql;
    const row = sql.exec<PairingRow & Record<string, SqlStorageValue>>(
      "SELECT * FROM device_pairings WHERE code = ?", code).toArray()[0];
    if (row === undefined || row.expires_at <= now) {
      sql.exec("DELETE FROM device_pairings WHERE code = ?", code);
      return { state: PAIR_STATES.expired };
    }
    if (row.state === "denied") {
      sql.exec("DELETE FROM device_pairings WHERE code = ?", code);
      return { state: PAIR_STATES.denied };
    }
    if (row.state === "pending") {
      const soon = row.polled_at !== null && now - row.polled_at < row.interval;
      sql.exec("UPDATE device_pairings SET polled_at = ?, interval = interval + ? WHERE code = ?",
               now, soon ? SLOW_DOWN_S : 0, code);
      return { state: soon ? PAIR_STATES.slow : PAIR_STATES.pending };
    }
    if (this.#count() >= MAX_DEVICES) {
      throw new Refusal("refused", TOO_MANY_DEVICES);
    }
    sql.exec("INSERT INTO devices (key_id, name, os, paired_at) VALUES (?, ?, ?, ?)",
             keyId, row.name, row.os, Math.floor(now));
    sql.exec("DELETE FROM device_pairings WHERE code = ?", code);
    return { state: "paired", device_id: keyId, name: row.name };
  }

  // -- devices ---------------------------------------------------------------------------

  #count(): number {
    return this.#storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM devices").one().n;
  }

  /**
   * The owner's devices, newest first, each present by `present`, its install as `install`
   * says. A read.
   */
  list(present: (device: string) => boolean,
       install: (device: string) => InstallState | null): Device[] {
    return this.#storage.sql.exec<Omit<Device, "device_id" | "present"> & { key_id: string }
      & Record<string, SqlStorageValue>>(
      "SELECT key_id, name, os, paired_at, seen_at, revoked_at FROM devices " +
        "ORDER BY paired_at DESC, key_id").toArray()
      .map((row) => ({ device_id: row.key_id, name: row.name, os: row.os,
                       paired_at: row.paired_at, seen_at: row.seen_at,
                       revoked_at: row.revoked_at,
                       present: row.revoked_at === null && present(row.key_id),
                       install: row.revoked_at === null && present(row.key_id)
                         ? install(row.key_id) : null }));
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

  /** In a unit: the device seen, at most once a `SEEN_INTERVAL_S`. */
  seen(id: string, now: number): void {
    this.#storage.sql.exec(
      "UPDATE devices SET seen_at = ? WHERE key_id = ? AND revoked_at IS NULL AND " +
        "(seen_at IS NULL OR seen_at <= ?)",
      Math.floor(now), id, Math.floor(now) - SEEN_INTERVAL_S);
  }

  /** In a unit: the device's row gone. Whether it stood. */
  remove(id: string): boolean {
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
                         parent_tier: state.parent_tier ?? [] }));
  }

  /**
   * `device`'s report of its attach's check at `epoch` taken: its socket of that check marked
   * reported with what it takes (`capacity`, its engines `installed`, whether it carries
   * `hooks`), so it is a place for the runs it can take. Each check is answered once. False when no
   * socket of it holds that check unanswered (it attached again since, or went, or answered it
   * already): the report is stale, and the next check's comes.
   */
  reported(device: string, epoch: number,
           takes: Pick<DeviceState, "capacity" | "installed" | "hooks" | "parent_tier"
             | "install">):
      boolean {
    const held = this.#sockets.connections("device", tag(device)).filter((connection) => {
      const state = connection.state as DeviceState | null;
      return state?.check === epoch && state.capacity === null;
    });
    for (const connection of held) {
      connection.setState({ ...connection.state as DeviceState, capacity: takes.capacity,
                            installed: takes.installed, hooks: takes.hooks,
                            parent_tier: takes.parent_tier, install: takes.install });
    }
    return held.length > 0;
  }

  /** Anything the device sends but its ping, which the runtime answers, closes its socket. */
  message(connection: Connection): Promise<void> {
    close(connection, "frame");
    return Promise.resolve();
  }

  /** Where `device`'s protected install stands, as its latest report said; null if unsaid. */
  install(device: string): InstallState | null {
    for (const connection of this.#sockets.connections("device", tag(device))) {
      const said = (connection.state as DeviceState | null)?.install;
      if (said !== undefined && said !== null) {
        return said;
      }
    }
    return null;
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

/** A pairing's ask: what the device names itself. */
export interface PairRequest {
  readonly name: string;
  readonly os: string;
}

/** The owner's answer to a pairing, by the user code its device shows. */
export interface AnswerRequest {
  readonly user_code: string;
  readonly approve: boolean;
}

/** A device's poll, through the doors: its device code's hash, and the key the doors made. */
export interface ClaimRequest {
  readonly code: string;
  readonly key_id: string;
}

/** What the `devices` doors reach: the devices, their link, the runs at them, the ring. */
export interface DevicesDoorNeeds extends Pick<DoorUnits, "door" | "sync">,
                                          Pick<ObjectReads, "owner" | "gone"> {
  readonly env: Pick<OwnerEnv, "ROUTING_KEYRING">;
  readonly devices: Devices;
  readonly link: Pick<DeviceLink, "present" | "close" | "command" | "reported" | "install">;
  readonly runs: Pick<Runs, "endPlace" | "deviceReported" | "reportDeviceSignins">;
}

/**
 * A report answering a check no socket of the device holds now, or one answered already: the
 * next check's comes. So a device's reports ring the held runs once an attach at most.
 */
export const REPORT_STALE = "conflict: this report answers a check of an attach that " +
  "is gone, or one answered already; answer the newest check";

export const devicesDoors = Object.freeze({
  /**
   * A pairing asked for (`work`), on the owner's own token, which the desktop app holds: a
   * device code, a `pair` routing-MAC token naming this owner good for `PAIR_S` (only its
   * secret's hash is kept), and the user code the device shows and the owner answers. Both
   * once.
   */
  devicePair(o: DevicesDoorNeeds, { r }: Call<PairRequest>):
      { device_code: string; user_code: string; expires_at: number; interval: number } {
    const name = deviceName(r["name"]);
    const os = osOf(r["os"]);
    const now = Math.floor(clock());
    const expires = now + PAIR_S;
    const minted = mintToken(o.env.ROUTING_KEYRING, "pair", o.owner(), expires);
    const user = o.devices.pair(minted.hash, name, os, now, expires);
    return { device_code: minted.token, user_code: shownUserCode(user), expires_at: expires,
             interval: PAIR_INTERVAL_S };
  },
  /** The owner's devices, each present or not, and the pairings waiting for its answer. */
  deviceList(o: DevicesDoorNeeds, _call: Call<undefined>):
      { devices: Device[]; pairings: Pairing[] } {
    const now = clock();
    return { devices: o.devices.list((device) => o.link.present(device, now),
                                     (device) => o.link.install(device)),
             pairings: o.devices.pairings(now) };
  },
  /** The owner's answer to a pairing, in its own session: approved, or denied. */
  devicePairAnswer(o: DevicesDoorNeeds, { session, r }: Call<AnswerRequest, "session">):
      { user_code: string; approved: boolean } {
    if (typeof r["approve"] !== "boolean") {
      throw new Refusal("invalid", "approve is true or false");
    }
    return { user_code: o.devices.answer(session, r["user_code"], r["approve"], clock()),
             approved: r["approve"] };
  },
  /**
   * A device's poll by its device code (no binding: the doors verified the code's MAC and
   * routed it here; the hash is checked against the pairing's own row), claiming the key the
   * doors made once the owner approved. An erased or erasing owner pairs nothing.
   */
  async devicePairClaim(o: DevicesDoorNeeds, door: Door<ClaimRequest, "none">):
      Promise<Claimed> {
    const { code, key_id: keyId } = (door.request ?? {}) as Partial<ClaimRequest>;
    if (typeof code !== "string" || !HEX64.test(code)) {
      throw new Refusal("invalid", "a device code's hash is 64 hex");
    }
    const key = deviceId(keyId);
    if (o.gone()) {
      return { state: PAIR_STATES.expired };
    }
    return o.door(() => o.devices.claim(code, key, clock()));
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
    const answer = await o.door(() => {
      const { binding, r } = door.check();
      const device = binding.device!;
      const report = deviceReportRequest(r);
      const now = clock();
      if (!o.link.reported(device, report.epoch, report)) {
        throw new Refusal("conflict", REPORT_STALE);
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
      const ended = o.devices.remove(device)
        ? o.runs.endPlace(`device:${device}`, DEVICE_REVOKED, clock()) : null;
      o.link.close(device, "revoked");
      return { device_id: device, revoked: ended !== null, runs: ended?.length ?? 0 };
    });
    await o.sync();
    return answer;
  },
});
