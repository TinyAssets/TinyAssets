/**
 * The protected install's helper's own key (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §12), made once and kept root-only, and its fingerprint where the
 * owner can read it on this computer from something no process of the user's can forge:
 *
 * - `<state>/identity.pem`, the Ed25519 private key, 0600;
 * - `<state>/helper.fingerprint`, its public key's fingerprint (`helperFingerprint`), 0644, so
 *   `cat` shows it to anyone. The installer prints the same when it finishes.
 *
 * The owner matches it against the one the approval page shows beside a helper's pairing, so a
 * pairing some process of the user's asked with a key of its own is not approved. The state
 * folder is root's, 0755, so the fingerprint can be read; each user's device key stays in its
 * own 0700 folder under it (`users/<uid>`).
 */
import {
  createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject,
} from "node:crypto";
import {
  chmodSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync,
  unlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { HELPER_FINGERPRINT_NAME, helperFingerprint } from "../../contract/src/device.ts";

/** The private key's file under the helper's state; the fingerprint's is the contract's. */
const IDENTITY_FILE = "identity.pem";

/** The helper's state folder as it should stand: root's, 0755, read through, never written. */
export function stateFolder(state: string): void {
  mkdirSync(state, { recursive: true, mode: 0o755 });
  chmodSync(state, 0o755);
}

/**
 * The helper's own key under `state`: read, or made there at its first use, 0600; its
 * fingerprint written beside it, 0644, each time, so the file always says the key in use.
 * A made key is linked in, never renamed over: of two processes making it at once, the first
 * link wins and both read that key, so the fingerprint shown is the one every process holds.
 * What a killed process's write left is removed first (`removeLeftovers`).
 */
export function helperIdentity(state: string): KeyObject {
  stateFolder(state);
  removeLeftovers(state);
  const file = join(state, IDENTITY_FILE);
  if (!existsSync(file)) {
    const made = generateKeyPairSync("ed25519").privateKey;
    const next = nextOf(file);
    writeFileSync(next, made.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    try {
      linkSync(next, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    } finally {
      unlinkSync(next);
    }
  }
  chmodSync(file, 0o600);
  const identity = createPrivateKey(readFileSync(file));
  const shown = join(state, HELPER_FINGERPRINT_NAME);
  const next = nextOf(shown);
  writeFileSync(next, `${helperFingerprint(publicKeyOf(identity))}\n`, { mode: 0o644 });
  chmodSync(next, 0o644);
  renameSync(next, shown);
  return identity;
}

/**
 * A file's own temporary name for this process. The installer and the helper it starts each
 * call `helperIdentity` at once, so a shared name is renamed away under the other's write.
 */
function nextOf(file: string): string {
  return `${file}.${process.pid}.next`;
}

/**
 * The temporary files a process killed mid-write left under `state`: each `<pid>.next` once its
 * process is gone, so a live process's write is never cut, and the `.next` with no pid an older
 * install wrote, which nothing writes any more. One whose pid another running process took
 * since stays until that process is gone too; one with this process's own pid is a dead
 * process's, since this runs before this process writes any.
 */
function removeLeftovers(state: string): void {
  const files = [IDENTITY_FILE, HELPER_FINGERPRINT_NAME].map((file) => file.replaceAll(".", "[.]"));
  const leftover = new RegExp(`^(?:${files.join("|")})(?:[.]([0-9]+))?[.]next$`);
  for (const name of readdirSync(state)) {
    const match = name.match(leftover);
    const pid = match?.[1] === undefined ? undefined : Number(match[1]);
    if (match === null || (pid !== undefined && pid !== process.pid && running(pid))) {
      continue;
    }
    rmSync(join(state, name), { force: true });
  }
}

/** Whether a process holds `pid`: one root may not signal still runs (`EPERM`). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The public half of `identity`, as a pairing names it: its 32 bytes in base64url. */
export function publicKeyOf(identity: KeyObject): string {
  return createPublicKey(identity).export({ format: "jwk" }).x!;
}
