/**
 * The owner's sign-in as this app holds it, in its main process alone: the window never sees
 * a token (`window.ts`). The access token lives in memory; the refresh token is kept across
 * restarts only in the operating system's keychain (`keychain.ts`), and where this computer
 * has none, the sign-in is not kept and the window says so.
 *
 * Reads go to the owner's own surface (`/app/api/*`) with the owner's first-party token, as
 * the owner's web app reads it. A native request carries no `Origin`, so no owner session
 * rides it: the doors take it for reads and refuse every widening (`doors/src/session.ts`).
 */
import { net } from "electron";

import { APP_RESOURCE } from "../../contract/src/identity.ts";
import { keychain, Kept } from "./keychain.ts";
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

/** What the window says when the kept sign-in could not be opened (`keychain.ts`). */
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
  readonly #kept: Kept;
  #held: Held | null;
  #signing: Signing | null = null;
  #renewing: Promise<string> | null = null;
  #signIns = 0;

  private constructor(kept: boolean, file: Kept, held: Held | null,
                      forgotten: string | null) {
    this.kept = kept;
    this.forgotten = forgotten;
    this.#kept = file;
    this.#held = held;
  }

  /**
   * The owner's sign-in kept at `file`, if any. It is renewed at the first read, so the app
   * opens with no network; a kept sign-in the doors no longer know then (a sign-out elsewhere,
   * or a revoke in the owner's app) is forgotten. One the keychain cannot open is forgotten
   * here (`FORGOTTEN`).
   */
  static async open(file: string): Promise<Owner> {
    const kept = new Kept(file);
    if (!await keychain()) {
      return new Owner(false, kept, null, null);
    }
    const opened = await kept.open();
    return opened.kind === "kept"
      ? new Owner(true, kept, { access_token: null, refresh_token: opened.secret }, null)
      : new Owner(true, kept, null, opened.kind === "unreadable" ? FORGOTTEN : null);
  }

  get signedIn(): boolean {
    return this.#held !== null;
  }

  get signingIn(): boolean {
    return this.#signing !== null;
  }

  /**
   * How many sign-ins finished since the app started: a new one may be another account's, so
   * what was known of the last one's account (`pairing.ts`) is read again.
   */
  get signIns(): number {
    return this.#signIns;
  }

  /** Sign in in the owner's browser; a sign-in already under way is the one waited on. */
  async signIn(): Promise<void> {
    if (this.#signing === null) {
      this.#signing = begin();
      try {
        await this.#hold(await this.#signing.done);
        this.#signIns += 1;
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

  /**
   * The owner surface's answer at `path` to `request`, renewing the sign-in once if it has
   * expired.
   */
  async read<T>(path: string, request: object = {}): Promise<T> {
    const held = this.#held;
    if (held === null) {
      throw new Refused(401, "sign in required");
    }
    const body = JSON.stringify(request);
    let answer = held.access_token === null ? null
      : await this.#post(path, body, held.access_token);
    if (answer === null || answer.status === 401) {
      answer = await this.#post(path, body, await this.#renewed(held));
    }
    const given = await json(answer);
    if (!answer.ok) {
      if (answer.status === 401) {
        await this.#forget();
      }
      throw new Refused(answer.status, typeof given?.["error"] === "string" ? given["error"]
        : `status ${answer.status}`);
    }
    if (given === null) {
      throw new Refused(answer.status, `status ${answer.status}, not the doors' JSON`);
    }
    return given as T;
  }

  #post(path: string, body: string, token: string): Promise<Response> {
    return net.fetch(`${APP_RESOURCE}/api/${path}`, {
      method: "POST", body,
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

  /**
   * The sign-in held, and its refresh token kept for the next start. A keychain that refuses
   * now leaves the last seal it kept (`Kept.keep`), and this one is sealed again at the next
   * renewal: the next start renews from the last seal kept, and signs in again if the doors
   * have since spent it.
   */
  async #hold(tokens: Tokens): Promise<void> {
    this.#held = tokens;
    if (this.kept) {
      await this.#kept.keep(tokens.refresh_token);
    }
  }

  async #forget(): Promise<void> {
    this.#held = null;
    await this.#kept.forget();
  }
}
