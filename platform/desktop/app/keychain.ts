/**
 * A secret this app keeps across restarts, sealed by the operating system's keychain through
 * Electron's `safeStorage` (macOS Keychain, Windows DPAPI, the Linux desktop's secret store),
 * one file a secret: the owner's sign-in (`account.ts`) and this computer's device key
 * (`pairing.ts`); and, though they are no secret, the owner's settings here (`setting.ts`), so
 * the app keeps one kind of file. Nothing of a secret is ever written unsealed.
 *
 * Where that store is missing, as on a Linux desktop with no keyring, `safeStorage` would fall
 * back to a fixed key that protects nothing (`basic_text`), so nothing is kept at all. A seal
 * the keychain cannot open (its entry for the app reset or removed, the profile moved to a
 * computer whose key differs, a file cut short) is removed, so the app opens without it rather
 * than failing at every launch; one sealed under a key the system has since rotated
 * (`shouldReEncrypt`) is sealed again at once. A `Kept`'s writes (its keeps and forgets) run
 * one at a time, in the order asked, each after the one before it landed or failed, as
 * `write-file-atomic` orders a file's writes: a forget asked after a keep still sealing (the
 * keychain may be waiting on its prompt) runs after it, so a keep asked before the forget cannot
 * write after it, and two keeps of one `Kept` do not run at once.
 */
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename } from "node:path";

import { safeStorage } from "electron";

import { Serial } from "../runner/serial.ts";

/** Whether this computer can keep a secret for this app: a real store, not the fixed key. */
export async function keychain(): Promise<boolean> {
  return await safeStorage.isAsyncEncryptionAvailable()
    && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");
}

/** What a secret's file held at the app's start. */
export type Opened =
  | { readonly kind: "kept"; readonly secret: string }
  | { readonly kind: "none" }
  | { readonly kind: "unreadable" };

/**
 * One secret's sealed file. Its writes are ordered by this `Kept` alone, so each file has one.
 * Only call it where `keychain()` is true.
 */
export class Kept {
  readonly #file: string;
  readonly #writes = new Serial();

  constructor(file: string) {
    this.#file = file;
  }

  /** The secret kept at the file, if any; an unreadable seal is removed. */
  async open(): Promise<Opened> {
    let sealed: Buffer;
    try {
      sealed = await readFile(this.#file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { kind: "none" };
      }
      throw error;
    }
    let opened: { result: string; shouldReEncrypt: boolean };
    try {
      opened = await safeStorage.decryptStringAsync(sealed);
    } catch {
      await this.forget();
      return { kind: "unreadable" };
    }
    if (opened.shouldReEncrypt) {
      await this.keep(opened.result);
    }
    return { kind: "kept", secret: opened.result };
  }

  /**
   * The secret sealed by the keychain at the file, replacing it whole, and whether it was. A
   * keychain that refuses now (locked, its prompt refused) or a write that fails leaves the
   * file as it was, and is logged by its message alone, never the secret. What a refused keep
   * means is the caller's: the sign-in and a setting go on holding theirs in memory until the
   * next start; the pairing fails, since a device key it cannot keep would be left behind at a
   * quit (`pairing.ts` `pair`).
   */
  keep(secret: string): Promise<boolean> {
    return this.#writes.run(this.#file, async () => {
      const next = `${this.#file}.next`;
      try {
        await writeFile(next, await safeStorage.encryptStringAsync(secret), { mode: 0o600 });
        await rename(next, this.#file);
        return true;
      } catch (error) {
        console.error(`${basename(this.#file)} could not be kept: ${error instanceof Error
          ? error.message : error}`);
        return false;
      }
    });
  }

  forget(): Promise<void> {
    return this.#writes.run(this.#file, () => rm(this.#file, { force: true }));
  }
}
