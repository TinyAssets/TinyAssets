# postmaster-worker as built (2026-12-19)

`untangle/postmaster-worker`: `postmaster.md`'s Owed line, the postmaster's Worker, which
`packages.md`'s package directory and `s6-app-serving.md`'s visiting players both wait on.
Researched first (Fact 14); the research is summed up here.

## Research

- **What was owed.** `postmaster.md` decision 1 (founder call 16, ADR-032 d2): every call
  between owners goes through a postmaster Worker, the only code that names a second owner;
  where an act commits the sender's state, its message goes through an outbox in the sender's
  store and the recipient dedupes on (sender, id). Decision 2 put the Worker with its first
  sender; the package directory and S6 each named this branch as theirs to wait on.
- **How the code stood.** The binder (`doors/src/binder.ts` `built`) derives every caller, so
  no doors source can build a binding naming a second owner. The owner's collection doors
  already took a visitor at their `visitors` step, but only as an `account` binding whose
  caller was not its owner, which `#account` told apart through a `Serves` parameter; nothing
  built one, and an outside client's binding could carry one.
- **Market leaders.** Workers for Platforms' outbound Workers are set by the platform, which
  passes the tenant's context, so the tenant never names itself, and "Requests made through a
  binding use that binding's own channel and are not intercepted"
  (developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/
  configuration/outbound-workers/, read 2026-12-19): here the sender is the sender object's
  own name, and only the binder and the postmaster may name `OWNER`. Workers RPC keeps a
  thrown error's `name` and `message`
  (developers.cloudflare.com/workers/runtime-apis/rpc/error-handling/, read 2026-12-19), so a
  relay that adds nothing hands back the recipient's refusal as a direct call would. The
  transactional outbox (microservices.io/patterns/data/transactional-outbox.html, read
  2026-12-13) is needed only where the sending act commits the sender's own state; a read, or
  a write whose whole effect is the recipient's, needs none.
- **The cut.** The Worker and its delivery are one reviewable change and every sender needs
  them; the sender's half (binding the postmaster into the owner Worker, the outbox, the
  dedupe) only a sender uses, and binding it with no act to call it would be a binding only a
  test uses (`REVIEW.md`). So the Worker lands now (Direction 5: S6 and the package directory
  each build on one carrier rather than either carrying it), and the sender's half is owed.

## Decisions

1. **A `visitor` binding kind** (`contract/src/binding.ts`), `{ owner, caller, origin: null }`,
   the one kind naming a second owner: its caller is neither its owner nor the platform.
   `bindingKind` finds it as the reserved kind is found, by its caller's value. `handed.json`
   gives it `from: postmaster`.
2. **The account kind is its owner's own**: `accountBinding` refuses a caller other than its
   owner, so an outside client's binding can no longer name a second owner.
3. **The owner serves a visitor only at `visitors` doors** (`door-steps.ts`); anywhere else
   `notTaken` refuses it as the old check did: "the account answers its owner's own callers
   only" where the door takes the account, else the door's own text (reserved, import,
   inbound, device, sandbox), as an account presented there gets. A binding whose caller is
   not its owner reads as a visitor, so a malformed owner under another caller is refused so
   at such a door before its owner is parsed; the recorders say so (`Recorders-Differ: rpc,
   rv`), their own `visitor` the kind's shape. `Serves` and `#account`'s caller check are
   gone: a visitor has no origin, so the null-origin path serves it as that owner acting
   itself, with no grant.
4. **The Worker** (`platform/postmaster`, `tinyassets-postmaster`): one `WorkerEntrypoint`,
   `Postmaster.call(sender, recipient, door, ...request)` (`contract/src/postmaster.ts`). It
   builds the visitor binding through the contract's parser, refuses any name that is not a
   bound door of the contract's table, and calls the recipient's object, handing back its
   answer or refusal unchanged (Fact 8). It binds `OWNER`, by the owner Worker's
   `script_name` (and, since `package-directory-2.md` Fixed (review 6143) 1, the owner directory,
   `DIRECTORY`, which it reads), and serves no URL: its own config, isolation and layers
   rules hold that.
5. **The binder guard** reads where each Worker names objects from its own rules
   (`NAMED_OBJECTS`, its `guards/rules.ts`, renamed from `OWN_OBJECTS`): codemode's and the
   sandbox's own classes', and the postmaster's entry the owner's, `this.env.OWNER` (review
   6113: a one-file case for the postmaster first).
6. **The deploy kit** takes it by its folder. It binds the owner alone, so it comes after the
   owner; it is last only as the tie with the doors, which bind the owner too, falls by folder
   name. A rollback reads it first, and in the run that first deploys it, it has no version
   to go back to: as first built, it stopped the rollback there, and every other Worker, the
   doors included, stayed (review 6113). Researched, two rules were open: a Worker that stays
   pins only what it binds, which rewrites every rollback's plan; or a Worker nothing reaches
   pins nothing, since it runs no request. The second is the clean one: `facts.ts`
   `UNREACHED` (no Worker binds it, and it serves no route, workers.dev or preview URL, cron
   or queue), today the postmaster alone. A Worker nothing reaches never becomes the
   rollback's stop: it goes back where it can and is left alone where it cannot, and the rest
   go back as before. One function says so, `deploy.ts` `rollbackAt`, which the plan's line
   (`rolledLine`) and the rollback (`rollbackOf`, a failed gate's `takenBack` too) both read
   (review 6113a: the plan still said a rollback stopped at the postmaster). `UNREACHED` is
   `unreachedOf` over the configs, and fails closed: a config key, or a key of `triggers` or
   `queues`, that it neither reads (`REACHES`) nor knows to reach nothing (`NO_REACH`, each
   with its reason) fails the facts' load, named, so a new way to reach a Worker (a tail
   consumer, say) is never read as none (review 6113a). A rollback reads only the Workers the
   run touched (`deploy.ts` `touched`), naming each other: as first built it read the postmaster's
   deployments in the run that was to make it first, and a doors gate that failed before that
   stopped the rollback on its 404, the doors left on the failing version (review 6113b). A Worker
   the account lists no script for (`workers`, its one answer to whether a Worker exists) serves
   nothing, so no listing of it is read. One that serves nothing and served nothing before the run
   (the run stopped before making it, or it was deleted since) is named "serves nothing, as before
   the run" and left; one the record holds a version before for that serves nothing stays drift
   (review 6113c). The test's fake now lists a script once a version of it is made, and answers a
   listing of one it does not hold with Cloudflare's 404. When a rollback takes nothing back, it
   names what it left (review 6113b). Every Worker with no secret is listed in the held world, and
   `platform.json`'s secret order says the postmaster holds none. The apply job's arithmetic counts
   seven Workers; its timeout stays 50.
7. **Budgets**: one `node ci/budgets.mjs` call, each set of reports after its own
   `--measured`: the three merge-group runs main's figures came from (they reproduce main's
   file exactly), and a local report of this branch's postmaster workspace. Each figure names
   the reports its slowest test was in, and the runner every set it read (review 6113: every
   figure claimed the local run first). The runner's calibration is unchanged (21.37 ms); the
   two new figures are 1136 ms (`postmaster/guards`) and 106 ms (`postmaster/workerd`), under
   the 5 s floor either way.

Tests: `postmaster/test/postmaster.test.ts` (in workerd, the owner Worker auxiliary): a write
carried to bob's collection as alice; the recipient's refusal unchanged; no second owner but
the sender; bound doors alone. `contract/guards/binding.test.ts`: the visitor kind's built and
malformed cases, and the account kind's two "another owner's caller" cases.
`doors/guards/binder.test.ts`: the postmaster's "sees" and "allows" cases.

## Mutations

Each run once, its tests shown failing, restored with `sed` and checked against the index
(`/home/user/ta-work/untangle/pmw-mutations.log` on the build host).

- `visitors: ACCOUNT`, the visitor kind off the `visitors` step: postmaster, "carries one
  owner's call to another's visitor door, as that owner visiting".
- `accountBinding` takes any caller: binding, "account refuses another owner's caller as
  invalid" and "... through an outside client as invalid".
- `visitorBinding` takes the owner's own caller: binding, "visitor refuses the owner's own
  caller as invalid"; postmaster, "names no second owner but the sender ...".
- The postmaster carries an unbound door, or a name outside the door table (two runs):
  postmaster, "carries an owner's bound doors alone ...".
- The binder guard lets the postmaster's entry name any namespace: its `this.env.SLOTS` and
  `env.OWNER` "sees" cases.
- The postmaster's `NAMED_OBJECTS` entry taken out of its rules: "pins where each Worker's
  rules let it name objects, the postmaster's owners too" and its "allows" case.
- The rollback treats every Worker as reached, `rollbackAt`'s `UNREACHED.includes` read
  always false (first run at 50de4693c on `rollbackOf`'s `alone`, rerun since ce897f869): "a
  dark run > checks everything before any change, ..." and "leaves a Worker the run made first
  that nothing reaches, and takes the rest back; one something reaches stops it".
- `UNREACHED` without the bindings check: the same case, its pin of `UNREACHED`.
- `rolledLine` keeps the old rule, every first deploy a stop (review 6113a): "a dark run >
  checks everything before any change, ..." and the pinned plan line in "leaves a Worker the
  run made first that nothing reaches, ...".
- `unreachedOf` never throws on a key it does not know (review 6113a): "knows each Worker
  nothing reaches, and fails the facts' load on a way to reach one it does not read".
- `unreachedOf` without its `workers_dev` read: the same case, its `workers_dev` reach.
- `rollbackOf` reads every Worker's deployments listing, the account's script listing ignored
  (review 6113b): "the stages > takes back the Workers a run touched when a gate fails before
  it makes one, naming the one it never made".
- `touched` always true: that case and 15 others.
- `rollBack` ignores the Workers it left (review 6113b): the second rollback in "leaves a
  Worker the run made first that nothing reaches, ...".
- `derive` names every figure by the runner's first set of reports: "names, beside each
  figure, the reports its slowest test was in".
- `notTaken` lets a visitor through: postmaster, "hands back the recipient's refusal
  unchanged, at a door no visitor takes"; owner `files.test.ts`, "is admitted through the
  binding: another owner, a visitor and a nameless object refused".
- `bindingKind` reads a visitor as the account kind: binding, "visitor takes the binding the
  binder builds ..."; postmaster, two cases.
- `#account`'s own visitor branch off: nothing, as it was surplus (below), so it is gone.

## Found while building (Fact 17)

- `#account`'s visitor branch, as first built, returned what the null-origin path returns; its
  mutation survived, so it is removed, and `signedIn` is read after that path.
- Three deploy docs counted six Workers (`checklist.md`, `deploy.ts`, `facts.ts`); they now
  count none, so the next Worker does not make them stale.
- `contract/guards/refusal.test.ts` pinned the six folders; it lists seven.
- `scripts/tests/test_platform_tamper.py` lists the configs whose cases the kit makes; the
  postmaster's joins it. Its isolation guard has a case of its own, as codemode's does: its
  closure reaches only its own sources and the contract (narrowed to its own alone, it fails).

## Owed

- [x] ~~The sender's half of the postmaster (`postmaster.md` decision 1): the owner Worker binds
  `POSTMASTER`, its object reaching it only with its own name as the sender (from its
  `ctx.id`, as `boundSandbox` is built), never a caller's word; an outbox in the sender's store
  where the act commits the sender's state, and the recipient's dedupe on (sender, id). It
  lands with the first sender, whose branch moves the `postmaster` row's proof to the Worker's
  tests: S6's visiting players (`untangle/s6-app-serving-2`, before the window), a package
  installed from another owner (`untangle/package-directory`) or S4's group rooms (`tasks.md`
  Step 20), whichever lands first. The package directory also needs its doors at a step whose
  caller takes `visitor`, and a decision on how a package's bytes cross owners.~~ Corrected
  by `untangle/package-directory` (`package-directory.md`): the binding cannot deploy, and the
  directory's doors and its bytes landed; the sender's half is owed anew below.
- [x] ~~The sender's half of the postmaster (`postmaster.md` decision 1): the owner's object
  rings the postmaster through a queue producer bound to its own name (from its `ctx.id`, as
  `boundSandbox` is built), never a caller's word, and never a `POSTMASTER` service binding:
  the postmaster binds the owner's objects, so the two Workers would bind each other, a cycle
  the deploy kit refuses and Cloudflare cannot deploy first (`package-directory.md`, research).
  An outbox in the sender's store where the act commits the sender's state, which the
  postmaster reads as the ring's sender, carries to the recipient's door and answers back to;
  the recipient's dedupe on (sender, id). It lands with the first sender, whose branch moves
  the `postmaster` row's proof to the Worker's tests: S6's visiting players
  (`untangle/s6-app-serving-2`, before the window), a package installed from another owner
  (`untangle/package-directory-2`) or S4's group rooms (`tasks.md` Step 20), whichever lands
  first.~~ Corrected by `untangle/s6-app-serving-2` (`s6-app-serving-2.md`): that branch
  moved the `app-serving` row to the window's own check and built no visitors; S6's visiting
  players come before the window only for an app a census counts, on
  `untangle/s6-app-serving-3`. Owed anew below with that branch.
- [x] ~~The sender's half of the postmaster (`postmaster.md` decision 1): the owner's object
  rings the postmaster through a queue producer bound to its own name (from its `ctx.id`, as
  `boundSandbox` is built), never a caller's word, and never a `POSTMASTER` service binding:
  the postmaster binds the owner's objects, so the two Workers would bind each other, a cycle
  the deploy kit refuses and Cloudflare cannot deploy first (`package-directory.md`, research).
  An outbox in the sender's store where the act commits the sender's state, which the
  postmaster reads as the ring's sender, carries to the recipient's door and answers back to;
  the recipient's dedupe on (sender, id). It lands with the first sender, whose branch moves
  the `postmaster` row's proof to the Worker's tests: S6's visiting players
  (`untangle/s6-app-serving-3`, before the window, only for an app a census counts:
  `s6-app-serving-2.md`), a package installed from another owner
  (`untangle/package-directory-2`) or S4's group rooms (`tasks.md` Step 20), whichever lands
  first.~~ Landed by `untangle/package-directory-2` (`package-directory-2.md`), the listing
  of another owner's packages its first sender: the ring, the outbox, a `postmaster` binding
  for its read, the answer back to the act waiting on it, the first one winning; the
  `postmaster` row's proof moved to the queue's tests. Decision 6's `UNREACHED` went with it:
  the ring reaches the postmaster. The recipient's dedupe of a visitor's write is owed to its
  first sender, in that write's unit (`package-directory-2.md`'s line).
- [ ] The postmaster's two budgets measured in CI: the next whole re-measure (`node
  ci/budgets.mjs` over one merge-group run's full set of reports, the postmaster's leg among
  them) replaces this branch's local figures (live: the first merge-group run with the leg).
