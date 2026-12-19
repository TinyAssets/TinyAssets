/**
 * An API key's format (research §5): `ta_key_<16 hex id>_<43 urlsafe secret>`, 8 random bytes
 * as hex and 32 as unpadded base64url. Only the SHA-256 hex of the secret's UTF-8 is stored
 * (`secretHash`): a 256-bit random secret needs no KDF. Whoever makes a key makes it here: the
 * doors, at an owner's mint (`doors/src/api-keys.ts`); a pairing device, which makes its key's
 * secret and hands the doors only its hash, signed (`device.ts` `deviceClaim`); and the
 * platform's canary, which mints its own through the operator channel and hands the doors only
 * the hash (`deploy/canary.ts`).
 *
 * Pure: WebCrypto's random bytes and the contract's digest, so the kit runs it under Node's type
 * stripping as the doors bundle it.
 */
import { sha256Hex } from "./digest.ts";
import { base64url } from "./envelope.ts";
import { randomHex } from "./ids.ts";

const PREFIX = "ta_key_";
const KEY = /^ta_key_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;

/** Whether `token` is presented as an API key, well formed or not. */
export function looksLikeKey(token: string): boolean {
  return token.startsWith(PREFIX);
}

/** The key's id and secret, or null for anything not exactly a key. */
export function parseKey(token: string): { keyId: string; secret: string } | null {
  const match = KEY.exec(token);
  return match === null ? null : { keyId: match[1]!, secret: match[2]! };
}

/** What the directory stores of a key's secret. */
export function secretHash(secret: string): string {
  return sha256Hex(secret);
}

/** The key of id `keyId` and secret `secret`, as it is presented. */
export function presentedKey(keyId: string, secret: string): string {
  return `${PREFIX}${keyId}_${secret}`;
}

/** A new key's secret, and its hash. */
export function newSecret(): { secret: string; hash: string } {
  const secret = base64url(crypto.getRandomValues(new Uint8Array(32)));
  return { secret, hash: secretHash(secret) };
}

/** A new key: its id, its secret, the key as presented, and its secret's hash. */
export function newKey(): { keyId: string; secret: string; key: string; hash: string } {
  const keyId = randomHex(8);
  const { secret, hash } = newSecret();
  return { keyId, secret, key: presentedKey(keyId, secret), hash };
}
