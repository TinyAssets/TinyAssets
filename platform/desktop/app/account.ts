/**
 * The owner's sign-in as this app holds it, in its main process alone: the window never sees
 * a token (`window.ts`). The access token lives in memory; the refresh token is kept across
 * restarts only in the operating system's keychain, through Electron's `safeStorage` (macOS
 * Keychain, Windows DPAPI, the Linux desktop's secret store). Where that store is missing, as
 * on a Linux desktop with no keyring, `safeStorage` would fall back to a fixed key that
 * protects nothing (`basic_text`), so the sign-in is not kept and the window says so.
 *
 * Reads go to the owner's own surface (`/app/api/*`) with the owner's first-party token, as
 * the owner's web app reads it. A native request carries no `Origin`, so no owner session
 * rides it: the doors take it for reads and refuse every widening (`doors/src/session.ts`).
 */
import { readFile, rename, rm, writeFile } from "node:fs/promises";

import { net, safeStorage } from "electron";

import { APP_RESOURCE } from "../../contract/src/identity.ts";
import { begin, json, renew, SignInEnded, type Signing, type Tokens } from "./signin.ts";

/** An answer of the owner surface that refused, in the doors' own words. */
export class Refused extends Error {
  override readonly name = "Refused";
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Whether this computer can keep a secret for this app: a real store, not the fixed key. */
async function keychain(): Promise<boolean> {
  return await safeStorage.isAsyncEncryptionAvailable()
    && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");
}

/**
 * What the window says when the kept sign-in could not be opened: the keychain's entry for the
 * app reset or removed, the profile moved to a computer whose keychain key differs, or the file
 * cut short. The file is removed, so the app opens signed out, never failing at every launch.
 */
export const FORGOTTEN = "The sign-in kept on this computer could not be read, so it was " +
  "forgotten. Sign in again.";

/** The sign-in held: its refresh token, and an access token once one is issued or renewed. */
interface Held {
  readonly access_token: string | null;
  readonly refresh_token: string;
}

export class Owner {
  /** Whether the sign-in is kept across restarts, in the keychain. */
  readonly kept: boolean;
  /** `FORGOTTEN` when a kept sign-in could not be read at the app's start, else null. */
  readonly forgotten: string | null;
  readonly #file: string;
  #held: Held | null;
  #signing: Signing | null = null;
  #renewing: Promise<string> | null = null;

  private constructor(kept: boolean, file: string, held: Held | null,
                      forgotten: string | null) {
    this.kept = kept;
    this.forgotten = forgotten;
    this.#file = file;
    this.#held = held;
  }

  /**
   * The owner's sign-in kept at `file`, if any. It is renewed at the first read, so the app
   * opens with no network; a kept sign-in the doors no longer know then (a sign-out elsewhere,
   * or a revoke in the owner's app) is forgotten. One the keychain cannot open is forgotten
   * here (`FORGOTTEN`), and one sealed under a key the system has since rotated is sealed again
   * at once.
   */
  static async open(file: string): Promise<Owner> {
    const kept = await keychain();
    if (!kept) {
      return new Owner(false, file, null, null);
    }
    let sealed: Buffer;
    try {
      sealed = await readFile(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return new Owner(true, file, null, null);
      }
      throw error;
    }
    let opened: { result: string; shouldReEncrypt: boolean };
    try {
      opened = await safeStorage.decryptStringAsync(sealed);
    } catch {
      await rm(file, { force: true });
      return new Owner(true, file, null, FORGOTTEN);
    }
    const owner = new Owner(true, file, { access_token: null, refresh_token: opened.result },
                            null);
    if (opened.shouldReEncrypt) {
      await owner.#keep(opened.result);
    }
    return owner;
  }

  get signedIn(): boolean {
    return this.#held !== null;
  }

  get signingIn(): boolean {
    return this.#signing !== null;
  }

  /** Sign in in the owner's browser; a sign-in already under way is the one waited on. */
  async signIn(): Promise<void> {
    if (this.#signing === null) {
      this.#signing = begin();
      try {
        await this.#hold(await this.#signing.done);
      } finally {
        this.#signing = null;
      }
      return;
    }
    await this.#signing.done;
  }

  /** Stop waiting for the sign-in under way, if any. */
  cancel(): void {
    this.#signing?.cancel();
  }

  /**
   * Sign out: the doors end this app's grant first (its tokens, and nothing of the owner's
   * other apps), then the app forgets it. A doors that cannot be reached leaves the owner
   * signed in, and the refusal is the caller's to show.
   */
  async signOut(): Promise<void> {
    await this.read("session/close");
    await this.#forget();
  }

  /** The owner surface's answer at `path`, renewing the sign-in once if it has expired. */
  async read<T>(path: string): Promise<T> {
    const held = this.#held;
    if (held === null) {
      throw new Refused(401, "sign in required");
    }
    let answer = held.access_token === null ? null : await this.#post(path, held.access_token);
    if (answer === null || answer.status === 401) {
      answer = await this.#post(path, await this.#renewed(held));
    }
    const body = await json(answer);
    if (!answer.ok) {
      if (answer.status === 401) {
        await this.#forget();
      }
      throw new Refused(answer.status, typeof body?.["error"] === "string" ? body["error"]
        : `status ${answer.status}`);
    }
    if (body === null) {
      throw new Refused(answer.status, `status ${answer.status}, not the doors' JSON`);
    }
    return body as T;
  }

  #post(path: string, token: string): Promise<Response> {
    return net.fetch(`${APP_RESOURCE}/api/${path}`, {
      method: "POST", body: "{}",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` } });
  }

  /**
   * The access token renewed, once for every read that needed it at once: a refresh token is
   * spent by its renewal. Only a sign-in the doors no longer know is forgotten; any other
   * refusal, like a network failure, leaves it kept for the next read.
   */
  async #renewed(held: Held): Promise<string> {
    this.#renewing ??= (async () => {
      try {
        const tokens = await renew(held.refresh_token);
        await this.#hold(tokens);
        return tokens.access_token;
      } catch (error) {
        if (error instanceof SignInEnded) {
          await this.#forget();
        }
        throw error;
      } finally {
        this.#renewing = null;
      }
    })();
    return await this.#renewing;
  }

  async #hold(tokens: Tokens): Promise<void> {
    this.#held = tokens;
    if (this.kept) {
      await this.#keep(tokens.refresh_token);
    }
  }

  /**
   * The refresh token sealed by the keychain at `file`, replacing it whole. Keeping is for the
   * next start, never this one: a keychain that refuses now (locked, its prompt refused) or a
   * write that fails leaves the sign-in held in memory, sealed again at its next renewal, and
   * the next start without it asks for a sign-in.
   */
  async #keep(refreshToken: string): Promise<void> {
    const next = `${this.#file}.next`;
    try {
      await writeFile(next, await safeStorage.encryptStringAsync(refreshToken), { mode: 0o600 });
      await rename(next, this.#file);
    } catch (error) {
      console.error(`the sign-in could not be kept: ${error instanceof Error ? error.message
        : error}`);
    }
  }

  async #forget(): Promise<void> {
    this.#held = null;
    await rm(this.#file, { force: true });
  }
}
