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
- **Every shape, its two Workers, where it is built and where it is taken** (44 shapes; none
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
    and `tier_change`, the operator's args passed on as they came), each taken in
    `owner/src/egress.ts`, `connections.ts` (`requested`), `sandbox-time.ts`, `admission.ts`.
  - The doors' to the gateway: `doorbell_input` (`connect.ts` `sealDoorbell`,
    `verifyDoorbell`), `authorization_grant` (`connect.ts`, the `exchange` call), taken in
    `contract/src/gateway.ts` and `gateway/src/oauth.ts`.
  - The owner's to the gateway: `credit_read` and `listing_read` (`owner/src/connections.ts`,
    from the source record), `ring_request` (`contract/src/wake-kinds.ts` `doorbellRequest`,
    built through its parser `ringRequest`), `metering` (`owner/src/egress.ts`, the reserve's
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
- **`hands` is the one statement of what a sender hands**, as `takes` is of what a parser
  takes: `deploy/handed.ts` reads it, so the hold and the senders read one rule.
- **The binding's parsers build through `hand`**: what the binder hands is what they build,
  so each parser's output is handed, and `withAccount` builds its binding through the kind's
  parser again, as every other binding is (`BINDING_PARSERS[bindingKind(...)]`), not by a
  spread after it.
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
