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
  `owner`, in 18 places on main before this PR: the owner at fifteen, the platform's caller at
  two (`bindPlatformFor`, `bindImport`), and at the sign-out the given binding's caller
  copied; the binder guard held that only `binder.ts` writes a caller, not what it writes. One edit there would have reached another owner's collections directly,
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
  packages installed from another owner (`untangle/package-directory`, owed by #6075's
  `packages.md`), S4's group rooms.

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
2. **The cut.** The Worker, its outbox and its delivery had no sender yet, and a new Worker moves
   the deploy kit, the config guards, `handed.json` and the recorders, so it was to land with its
   first sender. Narrowed by `untangle/postmaster-worker` (`postmaster-worker.md`): the Worker and
   its delivery landed ahead of their senders, and the sender's half, with the outbox, lands with
   the first sender (Owed below). This PR closes the one direct path and guards it:
   - **The binder derives the caller once** (`doors/src/binder.ts` `built`): the platform's at the
     reserved and import kinds, its owner at every other, over whatever a carried binding held
     (`withAccount`). No binder function writes a caller any more, so all 18 writes go and no
     binding the doors hand names a second owner.
   - **A bound door takes only the binding `built` made for it, and the binder holds it at run
     time** (review 6319841463, below, which summarises the research's section 8). `bound` hands a
     frozen `Bound` whose stub is a frozen object of the owner object's doors (`boundStub`):
     each bound door refuses, loudly and before any call, every binding but that one object, so
     a binding written, spread, cloned, cast, assigned or re-owned, or another owner's own, reaches
     no door; its `fetch` takes only a request carrying that binding, as `socketRequest` and
     `deviceSocketRequest` write it. The object itself stays inside, so no cast reaches it. `built`
     freezes every binding, so a write through a wider type throws. `rebound`, `withAccount` and
     `bindSignOut` build again, through `bound` with a fresh stub, the binding the given
     `Bound`'s stub was bound with, by that stub's own `Rebinder` (a frozen record of closures
     under a binder-private symbol), never from the `Bound`'s `binding` field: `rebound` as it
     was, `withAccount` with the control record alone changed, `bindSignOut` as its owner's
     sign-out, from an account or session binding alone (review 6320439971). None changes an
     owner, a caller or a kind but that sign-out's; a stub without its `Rebinder` is refused
     (review 6320226740). A stand-in for the `Rebinder` outside the binder can build only what
     the binder's exports build, since `bound` is private. So every stub the doors hold is
     `bound`'s. `ownerObject` hands a frozen object of the doors that take no
     binding and nothing else. Tests: `doors/test/binder.test.ts` "reaches no door with any
     binding but its stub's own, whatever its type", "takes at its fetch only a request carrying
     its stub's own binding", "is never re-owned in place…", "is never re-owned by a re-binder:
     each builds again its stub's own binding", "reaches no bound door through the object of a
     call with no binding". On the wire nothing changes.
   - **The guard holds what the binder's hold rests on** (`doors/guards/binder.test.ts`): no
     source but the binder names an owner's object (`OWNER.getByName`), but where a Worker's
     rules name it (`NAMED_OBJECTS`: codemode's and the sandbox's own namespaces' objects, and
     the postmaster's `this.env.OWNER`), and in the binder only `bound` and
     `ownerObject` do; no source names `idFromName`, `idFromString` or `newUniqueId`. A bound stub exposes no
     `id`. So the only way to an owner's object is what the binder hands, and a new cross-owner
     path needs a source a Worker's rules name (decision 3), the postmaster's alone, by review,
     or a door that takes no binding, which decision 3 leaves owed. `callDoor` takes the
     `Bound`, not a stub and a binding apart.
   - **The visitor door stays, as the postmaster's delivery door:** a delivery is exactly "this
     owner's object, called as that other owner". Its comments, and the contract's, say only the
     postmaster names one (`contract/src/binding.ts`, `owner/src/door-steps.ts`,
     `owner/src/owner-do.ts`, `contract/guards/binding.test.ts`).
3. **The commitment row stays owed, now on the doors that take no binding** (review 6091b
   and review 428fef6a1 of #6092, below). A path between owners needs one of three things:
   - a binding naming a second owner, which `built` never hands;
   - a source reaching an owner's object, which the guard refuses until a Worker's rules name
     it (`NAMED_OBJECTS`, pinned by its case "pins where each Worker's rules let it name
     objects, the postmaster's owners too"), the postmaster's alone, by review;
   - or a door that takes no binding. This one is open. `ownerObject` takes a bare owner
     name, any doors source may call it, and its three doors act on that owner and answer
     from its state: `sandboxBilled` adds a well-shaped event inside its window to its meter,
     once an execution, and answers whether it counted that execution; `sandboxRung` lets
     its runs held on the sandbox line start again through their admission and answers how
     many were held; and `devicePairClaim` claims a pairing for whoever presents its code's
     hash and a device key (a helper's pairing with its key's proof too).
     So a doors source could carry one owner's state to another with no postmaster, and no
     cited test would fail.
   `doors/test/binder.test.ts` "reaches each door that takes no binding only as its case
   here" fails `tsc` for a door added to `UNBOUND`, and its keys for one added to
   `UNBOUND_DOORS` alone, so none is added in silence.
   It cannot close the three that stand, since what they answer and write is the owner's. So
   the row is owed on `untangle/unbound-doors` (Owed below): each of the three reached only
   through what names its owner for it (the ring queue's message, which only the sandbox
   Worker puts; E2B's signed event and its sealed route; the pairing code's routing MAC,
   which `pairCode` already checks), never a bare owner name, researched first. That lands before the cutover with no sender, so the window's gate waits
   on work that gets built whatever the census counts. As first built, the row was owed on
   the Worker, which no sender is sure to call before the cutover (review 6091b): the census
   may count no published app (`s6-app-serving.md` decision 4), and the package directory
   follows the cutover (`packages.md` decision 5).
   The Worker landed ahead of its senders (`untangle/postmaster-worker`); the sender's half
   rides its first sender's own line (Owed below), whose branch moves the row's proof to the
   Worker's tests. If S6's visiting players come before the cutover (only for an app a census
   counts, `untangle/s6-app-serving-3`), the window waits for that half through the `close`
   the checklist runs before `routes`, which refuses while an app has no door
   (`s6-app-serving-2.md`).
4. **Checked against the intent:** ADR-032 d2 (only the edge binds a credential, and only to its
   own owner), d1 (unchanged: no object reaches another), founder call 16 (decision 3: the row
   owed until no path between owners is left but the postmaster's, the unbound doors too), Direction 5 (the direct path closes now,
   so S6 and packages cannot build on it), Direction 6 (the binder holds it at run time in one
   place, and the guard keeps only the rule that hold rests on; no Worker without a caller),
   Direction 8 (unaffected: the binder runs in the doors Worker, and the postmaster will be a
   Worker, with no host either way), Fact 8 (a refused call fails loudly). No founder decision
   is needed.

## Mutations

Each run once, recorded, restored with `sed`. Runs on rules a later round cut are history, in
the PR's earlier bodies.

- `built` spreads the carried binding over the derived caller: equivalent since round 8, since
  every `bind*` passes a `Named<K>` with no caller, and the re-binders pass a binding `built`
  made, whose caller is the one it derives again, so no test can fail it (reviews 6320786730,
  6320806451). `built` handing the platform's caller at any other kind (e.g. `run`): "is never
  named", which now reads every kind's caller, fails. `bindSandbox` writing `caller: owner` again fails `npm run typecheck` (TS2353). The import
  kind dropped from `built`'s platform kinds: "is never named" (`bindImport`'s caller) fails.
- (Round 7.) `bound`'s `Bound`, a bound stub or `built`'s binding left unfrozen: "is never
  re-owned in place" fails. A bound door's binding unchecked, or checked by its owner rather
  than as the one object: "reaches no door with any binding but its stub's own" fails (by its
  owner, the unchanged clone of its own reaches the door). `fetch` unchecked: "takes at its
  fetch only a request carrying its stub's own binding" fails. `ownerObject` handing
  the object itself: "reaches no bound door through the object of a call with no binding"
  fails. `getByName` let outside the binder: the guard's twelve "sees" cases fail, the
  destructured `{ OWNER: { getByName } }` among them.
- (Round 8.) `rebound` or `withAccount` building from the given `Bound`'s `binding`, or
  `bindSignOut` copying its owner from it: "is never re-owned by a re-binder" fails. (Round 9.)
  `bindSignOut`'s kind check dropped: that test fails at the reserved stub's sign-out. A bound
  stub without its `Rebinder`: that test and every test that rebinds fail. The module-state
  rule's symbol case off: its allow case and the tree check (the binder's `REBIND`) fail.
- (`untangle/postmaster-no-sender`.) `collectionGet` added to `contract/src/doors.ts`'s
  `UNBOUND`: `npm run typecheck` fails at "reaches each door that takes no binding only as its
  case here"'s table (TS2741, the door missing). A door added to `UNBOUND_DOORS` at run time
  alone: that test's keys fail.

## Reviews

- **6318918127, 6319038362, 6319249853, 6319379433, 6319570627:** each found a new way past a
  static rule about which binding reaches which door: a computed key, a spread stub, a loop's
  own `binding`, a spread in the binder, a name the compiler resolves differently from the one
  written, an unfrozen binding. The rules grew from caller literals to a stub-pairing rule with
  its own checker, then to a `#private` type brand with a resolved-type analysis of every cast,
  declaration and type argument in the doors. Found while fixing the first (Fact 17):
  `ownerObject`'s stub took every door; it hands only the doors that take no binding.
- **6319841463** found that analysis still passed a generic re-own with an inferred type, a
  `structuredClone` re-owned through a wider type, a stub cast to `Record<string, fn>`,
  `Object.assign` reached as `const { assign } = Object`, and a write to an unfrozen `Bound`.
  Seven rounds of new holes is Fact 14's signal of a bad shape. Researched again (section 8),
  the rule moved to run time, in the binder (decision 2), and the type analysis, its probe, the
  brand types and the `Object.assign` rule went: the run-time check holds every value, whatever
  its type. The header nit (`rebound` grouped with the functions keeping a given
  stub) went with the group: every rebinding goes through `bound`.
- **6320226740** found the re-binders read the `binding` field of the `Bound` they were given,
  so `rebound(env, { ...mine, binding: { ...mine.binding, owner: host } })` paired host's
  object with alice's origin, source, grant and session. Each now builds again its stub's own
  binding, changing only its own field (decision 2). Found while fixing (Fact 17): the
  module-state rule refused a `Symbol(...)` constant, a primitive; it allows one now
  (`ci/kit/module-state.ts`). Every other export that takes a `Bound` was checked:
  `callDoor` calls the stub's doors, which take its own binding alone, and `socketRequest` and
  `deviceSocketRequest` build a request the stub's `fetch` takes only when it carries the
  stub's own binding. The `bind*` functions take a credential their caller verified (a token,
  a directory entry, an owner a routing token names), never a binding, and each binds that
  owner as itself.
- **6091b** (pre-existing, on #6091) found that decision 3 held the window's gate on a Worker
  that no sender is sure to call before the cutover: the census may count no published app, and the
  package directory follows the cutover. Researched again (`untangle/postmaster-no-sender`):
  S6's visitors, the one sender that may come before the window, already hold it through
  `app-serving`, so the Worker rides its first sender's line (Owed), and the row no longer
  waits on it.
- **review 428fef6a1 of #6092** found that the row's first proof there ("no path between owners exists")
  missed `ownerObject`: any doors source reaches any owner named bare at the three doors that
  take no binding, and the one test of it compared against `UNBOUND_DOORS` itself, so it
  followed whatever that list held. An S6 route adding a room read to the list and calling it
  as a visitor would have passed every cited test. Researched: the three answer and write the
  owner's own state (`counted`, `waiting`, its meter, its runs, its pairing), so no test of
  them proves the row. The new test makes a fourth unbound door fail, and the row stays
  owed on `untangle/unbound-doors` (decision 3). Its nit: the guard refuses a source until
  a Worker's own rules name it, which any Worker's rules may do, held by the pinned
  `OWN_OBJECTS` case; only review keeps it to the postmaster's.

Every stub at `HEAD` in a Worker's `src`, the production code:

- `getByName`: `doors/src/binder.ts` `bound` (for the built binding's owner) and
  `ownerObject` (`Unbound`); the rest are each Worker's own classes, as its rules state
  (`OWN_OBJECTS`): `codemode/src/index.ts` (`CODEMODE`), `sandbox/src/control.ts` (`SLOTS`)
  and `sandbox/src/index.ts` (`SANDBOXES`).
- The binder functions handing a stub, each through `bound` and so `built`: `bindMcp`,
  `bindApiKey`, `bindDevice`, `bindSandbox`, `bindSync`, `bindDeviceCall`, `bindDeviceSync`,
  `bindDeviceRun`, `bindRun`, `bindOwnerGrant`, `bindTicket` (its `bound`), `bindOwner`,
  `bindPlatformFor`, `bindImport`, `bindInbound`, `bindSignIn`, and, building a given binding
  again, `rebound` (called in `egress.ts` `settleOnce`), `withAccount` (in `app.ts`
  `surface`, `control.ts` `outsideAccount` and `inbound.ts` `inbound`) and `bindSignOut` (in
  `app.ts` `signOut`).
- With no binding, `Unbound`: `ownerObject` (called in `e2b-hooks.ts` `e2bLifecycle`,
  `ring.ts` `ringQueue` and the binder's `pairCode`) and `pairCode` (called in `device.ts`
  `poll`).
- `callDoor` (`tools.ts`), given a `Bound`: called in `api.ts` `serveApi`, `app.ts`
  `ownerTool` and `surface`, and `mcp.ts` `called`.

Outside every Worker's `src` the list does not reach, as a class: tests and the Workers a
test's config alone runs make stubs as they need, some of them raw stubs `bound` never made,
and none is deployed, so nothing there reaches production. Among them: `ci/gate-worker.ts`
`#real` (the real object the test's binding fronts), `doors/test/e2e-entry.ts` (the real
owner object, handed to `callDoor` for its harness route alone), the memory legs
(`gateway/memory/leg-workers.ts` `Tools`, `owner/memory/probe.ts` `Store.signals` and its
driver), and the doors' tests that call `doorsEnv.OWNER.getByName`.

## Found while building (Fact 17)

- The visitor door's direct reach is what S6's visitors (`untangle/s6-app-serving-3`), the package directory
  (`untangle/package-directory`) and S4's group rooms would have built on. Their `tasks.md` lines now say
  their cross-owner traffic goes through the postmaster.
- `tasks.md`'s item 16 is ticked, the Worker owed by this log's Owed line alone; items 7 and 9
  and S4 point here.
- No open PR touches the binder or its guard. #6067 to #6071 edit other rows of
  `docs/commitments.md` and other lines of `tasks.md`; the `postmaster` row stays owed, so
  `commitments-table.md` decision 3's counts do not move. (Review 6091b moved the row's wait off
  the Worker, and review 428fef6a1 of #6092 put it on `untangle/unbound-doors` (decision 3);
  it stays owed, and the counts stand.)

## Owed

- [x] ~~The postmaster Worker, the senders' outbox and the delivery door's final shape (decision
  1), built with its first sender, S6's visiting players or a package installed from another
  owner, whichever lands first, before the cutover (`untangle/postmaster-worker`).~~ Reworded
  below: no sender is sure to land before the cutover, so the Worker rides its first sender's line,
  whenever that lands, and the `postmaster` row waits instead on the doors that take no
  binding (decision 3; review 6091b, `untangle/postmaster-no-sender`).
- [x] ~~The postmaster Worker, the senders' outbox and the delivery door's final shape (decision
  1), built with its first sender, whenever that lands, its branch moving the `postmaster`
  row's proof to the Worker's tests: S6's visiting players (`s6-app-serving.md`'s
  `untangle/s6-app-serving-2` line, before the window, which the `app-serving` row holds), a
  package installed from another owner (`packages.md`'s `untangle/package-directory` line,
  after the cutover) or S4's group rooms (`tasks.md` Step 20), whichever lands first
  (`untangle/postmaster-worker`).~~ Split by `untangle/postmaster-worker`
  (`postmaster-worker.md`): the Worker and its delivery landed ahead of their senders, the
  delivery door's final shape being the recipient's own bound door at its `visitors` step,
  under a `visitor` binding only the postmaster builds. The sender's half, with the outbox, is
  owed on `postmaster-worker.md`'s Owed line, with its first sender, whose branch moves the
  `postmaster` row's proof.
- [x] ~~Each door that takes no binding (`devicePairClaim`, `sandboxBilled`, `sandboxRung`)
  reached only through what names its owner for it (the ring queue's message, E2B's signed
  event and sealed route, the pairing code's routing MAC), never a bare owner name, so that no doors source
  reaches an owner's object but as the binder binds it. Researched first, before the
  cutover, with no sender needed; it moves the `postmaster` row to `proven-by-test-only`
  (decision 3, `untangle/unbound-doors`).~~ Done by `untangle/unbound-doors` (#6093,
  `unbound-doors.md`): `ownerObject` is gone, each door is reached only through its binder
  entry (`pairCode`, `sandboxBilledBy`, `sandboxRungBy`), which checks what names its owner and
  calls that one door, no bound stub carries one, and the guard refuses a new namer, the
  routing keyring named outside the binder, and `RING` outside the queue entry and the binder.
  The ring stays a queue delivery, not a signed credential (`unbound-doors.md`, research). The
  `postmaster` row is `proven-by-test-only`; the Worker landed with
  `untangle/postmaster-worker`, and the sender's half stays owed on its first sender's line
  above.
