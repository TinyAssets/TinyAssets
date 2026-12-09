# handed-senders as built (2026-12-09)

`untangle/handed-senders`, the Owed line of `vendor-limit-reset.md` (part 7's part 2, decided
past the research, 3): no sender was held to `handed.json`'s handed fields. Only parsers read
the listing (`taken`), so a sender that handed a field listed `dropped` passed every check, and
the deploy guard then allowed the step that stops taking it.

## Research first (Fact 14), read on main 89b1043b3 (#5995)

- **How the listing is used.** `contract/src/handed.ts` `taken(name)` is what every strict
  parser takes (`keyed(value, ...taken(name))`): required, then always, optional and dropped.
  `deploy/handed.ts` `fieldProblems` holds two releases' listings to each other by the deploy
  order, reading a sender's side as `required` and `always` every time and `optional` when it
  has it (a copy of that rule, inline). `deploy/guards/handed.test.ts` runs it against the
  base branch, and the kit's plan (`servedHold`) against the serving versions. Both read the
  listing alone: neither, nor any test, read what a sender builds. `contract/guards/handed.test.ts`
  holds that each shape is read by name where its parser runs (`taken`, `fields`,
  `requested`), and nothing that it is handed by name where its sender runs.
- **Every shape, its two Workers, where it is built and where it is taken** (42 shapes; none
  lists a `dropped` field or `handed: false` today):
  - The binding's 15 (doors to owner: `account`, `origin`, `source`, `vendor`, `sandbox`,
    `egress_token`, `sync_token`, `device_token`, `run`, `device`, `inbound`,
    `inbound_route`, `reserved`, `import`, `import_bundle`): the binder hands each kind as its
    parser builds it (`doors/src/binder.ts` `built`, through `contract/src/binding.ts`'s
    parsers, which the owner runs again on receipt), so what is handed is what each parser
    builds, field by field in code: a parser that still built a field the listing drops would
    hand it. One binding is not built through its parser: `withAccount` spreads `control` onto
    a parsed binding. `contract/guards/binding.test.ts` holds the listing to a hand copy of
    what the binder builds (`BUILT`), not to the binder.
  - The doors' requests to the owner (`doors/src/egress.ts`: `egress_request` at
    `egressOpen`, `egress_reserve` at `egressReserve`, `egress_settle` at `egressSettle`;
    `doors/src/connect.ts`: `connection_prepare` 3 calls, `connection_commit` 4,
    `connection_revoke` 3, `flow_finish` 1; `doors/src/e2b-hooks.ts`: `billed_event`;
    `doors/src/authorize.ts`: `admission_admit`; `doors/src/operator.ts`: `admission_change`,
    and `tier_change`, the operator's args passed on as they came; `doors/src/import/index.ts`,
    the cutover import's admit: `tier_change`, `admission_admit`, then `admission_change` for
    each old reason), each taken in `owner/src/egress.ts`, `connections.ts` (`requested`),
    `sandbox-time.ts`, `admission.ts`. The first map missed `import/index.ts` (it was read by
    shape name, not by the methods that carry them); review 6257841978 found it.
  - The doors' to the gateway: `doorbell_input` (`connect.ts` `sealDoorbell`,
    `verifyDoorbell`), `authorization_grant` (`connect.ts`, the `exchange` call), taken in
    `contract/src/gateway.ts` and `gateway/src/oauth.ts`.
  - The owner's to the gateway: `credit_read` and `listing_read` (`owner/src/connections.ts`,
    from the source record), `ring_request` (`contract/src/wake-kinds.ts` `doorbellRequest`,
    built through its parser `ringRequest`, sent at `owner/src/owner-do.ts` `ringDoorbell`),
    `metering` (`owner/src/egress.ts`, the reserve's
    answer the doors pass on), taken in `gateway/src/forward.ts` and `contract/src/gateway.ts`.
  - The gateway's to the owner: `spend_succeeded` and `spend_ended`, one JSON line on the
    outcome stream (`contract/src/gateway.ts` `outcomeLine`, the gateway's one send of an
    outcome, `index.ts`), read by the doors (`outcomeOf`) and handed on in the settle's
    `spend`, taken in `owner/src/egress.ts` `spendOutcome`; `listed_model`
    (`contract/src/egress-scope.ts` `listedBy`, the gateway's listing answer) and `resealed`
    (`gateway/src/keyring.ts` `resealWith`), taken in `owner/src/connections.ts`.
  - The sandbox's to the owner (`sandbox/src/control.ts`, the object every entrypoint method
    forwards to): `started` and `not_started` (`#launch`, for `start` and `signin`),
    `network_answer` (`network`), `meter_read` and `meter_event` (`meter`), taken in
    `owner/src/sandbox.ts` and `sandbox-time.ts`.
  - The owner's to the doors: `subscription_limit`, a refusal's facts
    (`owner/src/ledger.ts`), taken in `doors/src/refused.ts`.
- **What already held a sender.** Only `gateway/test/entry.test.ts` (#5995): each refused
  settle hands only `spend_ended`'s required and optional fields, a one-off for one shape.
  The binder's parse refuses a field the listing does not list at all, but takes a dropped
  one; every other sender is held by nothing in its own package.
- **Who else builds a listed shape.** The doors build `{"state": "unknown"}` three times
  (`egress.ts` `spendOf`, where the gateway's line never came) and hand it in the settle's
  `spend`, a `spend_ended` whose listing names the gateway as its sender; the gateway builds
  it twice more (`forward.ts`, `index.ts`), and the contract twice in `outcomeOf`: one value,
  seven copies. It hands only `state`, which is required, so no step of the listing can
  break it.

## Research again (Fact 14): where a binding is held, after review 6259080866

Review 6259080866 (on ddfd57273) found the binding's hold in the wrong place, and the build
had grown past its plan, so this was read again before the fix.

- **The owner runs the binder's parsers on receipt** (`owner/src/owner-do.ts` `bindingOf`,
  `BINDING_PARSERS[kind](binding)`), so a `hand` inside a parser held a release before's
  binding to this tree's `hands`. Making `account.vendor` `always` (`deploy/handed.ts`'s own
  first step toward `required`) passes the deploy hold and the doors' tests, but the owner
  deploys before the doors, and each account binding the doors' version before bound without
  `vendor` then failed every door call `internal`. `handed: false` on a binding shape made its
  parser throw on every parse. No test fed the owner a binding from a release before.
- **The binder builds what it hands at one place**: `built` (`doors/src/binder.ts`), which
  every kind goes through, `withAccount` included (it now calls `built`). So the hold sits
  there: `handBinding(kind, binding)` (`contract/src/binding.ts`, beside `BINDING_PARSERS`)
  hands the kind's shape and each nested one; the parsers parse and hold nothing more. A
  dropped field never reaches it: the binder's own parse leaves it out.
- **Two moves made for the guard changed a mismatch's path** (the review's nit): a
  `ring_request` refused at `ringDoorbell`'s call threw after the wake was marked rung, and
  settled `unknown`/`answer_lost` though nothing left; a settle refused at either call was
  caught, rebound and refused again. The ring's hold is back where it is built
  (`doorbellRequest`, which `owner/src/wakes.ts` `send` runs before `mark()`), and the
  settle is handed once, into a `const`, before `settleOnce`'s first call.
- **What the guard read from text** (the review's nits): a send reached by a key, destructured,
  or by `.call` or `.bind` escaped a syntax walk of `<stub>.<method>(` while one plain call
  remained; and "handed by name", `BUILT`'s bindings and "read by name" matched source text,
  comments included. The compiler (`ci/kit/answer-reads.ts` `readerProgram`, as the sandbox's
  answer-reads guard uses it) resolves each reference to the method it names wherever the
  stub's type survives (decision 4 has the forms it cannot see), and the syntax tree gives
  each `hand` call's name, never a comment's.

Every place a value is handed, and the one way the guard (`contract/guards/handed.test.ts`)
finds each:

- **15 requests** (`egress_request`, `egress_reserve`, `egress_settle`, `connection_prepare`,
  `connection_commit`, `connection_revoke`, `flow_finish`, `billed_event`, `admission_admit`,
  `admission_change`, `tier_change`, `authorization_grant`, `doorbell_input`, `credit_read`,
  `listing_read`): at each call of the 15 methods in `SENDS`, in the doors and the owner.
  Found by `SENDS`: every reference the compiler resolves to a method's declaration
  (`contract/src/owner-doors.ts`, `contract/src/gateway.ts`) is a call whose argument is
  `hand("<shape>", ...)` or a `const` assigned from one; any other reference it finds fails
  (decision 4 has the forms it cannot find).
- **15 binding shapes**: in `handBinding` (`contract/src/binding.ts`), which the binder's
  `built` hands every binding through. Found by `BUILT`, read from `handBinding`'s `hand`
  calls; `binding.test.ts` runs each binder example through it.
- **`ring_request`**: in `doorbellRequest` (`contract/src/wake-kinds.ts`), before the wake is
  marked. Found by `BUILT`, by name.
- **11 answers**, each where it is built, once: `spend_succeeded` and `spend_ended`
  (`outcomeLine`), `listed_model` (`gateway/src/forward.ts` `listing`), `resealed`
  (`keyring.ts`), `started`, `not_started`, `network_answer`, `meter_read`, `meter_event`
  (`sandbox/src/control.ts`), `metering` (`owner/src/egress.ts`), `subscription_limit`
  (`owner/src/ledger.ts`). Found by `BUILT`, by name.

"By name" is a `hand` call with that shape as its first argument (a literal, or either arm of
a choice of two), in the sender's Worker or the contract, read from the syntax tree. Each
shape still handed is in exactly one of `SENDS` and `BUILT`.

## The design: one hand, beside `taken`

- **`hand(name, value)`** (`contract/src/handed.ts`): `value`, held to what a sender of the
  shape hands, `hands`: every required and always field, any optional one, and nothing else;
  nothing at all of a shape marked `handed: false`. Anything else throws, naming the shape and
  the keys, never a value (Fact 8: a sender's mismatch with its own tree's listing is this
  tree's bug). Each sender passes what it hands through it where it builds it, so a sender
  that hands a dropped or unlisted field, or leaves out a required one, fails in its own
  package's tests, the ones that already drive that send.
- **Each shape is handed by name where its sender runs** (`contract/guards/handed.test.ts`,
  beside "read by name where its parser runs"): a shape still handed is named in a `hand(`
  call in its sender's Worker or the contract. A shape dropped from a sender's code but left
  in the listing, or a new shape with no `hand`, fails there.
- **Every send through an owner or gateway method is handed there by name** (the same guard,
  `SENDS`; the table above): every reference to one of the 15 methods the compiler finds is
  a call that hands the argument by name (decision 4 has what it cannot find). Every other
  shape still handed (`BUILT`) is built at one site and handed there; its sender's tests
  drive that site.
- **`hands` is the one statement of what a sender hands**, as `takes` is of what a parser
  takes: `deploy/handed.ts` reads it, so the hold and the senders read one rule.
- **The binder hands every binding through `handBinding`**, after the kind's parser, and
  `withAccount` builds its binding through `built` again, as every other binding is, not by a
  spread after it. The parsers hold nothing: the owner runs them on what a release before
  bound (above).
- **One `{"state": "unknown"}`** (`contract/src/gateway.ts` `UNKNOWN_OUTCOME`), for every
  place the gateway, the doors and the contract built it; the gateway's is handed through
  `outcomeLine`.

Rejected:

- **A type derived from the listing that each send site satisfies.** A JSON module's strings
  widen (`string[]`, as `handed-deploy.md` found), so a type would need a generated literal
  copy of `handed.json`, beside the file the deploy hold reads at earlier commits; and
  TypeScript checks excess properties only on a fresh object literal, not on a spread, a
  variable or a value passed on (most of these sends: `{...billed, authority}`,
  `...(reset === undefined ? {} : { reset })`, the operator's args). It would miss the cases
  this PR is for.
- **A runtime check at the one send helper.** There is none: each shape crosses as an
  argument or answer of its own RPC method (the outcome line alone has one, `outcomeLine`,
  which `hand` now sits in).
- **A test that drives every sender.** It needs a harness per shape (each Worker's own fakes
  and paths), the per-shape special case this is to remove, and duplicates what each sender's
  own tests already drive.
- **Holding senders in the parsers' tests** (the parser refusing a dropped field in this
  tree's tests): a parser must take what the sender's version before hands, so it cannot
  refuse a dropped field; and most parsers' tests feed hand-built values, not the sender's.

## As built

- `contract/src/handed.ts`: `hands` (what a sender hands) beside `takes`, and `hand`;
  `deploy/handed.ts` `fieldProblems` reads `hands` for the sender's side.
- `hand` at each send: `handBinding` (`contract/src/binding.ts`, 15 shapes), through the
  binder's `built`; `doors/src/egress.ts` (open, reserve, and settle, once, before
  `settleOnce`'s calls), `connect.ts` (11 calls and the two doorbell inputs and the grant),
  `e2b-hooks.ts`, `authorize.ts`, `operator.ts`, `import/index.ts` (tier, admit, each
  reason); `owner/src/connections.ts` (credit and listing reads), `egress.ts` (metering),
  `ledger.ts` (`subscription_limit`'s facts); `contract/src/wake-kinds.ts` `doorbellRequest`
  (`ring_request`);
  `contract/src/gateway.ts` `outcomeLine` (both spends), `gateway/src/forward.ts` `listing`
  (`listed_model`), `gateway/src/keyring.ts` `resealWith` (`resealed`);
  `sandbox/src/control.ts` (`#launch`'s answers, `network`, `meter`).
- **The outcome line fails loudly** (`gateway/src/index.ts`): an outcome `outcomeLine` refuses
  is logged and errors the stream, so the door settles the call `unknown`; before, a throw
  there was swallowed and the stream never ended.
- **The gateway's test check for `spend_ended` alone went** (`gateway/test/entry.test.ts`):
  `outcomeLine` holds every settle, of every test, to the same listing.

## Decided past the research

1. **`listed_model` is held in the gateway, not in `listedBy`** (`contract/src/egress-scope.ts`):
   the sources and the sandbox image import `egress-scope.ts`, and a `hand` there put
   `handed.json` in the image's build (`sandbox/guards/template.test.ts` refused it: the copied
   tree has no `handed.json`). The gateway's `listing` is the send.
2. **`UNKNOWN_OUTCOME` is a frozen literal, not handed itself**: the module-state guard takes
   only a frozen literal at module level. The gateway's goes through `outcomeLine`; the doors'
   is the contract's one constant, whose one field the listing requires.
3. **No type for the senders**: see Rejected; the runtime hold reaches every shape.
4. **A guard on every send, not one named send per shape** (review 6257841978's nit: "handed
   by name" held only that some `hand` named each shape, so `import/index.ts`'s three sends
   passed beside `authorize.ts`'s and `operator.ts`'s). The sends are references to 15 owner
   and gateway methods (`SENDS`), which the compiler finds where the stub's type survives
   (review 6259080866 found a syntax walk let a key, a destructuring, `.call` and `.bind`
   through), so each is a call that hands its argument by name, or fails. Review 6260045151
   found four more forms; three fail now: a method's name on a receiver of type `any`
   (`(stub as any).tierSet(...)`), a key whose type is no literal on a service's stub
   (`stub[name]` with `name` a `string`; a literal-typed key or a template one names its
   method and fails as a key), and a `hand` that is not the contract's (the compiler resolves
   the callee to `contract/src/handed.ts`'s declaration). It costs one compile of the doors'
   and the owner's sources (about 7 s of the guard's 19 s class); the probe in the guard holds
   each form, and each was run once on `doors/src/operator.ts`'s tier send. What it cannot
   see, each recorded rather than chased:
   - a value from `hand` changed before the send (`const t = hand(...); (t as any).x = 1`):
     the guard reads what is handed, not what happens to it after;
   - a cast that erases the stub's type, whatever the key
     (`(stub as unknown as Record<string, Function>).tierSet(...)` or `[key](...)`, a cast to
     an inline type with the method, or `(stub as any)[key]`): the name resolves to no
     declaration in `SERVICES`, so nothing is there to find (the `Record` cast with a `string`
     key was run on `operator.ts` and passes; the others pass by the same reading of the code);
   - a new method sending a listed shape, until it is listed; "exactly one of the two" fails
     for a new shape in neither.

   The bindings in `BUILT` are read from `handBinding`, not listed: a list named the import
   kind's shapes, which the cutover takes out (`platform/cutover.json`), and the ci cutover
   guard refused the quoted name; read, they leave with the function's lines.
5. **`ring_request` is held where it is built, not at `ringDoorbell`** (review 6259080866):
   the one hold that throws before the wake is marked rung is in `doorbellRequest`, and the
   owner's one `ringDoorbell` call passes on the value it built, through the wake's `ring`
   dependency, so no `const` beside the call can name it. `ringDoorbell` is left out of
   `SENDS`; a second build site of `ring_request` would be a new `hand` the guard does not
   ask for, which is this shape's limit.
6. **No owner or doors test of a mismatch's path**: a mismatch needs a listing other than this
   tree's, which their `workerd` pools cannot load in place of `handed.json`. The guard's
   mocked listing holds each hold's site instead: `doorbellRequest` refuses a ring request no
   longer handed (and `wakes.ts` `send` calls it inside the `try` before `await mark()`), and
   the settle's `const` is assigned before `settleOnce`'s `try`, so neither call nor the
   rebind runs.

## Problems found (untangle step 2)

- No sender was held to the listing (the owed line): every send now goes through `hand`.
- `deploy/handed.ts` restated what a sender hands inline: `hands`.
- `withAccount` handed a binding not built through its parser: built through it again.
- `{"state": "unknown"}` was written seven times across the gateway, the doors and the contract:
  `UNKNOWN_OUTCOME`.
- The gateway swallowed a failed outcome line: logged, and the stream errors.
- The first build left `doors/src/import/index.ts`'s three sends (`tier_change`,
  `admission_admit`, `admission_change`) unheld, and its guard could not see them: each is
  handed now, and the guard holds every call of every method in `SENDS`.
- The second held the bindings in the parsers, which the owner runs on a release before's
  bindings: the hold is the binder's (`handBinding`), and the parsers hold nothing.
- The second moved the ring's and the settle's holds onto their calls, after the wake's mark
  and inside the settle's retry: each is back before them.
- The second's guard read text and a syntax walk: it reads the syntax tree and the compiler.
- Left: `contract/src/operator-message.ts` `OPERATOR_OPS["owner.tier"]` lists `tier_change`'s
  one field again, for the operator's message, which the doors pass on as the request. It is
  the channel's own grammar for an outside client's message (what the kit sends), not the
  deploy order's; `hand("tier_change", ...)` now refuses any difference in the doors' tests.
- Left: `contract/guards/binding.test.ts` holds each binding shape's listing to a copy of what
  the binder builds (`BUILT`). The direction `hand` does not hold (every listed field is built
  by some binding) is what it adds, so it stays.

## Retro-check (Fact 17)

- Every sender's own tests ran with `hand` in place (contract, deploy, gateway, doors, owner,
  sandbox): none throws, so no sender on main 89b1043b3, or on b1ed10060 after the merge, hands
  a field its listing does not allow, a dropped one or none it requires.
- No open PR touches `handed.json` or a sender's send (read 2026-12-09: #5992, #5692, #5343).
- Every RPC send re-swept after review 6257841978 (each `SENDS` method's property calls across
  every Worker's `src/`; 28 sends, each now `hand(...)` at the call; 29 calls, one no send):
  `egressOpen` 1, `egressReserve` 1, `egressSettle` 2 (`doors/src/egress.ts`);
  `connectionPrepare` 3,
  `connectionCommit` 4, `connectionRevoke` 3, `flowFinish` 1, `exchange` 1, `sealDoorbell` 1,
  `verifyDoorbell` 1 (`doors/src/connect.ts`); `sandboxBilled` 1 (`e2b-hooks.ts`);
  `admissionSet` 4 (`authorize.ts`, `operator.ts`, `import/index.ts` 2); `tierSet` 2
  (`operator.ts`, `import/index.ts`); `credit` 1, `listing` 1 (`owner/src/connections.ts`);
  `ringDoorbell` 1 (`owner/src/owner-do.ts`). Unheld before the fix: `import/index.ts`'s 3.
  One more call is no send: `owner/src/connections.ts`'s door hands its taken `flow_finish`
  to its own store (`o.connections.flowFinish`). The 26 shapes in `BUILT` are built once each.
- Built work it would have changed: #5995's one-off check in the gateway's test, removed here.
- After review 6259080866: no binding parser holds anything (`hand` is in `binding.ts`'s
  `handBinding` alone); every binder path to the owner goes through `built` (`binder.ts`
  `bound`, `withAccount`, the first-party token's). The compiler's sweep of every reference
  to a `SENDS` method in the doors', the owner's and the contract's sources: each is a call
  that hands by name, none reached another way: 27 calls, which with `ringDoorbell`'s one
  are the 28 sends above (the owner's store call resolves to its own `flowFinish`).

## The tests that fail first

`contract/guards/handed.test.ts`, run against main b1ed10060's sources: 85 of its 169 fail.
- "refuses a sender that hands a field its shape drops, or a shape no longer handed": the
  listing read with `spend_ended.limit` back in `dropped`, the gateway's own send
  (`outcomeLine`) of a refused settle with `limit` throws; `resealed` marked `handed: false`
  is refused whole. On main nothing throws.
- "%s is handed by name where its sender runs", for each of the 42 shapes: on main no `hand`.
- "hands %s with its handed fields, and not with one unlisted or one it always hands left
  out", for each shape.

The per-send guard, run against #6001's head 1f7efc51c's senders (186 tests): 4 fail, "every
call of `admissionSet`, `tierSet`" (`import/index.ts`, unheld), and of `egressSettle`,
`ringDoorbell` (held, but before the call). The doors' import test ("sets the tier, admits,
suspends for each old reason ...") drives the three import sends: with `admission_change.reason`
moved to `dropped` it passed on 1f7efc51c and fails now (the admit is refused and retried). No
new doors test: with the real listing a held send and an unheld one behave alike, so the guard
is the test that fails first and the import test is the one that drives the send.

After review 6259080866, against ddfd57273's `binding.ts` (its parsers holding the
bindings): "parses what a release before bound, and holds what this binder hands to the
listing" fails at the owner's parse of an account bound without `vendor`, once `vendor` is
`always` (`a sender handed account as ["owner","caller","origin"]`). The probes fail on
ddfd57273's guard by construction: "reads a shape's name from a call, never from a comment"
and "refuses a send by a key, destructured, by `.call` or `.bind`, or not handed by name"
(its four escapes passed the syntax walk).

## Mutations, each run once

- `spend_ended.limit` moved back to `dropped`: `gateway/test/entry.test.ts` fails 2 (the
  settle's and the line's), each at once, the line logged and the stream errored.
- The doors' settle hands an extra field: `doors/test/egress.test.ts` fails 31.
- The owner's metering without `routed` (`always`): `owner/test/egress.test.ts` fails 37.
- The sandbox's meter read without `next`: the sandbox's `workerd` project fails 4.
- `billed_event` sent without `hand`: the guard's "billed_event is handed by name ..." fails.
- `admission_change.reason` moved to `dropped`: `doors/test/import.test.ts` fails 1 (the
  import's admit; it passed with 1f7efc51c's import).
- `hands` with `dropped` in it: the guard's "refuses a sender that hands a field its shape
  drops ..." fails.
- `account.vendor` moved to `always`: the doors' tests fail 357 (the binder hands
  account bindings without `vendor`), and the owner's parse still takes them.
- `handBinding` without its `hand("vendor", ...)`: the guard's "vendor is handed by name
  where its sender runs" fails.
- `owner/src/egress.ts`'s `hand("metering", ...)` taken out, a comment quoting it left: the
  guard's "metering is handed by name where its sender runs" fails.
- After review 6260045151, `doors/src/operator.ts`'s tier send, each run once against the
  guard's compiler test: on `(stub as any)`, it fails ("reached on a receiver of type any");
  by a template key, or a key typed as the literal `"tierSet"`, it fails ("reached other
  than by a call"); through a local `hand`, it fails ("sends what it does not hand by name");
  through a cast to `Record<string, Function>` and a `string` key, it passes (decision 4).
