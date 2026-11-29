/**
 * This computer paired to its owner's account (ADR-040 decision 8;
 * `docs/decisions/untangle-2026-11/desktop-pairing.md`): the desktop app's half of the device
 * door (`contract/src/device.ts`).
 *
 * - **Pairing** is RFC 8628's flow on the owner's own sign-in. The app asks (`devices/pair`,
 *   on its first-party token), naming this computer and its system; shows the user code and
 *   where to approve it, and opens the owner's browser on the owner app's page with the code
 *   (`verification_uri_complete`), where the owner approves it in their own session. It
 *   polls the doors' `DEVICE_TOKEN_PATH` at `interval`, slower by `SLOW_DOWN_S` at each
 *   `slow_down` and twice as slow at each poll that gets no answer in `POLL_TIMEOUT_S`
 *   (§3.5), until it is handed the device's key, or the owner refuses, or the code lapses.
 * - **The key** is kept only in the operating system's keychain (`keychain.ts`), as the
 *   sign-in is: a computer with none cannot be paired, since a key it could not keep would
 *   leave a paired computer behind at every quit. One the keychain refuses to seal now is held
 *   in memory, and sealed again each time the link attaches, until it holds.
 * - **The link** (`link.ts`) opens with the key, whether the owner is signed in or not: a
 *   sign-in that lapses does not stop what the computer runs. When the doors say the key
 *   opens nothing, the app forgets it and says so.
 * - **Whose it is.** A pairing is shown, and unpaired, only under the account it is one of:
 *   at each new sign-in (and the kept one at the start), the app reads that account's
 *   computers (`devices`, the owner's object: strongly consistent) before it shows the pairing
 *   as that account's. One not among them was removed, or is another account's (its sign-in
 *   ended without a sign-out, and someone else signed in): the app forgets it, since it cannot
 *   revoke it under this account, and says that account should remove it.
 * - **Unpair** removes this computer at the doors first (`devices/revoke`, on the owner's
 *   token), so its key opens nothing and what it runs is settled, then forgets the key. A
 *   computer this account no longer has is forgotten; doors that cannot be reached leave it
 *   paired, and the refusal is the caller's to show.
 */
import { EventEmitter } from "node:events";
import { hostname } from "node:os";
import { setTimeout as wait } from "node:timers/promises";

import { net, shell } from "electron";

import { DEVICE_TOKEN_PATH, PAIR_STATES, SLOW_DOWN_S } from "../../contract/src/device.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { KEY_NAME_MAX } from "../../contract/src/limits.ts";
import { type Owner, Refused } from "./account.ts";
import { keychain, Kept } from "./keychain.ts";
import { Link, type LinkState } from "./link.ts";
import { json } from "./signin.ts";

/** A pairing that did not finish, in words the window shows as they are. */
export class PairingFailed extends Error {
  override readonly name = "PairingFailed";
}

/** What the window says when the kept pairing could not be opened (`keychain.ts`). */
export const FORGOTTEN = "The pairing kept on this computer could not be read, so it was " +
  "forgotten. Pair this computer again.";
/** What the window says when the doors no longer take this computer's key. */
export const REMOVED = "This computer was removed from your account, so it is no longer " +
  "paired. Pair it again to use it.";
/** What the window says when the account signed in does not have this computer. */
export const NOT_THIS_ACCOUNT = "This computer's pairing is not one of this account's " +
  "computers, so it is unpaired here: it was removed, or it belongs to another TinyAssets " +
  "account, which should remove it under Your computers.";

/** A poll with no answer this long is RFC 8628 §3.5's connection timeout. */
const POLL_TIMEOUT_S = 30;

/** The device's key as its poll was answered once, and when, kept whole in the keychain. */
interface Device {
  readonly device_key: string;
  readonly device_id: string;
  readonly name: string;
  /** When the app was handed the key, in ms: the doors' directory lags it (`link.ts`). */
  readonly claimed_at: number;
}

/** The pairing's ask, as the doors answer it (`doors/src/device.ts` `pairDevice`). */
interface Asked {
  readonly device_code: string;
  readonly user_code: string;
  readonly verification_uri: string;
  readonly verification_uri_complete: string;
  readonly expires_in: number;
  readonly interval: number;
}

/** What the window shows of this computer's pairing. */
export type PairingView =
  | { readonly state: "unpaired"; readonly keychain: boolean; readonly said: string | null }
  | { readonly state: "pairing"; readonly user_code: string; readonly verification_uri: string }
  | { readonly state: "paired"; readonly name: string; readonly kept: boolean;
      readonly link: LinkState;
      /** Whether the account signed in is known to have this computer: its Unpair is shown. */
      readonly mine: boolean };

/** The systems the doors name (`DEVICE_OSES`), by Node's name for them. */
const SYSTEMS: Readonly<Record<string, string>> = Object.freeze({
  darwin: "macos", win32: "windows", linux: "linux" });

const TOKEN_URL = `${ORIGIN}${DEVICE_TOKEN_PATH}`;

function isDevice(value: unknown): value is Omit<Device, "claimed_at"> {
  const given = value as Partial<Device> | null;
  return typeof given?.device_key === "string" && typeof given.device_id === "string"
    && typeof given.name === "string";
}

/** A kept seal's device, or null when it is not one: unreadable, as a seal cut short is. */
function sealed(text: string): Device | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return isDevice(value) && typeof (value as Partial<Device>).claimed_at === "number"
    ? value as Device : null;
}

/** An address the doors answered, only if it is on the doors' own origin. */
function onDoors(address: string): URL {
  const url = URL.parse(address);
  if (url?.origin !== ORIGIN) {
    throw new PairingFailed("TinyAssets answered a page to approve on that is not its own.");
  }
  return url;
}

/** This computer while it is paired: its key, its link, and whether the key is sealed. */
interface Paired {
  readonly device: Device;
  readonly link: Link;
  /** Whether the key is sealed in the keychain, or held in memory alone. */
  sealed: boolean;
  /** The sign-in (`Owner.signIns`) whose account has this computer, once read; else null. */
  mine: number | null;
}

const LAPSED = "The code lapsed before it was approved. Pair again.";

export class Pairing extends EventEmitter<{ changed: [] }> {
  /** Whether this computer has a keychain to keep a device key in. */
  readonly keychain: boolean;
  readonly #owner: Owner;
  readonly #kept: Kept;
  #paired: Paired | null = null;
  #asked: Asked | null = null;
  #cancel: AbortController | null = null;
  /** Why the app is unpaired though nobody acted: an unreadable seal, or a removal. */
  #said: string | null;

  private constructor(owner: Owner, file: string, keychain: boolean, device: Device | null,
                      said: string | null) {
    super();
    this.#owner = owner;
    this.#kept = new Kept(file);
    this.keychain = keychain;
    this.#said = said;
    if (device !== null) {
      this.#attach(device, true, null);
    }
  }

  /** This computer's pairing kept at `file`, its link opened if it is paired. */
  static async open(file: string, owner: Owner): Promise<Pairing> {
    if (!await keychain()) {
      return new Pairing(owner, file, false, null, null);
    }
    const opened = await new Kept(file).open();
    if (opened.kind === "none") {
      return new Pairing(owner, file, true, null, null);
    }
    const device = opened.kind === "kept" ? sealed(opened.secret) : null;
    if (device === null) {
      await new Kept(file).forget();
      return new Pairing(owner, file, true, null, FORGOTTEN);
    }
    return new Pairing(owner, file, true, device, null);
  }

  /**
   * What the window shows, once the account signed in is known to have this computer, or
   * not (then the pairing is forgotten here). A read that fails leaves it unknown, and the
   * window shows no Unpair until it is.
   */
  async view(): Promise<PairingView> {
    if (this.#paired !== null && this.#owner.signedIn) {
      try {
        await this.#whose();
      } catch {
        // unknown for now; the window's own reads show why
      }
    }
    if (this.#paired !== null) {
      const { device, link, sealed: kept, mine } = this.#paired;
      return { state: "paired", name: device.name, kept, link: link.state,
               mine: mine !== null && mine === this.#owner.signIns };
    }
    if (this.#asked !== null) {
      return { state: "pairing", user_code: this.#asked.user_code,
               verification_uri: this.#asked.verification_uri };
    }
    return { state: "unpaired", keychain: this.keychain, said: this.#said };
  }

  /**
   * The device's key, while this computer is paired: handed by message to the device runner
   * alone (`runner-host.ts`), never to a window, an environment or an argument.
   */
  get key(): string | null {
    return this.#paired?.device.device_key ?? null;
  }

  /** The link, while this computer is paired: the device runner's way to its frames. */
  get link(): Link | null {
    return this.#paired?.link ?? null;
  }

  /**
   * Pair this computer: ask, open the owner's browser on the code, and poll until the owner
   * answers. Resolves once paired; a refusal, a lapse or a cancel is a `PairingFailed`. A
   * pairing already under way, or a computer already paired, is left as it is.
   */
  async pair(): Promise<void> {
    if (!this.keychain) {
      throw new PairingFailed("This computer has no keychain TinyAssets can keep its key in, " +
                              "so it cannot be paired.");
    }
    if (this.#paired !== null || this.#cancel !== null) {
      return;
    }
    this.#said = null;
    const cancel = new AbortController();
    this.#cancel = cancel;
    const signIn = this.#owner.signIns;
    try {
      const os = SYSTEMS[process.platform] ?? process.platform;
      const asked = await this.#owner.read<Asked>("devices/pair", {
        name: hostname().slice(0, KEY_NAME_MAX), os });
      this.#asked = asked;
      this.emit("changed");
      try {
        await shell.openExternal(onDoors(asked.verification_uri_complete).href);
      } catch (error) {
        throw error instanceof PairingFailed ? error
          : new PairingFailed("Your browser could not be opened. Open " +
                              `${asked.verification_uri} and approve the code ` +
                              `${asked.user_code} there.`);
      }
      const device = await this.#poll(asked, cancel.signal);
      this.#attach(device, await this.#kept.keep(JSON.stringify(device)), signIn);
    } catch (error) {
      throw cancel.signal.aborted ? new PairingFailed("The pairing was cancelled.") : error;
    } finally {
      this.#asked = null;
      this.#cancel = null;
      this.emit("changed");
    }
  }

  /** Stop the pairing under way, if any. */
  cancel(): void {
    this.#cancel?.abort();
  }

  /**
   * Remove this computer at the doors, then forget its key. One the account signed in does
   * not have is forgotten as `NOT_THIS_ACCOUNT`, never revoked under it.
   */
  async unpair(): Promise<void> {
    this.cancel();
    if (this.#paired === null || !await this.#whose()) {
      return;
    }
    try {
      await this.#owner.read("devices/revoke", { device_id: this.#paired.device.device_id });
    } catch (error) {
      if (!(error instanceof Refused && error.status === 404)) {
        throw error;
      }
    }
    await this.#forget(null);
  }

  /**
   * Whether the account signed in has this computer, read once a sign-in (`Owner.signIns`);
   * one it does not have is forgotten here. A failed read throws, leaving it unknown.
   */
  async #whose(): Promise<boolean> {
    const paired = this.#paired;
    const signIn = this.#owner.signIns;
    if (paired === null) {
      return false;
    }
    if (paired.mine === signIn) {
      return true;
    }
    const { devices } = await this.#owner.read<{ devices: { device_id: string }[] }>("devices");
    if (this.#paired !== paired) {
      return false;
    }
    if (devices.some((one) => one.device_id === paired.device.device_id)) {
      paired.mine = signIn;
      return true;
    }
    await this.#forget(NOT_THIS_ACCOUNT);
    return false;
  }

  /** The device's poll, per RFC 8628 §3.5, until it is answered its key or why not. */
  async #poll(asked: Asked, signal: AbortSignal): Promise<Device> {
    let interval = asked.interval;
    const lapses = Date.now() + asked.expires_in * 1000;
    for (;;) {
      await wait(interval * 1000, undefined, { signal });
      if (Date.now() >= lapses) {
        throw new PairingFailed(LAPSED);
      }
      let answer: Response;
      let body: Record<string, unknown> | null;
      try {
        answer = await net.fetch(TOKEN_URL, {
          method: "POST", body: JSON.stringify({ device_code: asked.device_code }),
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.any([signal, AbortSignal.timeout(POLL_TIMEOUT_S * 1000)]) });
        body = await json(answer);
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }
        interval *= 2;
        continue;
      }
      if (answer.ok && isDevice(body)) {
        return { device_key: body.device_key, device_id: body.device_id, name: body.name,
                 claimed_at: Date.now() };
      }
      const error = body?.["error"];
      if (error === PAIR_STATES.pending) {
        continue;
      }
      if (error === PAIR_STATES.slow) {
        interval += SLOW_DOWN_S;
        continue;
      }
      throw new PairingFailed(error === PAIR_STATES.denied
        ? "The pairing was refused in TinyAssets."
        : error === PAIR_STATES.expired ? LAPSED
          : `TinyAssets refused the pairing: ${typeof error === "string" ? error
            : `status ${answer.status}`}.`);
    }
  }

  /**
   * This computer paired with `device`, its link opened; `sealed` whether it is kept, `mine`
   * the sign-in whose account is known to have it.
   */
  #attach(device: Device, sealed: boolean, mine: number | null): void {
    const paired: Paired = { device, link: new Link(device.device_key, device.claimed_at),
                             sealed, mine };
    this.#paired = paired;
    paired.link.on("state", (state) => {
      if (state.kind === "revoked") {
        void this.#forget(REMOVED);
        return;
      }
      if (state.kind === "online" && !paired.sealed) {
        void this.#kept.keep(JSON.stringify(device)).then(async (kept) => {
          // Unpaired, or paired again, while the keychain sealed it: the file is put back to
          // what is held now, so no forgotten key outlives its Unpair there.
          if (this.#paired !== paired) {
            const now = this.#paired;
            await (now === null ? this.#kept.forget()
              : this.#kept.keep(JSON.stringify(now.device)));
            return;
          }
          paired.sealed = kept;
          this.emit("changed");
        });
      }
      this.emit("changed");
    });
  }

  async #forget(said: string | null): Promise<void> {
    this.#paired?.link.close();
    this.#paired = null;
    this.#said = said;
    await this.#kept.forget();
    this.emit("changed");
  }
}
