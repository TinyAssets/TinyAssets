/**
 * `/api` keys (research §5; checklist 13, 14, 15).
 *
 * A key's format is the contract's (`contract/src/api-key.ts`): only its secret's hash is
 * stored, compared in constant time. The directory's
 * `k:<id>` holds the owner, that hash and the mint time; the owner's object holds the key's
 * grant row (scopes, revoke) and its key-store row (`owner/src/keys.ts`: id, name, mint
 * time, last use), so the owner's key list and its erasure enumerate the keys.
 *
 * - **Mint**, from the owner's browser in session: the object's `keyMint`, one unit that
 *   counts the live keys strictly (`MAX_KEYS`, the owner-set clients' own bound), sets the
 *   grant (the key's own origin, source `api_key`, revision 0, full), and writes the key's
 *   row; then the directory entry, then the secret, once. A key is narrowed after, as any
 *   connected app's grant (`grants/set`), so a mint naming scopes is refused (`KEY_FULL`).
 *   A refused mint writes no entry; an entry that fails to write leaves a grant the owner
 *   can revoke.
 * - **Use** (`presentedKey`, the one check of both doors a key opens, `/api` and `/mcp`):
 *   the `Authorization: Bearer` header alone, never a query or a cookie; parse, read the
 *   entry, compare hashes, then the kill switch. A wrong key is `401` before any object is
 *   reached. The binding's origin is `apiKeyOrigin(id)` and its sign-in the mint time, so a
 *   revoked key never passes the fence. A key has no expiry: it is live until revoked.
 * - **Revoke**: `grantRevoke` first, so the object refuses the key at once, then the
 *   directory entry goes, so dead keys stop at the edge.
 * - **Delete**: revoked first, then the directory entry, then `grantForget`, which the
 *   object allows for an API key only. An MCP client is never forgotten this way.
 *
 * A key the directory names for another owner is "not found" to this one; nothing of
 * it is touched.
 *
 * No per-key or per-owner request cap (the founder's rule: no invented limits): a key's
 * calls are bounded by the tier's simultaneous sandboxes, the owner's own settings and vendors'
 * limits.
 */
import { newKey, parseKey, secretHash } from "../../contract/src/api-key";
import { HEX16 } from "../../contract/src/ids";
import { KEY_NAME_MAX } from "../../contract/src/limits";
import { KEY_FULL, Refusal } from "../../contract/src/refusal";

import { bindApiKey, type Bound } from "./binder";
import { type AccountBinding, apiKeyOrigin } from "../../contract/src/binding";
import type { DoorsEnv } from "./env";
import { deleteKey, type KeyEntry, putKey, readKey } from "./directory";
import { bearer } from "./kit";

function equal(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  return left.byteLength === right.byteLength && crypto.subtle.timingSafeEqual(left, right);
}

/**
 * The request's bearer key whose secret matches its directory entry: its id and entry, or
 * null. What the key opens is its owner's object's to say: an API key's grant (`/api`,
 * `/mcp`), or a paired device's row (`device.ts`).
 */
export function verifiedKey(env: DoorsEnv, request: Request):
    Promise<{ keyId: string; entry: KeyEntry } | null> {
  return verifiedOf(env, bearer(request));
}

/**
 * The key `token` (as presented, or none) whose secret matches its directory entry: its id
 * and entry, or null. A device's run's calls present the device's key in their own header
 * (`DEVICE_HEADER`), since `Authorization` is the model call's own (`egress.ts`).
 */
export async function verifiedOf(env: DoorsEnv, token: string | null):
    Promise<{ keyId: string; entry: KeyEntry } | null> {
  const parsed = token === null ? null : parseKey(token);
  if (parsed === null) {
    return null;
  }
  const entry = await readKey(env, parsed.keyId);
  return entry === null || !equal(entry.h, secretHash(parsed.secret)) ? null
    : { keyId: parsed.keyId, entry };
}

/** The owner's binding for the request's bearer key whose secret matches its entry, or null. */
export async function presentedKey(env: DoorsEnv, request: Request):
    Promise<Bound<AccountBinding> | null> {
  const key = await verifiedKey(env, request);
  return key === null ? null : bindApiKey(env, key.keyId, key.entry);
}

function keyId(value: unknown): string {
  if (typeof value !== "string" || !HEX16.test(value)) {
    throw new Refusal("invalid", "key_id is 16 hex");
  }
  return value;
}

/** The directory's entry for the owner's key, null when absent; another owner's is not found. */
export async function ownEntry(env: DoorsEnv, owner: string, id: string): Promise<KeyEntry | null> {
  const entry = await readKey(env, id);
  if (entry !== null && entry.o !== owner) {
    throw new Refusal("not_found", "API key not found");
  }
  return entry;
}

interface Minted {
  readonly key: string;
  readonly key_id: string;
  readonly name: string;
  readonly created_at: number;
}

/**
 * Mint a full key for the bound owner: the object's mint (its row, its grant, the count), then
 * the directory entry, then the secret once. The body's `scopes` is absent, or none as the app
 * sends it; the object still requires the field, which these doors hand empty. The body's
 * `app`, the AI app the key is for, if any, is an id the object checks.
 */
export async function mintKey(env: DoorsEnv, { binding, stub }: Bound, request: unknown):
    Promise<Minted> {
  const { name, scopes = [], app } = (request ?? {}) as { name?: unknown; scopes?: unknown;
                                                         app?: unknown };
  if (typeof name !== "string" || name.trim() === "") {
    throw new Refusal("invalid", `key name required (at most ${KEY_NAME_MAX} characters)`);
  }
  if (!Array.isArray(scopes) || scopes.length > 0) {
    throw new Refusal("invalid", KEY_FULL);
  }
  const minted = newKey();
  const row = await stub.keyMint(binding, { key_id: minted.keyId, name, scopes: [],
                                            ...app === undefined ? {} : { app: app as string } });
  await putKey(env, minted.keyId,
               { o: binding.owner, h: minted.hash, c: row.created_at });
  return { key: minted.key, key_id: minted.keyId, name: row.name, created_at: row.created_at };
}

/**
 * The owner's API key `id`, its directory entry or null: refused not found unless the object
 * holds it as one of its API keys, so a paired device's key (`device.ts`), which shares the
 * directory's `k:` entries, is never revoked or deleted here.
 */
async function ownApiKey(env: DoorsEnv, { binding, stub }: Bound, id: string):
    Promise<KeyEntry | null> {
  const entry = await ownEntry(env, binding.owner, id);
  if (!(await stub.keyList(binding)).keys.some((key) => key.key_id === id)) {
    throw new Refusal("not_found", "API key not found");
  }
  return entry;
}

/** Revoke the owner's key: the object first, then the directory entry. */
export async function revokeKey(env: DoorsEnv, { binding, stub }: Bound, request: unknown):
    Promise<{ key_id: string; revoked: boolean }> {
  const id = keyId((request as { key_id?: unknown } | null)?.key_id);
  const entry = await ownApiKey(env, { binding, stub }, id);
  const done = await stub.grantRevoke(binding, { client: apiKeyOrigin(id).client });
  if (!done.revoked && entry === null) {
    throw new Refusal("not_found", "API key not found");
  }
  if (entry !== null) {
    await deleteKey(env, id);
  }
  return { key_id: id, revoked: done.revoked };
}

/** Delete the owner's key: revoked, then its directory entry, then its grant forgotten. */
export async function deleteOwnKey(env: DoorsEnv, { binding, stub }: Bound, request: unknown):
    Promise<{ key_id: string; deleted: boolean }> {
  const id = keyId((request as { key_id?: unknown } | null)?.key_id);
  const entry = await ownApiKey(env, { binding, stub }, id);
  const client = apiKeyOrigin(id).client;
  await stub.grantRevoke(binding, { client });
  if (entry !== null) {
    await deleteKey(env, id);
  }
  const { forgotten } = await stub.grantForget(binding, { client });
  return { key_id: id, deleted: forgotten || entry !== null };
}
