/**
 * The key store: each of the owner's API keys, so the owner's key list
 * and its erasure can enumerate them. The directory's `k:<id>` entry holds the key's
 * owner, its secret's hash and its mint time (`doors/src/directory.ts`), and the grant row
 * holds only its client hash (`grants.ts`); this row holds what the owner is shown: the key
 * id, its name, its mint time and its last use, and when it was revoked.
 *
 * - **Mint** (`OwnerDO.keyMint`): the key's grant (`Grants.set`, source `api_key`, revision
 *   0; full, as an MCP client's first call records one) and this row in one unit, the live keys
 *   counted in that unit, so two concurrent mints cannot pass the count by one. The count is the
 *   owner's set clients' own bound (`GRANT_LIMITS.maxOwnerClients`, the 10 GB's share: each
 *   key's grant is an owner-set client), held equal by a test. A key is narrowed after, as any
 *   client's grant (`grantSet`), and its agent is the card it files (`agent_register`), as an
 *   MCP client's is; a key's agent goes with its key's revoke (`grants.ts`). A mint naming
 *   scopes is refused (`KEY_FULL`): only the doors' version before still hands a caller's on,
 *   and the refusal goes with the field (`untangle-2026-11/key-agent-change.md`, Owed). A mint
 *   may name the AI app the key is for (`app`, one of `apps.json`'s), its grant's vendor, so
 *   that app reads connected while the key is live (`grants.ts` `apps`).
 * - **The platform canary's keys** (`probeKeyMint`, `grants.ts`): a full key the platform
 *   mints for a canary owner through the operator channel, named `PROBE_KEY_NAME`, which the
 *   owner's own mint refuses, and retired by a later one once `PROBE_KEY_S` old
 *   (`contract/src/limits.ts`).
 * - **Use**: every call an API key makes marks its row's `last_used_at`, at most once a
 *   `USE_INTERVAL_S`, so a key's use is a read most calls (as a grant's `last_seen`).
 * - **Revoke** follows the grant: a revoke, or a set to `revoked`, marks the row in the
 *   same unit. **Forget** follows the grant too: the row goes with its forgotten grant.
 *
 * The rows are bounded by the grants': a row exists only while its key's owner-set grant
 * row does (the owner-bound guard counts `maxOwnerClients` of them).
 */
import { HEX16 } from "../../contract/src/ids";
import { KEY_NAME_MAX, MAX_KEYS } from "../../contract/src/limits";
import { KEY_FULL, Refusal } from "../../contract/src/refusal";
import type { OwnerStorage } from "./gate";
import { codePoints } from "../../contract/src/text";
import type { Scope } from "./authority";
import { type Call, type LiveSession, type ObjectReads, type PlatformLine, widened } from "./door";
import { apiKeyOrigin } from "../../contract/src/binding";
import { clock } from "./clock";
import type { DoorRequests } from "../../contract/src/requests";

/** How stale a key's `last_used_at` may be before a call marks it again. */
const USE_INTERVAL_S = 60;

export const TOO_MANY_KEYS = "too many live API keys; revoke one first";

/** The name of the platform canary's keys, theirs alone. */
export const PROBE_KEY_NAME = "TinyAssets platform canary";

const KEY_ID = HEX16;

/** One key as the owner is shown it. */
export interface ApiKey {
  readonly key_id: string;
  readonly name: string;
  readonly created_at: number;
  readonly last_used_at: number | null;
  readonly revoked_at: number | null;
}

export function keyId(value: unknown): string {
  if (typeof value !== "string" || !KEY_ID.test(value)) {
    throw new Refusal("invalid", "key_id is 16 hex");
  }
  return value;
}

export function keyName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || codePoints(name) > KEY_NAME_MAX) {
    throw new Refusal("invalid", `key name required (at most ${KEY_NAME_MAX} characters)`);
  }
  if (name === PROBE_KEY_NAME) {
    throw new Refusal("invalid", `${PROBE_KEY_NAME} names the platform's own keys`);
  }
  return name;
}

export class Keys {
  readonly #storage: OwnerStorage;

  constructor(storage: OwnerStorage) {
    this.#storage = storage;
  }

  /** The owner's keys, newest first: live and revoked, every one the directory may name. */
  list(): ApiKey[] {
    return this.#storage.sql.exec<ApiKey & Record<string, SqlStorageValue>>(
      "SELECT key_id, name, created_at, last_used_at, revoked_at FROM owner_keys " +
        "ORDER BY created_at DESC, key_id").toArray().map((row) => ({ ...row }));
  }

  /**
   * The key ids the directory may hold for this owner: every API key's row's, and every paired
   * device's, whose key is one of ADR-028's keys too (`devices.ts`).
   */
  ids(): string[] {
    return this.#storage.sql.exec<{ key_id: string }>(
      "SELECT key_id FROM owner_keys UNION ALL SELECT key_id FROM devices")
      .toArray().map((row) => row.key_id);
  }

  /**
   * Inside the mint's unit, in the owner's session or the platform's canary key's: refused past
   * the count, then the row, `client` its grant's (the key's own origin, `ledger.ts`'s
   * `apiKeyOrigin`). Its grant is the caller's.
   */
  add(minter: LiveSession | PlatformLine, id: string, client: string, name: string,
      now: number): ApiKey {
    widened(minter);
    const sql = this.#storage.sql;
    const live = sql.exec<{ n: number }>(
      "SELECT COUNT(*) AS n FROM owner_keys WHERE revoked_at IS NULL").one().n;
    if (live >= MAX_KEYS) {
      throw new Refusal("refused", TOO_MANY_KEYS);
    }
    if (sql.exec("SELECT 1 FROM owner_keys WHERE key_id = ?", id).toArray().length > 0) {
      throw new Refusal("refused", "this key id is minted already");
    }
    sql.exec("INSERT INTO owner_keys (key_id, client, name, created_at) VALUES (?, ?, ?, ?)",
             id, client, name, now);
    return { key_id: id, name, created_at: now, last_used_at: null, revoked_at: null };
  }

  /** Key `id`'s row, or null. */
  row(id: string): ApiKey | null {
    const row = this.#storage.sql.exec<ApiKey & Record<string, SqlStorageValue>>(
      "SELECT key_id, name, created_at, last_used_at, revoked_at FROM owner_keys " +
        "WHERE key_id = ?", id).toArray()[0];
    return row === undefined ? null : { ...row };
  }

  /** The clients of the live canary keys minted at or before `at`. */
  probes(at: number): string[] {
    return this.#storage.sql.exec<{ client: string }>(
      "SELECT client FROM owner_keys WHERE name = ? AND revoked_at IS NULL AND created_at <= ?",
      PROBE_KEY_NAME, at).toArray().map((row) => row.client);
  }

  /** The canary keys but `id` revoked at or after `at`: those a canary key minted at `at` retired. */
  retired(at: number, id: string): string[] {
    return this.#storage.sql.exec<{ key_id: string }>(
      "SELECT key_id FROM owner_keys WHERE name = ? AND revoked_at >= ? AND key_id != ? " +
        "ORDER BY key_id", PROBE_KEY_NAME, at, id).toArray().map((row) => row.key_id);
  }

  /** A call by key `id`: its last use, at most once a `USE_INTERVAL_S`. */
  used(id: string, now: number): void {
    this.#storage.sql.exec(
      "UPDATE owner_keys SET last_used_at = ? WHERE key_id = ? AND revoked_at IS NULL " +
        "AND (last_used_at IS NULL OR last_used_at <= ?)", now, id, now - USE_INTERVAL_S);
  }

  /** In the revoke's unit: the key whose grant `client` is, revoked. */
  revoked(client: string, now: number): void {
    this.#storage.sql.exec(
      "UPDATE owner_keys SET revoked_at = ? WHERE client = ? AND revoked_at IS NULL", now, client);
  }

  /** In the forget's unit: the key whose grant `client` is, gone with it. */
  forgotten(client: string): void {
    this.#storage.sql.exec("DELETE FROM owner_keys WHERE client = ?", client);
  }

  /** The key id `client` is, when it is one of the owner's keys. */
  idOf(client: string): string | null {
    return this.#storage.sql.exec<{ key_id: string }>(
      "SELECT key_id FROM owner_keys WHERE client = ?", client).toArray()[0]?.key_id ?? null;
  }
}

// -- THE DOORS: the `keys` rows' handlers (`owner/doors.json`) ------------------------------------

/** What the `keys` doors reach: the keys, and the grant a mint sets. */
export interface KeysDoorNeeds extends Pick<ObjectReads, "storage"> {
  readonly keys: Keys;
  readonly grants: {
    set(session: LiveSession, change: { readonly client: string; readonly source: "api_key";
                                        readonly mode: "full"; readonly scopes: readonly [];
                                        readonly expected_revision: 0; readonly name: string;
                                        readonly vendor: string | undefined },
        now: number): { readonly scopes: Scope[]; readonly revision: number };
  };
}

export const keysDoors = Object.freeze({
  /**
   * Mint an API key's record and its full grant, in the owner's session, in one unit: the live
   * keys counted there (`MAX_KEYS`, strict), the grant set (source `api_key`, revision 0), and
   * the key's row. The binder then writes the key's directory entry and shows its secret once
   * (`doors/src/api-keys.ts`); the object never sees the secret.
   */
  keyMint(o: KeysDoorNeeds, { session, r, request }: Call<DoorRequests["keyMint"], "session">):
      ApiKey & { scopes: Scope[]; revision: number } {
    if (request.scopes.length > 0) {
      throw new Refusal("invalid", KEY_FULL);
    }
    const key = keyId(r["key_id"]);
    const name = keyName(r["name"]);
    const now = Math.floor(clock());  // whole seconds: the directory entry's mint time
    return o.storage.transactionSync(() => {
      const origin = apiKeyOrigin(key);
      const row = o.keys.add(session, key, origin.client, name, now);
      const set = o.grants.set(session, {
        client: origin.client, source: "api_key", mode: "full", scopes: [],
        expected_revision: 0, name, vendor: request.app,
      }, now);
      return { ...row, scopes: set.scopes, revision: set.revision };
    });
  },
  /** The owner's API keys, live and revoked: what its key list shows, and its erasure ends. */
  keyList(o: KeysDoorNeeds, _call: Call<undefined>): { keys: ApiKey[] } {
    return { keys: o.keys.list() };
  },
});
