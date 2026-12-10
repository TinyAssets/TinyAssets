/**
 * This computer's link to its owner's object (`contract/src/device.ts`): a WebSocket to the
 * doors' `DEVICE_PATH`, its bearer the device's key, kept open while the app runs. Down it come
 * the link's frames, `{v, type, ...}`, the first `attached`; up it goes only the device's
 * ping, which the object's runtime answers without waking it. What the device reports goes
 * over HTTPS (ADR-040 decision 8), so this module sends nothing else. The pairing holds one
 * (`pairing.ts`), and the device runner listens to its frames.
 *
 * - **The network** is its host's (`LinkNet`): in the app, Chromium's (`app/link.ts`), so the
 *   owner's system proxy, PAC and certificate store apply; under the protected install, the
 *   helper's own Node (`NODE_NET`), since the helper holds the key and no process of the
 *   user's does (`device-root-install.md` §7).
 * - **Kept open.** It pings at the `attached` frame's `ping_s` with its `ping`; a ping still
 *   unanswered at the next means the link is dead though no close came (a sleeping laptop, a
 *   dropped NAT entry), so it is closed and opened again. Any close but the doors' revoke is
 *   opened again after a capped exponential backoff with full jitter, so devices cut off at
 *   once do not come back at once; the backoff starts over at the first pong, the link's proof
 *   that it works, and the link opens afresh when its host says the system woke.
 * - **Revoked.** The owner's object closes it `DEVICE_CLOSE.revoked` when the device's row is
 *   gone: at its revoke, and at any upgrade after while the directory still holds the key. The
 *   doors close it `DEVICE_CLOSE.unknown` when their directory does not hold the key, which a
 *   revoke leaves but so does KV's lag right after the claim: that is retried until
 *   `KEY_SETTLED_S` past the claim, and is the key's end after it. Then the link stops for
 *   good, and its holder forgets the key. (A client reads no refused handshake's status, so
 *   each is said in a close.)
 */
import { EventEmitter } from "node:events";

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

/**
 * How long to wait, in ms, before trying again after `failures` failed in a row: a capped
 * exponential backoff with full jitter, so the many cut off at once do not all come back at once.
 */
export function retryIn(failures: number): number {
  return Math.random() * Math.min(MOST_S, FIRST_S * 2 ** failures) * 1000;
}

/** A socket the link reads and writes, as its host's network opens it. */
export interface LinkSocket {
  send(text: string): void;
  close(code: number): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close",
                   listener: (event: { code: number; reason: string }) => void): void;
}

/**
 * The link's network, its host's: how it opens a socket to `url` with its bearer, and how it
 * hears that the system woke (its `off` given back), if it can.
 */
export interface LinkNet {
  open(url: string, headers: Readonly<Record<string, string>>): LinkSocket;
  woke?(listener: () => void): () => void;
}

type Socket = LinkSocket;

/** Node's own network for the link: its `WebSocket` takes the bearer as a header. */
export const NODE_NET: LinkNet = {
  open: (url, headers) => new (WebSocket as unknown as new (url: string, init: unknown) =>
    LinkSocket)(url, { headers }),
};

export const URL_OF_LINK = (() => {
  const url = new URL(DEVICE_PATH, ORIGIN);
  url.protocol = "wss:";
  return url.href;
})();

export class Link extends EventEmitter<{ state: [LinkState]; frame: [Frame] }> {
  readonly #key: string;
  /** When the doors' directory surely holds the key everywhere, in ms. */
  readonly #settled: number;
  readonly #net: LinkNet;
  #unwake: () => void = () => {};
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
   * The link opened with the device's `key`, claimed at `claimedAt` (ms), by its host's
   * network (`net`); it keeps itself open until `close`.
   */
  constructor(key: string, claimedAt: number, net: LinkNet) {
    super();
    this.#key = key;
    this.#settled = claimedAt + KEY_SETTLED_S * 1000;
    this.#net = net;
    this.#unwake = net.woke?.(this.#woke) ?? (() => {});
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
    this.#unwake();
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
    const socket = this.#net.open(URL_OF_LINK, { Authorization: `Bearer ${this.#key}` });
    this.#socket = socket;
    socket.addEventListener("message", (event) => {
      if (socket === this.#socket) {
        this.#heard(socket, String(event.data));
      }
    });
    socket.addEventListener("close", (event) => {
      if (socket === this.#socket) {
        this.#closed(event.code, event.reason);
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
    this.#retry = setTimeout(() => this.#open(), retryIn(this.#failures));
    this.#set({ kind: "offline", said: reason === "" ? `closed (${code})` : reason });
  }
}
