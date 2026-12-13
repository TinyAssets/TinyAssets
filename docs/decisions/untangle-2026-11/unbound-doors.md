# unbound-doors as built (2026-12-13)

`untangle/unbound-doors`, the `postmaster` row's open item: `postmaster.md` decision 3 and its
Owed line (#6092): each door that takes no binding (`devicePairClaim`, `sandboxBilled`,
`sandboxRung`) reached only through the credential its caller verified, never a bare owner
name. The research came first (Fact 14), written and committed before any code, on main
`fffef32f4`.

## Research

**Every way into the three doors, and what each caller had verified there:**

- **`ownerObject(env, owner)`** (`doors/src/binder.ts`), exported, takes a bare owner name and
  hands a frozen object of the three. Its callers:
  - `ring.ts` `ringQueue`: the owner from `ownerMessage(message.body)`, shape alone. What makes
    the message the sandbox line's is its delivery: the doors' queue entry (`index.ts`)
    dispatches the batch by its queue's name (`QUEUES.RING`), which only the sandbox Worker
    produces onto (`contract/services.json`, `sandbox/src/env.ts` `RING`); the line
    (`slots.ts` `#ring`) takes the owner from the owner's own sandbox handle (`control.ts`
    `this.#owner`, its object's own name). Calls `sandboxRung()`.
  - `e2b-hooks.ts` `e2bLifecycle`: E2B's signature verified (`signed`), then the owner and
    authority from `openRoute(env.ROUTING_KEYRING, event.route)`, a route the owner's own
    object sealed for itself (`owner/src/launch.ts`, `owner/src/signins.ts`). Calls
    `sandboxBilled(hand("billed_event", { ...billed, authority }))`.
  - the binder's `pairCode`: the owner and the secret's hash from `verifyToken(..., "pair",
    code)`, a token the owner's own object minted for itself (`owner/src/devices.ts`
    `devicePair`). It hands `{ stub, owner, hash }`, and `device.ts` `poll` calls
    `code.stub.devicePairClaim({ code: code.hash, key_id, proof })`.
- **Every bound stub passes the three through too** (`boundStub`'s `...unbound(call)`), so an
  MCP account's or an API key's `Bound` reaches its owner's three doors with nothing of theirs.
  Nothing calls them there (`git grep`: no `stub.sandboxRung`, `stub.sandboxBilled` or
  `stub.devicePairClaim` on a `Bound`).
- **What the object checks:** `devicePairClaim` holds the code's hash to its own pairing row
  (`devices.ts`), so a bare name claims nothing but is answered `expired`; `sandboxBilled`
  counts any well-shaped event inside its window, once an execution (`sandbox-time.ts`);
  `sandboxRung` starts the waiting runs, answers how many, and leaves the line at none
  (`runs.ts`). None knows who called. So a doors source naming another owner could write to
  its meter, move it in the line, and carry `counted` and `waiting` back.
- **Who makes the credentials:** only an owner's own object, for itself (`mintToken` in
  `devices.ts`, `relay.ts` and `launch.ts`, `sealRoute` in `launch.ts` and `signins.ts`, each
  with `o.owner()`). No doors source mints or seals (`git grep`), and nothing holds that.

**Shapes weighed:**

1. **`ownerObject` taking a verified-credential type.** The three verified values (`verifyToken`'s
   `{ owner, expires, hash }`, `SandboxRoute`, `OwnerMessage`) are each an object with an
   `owner` string, so a bare `{ owner }` passes `tsc`, and any brand is one cast away. #6091's
   seven rounds of review found a hole in every such type rule (reviews 6318918127 to
   6319841463), and its hold moved to run time in the binder (`postmaster.md` decision 2).
   Refused.
2. **Each door taking the proof and checking it again in the object.** The pairing already
   checks its hash there; `sandboxBilled` could take the sealed route (the owner holds the
   keyring, `doors/guards/rules.ts` `SHARED_SECRETS`). But the ring carries no proof to take,
   it changes three doors' wire (`doors.json` args, `requests.ts`, the handed shapes and the
   owner's tests), and it repeats a check the binder makes, where ADR-032 d2 puts every
   credential's turning into an owner's object. Refused.
3. **No `ownerObject`: one entry in the binder per credential**, each taking the credential
   as presented, verifying it there and calling its one door, handing no object; and no bound
   stub carries a door that takes no binding. Chosen.

**The ring has no key.** Two ways to give it its credential:

- **Seal it:** the start's sealed route rides into the line (`slots.wait(owner, ceiling,
  route)`, a `SandboxSlots` migration for a `route` column) and the ring is `{ route }`.
  Refused: the line rings only its head (`slots.ts` `#ring`, `#arm`), so a route the doors
  cannot open (sealed under a kid a later rotation dropped, or a row from before the
  migration) leaves the head unrung for good and every owner behind it waiting, against the
  founder's rule that no run dies at the ceiling; and it moves a migration and a queue shape
  across three Workers' deploys.
- **Its delivery is its credential:** the binder takes the batch and the message, holds the
  batch to the ring queue's name and the message to that batch, and reads the owner there;
  the guard holds that only the doors' queue entry and the binder name `RING`, so no doors
  source makes a ring batch. Chosen. What it leaves: a batch made with the queue's name
  spelled as a string passes the binder, and the guard is a tripwire for our own code, not
  proof against deliberate evasion (as its header says).

**The guard (`doors/guards/binder.test.ts`):** `NAMERS` (`bound`, `ownerObject`) becomes the
binder's functions that verify a credential and name its owner's object: `bound` and the three
entries; a new namer, `ownerObject` back among them, fails it. Two rules join it: no doors
source names `mintToken` or `sealRoute`, so a pair code or a sealed route the doors take was
made by its owner's own object; and only `index.ts` and the binder name `RING`. `OWN_OBJECTS`
is unchanged: it names the sandbox and codemode Workers' own classes, no owner's.

**Failing closed:** a door added to the contract's `UNBOUND` is on no bound stub (`boundStub`
filters by `UNBOUND_DOORS`) and on no entry, so no source reaches it until the binder gives it
one with its credential; the test of each entry (`Record<UnboundDoor, ...>`) fails `tsc` until
it has its case. A new bare-name caller has nothing to call: `ownerObject` is gone, and a new
`getByName` fails the guard.

**Checked against the intent:** ADR-032 d2 (the binder alone turns a credential into an owner's
object, now at all three), founder call 16 and `postmaster.md` decision 3 (the third way
between owners closes, so none is left but the postmaster's), Fact 8 (an unverified credential
reaches nothing and is said so; a batch of another queue throws), Direction 6 (the binder holds
it in one place; no wire change). No founder decision is needed.
