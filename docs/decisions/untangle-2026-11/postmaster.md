# postmaster as built (2026-12-13)

`untangle/postmaster`, `tasks.md` Step 5's item 16 (founder call 16): "Cross-owner traffic goes
through ADR-032's postmaster", researched first, before the cutover. ADR-032 decision 2:
"Cross-owner traffic goes through a postmaster Worker that reads the sender object's outbox." The
research came first (Fact 14); its full text, with every cite, was written before any code and is
summarised here.

## Research, in short

**Every path where traffic could cross owners**, on main `1eb34e9d2`:

- **One door does: the owner object's `visitors` caller.** The collection doors (`boardDigest`,
  `collectionGet`, `Pull`, `History`, `Write`, `Delete`, `Clear`; `owner/doors.json`) serve
  another owner calling as itself (`owner-do.ts` `#account`, `Serves`), its rows in a scope of its
  own (`authority.ts` `filerOf`), its private rows in a key space of its own (`collections.ts`).
  It is the old stack's published-app room carried over (`post-c6-multiplayer`).
- **Nobody reaches it, and nothing kept it so.** Every binder function wrote `caller` beside
  `owner`, the same value 17 times; the binder guard held that only `binder.ts` writes a caller,
  not what it writes. One edit there would have reached another owner's collections directly,
  past any postmaster.
- **None of the rest crosses owners:** rooms and mail are pairs inside one object; outside agents
  are the owner's own clients; the board is a collection; doorbell wakes ring the owner's own
  agents; `/hooks/inbound` routes a doors-minted token's hash, or one Slack installation, to one
  owner, and refuses Slack Connect's shared channels; the files Worker's namespace, the gateway's
  sealed blob and the sandbox handle are each held only by their owner's object
  (`owner-isolation.md` §1-2); code mode names its objects per execution; the shared budgets share
  capacity, never data. An owner's run calling another owner's `/api` or inbound URL is an outside
  sender with a credential, bound as that credential's owner.
- **Planned cross-owner traffic, none built:** S6's visiting players (`untangle/s6-app-serving`),
  packages installed from another owner (`untangle/packages`), S4's group rooms.

**Market leaders** (each read 2026-12-13):

- Workers for Platforms puts one outbound Worker, set by the platform, between a tenant's Workers
  and the Internet, and warns it sees only `fetch()`, never bindings: a door is only the only door
  once every other way is closed. developers.cloudflare.com/cloudflare-for-platforms/
  workers-for-platforms/configuration/outbound-workers/
- The transactional outbox commits the message with the change and lets a relay send it.
  microservices.io/patterns/data/transactional-outbox.html
- Matrix servers exchange signed transactions, and each keeps its own copy of a shared room.
  spec.matrix.org/latest/server-server-api/
- Microsoft Entra's cross-tenant access has outbound settings at the user's tenant and inbound
  settings at the resource's, both deciding. learn.microsoft.com/en-us/entra/external-id/
  cross-tenant-access-overview

## Decisions

1. **The postmaster, whole** (the target, owed below): each sender's object writes a cross-owner
   message to an outbox in its own store, in the unit of the act that sends it, after its own rules
   decided that act (`people.message`, `share`). The postmaster is a Worker of its own and the only
   code naming two owners: the sender's object rings it with no owner argument (read from `ctx.id`,
   as the sandbox handle is); it reads that sender's outbox and delivers each message to the
   recipient's object, bound as `{ owner: recipient, caller: sender, origin: null }`, the sender
   taken from whose outbox it read; the recipient deduplicates on `(sender, message id)` and its
   own rules decide. A room spanning owners is a copy in each member's object, private rows never
   leaving their writer's. Which of the visitor door's reads stay is the first sender's call, a
   product behaviour of S6.
2. **The cut.** The Worker, its outbox and its delivery have no sender yet, and a new Worker moves
   the deploy kit, the config guards, `handed.json` and the recorders, so it lands with its first
   sender (owed below). This PR closes the one direct path and guards it:
   - **The binder derives the caller once** (`doors/src/binder.ts` `built`): the platform's at the
     reserved and import kinds, its owner at every other, over whatever a carried binding held
     (`withAccount`). No binder function writes a caller any more, so the 17 copies go and no
     binding the doors hand names a second owner.
   - **A bound door takes only a binding `built` made, and the compiler holds it** (review
     6319379433, below; `postmaster.research.md` section 6). An ambient
     `declare class Made { #made: true }`, never a value, brands what `built` returns
     (`Handed<B> = B & Made`). TypeScript keeps a `#private` member nominal: no object literal
     has it, and a spread drops it. The doors hold an owner's object as a `BoundStub`, whose
     bound doors each take a `Handed` binding, whose `fetch` takes only a socket request built
     from one (`SocketRequest`), and whose doors that take no binding are as they were. So a
     binding written, or re-owned by a spread, reaches no door: `doors/test/binder.test.ts`
     "is never re-owned: a binding spread to another owner reaches no door (a type)". On the
     wire nothing changes: the binding is the plain object its kind's parser reads.
   - **The guard holds what the compiler cannot** (`doors/guards/binder.test.ts`):
     - in the binder, only `bound` (beside the binding `built` made) and `ownerObject` (an
       `Unbound` stub, the doors that take none) name an owner's object;
     - no cast or type predicate names the brand, a `Bound` or a raw stub but the binder's
       makers (`built`, the socket requests) or a cast re-typing a `built` or `bound` call's
       answer (`withAccount`, `rebound`);
     - no other doors source names the brand;
     - no doors source calls `Object.assign`, whose type keeps the brand.
     With its `getByName` rule (only the binder reaches an owner's object), a new cross-owner
     path needs a cast, a value typed `any`, or a source the guard names, the postmaster's.
     `callDoor` takes the `Bound`, not a stub and a binding apart.
   - **The visitor door stays, as the postmaster's delivery door:** a delivery is exactly "this
     owner's object, called as that other owner". Its comments, and the contract's, say only the
     postmaster names one (`contract/src/binding.ts`, `owner/src/door-steps.ts`,
     `owner/src/owner-do.ts`, `contract/guards/binding.test.ts`).
3. **The commitment row stays owed**, now naming `untangle/postmaster-worker`, with this guard and
   test as its partial proof, so the window's gate still waits for the Worker (founder call 16:
   before the cutover).
4. **Checked against the intent:** ADR-032 d2 (only the edge binds a credential, and only to its
   own owner), d1 (unchanged: no object reaches another), Direction 5 (the direct path closes now,
   so S6 and packages cannot build on it), Direction 6 (the compiler holds it and the guard
   shrinks to four rules; no Worker without a caller). No founder decision is needed.

## Mutations

Each run once, recorded, restored with `sed`:

- `built` spreads the carried binding over the derived caller: `doors/test/binder.test.ts`
  "is never named: each binding's caller is its owner, or the platform at its own kinds" fails.
- The guard's `built` rule off: both new "sees, in doors/src/binder.ts" cases of
  `doors/guards/binder.test.ts` fail.
- `bindSandbox` writes `caller: owner` again: the guard's "finds the binder alone binding, in
  every Worker's source" fails (`binder.ts:261: names a caller outside built`), and so does
  `npm run typecheck` (TS2353).
- `built` matched as the nearest function declaration: the nested `function built` case fails.
- A computed key left unread: both `['caller']` cases and the `['binding']` case fail.
- The handed-binding rule off: the `bindVisit` case, the local-variable case and the
  `['binding']` case fail.
- `Unbound` widened to the whole stub: `npm run typecheck` fails on `doors/test/binder.test.ts`'s
  `expectTypeOf<Unbound>().not.toHaveProperty("collectionWrite")`.

- (Round 3.) `rebound` handing its binding back unchanged with a fresh stub: the guard's tree
  check fails (`binder.ts:437: hands a binding that is no built call`) and so does
  `doors/test/binder.test.ts` "is never handed again: a binding re-owned and bound afresh is its
  new owner's own".
- The handed-binding rule off: the `bindVisit`, old `rebound` and `f({ binding, stub })` cases
  fail.
- The stub-parting rule off: its eight "sees" cases fail (another binding, another `Bound`'s,
  another pattern's, a stub held apart, renamed, a defaulted binding, a bare `stub` parameter).
- The binding-literal rule off: the `{ ...b, binding: { ...b.binding, owner: host } }` case
  fails. The reassign and string-read rule off: its two cases fail.
- `egress.ts:571` given a re-owned binding on `bound.stub`: the tree check fails.
- (Round 4.) The guard as it stood at `5502188c3`, its hand-rolled scope walk, run on the new
  cases: the loop-declared `binding`, the `catch (binding)` and the `for (binding of forged)`
  cases pass it (so fail as "sees"), and the `for (const { binding, stub } of bounds)` case is
  refused (a false "parts"). With the checker's resolution all four hold.
- The `for...of`/`for...in` head left unread as a write: the `for (binding of forged)` case
  fails.
- (Round 5. The rounds above test rules round 5 cut, the compiler holding what they held.) The
  brand made structural (`made?: true` for `#made: true`): `npm run typecheck` fails on all four
  `@ts-expect-error` lines of "is never re-owned", the reviewer's `bindVisit` spread and the
  `{ binding, ...rest }` shape among them. A bound door's binding left plain in `BoundStub`: the
  two door calls' lines fail. The reviewer's `bindVisit`, written into `binder.ts`, fails
  `npm run typecheck` (TS2375).
- `getByName` let anywhere in the binder: its two "sees" cases fail. Casts unread: the four cast
  and predicate cases fail. The brand named anywhere: its two naming cases fail.
  `Object.assign` unread: its case fails.
- Failing first (round 3),
  the tree as it stood failed the stub-parting rule at `callDoor`'s four callers and body and at
  `egress.ts:571` (the pattern's binding on `bound.stub`, the same `Bound`), before `callDoor`
  took a `Bound` and that call used the pattern's `stub`.

## Review 6318918127

The review found the guard held only a literal `caller`: a binder function handing
`{ binding: { ...binding, owner: host }, stub: env.OWNER.getByName(host) }`, a computed
`{ ["caller"]: x }` and a nested `function built` all passed. Researched first (Fact 14): a
type-level guarantee alone would not close them. A brand on the built binding's type survives a
spread, since TypeScript keeps a symbol-keyed property through `{ ...b }`; a class with a private
field as a value cannot cross RPC at all, Workers refusing any class not an `RpcTarget`. A
type-only class, never a value, was not weighed until review 6319379433, which builds it. So
the guard's one rule became "every binding
that reaches an owner's object went through `built`" (decision 2), with the one part a type does
close, `Unbound`, a type. Found while fixing (Fact 17): `ownerObject`'s stub took every door, so
any doors source could call a bound door on another owner's object with a binding of its own
making; `Unbound` closes it.

## Review 6319038362

The review found `rebound(env, { binding })` handed its binding back unchanged with a fresh
stub for whatever owner it named, so a doors source could re-own a `Bound` by a spread and have
the binder bind it: the third round on one guarantee. Researched first (Fact 14) for the one rule
that closes the class instead of a fourth special case. A door call on an owner's object needs a
stub and a binding, and so the class has three ways in: a stub made for another owner (only the
binder calls `getByName` on `OWNER`, so the binder's half covers it), a binding the binder hands
naming a second owner (every handed binding is a `built` call, which derives the caller from the
owner), and a binding made or changed outside the binder given to a stub (found while fixing:
`bindPlatformFor(env, host).stub.collectionWrite({ ...b, owner: host })` reached host's visitor
door with no `caller` written anywhere). The stub-parting half closes the third: whatever a
source holds, a door is given only the binding its stub came with. That claimed to leave no
path but a deliberate cast; it did not hold. Review 6319249853 found a loop's own `binding`,
and review 6319379433 a spread supplying the stub beside a re-owned binding in the binder.
Both halves are cut by review 6319379433: the compiler holds the class now (decision 2).

Every stub at `HEAD`:

- `getByName`: `doors/src/binder.ts` `bound` (for the built binding's owner) and
  `ownerObject` (`Unbound`); the rest are each Worker's own classes, as its rules state:
  `codemode/src/index.ts:35` (`CODEMODE`), `sandbox/src/control.ts:614` (`SLOTS`),
  `sandbox/src/index.ts:38` (`SANDBOXES`).
- The binder functions handing a stub, each through `bound` and so `built`: `bindMcp`,
  `bindApiKey`, `bindDevice`, `bindSandbox`, `bindSync`, `bindDeviceCall`, `bindDeviceSync`,
  `bindDeviceRun`, `bindRun`, `bindOwnerGrant`, `bindTicket` (its `bound`), `bindOwner`,
  `bindPlatformFor`, `bindImport`, `bindInbound`, `bindSignIn`, and `rebound`, now `bound` again.
- Handing a given stub with a binding built again: `withAccount` (called at `app.ts:525`,
  `control.ts:94`, `inbound.ts:256`), `bindSignOut` (called at `app.ts:138`) and `rebound`
  (called at `egress.ts:144`).
- With no binding, `Unbound`: `ownerObject` (called at `e2b-hooks.ts:147`, `ring.ts:26`) and
  `pairCode` (called at `device.ts:142`).
- `callDoor` (`tools.ts`), now given a `Bound`: `api.ts:52`, `app.ts:225`, `app.ts:530`,
  `mcp.ts:100`.

## Review 6319249853

The review found the stub-parting half resolved a bare `binding` with a scope walk of its own
that read only parameters and `const`/`let` statements, so a `binding` declared by a loop's
head or a `catch` clause resolved to an outer `{ binding, stub }` pattern: `for (const binding
of [{ ...mine.binding, owner: host }]) await stub.collectionWrite(binding, row)` passed, and so
did `for (binding of forged)` on a `let { binding, stub }`, the write being no assignment
expression. Researched first (Fact 14): the names resolve now as the language resolves them,
through the compiler's own checker over the one file (`checked`: no library, no imports, a
name declared in the file being all the rule asks), with no hand-rolled scope walk left; a
name whose one declaration is not an element of a `{ binding, stub }` pattern is no pair's.
Every write to a `binding` or `stub` counts as one: an assignment, a `for...of` or `for...in`
head, a destructuring target, an increment. The same walk had refused a correct
`for (const { binding, stub } of bounds)`. Review 6319379433 cut the rule, its checker
with it: the compiler holds what it held.

## Review 6319379433

The review found the handed-binding rule ran only on a literal naming `stub`, so in
`binder.ts` `{ ...bindPlatformFor(env, host), binding: { ...mine.binding, owner: host } }`
handed a re-owned binding with the spread's stub: the fifth round in which a syntactic rule
missed a plain way to write a cross-owner binding. Researched again before patching (Fact 14;
`postmaster.research.md` section 6): can the compiler make it unwritable?
- A phantom brand on a symbol key survives a spread.
- A real class cannot cross RPC.
- A type-only nominal brand (`#private` on an ambient class) does what is asked. No object
  literal has it, a spread drops it, and nothing on the wire changes. A probe with tsc 6.0.3
  confirmed each of these, and that `Object.assign` keeps the brand.

It is built (decision 2). No doors source changed but `binder.ts`'s types, and
`npm run typecheck` was clean at once. The tests that reach an object as a caller they name do
so through `handed()` (`doors/test/support.ts`).

The guard shrank. It keeps four rules (decision 2). It cut these, each now redundant:
- the caller-literal rules (in `built`, and outside the binder);
- the handed-binding rule;
- the stub-pairing rule, with its checker, write and string-read parts;
- the binding-literal rule.

What the compiler leaves is a cast, which the guard refuses where it names the brand, and a
value typed `any`, which passes every type and is out of scope, as it is for every type in the
repo.

## Found while building (Fact 17)

- The visitor door's direct reach is what S6 (`untangle/s6-app-serving`), packages
  (`untangle/packages`) and S4's group rooms would have built on. Their `tasks.md` lines now say
  their cross-owner traffic goes through the postmaster.
- `tasks.md`'s item 16 is ticked, the Worker owed by this log's Owed line alone; items 7 and 9
  and S4 point here.
- No open PR touches the binder or its guard. #6067 to #6071 edit other rows of
  `docs/commitments.md` and other lines of `tasks.md`; the `postmaster` row stays owed, so
  `commitments-table.md` decision 3's counts do not move.

## Owed

- [ ] The postmaster Worker, the senders' outbox and the delivery door's final shape (decision
  1), built with its first sender, S6's visiting players or a package installed from another
  owner, whichever lands first, before the cutover (`untangle/postmaster-worker`).
