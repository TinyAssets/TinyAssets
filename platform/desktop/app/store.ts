/**
 * Where this computer's device is kept, and who holds its link
 * (`docs/decisions/untangle-2026-11/device-root-install.md` §7, §9):
 *
 * - **The protected install's helper** (`helper/helper.ts`), where it runs: the app hands it
 *   the device once, at pairing, and keeps nothing; the helper keeps the key root's alone and
 *   holds the link for the runner it starts from the install. The app sees only what the helper
 *   says (the install's state, the pairing without its key, the link's state), and while its
 *   session is open the helper keeps the user's runner running (`run`).
 * - **The keychain**, where no helper runs (declined, or not installed): the app keeps the key
 *   sealed and holds the link, as before, and its runner names no tier, so the device holds no
 *   rule kind (`runner/main.ts`).
 */
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { createConnection, type Socket } from "node:net";

import type { InstallState } from "../../contract/src/device.ts";
import { HELPER_RUN, helperSocket } from "../helper/paths.ts";

import { keychain, Kept } from "./keychain.ts";
import { Link, type LinkState } from "./link.ts";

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

/** Where the device is kept, and who holds its link. */
export interface DeviceStore {
  /** Whether this computer can keep a device here at all. */
  can(): Promise<boolean>;
  open(): Promise<Opened>;
  keep(device: Device): Promise<boolean>;
  forget(): Promise<void>;
  link(device: Device): LinkView;
  /** Where the protected install stands, as the device's report will say it. */
  install(): InstallState;
  /**
   * Whether this computer takes runs at all: the app's own runner always does, its runs with no
   * rules or hooks; the helper's only from a proven install (`helper.ts` `#start`).
   */
  runsHere(): boolean;
}

/** The keychain's store: the app keeps the key and holds the link. */
export class KeychainStore implements DeviceStore {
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
  readonly install: { readonly state: InstallState; readonly why: string | null };
  readonly paired: Omit<Device, "device_key"> | null;
  readonly runner: boolean;
  readonly link: LinkState | null;
}

/** How often the app reads the helper's status, for the link's state it shows. */
const STATUS_MS = 2000;

/** The helper's store: the app keeps nothing, and the helper holds the link. */
export class HelperStore implements DeviceStore {
  readonly #socket: Socket;
  readonly #waiting = new Map<number, (answer: Record<string, unknown>) => void>();
  #next = 0;
  #said: Said | null = null;

  private constructor(socket: Socket) {
    this.#socket = socket;
    let buffered = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffered += chunk;
      for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
        const answer = JSON.parse(buffered.slice(0, at)) as Record<string, unknown>;
        buffered = buffered.slice(at + 1);
        this.#waiting.get(answer["id"] as number)?.(answer);
        this.#waiting.delete(answer["id"] as number);
      }
    });
  }

  /**
   * The helper serving this user, if one runs (`<run>/<uid>.sock`); its session opened, so it
   * keeps the user's runner running while the app runs.
   */
  static async connect(run = HELPER_RUN, uid = process.getuid?.() ?? -1):
      Promise<HelperStore | null> {
    const path = helperSocket(run, uid);
    if (!existsSync(path)) {
      return null;
    }
    const socket = await new Promise<Socket | null>((resolve) => {
      const s = createConnection(path, () => resolve(s));
      s.once("error", () => resolve(null));
    });
    if (socket === null) {
      return null;
    }
    const store = new HelperStore(socket);
    await store.#status();
    await store.ask("run");
    return store;
  }

  /** One request answered (`helper.ts`). */
  ask(op: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = this.#next++;
    return new Promise((resolve) => {
      this.#waiting.set(id, resolve);
      this.#socket.write(`${JSON.stringify({ id, op, ...extra })}\n`);
    });
  }

  async #status(): Promise<Said> {
    const answer = await this.ask("status");
    this.#said = answer["status"] as Said;
    return this.#said;
  }

  async can(): Promise<boolean> {
    return true;
  }

  async open(): Promise<Opened> {
    const paired = (await this.#status()).paired;
    return paired === null ? null : { ...paired, device_key: "" };
  }

  async keep(device: Device): Promise<boolean> {
    return (await this.ask("pair", { device }))["ok"] === true;
  }

  async forget(): Promise<void> {
    await this.ask("forget");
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
    this.#socket.destroy();
  }
}

/** The helper's runner's link, as the app reads it: its state polled from the helper. */
class HelperLink extends EventEmitter<{ state: [LinkState] }> implements LinkView {
  readonly #store: HelperStore;
  readonly #timer: NodeJS.Timeout;
  #state: LinkState = { kind: "connecting" };

  constructor(store: HelperStore) {
    super();
    this.#store = store;
    this.#timer = setInterval(() => {
      void store.linkState().then((state) => {
        if (JSON.stringify(state) !== JSON.stringify(this.#state)) {
          this.#state = state;
          this.emit("state", state);
        }
      }, () => {});
    }, STATUS_MS);
  }

  get state(): LinkState {
    return this.#state;
  }

  reattach(): void {
    void this.#store.ask("reattach");
  }

  close(): void {
    clearInterval(this.#timer);
  }
}
