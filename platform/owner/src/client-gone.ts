/**
 * What goes with an outside client wherever it is revoked: the one path the owner's revoke
 * (`grants.ts` `revokedWith`) and a restore's fence (`restore.ts` `fence`) share
 * (`untangle-2026-11/revoked-sandbox-notices.md`).
 */
import type { Keys } from "./keys";
import type { Notices } from "./notices";

/** What `clientGone` reaches: the keys, the ledger's key agents, the notices. */
export interface ClientGoneNeeds {
  readonly keys: Pick<Keys, "revoked">;
  readonly ledger: { removeKeyAgents(client: string, now: number): unknown };
  readonly notices: Pick<Notices, "forgetSandbox">;
}

/**
 * In the caller's unit: what goes with an outside client wherever it is revoked, the owner's
 * revoke (`revokedWith`) and a restore's fence (`restore.ts` `fence`) alike: the key it is,
 * revoked, with that key's agent, and every notice of its sandbox, which has ended
 * (`Notices.forgetSandbox`). Each caller adds only what is its own.
 */
export function clientGone(o: ClientGoneNeeds, client: string, now: number): void {
  o.keys.revoked(client, Math.floor(now));
  o.ledger.removeKeyAgents(client, now);
  o.notices.forgetSandbox(client);
}
