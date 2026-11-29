/**
 * This computer's link to its owner's object (`contract/src/device.ts`): a WebSocket to the
 * doors' `DEVICE_PATH`, its bearer the device's key, kept open while the app runs. Down it come
 * the link's frames, `{v, type, ...}`, the first `attached`; up it goes only the device's
 * ping, which the object's runtime answers without waking it. What the device reports goes
 * over HTTPS (ADR-040 decision 8), so this module sends nothing else. The pairing holds one
 * (`pairing.ts`), and the device runner listens to its frames.
 *
 * - **The network** is Chromium's (`net.WebSocket`), as every other request of the app's
 *   (`net.fetch`): the owner's system proxy, PAC and certificate store apply. It always sends
 *   an `Origin`; `origin: ""` sends `null`, which the doors take as no page's.
 * - **Kept open.** It pings at the `attached` frame's `ping_s` with its `ping`; a ping still
 *   unanswered at the next means the link is dead though no close came (a sleeping laptop, a
 *   dropped NAT entry), so it is closed and opened again. Any close but the doors' revoke is
 *   opened again after a capped exponential backoff with full jitter, so devices cut off at
 *   once do not come back at once; the backoff starts over at the first pong, the link's proof
 *   that it works, and the link opens afresh when the system wakes.
 * - **Revoked.** The owner's object closes it `DEVICE_CLOSE.revoked` when the device's row is
 *   gone: at its revoke, and at any upgrade after while the directory still holds the key. The
 *   doors close it `DEVICE_CLOSE.unknown` when their directory does not hold the key, which a
 *   revoke leaves but so does KV's lag right after the claim: that is retried until
 *   `KEY_SETTLED_S` past the claim, and is the key's end after it. Then the link stops for
 *   good, and its holder forgets the key. (A client reads no refused handshake's status, so
 *   each is said in a close.)
 */
import { EventEmitter } from "node:events";

import { net, powerMonitor } from "electron";

import {
  DEVICE_CLOSE, DEVICE_PATH, KEY_SETTLED_S, LINK_PONG,
} from "../../contract/src/device.ts";
import { ORIGIN } from "../../contract/src/identity.ts";

/** A frame down the link. */
export interface Frame {
  readonly v: number;
  readonly type: string;
  readonly [field: string]: unknown;
}

/** Where the link stands. */
export type LinkState =
  | { readonly kind: "connecting" }
  | { readonly kind: "online"; readonly attached: Frame }
  | { readonly kind: "offline"; readonly said: string }
  | { readonly kind: "revoked" };

/** The backoff's first ceiling and its cap, in seconds: under the doors' presence window. */
const FIRST_S = 1;
const MOST_S = 60;

/** Chromium's WebSocket, as `net` gives it. */
type Socket = InstanceType<typeof net.WebSocket>;

const URL_OF_LINK = (() => {
  const url = new URL(DEVICE_PATH, ORIGIN);
  url.protocol = "wss:";
  return url.href;
})();

export class Link extends EventEmitter<{ state: [LinkState]; frame: [Frame] }> {
  readonly #key: string;
  /** When the doors' directory surely holds the key everywhere, in ms. */
  readonly #settled: number;
  #state: LinkState = { kind: "connecting" };
  #socket: Socket | null = null;
  #retry: NodeJS.Timeout | null = null;
  #ping: NodeJS.Timeout | null = null;
  /** Closes since the last pong: the backoff's exponent. */
  #failures = 0;
  /** Whether the last ping was answered: a link whose ping was not is dead. */
  #answered = true;
  readonly #woke = () => this.#reopen();

  /**
   * The link opened with the device's `key`, claimed at `claimedAt` (ms); it keeps itself open
   * until `close`.
   */
  constructor(key: string, claimedAt: number) {
    super();
    this.#key = key;
    this.#settled = claimedAt + KEY_SETTLED_S * 1000;
    powerMonitor.on("resume", this.#woke);
    this.#open();
  }

  get state(): LinkState {
    return this.#state;
  }

  /**
   * The link opened afresh, now: the object asks a fresh `signin-check` at the attach, which
   * the device runner asks for when what it reports changed.
   */
  reattach(): void {
    if (this.#state.kind !== "revoked") {
      this.#reopen();
    }
  }

  /** The link closed for good, by this app. */
  close(): void {
    powerMonitor.off("resume", this.#woke);
    this.#drop();
  }

  #set(state: LinkState): void {
    this.#state = state;
    this.emit("state", state);
  }

  /** The current socket, timers and all, let go of: its close event is no longer ours. */
  #drop(): void {
    clearTimeout(this.#retry ?? undefined);
    clearInterval(this.#ping ?? undefined);
    this.#retry = null;
    this.#ping = null;
    const socket = this.#socket;
    this.#socket = null;
    socket?.close(1000);
  }

  #reopen(): void {
    this.#drop();
    this.#failures = 0;
    this.#open();
  }

  #open(): void {
    this.#set({ kind: "connecting" });
    const socket = new net.WebSocket(URL_OF_LINK, {
      origin: "", headers: { Authorization: `Bearer ${this.#key}` } });
    this.#socket = socket;
    socket.addEventListener("message", (event) => {
      if (socket === this.#socket) {
        this.#heard(socket, String((event as MessageEvent).data));
      }
    });
    socket.addEventListener("close", (event) => {
      if (socket === this.#socket) {
        const { code, reason } = event as CloseEvent;
        this.#closed(code, reason);
      }
    });
  }

  #heard(socket: Socket, text: string): void {
    if (text === LINK_PONG) {
      this.#failures = 0;
      this.#answered = true;
      return;
    }
    let frame: Frame;
    try {
      frame = JSON.parse(text) as Frame;
    } catch {
      this.#closed(1006, "the doors sent a frame this app cannot read");
      return;
    }
    if (frame.type === "attached") {
      this.#keep(socket, String(frame["ping"]), Number(frame["ping_s"]));
      this.#set({ kind: "online", attached: frame });
    }
    this.emit("frame", frame);
  }

  #keep(socket: Socket, ping: string, every: number): void {
    clearInterval(this.#ping ?? undefined);
    this.#answered = true;
    this.#ping = setInterval(() => {
      if (!this.#answered) {
        this.#drop();
        this.#closed(1006, "no answer to the link's ping");
        return;
      }
      this.#answered = false;
      socket.send(ping);
    }, every * 1000);
  }

  #closed(code: number, reason: string): void {
    this.#drop();
    if (code === DEVICE_CLOSE.revoked[0]
        || (code === DEVICE_CLOSE.unknown[0] && Date.now() >= this.#settled)) {
      this.close();
      this.#set({ kind: "revoked" });
      return;
    }
    this.#failures += 1;
    const ceiling = Math.min(MOST_S, FIRST_S * 2 ** this.#failures);
    this.#retry = setTimeout(() => this.#open(), Math.random() * ceiling * 1000);
    this.#set({ kind: "offline", said: reason === "" ? `closed (${code})` : reason });
  }
}
