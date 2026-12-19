/**
 * The postmaster Worker (`platform/postmaster`; ADR-032 decision 2, `postmaster.md`,
 * `postmaster-worker.md`): the one carrier of traffic between owners, and, beside the doors'
 * binder, the one source that names an owner's object (the binder guard,
 * `doors/guards/binder.test.ts`). It binds only the owner objects' namespace and serves no URL,
 * so only a service binding reaches it; a sender's object will bind it bound to its own owner,
 * read from its `ctx.id` (owed with the first sender).
 *
 * A call is one owner's call of another owner's door, as that owner visiting: the visitor
 * binding (`contract/src/binding.ts`), which no other Worker builds and its parser refuses for
 * an owner calling itself or the platform. Which doors take a visitor, and what a visitor may
 * do there, is the recipient's own steps' (`owner/doors.json`, caller `visitors`), so the
 * postmaster carries any door of the contract that takes a binding, and the recipient's
 * answer or refusal is the sender's, unchanged.
 */
import { WorkerEntrypoint } from "cloudflare:workers";

import { handBinding, visitorBinding } from "../../contract/src/binding";
import { doorTable, UNBOUND_DOORS } from "../../contract/src/doors";
import type { PostmasterService } from "../../contract/src/postmaster";
import { Refusal } from "../../contract/src/refusal";

import type { PostmasterEnv } from "./env";

/** An owner's object's doors by name, as `call` alone calls them. */
type Doors = Readonly<Record<string, (...args: unknown[]) => Promise<unknown>>>;

export class Postmaster extends WorkerEntrypoint<PostmasterEnv> implements PostmasterService {
  async call(sender: string, recipient: string, door: string, ...request: unknown[]):
      Promise<unknown> {
    const binding = handBinding("visitor",
                                visitorBinding({ owner: recipient, caller: sender, origin: null }));
    if (!doorTable().some((row) => row.door === door) || UNBOUND_DOORS.includes(door)) {
      throw new Refusal("invalid", "the postmaster carries an owner's bound doors alone");
    }
    const doors = this.env.OWNER.getByName(binding.owner) as unknown as Doors;
    return doors[door]!(binding, ...request);
  }
}

export default Postmaster;
