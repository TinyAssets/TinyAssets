# untangle/verifier-shapes as built (2026-12-13)

Two of `tasks.md` Step 5's "verifiers' smaller shape fixes" (`founder-answers.md`: each before
the cutover), `untangle/egress-reseal-loud` and `untangle/owner-test-seams`, researched first
(Fact 14) from `main` at `144f95eba`.

## A malformed resealed header fails loudly (`egress-reseal-loud`)

What it was. The gateway writes a blob it resealed under its active kid in its own header on the
answer (`RESEALED_HEADER`, `gateway/src/forward.ts` `refusal` and the forwarded answer), its value
`hand("resealed", …)`-checked where the keyring makes it (`gateway/src/keyring.ts`). Its one
reader is the egress door (`doors/src/egress.ts`), which strips it and hands the parsed value to
the settle, where the owner parses the `resealed` shape (`handed.json`: gateway to owner) and
stores it by compare-and-swap (`connections.ts` `#keepResealed`). Two silent drops:

- The door's `JSON.parse` failure was swallowed (`resealed = undefined`), and the call streamed on.
- The owner's `#keepResealed` answered a value of the wrong keys or kid `false`, as it answers a
  lost swap, so nothing said a gateway bug was dropping every reseal. A bad blob in the same
  function already threw `invalid`, which `egressSettle` logs and the settle survives.

The shape chosen. Our own gateway wrote the header (a provider's header of that name is stripped
before the answer is built, `forward.ts` `internal`), so a value that will not parse is a bug, not
input: the door refuses the call as it refuses a gateway that failed (`egress_gateway_failed`, 502),
the provider's answer cancelled, the reservation settled `failed` and the header named in the log
(never its value). The door stays a relay of the shape, never a second parser (a field check there
would tie the doors' deploy to the gateway's shape, which `handed.json` says only the owner parses).

In the owner, the shape has one check, `resealedOf` (its keys, a kid, the next version after the one
it was handed, a blob sealed under that kid). It lives in `contract/src/gateway.ts` beside the
`Resealed` type, because the shape has two readers in the owner, connections and the doorbell, and
each caller decides what a misshapen reseal does to it:

- **The egress settle contains it.** `#keepResealed` throws `invalid`; `egressSettle`'s catch logs
  it and the call still settles.
- **The models read contains it.** The read's gateway call checks the reseal first, its one check
  there, so a listing read never carries a misshapen one: it is the read's own failure,
  `resealed_malformed`, and `sealedAnswer` takes the reseal as that check left it. It is kept in
  that connection's row (the probe reads it), logged with its code by `#reads`, read again after
  `modelsRetryS`. The rest of the pass, the other connections' models and credit reads, goes on. The
  first build let the throw escape the lane's unit, so the whole `connections` pass failed at every
  try (the review of #6058). Before this PR, the read took a misshapen reseal for a lost swap, and a
  bad blob threw the same way.
- **The sweep fails.** It checks every answer before reading its kid, one under the kid the
  blob was already under too, and `gatewayReseal` throws, so no kid leaves the ring on a gateway
  bug.
- **The doorbell's sweep fails the same way** (`wakes.ts` `Doorbell.reseal`).
- **The doorbell's ring contains it.** A ring's misshapen reseal is logged and never stored, and
  the wake's answer still counts, as the egress settle still settles. Before this PR, both stored
  the reseal as handed (`ledger.resealed`), so one at a wrong version or under a kid its blob is
  not under made the next ring's open fail `credential_refused`. The ring then answered `refused`,
  which the loop passes over, and the subscription stopped ringing with nothing said (the third
  review of #6058).

The version is part of the shape. The gateway always reseals at the version it was handed plus one
(`keyring.ts` `resealWith`), and each caller checks against the version it handed: the settle the
reservation's, the sweep the secrets row's, the models read its credential's, the doorbell's ring
and sweep the subscription row's. A refresh that moved the row is caught by the swap's own check (a
connection's `row.version !== version`, the doorbell's update only over the version and blob it was
resealed from), so a version that is not the next one is the gateway's bug, never a lost swap. The
first fix kept it a lost swap (the second review of #6058).

## The sync names its grant (`owner-test-seams`)

What it was. `Files.syncCommit` took `fullGrant` with a default of `() => false`, which only one
test leaned on (`files-share.test.ts`, an owner's lease, whose commit never reads a grant). The
one production caller (`fileSyncCommit`) passes `o.grants.full`. A forgotten grant would have
silently narrowed a client's sandbox instead of failing to compile. No other parameter of the
sync path (`syncBegin`, `syncWriter`, `#syncLease`, the lease doors) has a default; `begin`'s
defaults serve its many production callers, so they are not this shape.

The shape chosen. The default is deleted: every caller passes the grant, `tsc` refuses one that
does not (a `@ts-expect-error` line in `files-share.test.ts` fails the day it compiles), and the
owner's-lease test passes a grant that throws if read.
