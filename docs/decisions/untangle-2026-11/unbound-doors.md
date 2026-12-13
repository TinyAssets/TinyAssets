# unbound-doors as built (2026-12-13)

`untangle/unbound-doors`, the `postmaster` row's open item: `postmaster.md` decision 3 and its
Owed line (#6092, head `7d10dff20`): each door that takes no binding (`devicePairClaim`,
`sandboxBilled`, `sandboxRung`) reached only through what names its owner for it (the ring
queue's message, which only the sandbox Worker puts; E2B's signed event and its sealed route;
the pairing code's routing MAC, which `pairCode` already checks), never a bare owner name. The
research came first (Fact 14), committed before any code (`e95179fb6`, on main `fffef32f4`).
It was corrected mid-build by #6092's sweep against the source: the ring is not a credential,
and what each door does is said below as the sweep found it.

## Research

**Every way into the three doors, and what each caller had checked there:**

- **`ownerObject(env, owner)`** (`doors/src/binder.ts`), exported, takes a bare owner name and
  hands a frozen object of the three. Its callers:
  - `ring.ts` `ringQueue`: the owner from `ownerMessage(message.body)`, its shape alone
    (`{ owner }`, a principal). What makes it the sandbox line's is where it came from: the
    doors' queue entry (`index.ts`) dispatches the batch by its queue's name (`QUEUES.RING`),
    and the line (`sandbox/src/slots.ts` `#ring`) puts the owner first in it, which the
    owner's own sandbox handle gave it (`control.ts` `this.#owner`, its object's own name).
    Calls `sandboxRung()`.
  - `e2b-hooks.ts` `e2bLifecycle`: E2B's signature over the body verified (`signed`), then the
    owner and authority from `openRoute(env.ROUTING_KEYRING, event.route)`, a route the owner's
    own object sealed for itself (`owner/src/launch.ts`, `owner/src/signins.ts`). Calls
    `sandboxBilled(hand("billed_event", { ...billed, authority }))`.
  - the binder's `pairCode`: the owner and the code's secret's hash from `verifyToken(...,
    "pair", code)`, a routing MAC the owner's own object minted for itself
    (`owner/src/devices.ts` `devicePair`). It hands `{ stub, owner, hash }`, and `device.ts`
    `poll` calls `code.stub.devicePairClaim({ code: code.hash, key_id, proof })`.
- **Every bound stub passes the three through too** (`boundStub`'s `...unbound(call)`), so an
  MCP account's or an API key's `Bound` reaches its owner's three doors with nothing that
  names that owner for them. Nothing calls them there (`git grep`: no `stub.sandboxRung`,
  `stub.sandboxBilled` or `stub.devicePairClaim` on a `Bound`).
- **What the doors do** (`owner/src`): `devicePairClaim` takes the code's 64-hex hash and a
  16-hex `key_id`, a helper's pairing its key's proof too, and claims the pairing whose row
  holds that hash, so a bare name with no code claims nothing but is answered `expired`;
  `sandboxBilled` adds a well-shaped event inside its window to the meter, once an execution,
  and answers whether it counted; `sandboxRung` clears `held = 'line'` on the owner's runs, so
  they go through their whole admission again, answers how many were held, and leaves the line
  at none (`runs.ts`). None knows who called. So a doors source naming another owner could
  write to its meter, move its runs and its place in the line, and carry `counted` and
  `waiting` back.
- **Who makes the codes and routes:** only an owner's own object, for itself (`mintToken` in
  `devices.ts`, `relay.ts` and `launch.ts`, `sealRoute` in `launch.ts` and `signins.ts`, each
  with `o.owner()`). No doors source mints or seals (`git grep`), and nothing held that. All
  of them, the pair code, the socket ticket, the egress and sync tokens and the sealed route,
  are under one key, the routing keyring (`ROUTING_KEYRING`, shared by the doors and the owner,
  `doors/guards/rules.ts` `SHARED_SECRETS`). In the doors it was read by the binder
  (`pairCode`, `bindTicket`), `e2b-hooks.ts` (`openRoute`) and `egress.ts` (the egress and sync
  tokens' `verifyToken`). `operator.ts`'s `parseRing` reads another key, `OPERATOR_KEYRING`,
  the operator channel's. The doors' `env.ts` is generated from the config (`ci/kit/types.ts`)
  and declares each binding, reading none.

**Does the ring queue's message name its owner well enough?** The coordinator's question,
after #6092's sweep.

- **The write is the sandbox Worker's alone, by binding.** The ring queue's one producer
  binding is the sandbox Worker's `RING` (`sandbox/wrangler.jsonc`); each Worker's producers
  are pinned by its rules and the config guard (`ci/kit/config.ts` `queueProblems`:
  `sandbox/guards/rules.ts` `RING`, `PAGES`; `doors/guards/rules.ts` `IMPORTS`, `OPERATOR`;
  `owner/guards/rules.ts` `ERASURES`, and `BOUND_QUEUES` for a bound Worker). The doors
  consume it and bind no producer of it.
- **No doors source writes it any other way.** The Queues HTTP API sends with an account
  token (the deploy kit's, as it sends to `OPERATOR`), and the doors hold no Cloudflare token:
  their secrets are the four `doors/guards/rules.ts` names.
- **But a doors source needs no write.** It can call the consumer's code with a batch it
  builds, as `ringQueue(batch, env)`, or name the owner to `ownerObject` directly. That is
  the open path, not the queue.
- **What the message reaches grants nothing and carries nothing back.** The owner's runs held
  on the line try their own admission again; the answer goes to the consumer, which drops it.
  A sandbox Worker that put the wrong owner would make that owner's runs try again, and no
  more.

So the message names its owner well enough once only the queue entry can hand one in: the
binder takes the message with its batch, holds the batch to the ring queue's name and the
message to that batch. Two guards keep a doors source from building such a batch: the binder
guard holds that only the queue entry and the binder name `RING`, as an identifier or a string
(`QUEUES.RING`, `QUEUES["RING"]`), and `deploy/guards/literals.test.ts` holds that the queue's
own name is spelled only in its config and the generated `queue-names.ts`. Only a name computed
at run time passes, which no tripwire read from the syntax tree sees. The ring stays a delivery,
not a signed credential (below).

**Shapes weighed:**

1. **`ownerObject` taking a verified type.** The three checked values (`verifyToken`'s `{ owner,
   expires, hash }`, `SandboxRoute`, `OwnerMessage`) are each an object with an `owner` string,
   so a bare `{ owner }` passes `tsc`, and any brand is one cast away. #6091's seven rounds of
   review found a hole in every such type rule (reviews 6318918127 to 6319841463), and its hold
   moved to run time in the binder (`postmaster.md` decision 2). Refused.
2. **Each door taking the proof and checking it again in the object.** The pairing already
   checks its hash there; `sandboxBilled` could take the sealed route (the owner holds the
   keyring, `doors/guards/rules.ts` `SHARED_SECRETS`). But the ring has no proof to take, it
   changes three doors' wire (`doors.json` args, `requests.ts`, the handed shapes and the
   owner's tests), and it repeats a check the binder makes, where ADR-032 d2 puts every turning
   of a credential into an owner's object. Refused.
3. **No `ownerObject`: one entry in the binder for each door**, taking what names its owner as
   presented, checking it there and calling its one door, handing no object; and no bound stub
   carries a door that takes no binding. Chosen.

**Sealing the ring instead** (the start's sealed route riding into the line, `slots.wait(owner,
ceiling, route)`, a `SandboxSlots` migration for a `route` column, the ring `{ route }`) was
refused: the line rings only its head (`slots.ts` `#ring`, `#arm`), so a route the doors cannot
open (sealed under a kid a later rotation dropped, or a row from before the migration) leaves
the head unrung for good and every owner behind it waiting, against the founder's rule that no
run dies at the ceiling; and it moves a migration and a queue shape across three Workers'
deploys, for a door that grants nothing.

**The guard (`doors/guards/binder.test.ts`):** `NAMERS` (`bound`, `ownerObject`) becomes the
binder's functions that check what names an owner and name its object: `bound` and the three
entries; a new namer, `ownerObject` back among them, fails it. Two rules join the guard's one
table of names each held in one place (`OWNED_NAMES`), beside the bindings' rules
(`DIRECTORY`, `GATEWAY`, `FILES`, `FILES_LOCATE`, the import window's, `EGRESS`). The table reads
every name through `nameOf` (an identifier, a string or a computed key, an import's name among
them), as the `getByName`, object-id and `REMEMBERING` rules do; so every rule that matches a
name reads it there, and the cookie and session-key rules match string patterns, not names.
The bindings' rules matched only identifiers until review 6093b found it.
- **Only the binder names the routing keyring** (`ROUTING_KEYRING`); the generated `env.ts` may
  declare it (a property signature) and nothing else. The binder verifies with it and mints
  nothing: `egress.ts`'s two checks go through `sandboxTokenOf`. So no other doors source holds
  the key a code, a ticket or a token is MAC'd and a route sealed under, whatever function it
  would call (`mintToken`, `sealRoute`, `sealBlob`, an HMAC of its own), and a code or route
  the doors take was made by its owner's own object. This replaces a first rule naming
  `mintToken` and `sealRoute`, a deny-list that `sealBlob` under the same key, or a hand-made
  HMAC, walked past (review 6093a). What it leaves: the key reached at run time without naming
  it (`Object.values(env)`, a name built from parts), which no rule read from the syntax tree
  sees.
- **Only `index.ts` and the binder name `RING`**, so no doors source makes a ring batch;
  `QUEUES["RING"]` is seen too (review 6093). The queue's literal name is
  `deploy/guards/literals.test.ts`'s to hold.

`OWN_OBJECTS` is unchanged: it names the sandbox and codemode Workers' own classes, no
owner's.

**Checked against the intent:** ADR-032 d2 (the binder alone turns what names an owner into its
object, now at all three), founder call 16 and `postmaster.md` decision 3 (the third way
between owners closes, so none is left but the postmaster's), Fact 8 (anything else reaches
nothing: a bad code or route is answered as none, a batch of another queue or a message not
its own throws), Direction 6 (held in one place, no wire change). No founder decision is
needed.

## Decisions

1. **`ownerObject` and `Unbound` are gone.** Three entries take their place in
   `doors/src/binder.ts`, each checking what names its owner and calling its one door:
   - `pairCode(env, code)`: the routing MAC verified as before; it hands the owner and a
     `claim({ key_id, proof })` that calls that owner's `devicePairClaim` with the code's own
     hash, so no caller passes a hash or an owner of its own (`device.ts` `poll`).
   - `sandboxBilledBy(env, route, event)`: the sealed route opened here, its authority the
     event's; null for a route of no sandbox of ours (`e2b-hooks.ts`, which still verifies
     E2B's signature first and answers `unrouted`).
   - `sandboxRungBy(env, batch, message)`: the batch held to `QUEUES.RING` and the message to
     that batch, else a loud refusal; null for a message out of shape (`ring.ts` drops it, as
     before).
2. **No bound stub carries a door that takes no binding** (`boundStub`, `BoundStub`). So a door
   added to the contract's `UNBOUND` is reached by no source until the binder gives it an entry
   with what names its owner, and `doors/test/binder.test.ts`'s `Record<UnboundDoor, ...>`
   fails `tsc` until it has its case.
3. **The guard** as above: `NAMERS` the four, and in its one table of names, read through
   `nameOf` as an identifier, a string or a computed key, `ROUTING_KEYRING` only in the binder
   and `RING` only in `index.ts` and the binder, beside the bindings' rules; the generated
   `env.ts` may declare each name and read none. `egress.ts` verifies its egress and sync tokens
   through the binder's `sandboxTokenOf`.

On the wire nothing changes; the three doors' handlers in the owner are untouched.

Tests: `doors/test/binder.test.ts` "carries on no bound stub a door that takes no binding,
whatever its kind" and "reaches each door that takes no binding only through what names its
owner for it, checked in the binder, so a new one fails until it has its own" (each door: a
bare owner name and a code or route under a kid the doors do not hold reach nothing, as do a
socket ticket at the pairing and a ring of another queue or not its batch's; what names the
owner reaches its door); `doors/test/e2b-hooks.test.ts` "bills the authority its sealed route
names, never one the event carries" (new: no test held the authority before); the guard's
"sees" and "allows" cases for each rule; `ring.test.ts` and `device.test.ts` unchanged and
passing through the entries.

## Mutations

Each run once on `bc1784382` or after, its tests shown failing, then restored with `git
checkout`; the guard's rows were rerun at the fix for review 6093b, with the counts it gives.

| Mutation | Fails |
|---|---|
| `ownerObject(env, owner)` exported from the binder again | guard: "finds the binder alone binding, in every Worker's source" |
| `pairCode` also takes a `socket` token | "reaches each door that takes no binding only through what names its owner for it…" |
| `sandboxBilledBy` takes a bare owner name as its route | the same |
| `sandboxRungBy` takes a batch of any queue | the same |
| `sandboxRungBy` takes a message not its batch's | the same |
| `boundStub` passes the three doors through again | "carries on no bound stub a door that takes no binding, whatever its kind" |
| `sandboxBilledBy` bills `owner`, not the route's authority | `e2b-hooks.test.ts` "bills the authority its sealed route names…" |
| `pairCode`'s claim with another hash, or to another owner's object | `device.test.ts` "answers RFC 8628's shape…", "is approved only in the owner's session…", "is denied by the owner…" |
| the routing-key rule off (rerun at the fix for review 6093b, as every row below) | 5 of 65 guard tests: its five "sees" cases (`env.ROUTING_KEYRING` and `env['ROUTING_KEYRING']` with `sealBlob` in `e2b-hooks.ts`, `verifyToken` under it in `egress.ts`, the constant's import in `device.ts`, a read in `env.ts`) |
| the routing-key rule exempting all of `env.ts`, reads too | 1: its `env.ts` read "sees" case |
| `egress.ts` verifying under the keyring itself again | 1: "finds the binder alone binding, in every Worker's source" |
| the `RING` rule off | 2: both `ring.ts` "sees" cases |
| the `RING` rule reading identifiers only, as first built (review 6093) | 1: its `QUEUES["RING"]` "sees" case |
| `ownerObject` added to `NAMERS` | 1: its "sees" case in the binder |
| the six bindings' rules reading identifiers only, as before review 6093b | 6: their string-access "sees" cases (`env['DIRECTORY']` and `env['GATEWAY']` in `app.ts`, `env['FILES']` in `import/index.ts`, `env['FILES_LOCATE']` in `file-bytes.ts`, `env['IMPORTS']` in `erase.ts`, `env['EGRESS']` in `connect.ts`) |
| every rule in the table reading identifiers only | 8: those six, `env['ROUTING_KEYRING']` in `e2b-hooks.ts` and `QUEUES["RING"]` in `ring.ts` |
| the generated queue names exempting every name in the table, not only the import window's | 2: both `ring.ts` "sees" cases |
| `collectionGet` added to the contract's `UNBOUND` | `npm run typecheck`: TS2741 at the test's `Record<UnboundDoor, ...>` |

## Reviews

- **Review 6093** (APPROVE at `19f6195ad`, thread 4905891112): the `RING` rule matched only an
  identifier, so `{ queue: QUEUES["RING"], messages: [m] }` built a batch that passed
  `sandboxRungBy` with the guard silent. The rule now reads `nameOf(node)`, as the
  `getByName`, object-id and `REMEMBERING` rules did; the bindings' rules did not (review
  6093b). The `mintToken`/`sealRoute` rule already read `nameOf`, and now has string-access
  "sees" cases to hold it. The log names `deploy/guards/literals.test.ts` as what holds the
  queue's literal name.
- **Review 6093a** (APPROVE at `8e0845c27`):
  - Thread 4905924743: the `mintToken`/`sealRoute` rule missed `sealBlob`, which seals a
    route under the same key, and no name rule sees an HMAC made by hand. The rule is now on
    the key: only the binder names `ROUTING_KEYRING`, and `egress.ts`'s token checks moved to
    the binder (`sandboxTokenOf`). The name rule folded into it.
  - Thread 4905924749: the `RING` rule's `env.ts` exemption exempted nothing, so it is gone.
  - Thread 4905924756: the mutation rows said two "sees" cases where four and two failed.
    The guard's rows are rerun at this head with counts.
- **Review 6093b** (APPROVE):
  - Thread 4905978818: the `NAMERS` mutation row was listed twice; the stale one is gone.
  - Thread 4905978820: the log said every new rule read a name "as the guard's other rules
    do", "like its neighbours", when only the `getByName`, object-id and `REMEMBERING` rules
    read `nameOf`. Found by it: the `DIRECTORY`, `GATEWAY`, `FILES`, `FILES_LOCATE`,
    import-window and `EGRESS` rules matched only an identifier, so `env["EGRESS"]` outside
    `egress.ts` passed. They, the keyring and the `RING` rule are now one table
    (`OWNED_NAMES`) checked in one place through `nameOf`, so no rule can drift back to
    identifiers. Each binding has a string-access "sees" case, and the generated `env.ts` may
    declare a name and read none. The import window's `QUEUES` exception now also covers a
    string key.
  - Thread 4905978821: `postmaster.md`'s done-note and the guard's "sees" comment said the guard
    refused a code or route minted in the doors; it refuses the routing keyring named outside
    the binder, and one of those cases (`verifyToken` in `egress.ts`) mints nothing.

## Found while building (Fact 17)

- The authority E2B's events are billed under came from the route, but no test held it; the
  new `e2b-hooks.test.ts` case does.
- Review 6092d of #6092 found three comments false while the doors stayed open, left to this
  branch because it rewrites their lines (main `611d7a8e2`); each now says what this change
  makes true:
  - `ownerObject`'s doc (`doors/src/binder.ts`) said it served calls that grant nothing, naming
    only the ring and E2B; but `pairCode` handed it to `devicePairClaim`, which inserts a
    `devices` row for the presented `key_id` (`owner/src/devices.ts`) that a `device` binding
    later acts by. `ownerObject` is gone, and `pairCode`'s doc says a claim grants that row,
    so only the code's MAC reaches it.
  - `sandboxRung`'s doc (`owner/src/runs.ts`) said only the doors' consumer reached it, when
    any doors source could through `ownerObject`; it now says the doors reach it only through
    `sandboxRungBy`, from a message of the ring queue's batch, and that it answers how many
    runs were held, which the doors drop.
  - The guard's header (`doors/guards/binder.test.ts`) said its rules made cross-owner traffic
    the postmaster's alone; it now says what they and the binder hold: no source but the binder
    reaches an owner's object, none by a bare name, and no binding names a second owner, so no
    path between owners is left in the doors and the postmaster's will be the only one.
- #6092 added its own test of the three, "reaches each door that takes no binding only as its
  case here", through `ownerObject`. Merging main after #6092 landed, this branch's test, of the
  same shape (`Record<UnboundDoor, ...>` and the keys check), replaced it, taking its comment's
  point that a door added to `UNBOUND_DOORS` alone fails the keys; the `postmaster` row's proof
  cell cites this branch's tests, and the row is `proven-by-test-only` (Owed).

## Owed

- [x] On #6092's merge, this branch merges main (no rebase) and closes the row there: ticks
  `postmaster.md`'s unbound-doors line, moves the `postmaster` row in `docs/commitments.md` to
  `proven-by-test-only` with this log's tests as its proof, recounts `commitments-table.md`
  decision 3, and notes it in `tasks.md`'s item 16 (#6092, `untangle/unbound-doors`). Done
  after #6092 merged (`469e0fd81`): its `ownerObject` test gave way to this branch's, of the
  same shape; decision 3 is 1 `proven`, 38 `proven-by-test-only`, 7 `owed`.
