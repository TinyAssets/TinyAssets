/**
 * The ids the owner's object mints and every other Worker reads back, and their one maker:
 * random bytes as lowercase hex, after a kind's prefix. A door, the runner or the sandbox
 * Worker checks an id by its grammar here, never by a copy of it.
 */

/**
 * A SHA-256 as hex (`digest.ts` `sha256Hex`): 64 characters, fixed by the hash. A client's
 * and a family's id are one, and so is an inbound route's, and the owner's frozen SQL
 * checks them at it, as a hash's length (`owner/guards/frozen-bounds.test.ts` `SHARED`).
 */
export const SHA256_HEX = 64;
/**
 * 256 bits as hex: a digest, a client's or a family's id, or a secret of 32 random bytes,
 * which is as wide as a SHA-256 but no hash.
 */
export const HEX64 = new RegExp(`^[0-9a-f]{${SHA256_HEX}}$`);
/** 128 bits as hex: an inbound binding's, a lease's, a files namespace's id. */
export const HEX32 = /^[0-9a-f]{32}$/;
/** 64 bits as hex: an API key's id, a generation's. */
export const HEX16 = /^[0-9a-f]{16}$/;
/** A run: `run_` and 32 hex. */
export const RUN_ID = /^run_[0-9a-f]{32}$/;
/** A conversation: `cv_` and 32 hex. */
export const CONVERSATION_ID = /^cv_[0-9a-f]{32}$/;
/** A schedule: `sch_` and 32 hex. */
export const SCHEDULE_ID = /^sch_[0-9a-f]{32}$/;
/** An engine's sign-in: `si_` and 32 hex. */
export const SIGNIN_ID = /^si_[0-9a-f]{32}$/;
/** A model connection: `c` and 24 hex. */
export const CONNECTION_ID = /^c[0-9a-f]{24}$/;
/** A doorbell subscription's hex: the head of a SHA-256's (`wake-kinds.ts` `subscriptionId`). */
export const SUBSCRIPTION_HEX = 32;
/** A doorbell subscription: `sub_` and its hex, derived by the server, never sent. */
export const SUBSCRIPTION_ID = new RegExp(`^sub_[0-9a-f]{${SUBSCRIPTION_HEX}}$`);
/** A shared inbound app's id, in an `i:` route: the platform's own app list names it. */
export const INBOUND_APP_CHARS = 32;
const CAPABILITY_ROUTE = `h:[0-9a-f]{${SHA256_HEX}}`;
const APP_ROUTE = `i:(?=[a-z0-9_]{1,${INBOUND_APP_CHARS}}:)[a-z][a-z0-9_]*:` +
  `(?:workspace|enterprise):[0-9a-f]{${SHA256_HEX}}`;
/** An inbound binding's directory route: a capability URL's (`h:`) or a shared app's (`i:`). */
export const INBOUND_ROUTE = new RegExp(`^(?:${CAPABILITY_ROUTE}|${APP_ROUTE})$`);
/**
 * The directory's record of an owner: `o:` and the owner's name (`doors/src/directory.ts`),
 * which the deploy kit's key rotation lists to reach every owner (`deploy/operator.ts`).
 */
export const OWNER_ENTRY = "o:";
/**
 * Whose authority a sandbox runs under: the owner's own work (`owner`), or an outside
 * client's, by its id, a SHA-256 as hex (`SHA256_HEX`). One sandbox an authority
 * (`contract/src/sandbox.ts`).
 */
export const AUTHORITY = new RegExp(`^(?:owner|[0-9a-f]{${SHA256_HEX}})$`);

/**
 * The client message id a run's hand-off to a vendor's own agent is posted under
 * (`owner/src/runs.ts`, ADR-040 decision 3): the run's answer takes the run's id alone. Only
 * the admission's hand-off posts one; a door's post naming one is refused
 * (`RESERVED_MESSAGE_ID`), so a reply to such mail is always a hand-off's.
 */
export function handOffId(run: string): string {
  return `${HAND_OFF}${run}`;
}

/** The run whose hand-off a client message id names (`handOffId`), or null for any other. */
export function handedRun(clientMessageId: string | null): string | null {
  return clientMessageId?.startsWith(HAND_OFF) === true
    ? clientMessageId.slice(HAND_OFF.length) : null;
}
const HAND_OFF = "hand-off:";

/** Where a namespaced issuer's owners start (the doors' `ownerOf`). */
export const FOREIGN_OWNER = "iss-";
/** Where the cutover import's rehearsals' owners start (`rehearsalName`). */
export const REHEARSAL_OWNER = "rehearsal-";
/**
 * The owner names no owner issuer's subject may take, since the platform makes them
 * itself: a foreign issuer's, and a rehearsal's (whose discard is no erasure). Kept
 * reserved after the cutover, at no cost.
 */
export const RESERVED_OWNER_PREFIXES: readonly string[] = Object.freeze([FOREIGN_OWNER,
                                                                         REHEARSAL_OWNER]);

/** Whether `name` starts as only a name the platform makes does. */
export function reservedOwner(name: string): boolean {
  return RESERVED_OWNER_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** `bytes` random bytes as lowercase hex (twice as many characters). */
export function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)),
                    (byte) => byte.toString(16).padStart(2, "0")).join("");
}
