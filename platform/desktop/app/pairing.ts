/**
 * This computer paired to its owner's account (ADR-040 decision 8;
 * `docs/decisions/untangle-2026-11/desktop-pairing.md`): the desktop app's half of the device
 * door (`contract/src/device.ts`).
 *
 * - **Pairing** is RFC 8628's flow on the owner's own sign-in. The app asks (`devices/pair`,
 *   on its first-party token), naming this computer, its system and a key it holds: the
 *   helper's, or one the app makes for this pairing alone and holds in memory, whose proof
 *   claims it, so a copy of its code claims nothing. It shows the user code and where to
 *   approve it, and opens the owner's browser on the owner app's page with the code
 *   (`verification_uri_complete`), where the owner approves it in their own session. It
 *   polls the doors' `DEVICE_TOKEN_PATH` as the contract's `devicePoll` does (§3.5), a poll
 *   with no answer in `POLL_TIMEOUT_S` one that failed, until it is answered its device (whose
 *   key is that id's with the secret its claim made, `deviceClaim`), or the owner refuses or
 *   withdraws it, or it is gone (a newer one took its slot, or it
 *   was cancelled or erased).
 * - **The pairing asked** has no life of its own at the doors, so the app ends it there
 *   (`DEVICE_CANCEL_PATH`) once it is done with it. Its record (`pairing.txt`; the rule is
 *   `pairing-claim-retry.md` decision 4) names what it is for: its device code from the ask on (the
 *   code claims nothing without the key), and its device's id from its claim's answer on, before
 *   the app holds that device. Every write, read and removal of the record runs in one chain
 *   (`#touched`), and a removal takes only a record that names its caller: the pairing whose device
 *   is held forgets the one naming its code once the device is kept, sealed or not, and the start
 *   forgets one naming the device it opened kept. Any other record is ended, as an unheld
 *   pairing's: as its pairing ends without a device held (a cancelled helper's claim settled first,
 *   `#claimCancelled`), before the app asks another, which waits until the doors take the cancel,
 *   and at the next start, for one a quit or a crash left. A claim whose answer was lost is
 *   answered again at the next poll (`untangle-2026-11/pairing-claim-retry.md`), and a cancel of a
 *   claimed pairing revokes the device it made, so ending one is never a stray computer left
 *   behind; a held device's first attach ends its pairing at the doors. A device held but never
 *   sealed strays at a quit (`untangle/pairing-seal-refused`, owed in `pairing-claim-retry.md`).
 * - **The key** is kept where its store keeps it (`store.ts`): by the protected install's
 *   helper, root's alone, where one runs; else only in the operating system's keychain
 *   (`keychain.ts`), as the sign-in is: a computer with neither cannot be paired, since a key
 *   it could not keep would leave a paired computer behind at every quit. One the keychain
 *   refuses to seal now is held in memory, and sealed again each time the link attaches, until
 *   it holds. The store lands its keeps and forgets in the order asked (`DeviceStore`), so a
 *   forget asked while a keep still seals lands after it.
 * - **The link** opens with the key, whether the owner is signed in or not: a sign-in that
 *   lapses does not stop what the computer runs. The app holds it where the keychain keeps
 *   the key (`link.ts`); the helper holds it where the helper does. When the doors
 *   say the key opens nothing, the app forgets it and says so.
 * - **Whose it is.** A pairing is shown, and unpaired, only under the account it is one of:
 *   at each new sign-in (and the kept one at the start), the app reads that account's
 *   computers (`devices`, the owner's object: strongly consistent) before it shows the pairing
 *   as that account's. One not among them was removed, or is another account's (its sign-in
 *   ended without a sign-out, and someone else signed in): the app forgets it, since it cannot
 *   revoke it under this account, and says that account should remove it.
 * - **Unpair** removes this computer at the doors first (`devices/revoke`, on the owner's
 *   token), so its key opens nothing and what it runs is settled, then forgets the key. A
 *   computer this account no longer has is forgotten; doors that cannot be reached leave it
 *   paired, and the refusal is the caller's to show. Unpair (and so a sign-out), a removal and
 *   a pairing not this account's each end once the key's forget landed, and the window says
 *   unpaired only then (`view`): no forgotten key outlives them.
 */
import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFile, rm, writeFile } from "node:fs/promises";
import { hostname } from "node:os";

import { net, shell } from "electron";

import {
  DEVICE_CANCEL_PATH, DEVICE_TOKEN_PATH, deviceClaim, devicePoll, PAIR_STATES,
} from "../../contract/src/device.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { KEY_NAME_MAX } from "../../contract/src/limits.ts";
import { DEVICE_OS } from "../install/system.ts";
import { Serial } from "../runner/serial.ts";
import type { InstallState } from "../../contract/src/device.ts";
import { type Owner, Refused } from "./account.ts";
import type { Link, LinkState } from "./link.ts";
import { json } from "./signin.ts";
import type { Device, DeviceStore, LinkView, ProtectedKey } from "./store.ts";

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

/** The pairing's ask, as the doors answer it (`doors/src/device.ts` `pairDevice`). */
interface Asked {
  readonly device_code: string;
  readonly user_code: string;
  readonly verification_uri: string;
  readonly verification_uri_complete: string;
  readonly interval: number;
}

/** What the window shows of this computer's pairing. */
export type PairingView =
  | { readonly state: "unpaired"; readonly keychain: boolean; readonly said: string | null;
      /**
       * The name of this computer's pairing from before its protected install, which a pairing
       * now moves to the install's helper, revoking its old key (§12); null for none.
       */
      readonly replacing: string | null;
      /** The protected copy's key, which the owner matches on the approval page; null for none. */
      readonly protectedKey: ProtectedKey | null }
  | { readonly state: "pairing"; readonly user_code: string; readonly verification_uri: string;
      readonly protectedKey: ProtectedKey | null }
  | { readonly state: "paired"; readonly name: string; readonly kept: boolean;
      readonly link: LinkState;
      /** Whether the account signed in is known to have this computer: its Unpair is shown. */
      readonly mine: boolean;
      /** Where its protected install stands (`InstallState`): only `proven` holds rules. */
      readonly install: InstallState;
      /** Whether it takes runs at all (`DeviceStore` `runsHere`). */
      readonly runs: boolean };


const TOKEN_URL = `${ORIGIN}${DEVICE_TOKEN_PATH}`;
const CANCEL_URL = `${ORIGIN}${DEVICE_CANCEL_PATH}`;

/** What the window says when the doors could not end the pairing this app asked last. */
export const NOT_ENDED = "TinyAssets could not be reached to end this computer's last " +
  "pairing, so it asks no other yet. Try again.";

/**
 * The pairing `file` records ended at the doors (`DEVICE_CANCEL_PATH`), and the file gone:
 * answered `200` whether it stood or not, and `invalid_grant` for a code that names none. Any
 * other answer, or none, throws, and the file stays for the next try.
 */
async function ended(file: string): Promise<void> {
  const record = await recorded(file);
  if (record === null) {
    return;
  }
  const answer = await net.fetch(CANCEL_URL, {
    method: "POST", body: JSON.stringify({ device_code: record.code }),
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(POLL_TIMEOUT_S * 1000) });
  if (!answer.ok && (await json(answer))?.["error"] !== "invalid_grant") {
    throw new Error(`the doors answered its cancel ${answer.status}`);
  }
  await rm(file, { force: true });
}

/** What a pairing's record names: its device code, and its device's id once its claim answers. */
interface PairingRecord {
  readonly code: string;
  readonly device: string | null;
}

/** The pairing `file` records, its lines its code and its device's id; null for none. */
async function recorded(file: string): Promise<PairingRecord | null> {
  try {
    const [code, device] = (await readFile(file, "utf8")).split("\n");
    return { code: code!, device: device ?? null };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/** The pairing a keychain kept from before the protected install, which the next replaces. */
export interface Replacing {
  readonly device_id: string;
  readonly name: string;
  /** Its keychain copy forgotten, once the replacing pairing is claimed. */
  forget(): Promise<void>;
}

/**
 * A helper's claim's answer, as the pairing takes it: the device, or why not; cancelled as
 * soon as `signal` is, or at once if it already was, with the cancel's own error (its reason).
 */
async function claimed(claim: Promise<Device | { error: string } | { said: string }>,
                       signal: AbortSignal): Promise<Device> {
  const answer = await Promise.race([claim, new Promise<never>((_resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) {
      stop();
    } else {
      signal.addEventListener("abort", stop, { once: true });
    }
  })]);
  if ("error" in answer) {
    throw new PairingFailed(refused(answer.error));
  }
  if ("said" in answer) {
    throw new PairingFailed(`The protected copy could not claim the pairing: ${answer.said}.`);
  }
  return answer;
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
  readonly link: LinkView;
  /** Whether the key is sealed in the keychain, or held in memory alone. */
  sealed: boolean;
  /** The sign-in (`Owner.signIns`) whose account has this computer, once read; else null. */
  mine: number | null;
}

/**
 * What the window says when the doors refuse a claim, the app's own poll's or the helper's,
 * by their `error`. A pairing gone made no device this computer lacks (a lost answer is
 * answered again), so there is nothing to remove.
 */
function refused(error: string): string {
  return error === PAIR_STATES.denied ? "The pairing was refused in TinyAssets."
    : error === PAIR_STATES.expired ? "This pairing has ended, and this computer is not " +
      "paired. Pair again."
      : `TinyAssets refused the pairing: ${error}.`;
}

export class Pairing extends EventEmitter<{ changed: [] }> {
  /** Whether this computer has a keychain, or a helper, to keep a device key in. */
  readonly keychain: boolean;
  readonly #owner: Owner;
  readonly #store: DeviceStore;
  /** Where the pairing this app asked is recorded (`PairingRecord`) until it is ended. */
  readonly #asking: string;
  /**
   * Every write, read and removal of the record in `#asking`, each after the one before it,
   * whether that one failed or not, so none comes between another's read and its removal.
   */
  readonly #touched = new Serial();
  /** The store's last forget asked (`#storeForget`), which an unpaired view waits for. */
  #forgetting: Promise<void> = Promise.resolve();
  #paired: Paired | null = null;
  #asked: Asked | null = null;
  #cancel: AbortController | null = null;
  /** The pairing under way settled, its claim dropped: what a Pair during its cancel waits on. */
  #settled: Promise<void> = Promise.resolve();
  /** Why the app is unpaired though nobody acted: an unreadable seal, or a removal. */
  #said: string | null;
  /** The pairing from before the protected install this computer's next pairing replaces. */
  #replacing: Replacing | null;
  private constructor(owner: Owner, store: DeviceStore, asking: string, keychain: boolean,
                      device: Device | null, said: string | null, replacing: Replacing | null) {
    super();
    this.#owner = owner;
    this.#store = store;
    this.#asking = asking;
    this.keychain = keychain;
    this.#said = said;
    this.#replacing = replacing;
    if (device !== null) {
      this.#attach(device, true, null);
    }
  }

  /**
   * This computer's pairing kept in `store`, its link opened if it is paired; `asking`, the
   * file a pairing this app asks is kept in until it is ended, and one a quit or a crash left
   * there ended at the doors now; `replacing`, a pairing the keychain kept from before the
   * protected install, which the next pairing replaces.
   */
  static async open(store: DeviceStore, owner: Owner, asking: string,
                    replacing: Replacing | null = null): Promise<Pairing> {
    const pairing = await Pairing.#opened(store, owner, asking, replacing);
    pairing.#leftover(pairing.#paired?.device.device_id ?? null);
    return pairing;
  }

  static async #opened(store: DeviceStore, owner: Owner, asking: string,
                       replacing: Replacing | null): Promise<Pairing> {
    if (!await store.can()) {
      return new Pairing(owner, store, asking, false, null, null, null);
    }
    const device = await store.open();
    if (device === null) {
      return new Pairing(owner, store, asking, true, null, null, replacing);
    }
    if (device === "unreadable") {
      await store.forget();
      return new Pairing(owner, store, asking, true, null, FORGOTTEN, null);
    }
    return new Pairing(owner, store, asking, true, device, null, null);
  }

  /**
   * The pairing this app asked last ended at the doors, after any ending under way: what it
   * waits on. Its failure is said in the app's output; the next start or ask tries again.
   */
  #end(): Promise<void> {
    const end = this.#touched.run(this.#asking, () => ended(this.#asking));
    end.catch((error: unknown) => {
      console.error(`this computer's last pairing was not ended at the doors: ${
        error instanceof Error ? error.message : String(error)}`);
    });
    return end;
  }

  /** The record written to name the pairing of `code`, and its device once its claim answers. */
  #record(code: string, device: string | null): Promise<void> {
    return this.#touched.run(this.#asking, () => writeFile(this.#asking, device === null ? code
      : `${code}\n${device}`, { mode: 0o600 }));
  }

  /**
   * The record of a pairing whose device is held forgotten, never ended at the doors, which
   * would revoke that device: the device's first attach ends its pairing there. Forgotten only
   * if it names that pairing's `code`, so a newer pairing's record stays.
   */
  #claimedHeld(code: string): Promise<void> {
    return this.#touched.run(this.#asking, async () => {
      if ((await recorded(this.#asking))?.code === code) {
        await rm(this.#asking, { force: true });
      }
    });
  }

  /**
   * At the start, the record a quit or a crash left: forgotten if it names the device `kept`
   * (a quit between that device's keep and its record's forget), since ending it would revoke
   * that device; else ended, as an unheld pairing's. As any end's, its failure is said in the
   * app's output and tried again by the next ask or start: the start never waits on it.
   */
  #leftover(kept: string | null): void {
    this.#touched.run(this.#asking, async () => {
      const record = await recorded(this.#asking);
      if (record === null) {
        return;
      }
      await (kept !== null && record.device === kept ? rm(this.#asking, { force: true })
        : ended(this.#asking));
    }).catch((error: unknown) => {
      console.error(`this computer's last pairing was not ended or forgotten at its start: ${
        error instanceof Error ? error.message : String(error)}`);
    });
  }

  /**
   * What the window shows, once the account signed in is known to have this computer, or
   * not (then the pairing is forgotten here). A read that fails leaves it unknown, and the
   * window shows no Unpair until it is. While unpaired, it waits for the store's last forget
   * asked (`#storeForget`), behind any keep still sealing: the window is drawn again at any
   * change, its own or another's, and never says unpaired while a forget asked is pending. A
   * cancelled pairing says unpaired while its helper's claim settles, before that claim's
   * forget is asked (`#claimCancelled`).
   */
  async view(): Promise<PairingView> {
    if (this.#paired !== null && this.#owner.signedIn) {
      try {
        await this.#whose();
      } catch {
        // unknown for now; the window's own reads show why
      }
    }
    if (this.#paired === null) {
      await this.#forgetting;
    }
    if (this.#paired !== null) {
      const { device, link, sealed: kept, mine } = this.#paired;
      return { state: "paired", name: device.name, kept, link: link.state,
               mine: mine !== null && mine === this.#owner.signIns,
               install: this.#store.install(), runs: this.#store.runsHere() };
    }
    if (this.#asked !== null) {
      return { state: "pairing", user_code: this.#asked.user_code,
               verification_uri: this.#asked.verification_uri,
               protectedKey: this.#store.protectedKey() };
    }
    return { state: "unpaired", keychain: this.keychain, said: this.#said,
             replacing: this.#replacing?.name ?? null,
             protectedKey: this.#store.protectedKey() };
  }

  /** Whether this computer is paired now, the app or the protected install's helper its keeper. */
  get paired(): boolean {
    return this.#paired !== null;
  }

  /**
   * The device's key, while this computer is paired and the app keeps it: handed by message
   * to the app's device runner alone (`runner-host.ts`), never to a window, an environment or
   * an argument. Where the helper keeps it, the app has none, and its runner is the helper's.
   */
  get key(): string | null {
    const key = this.#paired?.device.device_key;
    return key === undefined || key === "" ? null : key;
  }

  /** The app's own link, while it holds one: its device runner's way to its frames. */
  get link(): Link | null {
    return this.key === null ? null : this.#paired!.link as Link;
  }

  /**
   * Pair this computer: end the pairing it asked last, ask, open the owner's browser on the
   * code, and poll until the owner answers. Resolves once paired; a refusal, a pairing gone or
   * a cancel is a `PairingFailed`. A pairing already under way, or a computer already paired,
   * is left as it is. It holds its device at one point (`held`): before it, a cancel or a
   * failure drops the claim and ends the pairing at the doors; from it on, nothing is a
   * cancel, a failing step (its keep, its record's forget, a replaced pairing's) is that
   * step's own, and the device stays, sealed or not.
   */
  async pair(): Promise<void> {
    if (!this.keychain) {
      throw new PairingFailed("This computer has no keychain TinyAssets can keep its key in, " +
                              "so it cannot be paired.");
    }
    if (this.#cancel?.signal.aborted === true) {
      // A cancelled pairing still settling its helper's claim (`#claimCancelled`): this one is
      // asked once it has.
      await this.#settled;
    }
    if (this.#paired !== null || this.#cancel !== null) {
      return;
    }
    this.#said = null;
    const cancel = new AbortController();
    this.#cancel = cancel;
    let settle: () => void = () => undefined;
    this.#settled = new Promise((resolve) => {
      settle = resolve;
    });
    const signIn = this.#owner.signIns;
    let claim: ReturnType<NonNullable<DeviceStore["claim"]>> | null = null;
    let held = false;
    try {
      try {
        await this.#end();
      } catch {
        throw new PairingFailed(NOT_ENDED);
      }
      const os = DEVICE_OS[process.platform] ?? process.platform;
      // The key the pairing names, whose proof claims it: a helper's own, which then claims it
      // itself, naming the pairing from before it, which it replaces (§12); else one made here
      // for this pairing alone, held in memory until it ends.
      const helped = this.#store.claim !== undefined;
      const helperKey = this.#store.helperKey();
      if (helped && helperKey === null) {
        throw new PairingFailed("The protected copy has not said its key yet. Try again.");
      }
      const own = helped ? null : generateKeyPairSync("ed25519");
      const replacing = helped ? this.#replacing : null;
      const asked = await this.#owner.read<Asked>("devices/pair", {
        name: hostname().slice(0, KEY_NAME_MAX), os,
        key: helperKey ?? own!.publicKey.export({ format: "jwk" }).x!,
        ...helped ? { helper: true } : {},
        ...replacing === null ? {} : { replaces: replacing.device_id } });
      await this.#record(asked.device_code, null);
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
      // A cancel while the pairing was asked or the browser opened: no claim starts.
      cancel.signal.throwIfAborted();
      claim = own === null ? this.#store.claim!(asked) : null;
      const device = claim === null ? await this.#poll(asked, own!.privateKey, cancel.signal)
        : await claimed(claim, cancel.signal);
      // Its record names its device before the app holds it, so a start beside that device
      // forgets the record rather than ending it.
      await this.#record(asked.device_code, device.device_id);
      cancel.signal.throwIfAborted();
      // Held: the one point the pairing holds its device. From here nothing is a cancel (it
      // shows no code and has no Cancel), a step that fails is its own failure, the device
      // stays, and this pairing never ends it at the doors, which would revoke it: it forgets
      // its record once the device is kept (`#claimedHeld`).
      held = true;
      this.#asked = null;
      this.#cancel = null;
      const paired = this.#attach(device, false, signIn);
      this.emit("changed");
      await this.#seal(paired);
      await this.#claimedHeld(asked.device_code);
      if (replacing !== null) {
        // Its old key opens nothing now: the keychain's copy goes too.
        this.#replacing = null;
        await replacing.forget();
      }
    } catch (error) {
      if (held) {
        throw error;
      }
      // Before it is held, a cancel or a failure drops the claim: the code is shown no more
      // while a helper's claim settles (one that answered a device is dropped), then the
      // pairing is ended at the doors, which revokes any device its claimed row made.
      this.#asked = null;
      this.emit("changed");
      let failed: string[] = [];
      try {
        failed = claim === null ? [] : await this.#claimCancelled(claim);
      } finally {
        this.#cancel = null;
        this.emit("changed");
        void this.#end().catch(() => undefined);
      }
      // What failed the pairing first, then each step of its drop that failed too. The cancel's
      // own error (its reason, or a request it aborted) is the cancel; any other error the
      // pairing caught is said beside it, even after a cancel.
      const said = (failure: unknown) => failure instanceof Error
        ? failure.message.replace(/[.]$/, "") : String(failure);
      const own = error === cancel.signal.reason
        || (error instanceof Error && error.name === "AbortError");
      const why = !cancel.signal.aborted ? said(error)
        : own ? "The pairing was cancelled" : `The pairing was cancelled (${said(error)})`;
      if (failed.length > 0) {
        throw new PairingFailed(`${why}, but ${failed.join("; and ")}.`);
      }
      throw cancel.signal.aborted ? new PairingFailed(`${why}.`) : error;
    } finally {
      settle();
    }
  }

  /**
   * A helper's claim its pairing dropped before its device was held, cancelled or failed, settled
   * before `pair` ends its pairing, which words what failed: a cancelled claim's helper polls no
   * more, but a poll it already sent is answered as it comes (`devicePoll`), so it may hold the
   * device by then. One it holds is dropped in Unpair's order reversed: the helper forgets it, then
   * the owner's object revokes it, so no link of its says the computer was removed after the user's
   * own cancel. The revoke runs whether or not the helper forgot, and each step that fails is
   * returned apart, as Unpair's failure is: the window shows it. A revoke the doors answer 404 is
   * of a device gone already (the object's `revoked: false`, `doors/src/device.ts` `revokeDevice`).
   * Its pairing's record is ended as any unheld one's, so a failed revoke is tried again by the
   * pairing's end, which revokes the device while its claimed row stands (not once its link
   * attached), and the message says both. A claim not settled in `POLL_TIMEOUT_S` is left to the
   * pairing's end, which revokes the device a claimed row made; a late paired answer then leaves
   * the helper holding that revoked device, and its link says so (REMOVED) at its attach.
   */
  async #claimCancelled(claim: ReturnType<NonNullable<DeviceStore["claim"]>>):
      Promise<string[]> {
    let timer: NodeJS.Timeout | undefined;
    const answer = await Promise.race([
      claim.catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), POLL_TIMEOUT_S * 1000);
      })]);
    clearTimeout(timer);
    if (answer === null || !("device_id" in answer)) {
      return [];
    }
    const why = (error: unknown) => error instanceof Error ? error.message : String(error);
    const failed: string[] = [];
    try {
      await this.#storeForget();
    } catch (error) {
      failed.push(`the protected copy did not forget the computer it had paired (${
        why(error)}), so it may say the computer was removed`);
    }
    try {
      await this.#owner.read("devices/revoke", { device_id: answer.device_id });
    } catch (error) {
      if (!(error instanceof Refused && error.status === 404)) {
        failed.push(`the computer it had paired was not removed from your account (${
          why(error)}): ending the pairing removes it unless its link attached, so remove it ` +
          "in Your computers if it is still there");
      }
    }
    return failed;
  }

  /**
   * Stop the pairing under way, if any: the helper's claim of it too, so a late approval of
   * its pairing claims nothing.
   */
  cancel(): void {
    if (this.#cancel !== null) {
      this.#store.cancelClaim?.().catch((error: unknown) => {
        console.error(`the pairing's claim was not cancelled: ${
          error instanceof Error ? error.message : String(error)}`);
      });
    }
    this.#cancel?.abort(new PairingFailed("The pairing was cancelled."));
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

  /**
   * The device's poll (`devicePoll`), on Chromium's network, each its claim's (`deviceClaim`:
   * its key secret's hash and `key`'s proof over it and its pairing's code hash), until it is
   * answered.
   */
  async #poll(asked: Asked, key: KeyObject, signal: AbortSignal): Promise<Device> {
    let ok = false;
    let status = 0;
    const claim = deviceClaim(asked.device_code,
                              (message) => sign(null, Buffer.from(message), key)
                                .toString("base64url"));
    if (claim === null) {
      throw new PairingFailed("TinyAssets answered a pairing code that is not one.");
    }
    const body = await devicePoll("this computer's", asked, async () => {
      const answer = await net.fetch(TOKEN_URL, {
        method: "POST", body: claim.body, headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(POLL_TIMEOUT_S * 1000)]) });
      ({ ok, status } = answer);
      return await json(answer) ?? {};
    }, signal);
    const device = ok ? claim.paired(body) : null;
    if (device !== null) {
      return { ...device, claimed_at: Date.now() };
    }
    const error = body["error"];
    throw new PairingFailed(refused(typeof error === "string" ? error : `status ${status}`));
  }

  /**
   * This computer paired with `device`, its link opened; `sealed` whether it is kept, `mine`
   * the sign-in whose account is known to have it.
   */
  #attach(device: Device, sealed: boolean, mine: number | null): Paired {
    const paired: Paired = { device, link: this.#store.link(device), sealed, mine };
    this.#paired = paired;
    paired.link.on("state", (state) => {
      if (state.kind === "revoked") {
        this.#forget(REMOVED).catch((error: unknown) => {
          console.error(`this computer, removed in TinyAssets, was not forgotten here: ${
            error instanceof Error ? error.message : String(error)}`);
        });
        return;
      }
      if (state.kind === "online" && !paired.sealed) {
        this.#seal(paired).catch((error: unknown) => {
          console.error(`this computer's pairing was not kept: ${
            error instanceof Error ? error.message : String(error)}`);
        });
      }
      this.emit("changed");
    });
    return paired;
  }

  /**
   * `paired`'s device kept by its store, and whether it is sealed said while it is held. One
   * unpaired, or paired again, while it seals is left to what came after: the store lands its
   * keeps and forgets in the order asked (`DeviceStore`), and that forget or keep was asked
   * after this keep, so no forgotten key outlives its Unpair.
   */
  async #seal(paired: Paired): Promise<void> {
    const kept = await this.#store.keep(paired.device);
    if (this.#paired === paired) {
      paired.sealed = kept;
      this.emit("changed");
    }
  }

  /**
   * Unpaired here, `said` why: the link closed and the key forgotten by its store, resolved
   * once that forget landed, after any keep still sealing.
   */
  async #forget(said: string | null): Promise<void> {
    this.#paired?.link.close();
    this.#paired = null;
    this.#said = said;
    try {
      await this.#storeForget();
    } finally {
      this.emit("changed");
    }
  }

  /** The store's forget, which an unpaired view waits for, landed or failed (`view`). */
  #storeForget(): Promise<void> {
    const forgot = this.#store.forget();
    this.#forgetting = forgot.catch(() => undefined);
    return forgot;
  }
}
