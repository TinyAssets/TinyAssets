/**
 * The postmaster Worker's RPC contract (`platform/postmaster`; ADR-032 decision 2,
 * `docs/decisions/untangle-2026-11/postmaster.md`): the one carrier of traffic between owners.
 * The postmaster implements it (`postmaster/src/index.ts`); a sender's object will call it bound
 * to its own owner, read from its `ctx.id` (owed with the first sender,
 * `postmaster-worker.md`), so no call names the sender but the sender's own object.
 */
export interface PostmasterService {
  /**
   * `door` of `recipient`'s object, called by `sender` visiting, as itself (a visitor
   * binding, `contract/src/binding.ts`), with `request`: the door's answer, or its refusal,
   * unchanged. Which doors take a visitor, and what one may do there, is the recipient's.
   */
  call(sender: string, recipient: string, door: string, ...request: unknown[]): Promise<unknown>;
}
