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
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync }
  from "node:fs";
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
 */
export function helperIdentity(state: string): KeyObject {
  stateFolder(state);
  const file = join(state, IDENTITY_FILE);
  if (!existsSync(file)) {
    const made = generateKeyPairSync("ed25519").privateKey;
    writeFileSync(`${file}.next`, made.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    renameSync(`${file}.next`, file);
  }
  chmodSync(file, 0o600);
  const identity = createPrivateKey(readFileSync(file));
  const shown = join(state, HELPER_FINGERPRINT_NAME);
  writeFileSync(`${shown}.next`, `${helperFingerprint(publicKeyOf(identity))}\n`, { mode: 0o644 });
  chmodSync(`${shown}.next`, 0o644);
  renameSync(`${shown}.next`, shown);
  return identity;
}

/** The public half of `identity`, as a pairing names it: its 32 bytes in base64url. */
export function publicKeyOf(identity: KeyObject): string {
  return createPublicKey(identity).export({ format: "jwk" }).x!;
}
