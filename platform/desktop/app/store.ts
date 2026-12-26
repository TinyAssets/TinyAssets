/**
 * Where this computer's device is kept, and who holds its link
 * (`docs/decisions/untangle-2026-11/device-root-install.md` §7, §9, §12):
 *
 * - **The protected install's helper** (`helper/helper.ts`), where it runs: the app asks the
 *   pairing with the helper's own key and hands it the device code; the helper claims it
 *   itself, with its key's proof, and keeps the device key root's alone, so the app never
 *   holds it. It holds the link for the runner it starts from the install. The app sees only
 *   what the helper says (its key, the install's state, the pairing without its key, the
 *   link's state, and how many runs its runner holds, `live`), and while its session is open
 *   the helper keeps the user's runner running (`run`), handed the owner's runs at once
 *   (`capacity.ts`) and the folders they grant (`folders.ts`), which the app hands the helper
 *   before that runner starts, at each change (`capacity`, `folders`), and each time it
 *   connects to the helper again. The window shows that
 *   runner's engines and drives its sign-ins as it does the app's own runner's (`engines.ts`):
 *   each ask relayed by the helper to this user's runner, its rows and reports read from the
 *   helper's status.
 * - **The keychain**, where no helper runs (declined, or not installed): the app keeps the key
 *   sealed and holds the link, as before, and its runner names no tier, so the device holds no
 *   rule kind (`runner/main.ts`).
 */
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { createConnection, type Socket } from "node:net";

import {
  helperFingerprintFile, type InstallState, runCount,
} from "../../contract/src/device.ts";
import { helperSocket } from "../helper/paths.ts";
import { type InstallSystem, systemOf } from "../install/system.ts";
import type { Ask } from "../runner/device.ts";
import { retryIn } from "../runner/link.ts";

import type { RunsAtOnce } from "./capacity.ts";
import { type EngineHost, signinPage } from "./engines.ts";
import type { Folders } from "./folders.ts";
import { keychain, Kept } from "./keychain.ts";
import { CHROMIUM, Link, type LinkState } from "./link.ts";

/** The device as its poll was answered once, and when. The helper's has no key. */
export interface Device {
  readonly device_key: string;
  readonly device_id: string;
  readonly name: string;
  /** When the app was handed the key, in ms: the doors' directory lags it (`link.ts`). */
  readonly claimed_at: number;
}

/** A link as the pairing reads it: its state, its changes, a fresh attach, its end. */
export interface LinkView extends EventEmitter<{ state: [LinkState] }> {
  readonly state: LinkState;
  reattach(): void;
  close(): void;
}

/** What a kept device opened as. */
export type Opened = Device | null | "unreadable";

/**
 * The protected copy's key as the owner checks it (`device-root-install.md` §12): its
 * fingerprint, as the helper says it, and the root-owned file anyone can read it from.
 */
export interface ProtectedKey {
  readonly fingerprint: string;
  readonly file: string;
}

/** A pairing's ask, as its claim reads it (`pairing.ts` `Asked`). */
export interface Claimable {
  readonly device_code: string;
  readonly interval: number;
}

/** Where the device is kept, and who holds its link. */
export interface DeviceStore {
  /** Whether this computer can keep a device here at all. */
  can(): Promise<boolean>;
  open(): Promise<Opened>;
  /**
   * The device kept, and whether it was: a pairing holds its device only once it is
   * (`pairing.ts` `pair`). The keychain's keeps and forgets run one at a time in the order asked
   * (`keychain.ts` `Kept`); the helper's keep writes nothing.
   */
  keep(device: Device): Promise<boolean>;
  /** What the window says when `keep` answers false, in this store's own words. */
  readonly notKept: string;
  forget(): Promise<void>;
  link(device: Device): LinkView;
  /** Where the protected install stands, as the device's report will say it. */
  install(): InstallState;
  /**
   * Whether this computer takes runs at all: the app's own runner always does, its runs with no
   * rules or hooks; the helper's only from a proven install (`helper.ts` `#start`).
   */
  runsHere(): boolean;
  /**
   * The protected install's helper's own key, which a pairing names so only that helper claims
   * it (`device-root-install.md` §12); null where the app keeps the device itself.
   */
  helperKey(): string | null;
  /**
   * A pairing asked with `helperKey`, claimed by the helper itself, which keeps its key: the
   * device without it, or the doors' `error` (as the app's own poll hears it), or why the
   * helper did not claim it (`said`). The keychain's store claims nothing: the app polls.
   */
  claim?(asked: Claimable): Promise<Device | { readonly error: string }
    | { readonly said: string }>;
  /** The claim under way ended, its pairing polled no more (`claim`'s store alone). */
  cancelClaim?(): Promise<void>;
  /** The protected copy's key's fingerprint and its file; null where there is none. */
  protectedKey(): ProtectedKey | null;
}

/** The keychain's store: the app keeps the key and holds the link. */
export class KeychainStore implements DeviceStore {
  /** Its seal refused, or its file's write or rename failed: `Kept.keep` answers false for both. */
  readonly notKept = "This computer did not keep its key, so it was not paired: its keychain " +
    "may be locked or its prompt refused, or its disk refused the write. Pair again once it " +
    "can keep it.";
  readonly #kept: Kept;

  constructor(file: string) {
    this.#kept = new Kept(file);
  }

  can(): Promise<boolean> {
    return keychain();
  }

  async open(): Promise<Opened> {
    const opened = await this.#kept.open();
    if (opened.kind === "none") {
      return null;
    }
    return opened.kind === "kept" ? sealed(opened.secret) ?? "unreadable" : "unreadable";
  }

  keep(device: Device): Promise<boolean> {
    return this.#kept.keep(JSON.stringify(device));
  }

  forget(): Promise<void> {
    return this.#kept.forget();
  }

  link(device: Device): LinkView {
    return new Link(device.device_key, device.claimed_at);
  }

  install(): InstallState {
    return "missing";
  }

  runsHere(): boolean {
    return true;
  }

  helperKey(): null {
    return null;
  }

  protectedKey(): null {
    return null;
  }
}

/** A kept seal's device, or null when it is not one. */
export function sealed(text: string): Device | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const given = value as Partial<Device> | null;
  return typeof given?.device_key === "string" && typeof given.device_id === "string"
    && typeof given.name === "string" && typeof given.claimed_at === "number"
    ? value as Device : null;
}

/** What the helper says of this user (`helper.ts` `HelperStatus`). */
interface Said {
  readonly helper_key: string;
  readonly fingerprint: string;
  readonly install: { readonly state: InstallState; readonly why: string | null };
  readonly paired: Omit<Device, "device_key"> | null;
  readonly runner: boolean;
  readonly link: LinkState | null;
  /** How many runs its runner holds now; missing from an older helper's (`HelperStore.live`). */
  readonly runs?: unknown;
  /** Its runner's engines and last sign-in report; missing from an older helper's. */
  readonly engines?: unknown;
  readonly signin?: unknown;
}

/** How often the app reads the helper's status, for the link's state it shows. */
const STATUS_MS = 2000;

/**
 * How long the app's start waits for the helper to attach (`HelperStore.connect`, `open`): past
 * a helper restarting or updating, short of leaving a person looking at nothing.
 */
export const START_MS = 30_000;

/**
 * The app's start given up on the helper (`START_MS`). Before the window is up nothing else can
 * tell the person, so the start fails loudly and promises no reconnect; once the window is up,
 * the store tries again for as long as the app runs (`HelperGone`).
 */
export class HelperSilent extends Error {
  constructor() {
    super("the protected copy of TinyAssets on this computer did not answer the app as it " +
          "started: open TinyAssets again, and if this keeps happening, install it again");
    this.name = "HelperSilent";
  }
}

/**
 * An ask of the protected copy's helper while no connection to it is attached: from its
 * socket's close (the helper stopped, or was restarted or updated) until the store connects
 * again (`HelperStore`), each is refused, by this, at once.
 */
export class HelperGone extends Error {
  constructor() {
    super("the protected copy of TinyAssets on this computer is not answering the app just " +
          "now; it connects again on its own");
    this.name = "HelperGone";
  }
}

/** An ask sent, waiting on its answer, or on its refusal once the socket closes. */
interface Waiting {
  readonly resolve: (answer: Record<string, unknown>) => void;
  readonly reject: (error: HelperGone) => void;
}

/** A socket to the helper (`<run>/<uid>.sock`) opened, or why not. */
function opened(path: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path, () => {
      socket.off("error", reject);
      resolve(socket);
    });
    socket.once("error", reject);
  });
}

/** One socket to the helper: each ask on it answered, or refused once it closes. */
class Connection {
  readonly #socket: Socket;
  readonly #waiting = new Map<number, Waiting>();
  #next = 0;

  constructor(socket: Socket, lost: () => void) {
    this.#socket = socket;
    let buffered = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffered += chunk;
      for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
        const answer = JSON.parse(buffered.slice(0, at)) as Record<string, unknown>;
        buffered = buffered.slice(at + 1);
        this.#waiting.get(answer["id"] as number)?.resolve(answer);
        this.#waiting.delete(answer["id"] as number);
      }
    });
    socket.on("close", () => {
      for (const waiting of this.#waiting.values()) {
        waiting.reject(new HelperGone());
      }
      this.#waiting.clear();
      lost();
    });
    socket.on("error", (error) => {
      console.error(`the protected copy's helper's connection failed: ${error.message}`);
    });
  }

  /** Asked only while it is the store's: its close ends that (`HelperStore.#lost`). */
  ask(op: string, extra: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#socket.write(`${JSON.stringify({ id, op, ...extra })}\n`);
    });
  }

  close(): void {
    this.#socket.destroy();
  }
}

/** The owner's settings the helper's runner takes, each by its op, handed in this order. */
const HANDED = ["capacity", "folders"] as const;
type Handed = (typeof HANDED)[number];
/** Each one as the log names it. */
const NAMED: Readonly<Record<Handed, string>> = Object.freeze({
  capacity: "the runs at once", folders: "the folders granted" });

/**
 * The helper's store: the app keeps nothing, and the helper holds the link and runs the runner,
 * so the count of runs going here is the helper's (`live`), and so are that runner's engines
 * and last sign-in report (`engines`, `signin`), each change of them told (`changed`).
 *
 * Its connection is attached once the helper has said its status and been handed the owner's
 * runs at once, the folders they grant and the session (`run`), at the app's start and again
 * each time its socket closes (the helper stopped, restarted or updated): it connects again
 * after the links' backoff (`retryIn`), for as long as the app runs, each kind of failure said
 * once. While none is
 * attached, every ask waiting and every new one is refused (`HelperGone`), never left waiting.
 */
export class HelperStore extends EventEmitter<{ changed: [] }>
  implements DeviceStore, EngineHost {
  /** The protected install holds its own engines: the window installs none here. */
  readonly installs = false;
  readonly notKept = "The protected copy did not keep this computer's pairing, so it was not " +
    "paired. Pair again.";
  readonly #system: InstallSystem;
  readonly #path: string;
  readonly #capacity: RunsAtOnce;
  readonly #folders: Folders;
  /** The newest connection, attaching or attached (`#attached`); none between tries. */
  #connection: Connection | null = null;
  #attached = false;
  /** Each start's wait for a connection to attach (`#attachedInTime`), resolved at the next. */
  readonly #awaiting: (() => void)[] = [];
  #said: Said | null = null;
  /** Tries since a connection last attached: the backoff's exponent. */
  #failures = 0;
  #retry: NodeJS.Timeout | null = null;
  /** The last failure to connect again said in the log, so each kind is said once. */
  #lastSaid: string | null = null;
  /** Closed by the app at its quit (`close`, `main.ts`): not said as a failure, nor tried again. */
  #closing = false;

  private constructor(system: InstallSystem, path: string, capacity: RunsAtOnce,
                      folders: Folders) {
    super();
    this.#system = system;
    this.#path = path;
    this.#capacity = capacity;
    this.#folders = folders;
  }

  /**
   * The helper serving this user, if one runs (`<run>/<uid>.sock`, its system's, taking a
   * connection now; else null, and the app keeps the device itself), once a connection to it
   * attached (`#attach`), so it keeps the user's runner running while the app runs. A first
   * connection that closes before it attaches (the helper restarting or updating as the app
   * starts) is tried again as any lost one is, and this waits for it, up to `START_MS`; past
   * it, the start fails (`HelperSilent`) and the store tries no more. Each later change of the
   * runs at once, or of the folders granted, is handed on as it is made.
   */
  static async connect(capacity: RunsAtOnce, folders: Folders): Promise<HelperStore | null> {
    const system = systemOf();
    if (system === null) {
      return null;
    }
    const path = helperSocket(system.run, process.getuid?.() ?? -1);
    if (!existsSync(path)) {
      return null;
    }
    const socket = await opened(path).catch(() => null);
    if (socket === null) {
      return null;
    }
    const store = new HelperStore(system, path, capacity, folders);
    for (const op of HANDED) {
      store.#setting(op).on("changed", () => {
        store.#hand(op).catch((error: unknown) => {
          console.error(`the protected copy's helper was not handed ${NAMED[op]}: ` +
                        `${error instanceof Error ? error.message : String(error)}`);
        });
      });
    }
    void store.#connect(Promise.resolve(socket));
    await store.#attachedInTime();
    return store;
  }

  /**
   * A connection attached once the helper answers, in order: its status, the owner's runs at
   * once and the folders they grant, and the session (`run`). Until then the app's own asks are
   * refused; a socket that closes first refuses this too.
   */
  async #attach(socket: Socket): Promise<void> {
    this.#connection = new Connection(socket, () => this.#lost());
    this.#took(await this.#send("status"));
    for (const op of HANDED) {
      await this.#hand(op);
    }
    await this.#send("run");
    this.#attached = true;
    this.#failures = 0;
    this.#lastSaid = null;
    for (const attached of this.#awaiting.splice(0)) {
      attached();
    }
  }

  /**
   * Once a connection is attached: now, or at the next attach within `START_MS`. Past it the
   * start has failed (`HelperSilent`), so the store is closed and tries no more.
   */
  #attachedInTime(): Promise<void> {
    if (this.#attached) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const silent = setTimeout(() => {
        this.close();
        reject(new HelperSilent());
      }, START_MS);
      this.#awaiting.push(() => {
        clearTimeout(silent);
        resolve();
      });
    });
  }

  /**
   * The connection's socket closed, or the store closed it (`close`), so no ask goes to a
   * socket being destroyed. One that never attached refuses its own attach, which is tried
   * again (`#connect`); an attached one ends the helper's runner (`helper.ts` `#stop`), and is
   * tried again here unless the store closed.
   */
  #lost(): void {
    const attached = this.#attached;
    this.#connection = null;
    this.#attached = false;
    if (!attached) {
      return;
    }
    this.#ended();
    if (!this.#closing) {
      console.error(`the protected copy's helper closed the app's connection: ${
        new HelperGone().message}`);
      this.#again();
    }
  }

  #again(): void {
    this.#failures += 1;
    const opening = () => void this.#connect(opened(this.#path));
    this.#retry = setTimeout(opening, retryIn(this.#failures));
  }

  /**
   * A connection attached from `socket` once it opens: the app's first, and each one after a
   * loss. One that fails is said in the log, each kind once, and tried again later.
   */
  async #connect(opening: Promise<Socket>): Promise<void> {
    try {
      const socket = await opening;
      if (this.#closing) {
        socket.destroy();
        return;
      }
      await this.#attach(socket);
    } catch (error) {
      if (this.#closing) {
        return;
      }
      const said = error instanceof Error ? error.message : String(error);
      if (said !== this.#lastSaid) {
        console.error(`the protected copy's helper did not take the app's connection, so it ` +
                      `is tried again later: ${said}`);
      }
      this.#lastSaid = said;
      this.#again();
    }
  }

  /**
   * No run of the helper's runner is going here once the helper stops that runner: at a
   * forget, and once the socket closes (`helper.ts` `#stop`). The count is 0 then, and no
   * engine or sign-in is shown, never left at what the last status said, until a status says
   * it again (the next connection's, or the pairing's poll, `HelperLink`), so keep awake lets
   * go, the tray and a quit's question count none, and the window offers no sign-in.
   */
  #ended(): void {
    if (this.#said !== null && (this.live !== 0 || this.engines !== null
                                || this.signin !== null)) {
      this.#said = { ...this.#said, runs: 0, engines: null, signin: null };
      this.emit("changed");
    }
  }

  /** The owner's setting the helper's `op` takes. */
  #setting(op: Handed): RunsAtOnce | Folders {
    return op === "capacity" ? this.#capacity : this.#folders;
  }

  /**
   * The owner's setting `op` (their runs at once, or the folders they grant) handed to the
   * helper, on the newest connection, attached or attaching. One it refuses, while that value
   * is still the one in force (a refusal answered after a later change is of a value no longer
   * set), is said in the window in its own words and stands off (`refused`), which hands it
   * off in turn. A refused off (no limit, no folder) is only logged: the helper's runner then
   * takes the ceiling, and no folder, all the same.
   */
  async #hand(op: Handed): Promise<void> {
    const setting = this.#setting(op);
    const value = setting.value;
    const answer = await this.#send(op, { [op]: value });
    if (answer["ok"] === true) {
      return;
    }
    const said = String(answer["said"]);
    console.error(`the protected copy's helper refused ${NAMED[op]}: ${said}`);
    if (value !== null && setting.value === value) {
      setting.refused(said);
    }
  }

  /** One request on the newest connection, attached or attaching; refused with none. */
  #send(op: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return this.#connection?.ask(op, extra) ?? Promise.reject(new HelperGone());
  }

  /** One request answered (`helper.ts`), or refused while no connection is attached. */
  ask(op: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return this.#attached ? this.#send(op, extra) : Promise.reject(new HelperGone());
  }

  async #status(): Promise<Said> {
    return this.#took(await this.ask("status"));
  }

  /** The helper's status, as an answer said it, kept; a change of its runner's word told. */
  #took(answer: Record<string, unknown>): Said {
    const shown = () => JSON.stringify([this.live, this.engines, this.signin]);
    const before = shown();
    this.#said = answer["status"] as Said;
    if (shown() !== before) {
      this.emit("changed");
    }
    return this.#said;
  }

  /** The helper's runner's engines, as its status last said them; null while none runs. */
  get engines(): unknown {
    return this.#said?.engines ?? null;
  }

  /** That runner's last sign-in or sign-out report, as its status last said it; null if none. */
  get signin(): unknown {
    return this.#said?.signin ?? null;
  }

  /**
   * The owner's ask, relayed by the helper to this user's runner, the report read from its
   * status at the next poll; one it refuses (an install: the protected install holds its own
   * engines, so the window offers none, `installs`), or one made while it is gone, said in the
   * log.
   */
  askRunner(ask: Ask): void {
    const { type, ...fields } = ask;
    this.ask(type, fields).then((answer) => {
      if (answer["ok"] !== true) {
        console.error(`the protected copy's helper refused the ${type}: ${String(answer["said"])}`);
      }
    }, (error: unknown) => {
      console.error(`the ${type} did not reach the protected copy's helper: ${
        error instanceof Error ? error.message : String(error)}`);
    });
  }

  signinPage(): string {
    return signinPage(this.signin);
  }

  /**
   * How many runs the helper's runner holds now, as its status last said (read every
   * `STATUS_MS` while paired, `HelperLink`): 0 while none runs. Null where it does not say: an
   * older helper, updated apart from the app, whose status has no `runs`, so no count is
   * guessed.
   */
  get live(): number | null {
    const runs = this.#said?.runs;
    return runCount(runs) ? runs : null;
  }

  async can(): Promise<boolean> {
    return true;
  }

  /**
   * The device the helper keeps, as the app's start reads it: read once a connection is
   * attached, and again at the next one if that connection is lost first, so a helper
   * restarting as the app starts never ends the start; one not attached within `START_MS`
   * does (`HelperSilent`), and the store tries no more.
   */
  async open(): Promise<Opened> {
    for (;;) {
      await this.#attachedInTime();
      try {
        const paired = (await this.#status()).paired;
        return paired === null ? null : { ...paired, device_key: "" };
      } catch (error) {
        if (!(error instanceof HelperGone)) {
          throw error;
        }
      }
    }
  }

  /** The helper keeps what it claimed itself: kept once it says it is paired. */
  async keep(): Promise<boolean> {
    return (await this.#status()).paired !== null;
  }

  async claim(asked: Claimable): Promise<Device | { error: string } | { said: string }> {
    const answer = await this.ask("claim", { device_code: asked.device_code,
                                             interval: asked.interval });
    const paired = answer["paired"] as Omit<Device, "device_key"> | undefined;
    return answer["ok"] === true && paired !== undefined ? { ...paired, device_key: "" }
      : typeof answer["error"] === "string" ? { error: answer["error"] }
        : { said: typeof answer["said"] === "string" ? answer["said"] : "the helper refused it" };
  }

  helperKey(): string | null {
    return this.#said?.helper_key ?? null;
  }

  async cancelClaim(): Promise<void> {
    await this.ask("cancel");
  }

  protectedKey(): ProtectedKey | null {
    return this.#said === null ? null
      : { fingerprint: this.#said.fingerprint, file: helperFingerprintFile(this.#system.os)! };
  }

  async forget(): Promise<void> {
    await this.ask("forget");
    this.#ended();
  }

  link(): LinkView {
    return new HelperLink(this);
  }

  install(): InstallState {
    return this.#said?.install.state ?? "missing";
  }

  runsHere(): boolean {
    return this.install() === "proven";
  }

  /** The link's state as the helper last said it, read afresh. */
  async linkState(): Promise<LinkState> {
    return (await this.#status()).link ?? { kind: "connecting" };
  }

  close(): void {
    this.#closing = true;
    clearTimeout(this.#retry ?? undefined);
    const connection = this.#connection;
    this.#lost();
    connection?.close();
  }
}

/**
 * The helper's runner's link, as the app reads it: its state polled from the helper. Only the
 * app hears the system wake (the helper's Node has none, `runner/link.ts` `NODE_NET`), so at
 * each wake it asks the helper to open its link afresh, as the app's own link does.
 */
class HelperLink extends EventEmitter<{ state: [LinkState] }> implements LinkView {
  readonly #store: HelperStore;
  readonly #timer: NodeJS.Timeout;
  readonly #unwake: () => void;
  #state: LinkState = { kind: "connecting" };

  constructor(store: HelperStore) {
    super();
    this.#store = store;
    this.#timer = setInterval(() => {
      // A helper gone leaves no link the app can read: it is offline, in that refusal's words.
      void store.linkState().catch((error: unknown) => ({
        kind: "offline" as const,
        said: error instanceof Error ? error.message : String(error) })).then((state) => {
        if (JSON.stringify(state) !== JSON.stringify(this.#state)) {
          this.#state = state;
          this.emit("state", state);
        }
      });
    }, STATUS_MS);
    this.#unwake = CHROMIUM.woke(() => this.reattach());
  }

  get state(): LinkState {
    return this.#state;
  }

  reattach(): void {
    this.#store.ask("reattach").catch((error: unknown) => {
      console.error(`the helper's link was not reattached: ${
        error instanceof Error ? error.message : String(error)}`);
    });
  }

  close(): void {
    clearInterval(this.#timer);
    this.#unwake();
  }
}
