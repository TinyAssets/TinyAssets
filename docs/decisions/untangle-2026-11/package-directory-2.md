# package-directory-2 as built (2026-12-19)

`untangle/package-directory-2`, owed by `package-directory.md`, `packages.md`,
`postmaster-worker.md` and `tasks.md` Step 5 item 9's rest: the sender's half of the
postmaster (a queue ring bound to the sender's `ctx.id`, an outbox where the act commits, the
postmaster's read of it, the answer delivered back, the recipient's dedupe on (sender, id)),
the installer's listing of another owner's packages, and `package_copy` from one. The first
two landed; the copy is split to its own branch (Found, 4).

## Research first (Fact 14)

Each read 2026-12-19.
- Queues deliver at least once; the fix Cloudflare names is a unique id used "as a primary key
  on database inserts" or as an idempotency key, so the dedupe lives where the effect is
  written (developers.cloudflare.com/queues/reference/delivery-guarantees/).
- `max_batch_timeout` 0 to 60 s, default 5; `max_retries` default 3, then deleted or sent to
  a dead-letter queue; each message acked or retried alone
  (developers.cloudflare.com/queues/configuration/batching-retries/).
- A message is at most 128 KB, a batch 100, a consumer's run 15 minutes
  (developers.cloudflare.com/queues/platform/limits/).
- The output gate holds a Durable Object's outgoing messages until its writes are flushed
  (developers.cloudflare.com/durable-objects/api/storage-api/): a ring sent after a row's
  write leaves only once the row is durable.
- A row or BLOB is at most 8 MB; a wait on an outstanding call has no hard limit while the
  caller stays connected (developers.cloudflare.com/durable-objects/platform/limits/).
- Workers RPC carries 32 MiB a call, and an error keeps its name and message
  (developers.cloudflare.com/workers/runtime-apis/rpc/).
- The transactional outbox: the message commits with the change, a relay sends it, and the
  consumer is idempotent (microservices.io/patterns/data/transactional-outbox.html). A Durable
  Object outbox is a SQLite table and a relay; Cloudflare publishes no reference one
  (maxcrofts.pages.dev/durable-outboxes/, a community write-up).
- The repo: the owner Worker already produces to a queue with `{owner}` from its own name
  (`ERASURES`), and the consumer reads the named owner's own state, so a stray message does
  nothing; the postmaster's `call` entrypoint was reached by no Worker in production, since
  an owner binding it is a deploy cycle (`package-directory.md`).

## Found

1. No binding kind was the postmaster's own: the platform's `reserved` kind reaches the
   admission, tier and erasure doors, wider than reading an outbox.
2. A second queue back to the sender cannot carry an answer: a package page is up to 8 MiB,
   past the queue's 128 KB, and the owner Worker consumes no queue.
3. The doors held that they consume every queue the platform produces onto, and the deploy
   kit had one rule for a Worker nothing reaches (`UNREACHED`), which named the postmaster
   alone. A queue consumer is a way in, so both were the postmaster's special cases.
4. `package_copy` from another owner cannot land whole with the files plane as it is: a file
   past one chunk crosses a piece a page, `Files.begin` takes its whole hash list first, and
   a chunk is put only under an open intent, capped at `MAX_OPEN_INTENTS` (64). Holding every
   chunked file open to the last page fails past 64; committing each as it completes breaks
   "whole". It needs its own research on staging a page's bytes (Fact 14), so it splits.
5. A change to `contract/src/limits.ts` moves the sandbox image's recipe: the engines'
   install bundle takes the module in, and esbuild keeps each derived export (`CLIENT_WAIT_MS
   / 2`). `POST_WAIT_MS` there failed the template test; #6122 met the same. Done since
   (`image-limits-link.md`).

## Decisions

1. **The ring.** A queue, `tinyassets-postmaster` (`QUEUES.POSTMASTER`), produced by the owner
   Worker as `POSTMASTER` and consumed by the postmaster alone, at once (`max_batch_timeout`
   0, since an act waits). Its message is the contract's `OwnerMessage`, `{owner}`, the
   sender's object's own name from `ctx.id` (`outbox.ts` `boundRing`, built once in
   `owner-do.ts` beside `boundSandbox`). A ring grants nothing: the postmaster reads the
   outbox of the owner it names, so a ring naming another owner carries that owner's own
   messages and no one else's.
2. **The outbox** (owner migration 59): `outbox(id, recipient, door, leased_until)`, never
   exported (a
   message in flight is no part of the owner's data). `Outbox.post` writes its row in one unit
   (refused `busy` past `MAX_LIST`, one page of the postmaster's read), rings, waits on its
   answer at most `POST_WAIT_MS` (half `CLIENT_WAIT_MS`, as a run door's wait), and deletes its
   row in a unit whatever came of it. A message never answered fails its act loudly,
   `unavailable` (Fact 8). `POST_WAIT_MS` lives in `outbox.ts`, the owner's alone (Found 5).
   Each message goes to one read at a time, under a lease (`leased_until`; Fixed (review
   6143a), 1).
3. **A `postmaster` binding kind**, `{owner, caller: "platform", origin: null, postmaster:
   true}`: built by the postmaster alone (`handed.json`), taken by the `postmaster` caller step
   alone, which only `outboxRead` and `outboxAnswer` have; `notTaken` refuses it everywhere
   else, and those two doors refuse every other binding, in one set of words.
4. **The answer back** is `outboxAnswer`, called by the postmaster in the same run under the
   same binding: RPC's 32 MiB carries a page. It is `{id, answer}` or `{id, refused}` with the
   refusal's code, words, retry and facts, unchanged (`contract/src/postmaster.ts`
   `postAnswer`), and is taken by the act's waiter alone, which the first answer takes out:
   the first wins, a second finds no waiter and is dropped. That is the sender's dedupe. The
   answer deletes its row either way, so one whose act's instance ended is carried no more.
5. **The recipient's dedupe** on (sender, id): the doors carried here are reads, so a second
   carry changes nothing at the recipient. A visitor's write must record (sender, id) in its
   own unit, and an answer cannot be kept in general (a page passes 8 MB), so it is owed to
   the first sender of a visitor write, in that write's unit, not built here as code only a
   test reaches.
6. **The postmaster** is a queue handler and nothing else: its `call` entrypoint, which no
   Worker could reach, is gone with `PostmasterService`. Each ring: `outboxRead`, each message
   carried as the sender visiting its recipient (the visitor binding and the door check
   unchanged), to an owner the platform admitted alone, each answer back. A ring out of shape
   is acked and logged; a message it could not carry is answered `unavailable` and the rest
   carried, and a ring whose outbox it could not read, or an answer back of which did not
   land, is retried by the queue once a read's lease has run out (Fixed (review 6143), 1 and 2;
   Fixed (review 6143a), 1).
7. **The listing**, `package_list` (`packageList`, step `account`, units): the publisher's
   principal, posted to its `publishedPackages`; its answer or refusal, the caller's. One more
   tool of the one door, on every profile `package_copy` is on (Direction 2).
8. **The doors consume** every queue the platform produces onto but one another Worker
   consumes; the postmaster's own guard holds that it consumes the owner's ring alone, at
   once, and produces onto none. The config kit takes a rule with no producers.
9. **The deploy kit's `UNREACHED` goes.** With its ring, the postmaster is reached, and no
   other Worker was unreached: `REACHES`, `NO_REACH`, `unreachedOf`, `UNREACHED` and
   `rollbackAt`'s branch for them are deleted, and the postmaster stops a rollback like any
   Worker the run made forward-only. `platform.json` `forward` names the postmaster: its
   version before has no queue handler, so a rollback past this change would fail each act
   waiting on it. The owner's migration 59 makes the owner forward-only too.
10. Checked against Directions 2, 3, 5 and 8, ADR-032 d2 (the postmaster stays the only code
    naming two owners; the sender is whose outbox held the message), Fact 8 and Fact 15: the
    only new limit is the outbox's `MAX_LIST`, a technical ceiling with its row in
    `limits-audit.md`; the rest are vendors' (the queue's 128 KB, RPC's 32 MiB).

Its live proof, once deployed (stated, not run): two stage owners; A names `main` in
`published.json`; B calls `package_list` with A's principal and sees `main` with its
description; A takes it out, and B's next listing is empty.

## Mutations

Each run once, its tests shown failing, restored with `sed` and checked against the index
(`/home/user/ta-work/untangle/pd2-mutations.log` on the build host).

1. `boundRing` names another owner: outbox "posts an act's message, rings with its own name
   alone, ...", "refuses a post past one page of messages waiting, having rung for them".
2. `notTaken` lets the postmaster's binding reach any door: outbox "is read and answered by the
   postmaster alone, which reaches no other door".
3. A post past `MAX_LIST` taken: outbox "refuses a post past one page of messages waiting ...".
4. The act waits past `POST_WAIT_MS`: outbox "fails its act loudly when no answer comes in
   time, and drops one that comes after".
5. `postAnswer` takes an answer with no `answer` field: outbox "takes an answer of its own
   shape alone".
6. `postmasterBinding` takes a mark that is not `true`: the binding guard.
7. `bindingKind` reads no `postmaster` kind: the binding guard.
8. The postmaster's door check off: "carries an owner's bound doors alone: never its fetch,
   alarm or unbound doors".
9. The answer delivered to the recipient's object, not the sender's: "reads the outbox of the
   owner its ring names alone, ..." and the end-to-end listing.
10. A ring it could not carry acked, not retried: "drops a ring out of shape, and retries one
    whose outbox it could not carry".
11. `posted` takes a door of any type: it survived first (the test's message lacked `door`,
    which `keyed` refuses before the type check); the test gained a message whose door is no
    string, and it is killed there.
12. `packageList` posts to another door: the end-to-end listing.
13. The postmaster spells `"platform"` for `PLATFORM_CALLER`: the admission-caller guard.
14. The doors consume the postmaster's ring too: the doors' config guard.
15. The postmaster's consumer check off: its config guard's probes (a batched ring, a second
    consumer, another queue's, none). Its first spelling, `false && a || b`, still ran the
    check, so it was corrected and run again.

On main's code (every changed source file put back, the new ones set aside): the postmaster's
suite fails 8 (its queue handler absent, `default.queue is not a function`), the binding guard
its `postmaster` shape, the doors' guard its new probe, and the outbox's test cannot start (no
outbox, and main's harness names `fake-erasures.ts`).

## Untangle

- Removed, a special case: the deploy kit's `UNREACHED`, built for the postmaster alone
  (`postmaster-worker.md` decision 6), dead once its ring reaches it (decision 9).
- Removed, a special case: the doors' rule that they consume every produced queue, now every
  one no other Worker consumes (decision 8).
- Removed, unreachable code: the postmaster's `call` entrypoint and `PostmasterService`.
- Moved, a copy: the erasure queue's test fake became the owner's one fake of its queues
  (`fake-queues.ts`), recording each message by queue and owner.
- Removed, an unused import: `cloudflare:workers` from the postmaster's layer entry.
- One ring: `boundRing` is the one place the object rings the postmaster, from `ctx.id`,
  as `boundSandbox` is the one place it reaches its sandbox.
- One shape a side: the postmaster parses what it reads (`outboxRead`, `posted`) and the
  owner what it is answered (`postAnswer`), each strictly.
- Fixed, a hidden link: the doors' test env runs the real owner Worker with every binding its
  config gives it, the ring among them, but ran no postmaster, so an act posting there waited
  out `POST_WAIT_MS` (the wire recorder's `package_list` timed out on it). The real postmaster
  Worker now consumes the ring there as its config says, and the act gets its recipient's
  answer, as deployed. The owner suite keeps its test as the postmaster (the outbox's tests
  hold a message unanswered), so its recorders play it too: once a call rings for its owner
  (the ring the suite's queue fake records), each message its outbox hands out is answered
  `unavailable` in the recorders' own words (`test/record/support.ts` `answered`), and
  `packageList` records its post and its answer
  rather than waiting out `POST_WAIT_MS` on each line (the rv recorder timed out on it).
- Fixed, a stale proof: the `postmaster` commitment cited tests of the removed `call`; it now
  cites the queue's.
- Left, owed: Found 4 below (Found 5 is done: `image-limits-link.md`).
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook,
  optional binding or special case.

## Fixed (review 6143)

Research first (Fact 14), each read 2026-12-19:
- How the platform knows an admitted owner: the owner's own admission row
  (`owner/src/admission.ts`), which only a call to its object reads, and whose constructor runs
  every migration first, so reading it makes the object; and the owner directory's `o:` record
  (`doors/src/directory.ts`), the platform's record of each owner it admitted at sign-up or
  import, written `erased` first at an erasure, read by the doors at sign-in. The doors' binder
  names an owner only from a credential the platform issued; the postmaster's recipient is an
  act's word.
- A Durable Object id or stub makes nothing; the object is made on its first call
  (developers.cloudflare.com/durable-objects/api/namespace/). So a name refused before any call
  leaves no object (`listDurableObjectIds`, developers.cloudflare.com/workers/testing/
  vitest-integration/test-apis/).
- KV is read with a lag of up to 60 s or more, a negative lookup cached the same
  (developers.cloudflare.com/kv/concepts/how-kv-works/).
- Queue consumers run concurrently by default, scaling with the backlog up to the platform's
  maximum unless `max_concurrency` caps them
  (developers.cloudflare.com/queues/configuration/consumer-concurrency/).

1. **A visit names an admitted owner alone.** The postmaster reads the directory's `o:` record
   of the recipient before it names the object, and carries only to `admitted`; a name never
   admitted, or erased, is refused `not_found` (`NO_OWNER`) in one set of words, so it says
   nothing of which, and no object is made. Chosen over a name the platform issues for each
   recipient (no such handle exists, and the installer names a publisher by its principal)
   and over the object's own admission row (reading it makes the object). The record's reader
   moved from the doors to `contract/src/owner-record.ts`, which both read through, and the
   postmaster binds `DIRECTORY` by the doors' placeholder id (its guard admits that namespace
   alone). KV's lag errs toward a refusal: a name admitted moments ago reads absent and is
   refused, and one erased moments ago reaches only its tombstone, which makes nothing.
2. **A carry's failure stays with its message.** A carry that fails with no refusal is logged
   and answered `unavailable` (`CARRY_FAILED`), that message's alone, and the rest of the
   outbox is carried; only a failed read of the outbox, or an answer back, retries the ring.
3. **One ring carries a message.** Migration 59's `outbox` gains `carried`: a read hands out,
   in its own unit, only the messages no read handed out, and marks them, so K concurrent posts
   cost their recipients K carries, not K(K+1)/2. A marked message never answered ends at its
   act's bound, loudly. A read also drops each row no act of this instance waits on (its act's
   instance ended), which would otherwise hold a place under `MAX_LIST` for good; the act
   registers its wait in the unit that writes its row, so no read finds one between. (The mark
   is a lease since review 6143a, 1: a mark for good left a retried ring nothing to carry.)
4. The owner recorders answer the outbox on the ring a call caused (`QUEUES_SENT`), through the
   kit's `until`, with no timer of their own.
5. `limits-audit.md` names the outbox's migration, 59.

Mutations, one a finding, each run once and restored from git:
1. The postmaster names a recipient the directory does not admit: "visits no name the platform
   has not admitted, and makes no object there".
2. A carry's failure with no refusal rethrown: "carries the rest of an outbox past a message
   whose carry or answer back failed, ...".
3. A read hands out what another read handed out: the outbox's "hands each message to one read
   while its lease holds, then to the next, ...".
4. The recorders never see a call's ring: the rv recorder's `door packageList` times out.
5. Prose: none.

## Fixed (review 6143a)

Research first (Fact 14), each read 2026-12-20:
- A queue message is retried alone, with a delay of its own: `message.retry({ delaySeconds })`,
  up to 24 hours; a retry the consumer asks for goes back on the queue, up to `max_retries`
  (3 by default), then is deleted or dead-lettered
  (developers.cloudflare.com/queues/configuration/batching-retries/).
- The owner's clock is `Date.now()` (`owner/src/clock.ts` `clockMs`), which the owner's tests
  move with `vi.useFakeTimers({ toFake: ["Date"] })`, the object running in the test's own
  isolate (`restore.test.ts`).
- What ends an owner's object or its storage, read in the source: the erasure (`erase.ts`,
  `WriteGate.wipe` and its tombstone), the import's discard (`importDiscard`: `deleteAll()`,
  no tombstone), the restore's wipe (`restore.ts`), the backups' sweep (`backup.ts`); and of
  the directory's records, the doors' sign-up and import admit (`putOwner`), the erasure
  (`erased`, before its wipe), the import window's wipe (`import/window.ts`, deleting the
  run's `o:rehearsal-` records after every discard) and the deploy kit's handback (route
  records, no owner's).

1. **A read leases what it hands out.** Migration 59's `carried` mark held for good, so a ring
   that failed after its read's unit committed (an answer back lost, or the read's reply)
   left its retry nothing to read: every message it held waited out its act's bound and failed
   "not carried in time". The column is now `leased_until`, the owner's clock in ms: a read
   hands out, in its unit, the messages whose lease has run out (or that none took), and
   leases them again for `CARRY_LEASE_MS` (`contract/src/postmaster.ts`, a sixth of
   `CLIENT_WAIT_MS`, a third of an act's wait), so a message is still carried by one ring at a
   time while its lease holds. The postmaster answers the rest of a read past an answer back
   that failed (logged), then asks the queue to retry the ring once the lease has run out
   (`delaySeconds`), as it does for a read that failed; the retried read takes back exactly
   what did not land, and a second carry's answer is the sender's dedupe's (decision 4). Chosen
   over an ack after each answer (a lost ack is the same mark for good) and over no retry (a
   lost answer back would always wait out the act's bound). A ring the queue has retried
   `max_retries` times leaves its messages to the act's bound, which fails them loudly. The
   lease lives in the contract because the owner leases by it and the postmaster delays by it;
   `limits-audit.md` names it, timing. The outbox's take-back case plays the postmaster against
   the real outbox, as its file's other cases do (a test imports its own Worker, the contract,
   sources and ci alone: the layer table, `ci/kit/layers.ts`); the postmaster's queue cases
   hold the rest of a read answered past a lost answer back, and the retry's delay. The cutover
   manifest takes `deleteOwner` with the import (`cutover.json`).
2. **A discard takes its record with it.** The import's admit writes a rehearsal's `o:` record
   `admitted`, and its discard ended the object with no tombstone and left the record, so the
   postmaster's check read `admitted` and a visit started a fresh object under a name no owner
   holds. The doors' discard now deletes the name's record first (`deleteOwner`,
   `contract/src/owner-record.ts`), as an erasure writes `erased` first, then discards; a
   discard run again finds no record, which its gate (`recorded`) takes. KV's lag leaves one
   window, named in the record's header: for up to 60 s a place that read the name before may
   read it `admitted`, which only a rehearsal's name can be in. The window's wipe still deletes
   any `o:rehearsal-<run>-` record left, one a discard by earlier doors kept, and proves the
   listing empty.
3. **Every other path that ends an owner's storage**, named: the erasure writes `erased` before
   its wipe (`doors/src/erase.ts` `eraseOutside`), and its tombstone answers a visit; the
   restore's wipe keeps its owner admitted, so `admitted` stays true; the backups' sweep deletes
   old generations in R2, never the object; the deploy kit's handback deletes route records,
   no owner's. None leaves a record that admits a name no owner holds.

Mutations, one a fix, each run once and restored from git:
1. A read's lease never runs out: the outbox's "hands each message to one read while its lease
   holds, then to the next, ..." and "takes back a message whose answer did not land, ...".
2. A failed answer back ends the ring's carries: the postmaster's "carries the rest of an
   outbox past a message whose carry or answer back failed, ...".
3. A ring retried at once, before the lease runs out: the postmaster's "carries the rest of an
   outbox past a message whose carry or answer back failed, ..." and "drops a ring out of
   shape, ...".
4. The discard keeps the name's record: the doors' "takes a rehearsal's record with it, so a
   visit to its name finds no owner".

## Fixed (review 6143b)

Research first (Fact 14), each read 2026-12-20:
- A consumer's `retry_delay` is "the number of seconds to delay retried messages for by
  default, before they are re-delivered to the consumer" (developers.cloudflare.com/workers/
  wrangler/configuration/), and it applies to messages retried "due to either implicit
  failure" or an explicit `retry()`; a message's own `delaySeconds` takes precedence
  (developers.cloudflare.com/queues/configuration/batching-retries/).
- Main's rule for a width (#6150, `limits-literals-frozen.md`): one a caller supplies and a
  frozen column spells is a frozen bound in `contract/src/limits.ts`, read by its code and held
  by `owner/guards/frozen-bounds.test.ts` `SPELLED`; one only the object's own code supplies
  is its column's alone, its reason in `SHARED`'s comment.
- Open #6153 (`untangle/limits-literals-rest`) names principal's width `PRINCIPAL_CHARS` (512)
  in `contract/src/text.ts`, a module constant, and reads it in `routing-mac.ts`; it names the
  doors table's door names `DOOR_NAME_CHARS` (64, module-private in `contract/src/doors.ts`).

1. **Principal's width is a frozen bound.** Migration 59's `outbox.recipient` CHECK spelled
   `principal`'s literal 512 (`contract/src/text.ts`), a recipient the owner gives at
   `packageList`, held by `principal`. It is now `PRINCIPAL_CHARS` in `limits.ts`' frozen
   section, #6153's name, read by `principal`, spelled for `CREATE TABLE outbox` in `SPELLED`
   (the coverage test's places 905 to 906), costed by name in the owner-bound guard's
   `outbox` term, and its audit row added. With 512 a bound, `SHARED` counts the one other
   512 the SQL spells: `run_grants.scopes`, the JSON of the run capabilities the object's own
   launch writes, which no caller gives. Whichever of this PR and #6153 merges second keeps
   the name where this one puts it (a frozen bound lives in `limits.ts`) and drops its own
   `text.ts` constant, `routing-mac.ts` importing it from `limits.ts`.
2. **The door's 64 has its reason.** Migration 59's `length(door) BETWEEN 1 AND 64`: the one
   post names its door itself (`packages.ts`' `publishedPackages`), so no caller gives it and
   one wider fails loudly at its column. `SHARED`'s comment says so; its 64 count was already
   in the merge's 314. The doors table's own check of its names' width (#6153's
   `DOOR_NAME_CHARS`) bounds the platform's table, not this column.
3. **A redelivery waits out the lease.** The postmaster's consumer set no `retry_delay`, so a
   ring the queue redelivers on its own (an invocation evicted after `outboxRead`'s unit
   committed) came at once, found every message still leased, carried nothing and was acked,
   and those acts failed "did not carry this message in time". The consumer's `retry_delay` is
   now the lease in seconds (10), and the postmaster's config guard holds it to
   `CARRY_LEASE_MS / 1000`, with probes of one shorter and of none.
4. **A discard deletes only a rehearsal's record.** `deleteOwner` ran for any name `recorded`
   let through, before `importDiscard`'s gate refuses a non-pending, non-rehearsal owner. For
   any other name `recorded` passes only on no record, so a record there by the delete is an
   admit's since, and it was deleted, leaving an admitted owner with none. The discard now
   deletes the record only for a name `rehearsalRun` reads, the case whose admitted record
   `recorded` allows; the doors' test lands an admit's record just after the gate reads none,
   and the record outlives the refused discard.

Mutations, one a fix, each run once and restored:
1. The discard deletes every name's record (the code before this fix): the doors' "never
   takes the record of a real owner its object refuses to discard" fails (the record null).
2. The consumer's `retry_delay` 9: the postmaster's config guard, "holds to its rules".
3. `PRINCIPAL_CHARS` 513: the frozen-bounds guard fails four ways (unheld, unaccounted, the
   coverage test, the probes).

## Owed

- [x] `package_copy` from another owner: the installer pages through the publisher's
  `publishedFiles` through the outbox and lands the copy whole, verbatim and its own; its
  shape for staging a page's bytes researched first (Found 4); then the `packages` row moves
  to its proven state; on branch `untangle/package-directory-3`. Done: a stage the copy lands
  from in one unit (owner migration 60), the outbox carrying a request, the `packages` row
  `proven-by-test-only` (`package-directory-3.md`).
- [ ] The recipient's dedupe of a visitor's write on (sender, id), recorded in that write's own
  unit (decision 5): with the first sender of a visitor write, S6's visiting players
  (`untangle/s6-app-serving-3`, for an app a census counts: `s6-app-serving-2.md`) or S4's
  group rooms (`tasks.md` Step 20), whichever lands first.
- [x] ~~The image's install takes in `contract/src/limits.ts` and keeps each derived export, so
  a new derived limit moves the image's recipe and its pin (Found 5): the install reads only
  what it needs, researched first; on branch `untangle/image-limits-link`.~~ Done
  (`image-limits-link.md`): the contract's and the sources' packages declare their `src/`
  modules free of side effects, held by `ci/kit/module-state.ts` (no statement there runs
  code at load) and `ci/guards/side-effects.test.ts` (no import is there for its effect
  alone, and the flag reaches `src/` alone), so the bundler leaves out a module the install
  does not read; the lease's two limits are
  `contract/src/lease.ts`'s, the install's one read of a limit. An unread limit in
  `limits.ts` moves no install byte (`template.test.ts`); this change's own recipe move needs
  its own build, owed there.
