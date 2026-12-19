# #6127 as built (2026-12-19)

`untangle/export-after-migrate`: the finding on #6096 (comment 7864766274, 2026-12-19) that,
after a migration, an owner's export keeps serving the last generation written before it,
which no restore loads, and the backup lane sets no job. Research first (Fact 14):
`/home/user/ta-work/untangle/export-after-migrate.research.md` on the build host.

## Found

1. **Verified on main d0d73c5f6, as failing tests before the fix.** These ran before the fix:
   - Refused migration: an owner remade at 52 and started (migrating to 54) had its
     generation not restorable (migration 53 refuses it) and no manifest job.
   - Start's write: a start that let a sign-in go (an exported row, and a notice) set no
     job, its generation unmarked.
   - Unrestorable log: an unchanged generation whose staged log is past `LOG_BYTES` had no
     job, though the owner is told "A new copy is tried each night".
   - Gate: a unit whose statements changed no row was marked changed.

   Two controls passed before the fix as after: the 53 to 54 reuse (migration 54 changes no
   exported table) and an idle restart. Codex's later finding (Decided 3) was verified the
   same way.
2. **Four readers, two rules.** `forExport`, `next` and the pass's begin (`#run`) judged
   the newest generation by `changed_at` alone (`#changed`); `restorableAt`, which
   `restore.source` and the kept list read, also asks whether a restore loads it
   (`unforwardable`, the staged log). An older schema alone is not stale: `adopt` keeps a
   restored older-schema generation as the newest, for exports, and the finding's own
   controls show the compatible reuse right (53 to 54, and #6123's null 56).
3. **Whether a generation survives a migration is already declared.** `unforwardable` refuses
   a generation across every migration with a non-null `FORWARD` entry, and the guard
   (`guards/migrations.test.ts`) lets an entry be null only where the migration names no
   exported table. Only that direction holds: a non-null entry does not say the lines changed
   (`AGENTS_WIDENED`, 53, leaves them otherwise as they were; `UNREPLAYABLE`, 1 to 9, came
   before a restore could bring one forward). So the fact to read is "a restore no longer loads
   it", not "a migration changed exported data".
4. **The start's own writes were never marked, by call order.** `onChange` was installed after
   the start's units because the gate counted any statement but a `SELECT` as a write, and
   every start runs ones that change nothing (`migrate`'s `CREATE TABLE IF NOT EXISTS`,
   `objectStarted`'s ring), so an earlier hook would have marked every wake.
5. **`rowsWritten` is whole at `exec`.** Measured in workerd here: 0 for a no-op `UPDATE`,
   `CREATE TABLE IF NOT EXISTS` on an existing table and a conflicting `DO NOTHING`; triggers'
   rows included; a RETURNING's rows counted before they are read, as SQLite makes all of a
   statement's changes at its first step. A RETURNING cursor left unread in a unit fails its
   commit (`SQLITE_BUSY`), so every unit reads them.
6. **A new reader bound to a generation the writer gives up** (comments 7867168160 and
   7867190520, before this PR). `forExport` handed a new reader any generation under way,
   while `#carry` gives up one begun before a migration and opens a fresh one, in two units.
   Verified as failing tests on the merged head: with no part yet, the reader's next page was
   "this export is not open: begin it again"; with its parts recorded and its root's put
   failed, the first page was the given-up generation's; and a reader bound between the
   writer's two units (the lane's units hooked) began a second generation under way beside the
   writer's, of which only the writer's finished.
7. **A changed control record rang a held run unmarked** (comment 7868271970, from before
   this PR; Codex's `codex/export-control-change` research, no PR, reached the same cause).
   The binding keeps the record the doors read in the caller's unit, the export's quiet one
   among them; `control_kept`'s triggers (migration 38) clear a run's `place` or `room` hold,
   a row the manifest holds, and nothing marked the owner, so `forExport` in the same unit
   reused the finished generation that still held the run. Verified as a failing test on
   `23fafb145`: the live hold cleared, the new reader on the old generation. The same quiet
   keep served code mode's own read of the record (`objectKeeper`). The other doors that bind
   in a quiet unit (`sessionExtend`, `exportEnd`, a restore's pin) go through the same keep.
8. **The doors' keeper wrote what its location already held** (review 6127d, thread
   4988414831). It compared against the isolate's memory, null until `kept()` runs, which
   `readControl` calls only on an outage or a malformed record: a fresh isolate's good read
   put the cache's own text again, and a `keep(null)` deleted from an empty cache. Only those
   extra writes predate this PR; on main `keep` returned nothing. The answer that it wrote,
   against `ControlKeeper.keep`'s contract, was this PR's own, from `2cb1396d` (which gave
   `keep` its boolean) until `c80663477`.
9. **The first fix looked in the cache on every drop** (review 6127e, from `c80663477`).
   `kept()` leaves the memory unset on a cache miss, so with the record missing from KV and no
   copy cached, every request's `keep(null)` read the cache for the isolate's life; the old
   keeper set `"none"` once. The same head moved the module state from `held` to `KEEPER`
   without moving its exemption, which the module-state guard refused.

## Decided

1. **One predicate, `currentAt`** (`backup.ts`): a finished generation still is the owner
   while unmarked and restorable. `forExport` reuses the newest only while it holds, `next`
   sets the nightly job and `#run` begins one only while it does not; `#changed` is gone, and
   `restorableAt` stays the one test of "a restore loads it".
2. **The gate marks a unit that changed a row** (`rowsWritten > 0` at `exec`), so its hook is
   installed before the start's first unit, and the start's writes mark as any unit's:
   `objectStarted`'s (exported rows) and `readCodeMoved`'s (the connections lane's own table,
   which its passes write in marking units too). An idle wake changes no row and marks
   nothing.
3. **The start's `migrate` unit marks only across a migration a restore refuses.** Its kind is
   chosen by `unforwardable(appliedVersion(...))`. Across a non-null `FORWARD` entry (Found 3)
   no generation from before can stand as the owner any more, whether or not its lines
   changed: the unit marks, so `changed_at` is set, the generation is not current, and
   `wholeAt` lets it go `RESTORABLE_LIFE_S` later even while no replacement finishes. Across
   53, whose lines are otherwise unchanged, that only starts the bound of a generation already
   unrestorable and never reused. A migration a restore brings forward (null, so it names no
   exported table) leaves each generation the owner: the unit is quiet, and such a generation
   is reused. `mark` sets only a null `changed_at`, so an earlier deadline stands.
   `appliedVersion` is `migrate`'s own read of the stored version (0 before any), now shared.
   The first draft ran every migration quiet. Codex's findings on #6096 (7865484491) and on
   #6127 (7865539554) showed the gap: a generation holding rows a migration deleted stood
   unmarked, so `#prunable` kept it as the newest past 30 days while no replacement finished.
   Verified as failing tests (idle, and read by an export, `putManifestPart` failing), then
   fixed.
   The quiet branch was dormant until #6123's null 56 landed (review 6127a): while #6096's 55,
   one a restore refuses, was the newest migration, the branch ran only with none pending,
   where `migrate` changes no row, and M9 (the unit always marking) survived. #6123 landed
   first (`d8b630e46`) and is merged here, so the branch is live: M9 fails "of the schema
   before" (review 6127b), and the owed line is ticked.
4. **An open cursor keeps its generation**, unchanged: its pages go through
   `openExports.named`, never `forExport`.
5. **The fallback's test reads its premise from a record.** `restore.test.ts`'s "lets the
   fallback go a day before plain collection could reach a chunk it names" held the newest
   (unrestorable) unchanged so that no night tried another: the old behaviour this replaces.
   A fallback now reaches its end only while each night's try is given up, so the test records
   that (`owner_backup_state.began_at`, the last try begun on the fallback's last day).
6. **The restart cases run on the fake clock** (review 6127). Their expected night took its
   day from the wall clock while the lane takes it from the generation's recorded `day`
   (`next`), so a case crossing midnight UTC failed. Each now starts at noon of one day, and
   that day is tomorrow's: alarms run on the real clock, so on a day gone every job is due at
   once and the alarm never settles (tried first: the run hung).
7. **A new reader binds only to a generation that stands as the owner** (Found 6). One under
   way stands while it is at the object's schema, the writer's own test: `#writing`, which the
   writer (`#carry`) and a new reader (`forExport`) both call, gives one begun before a
   migration up and opens a fresh one in the same unit, so none binds to it or comes between.
   A finished one stands while `currentAt`, as before: of an older schema it is reused only
   while a restore brings it forward (Decided 3, `adopt`), which a generation under way never
   is, since its base and log would mix two schemas. A reader already bound to a finished
   generation keeps it (`openExports.named`); one bound to a generation under way that is given
   up is refused with "this export is not open: begin it again", as `#giveUp` deletes its row
   (review 6127b; tested). `#abandon`'s body is now `#giveUp`, in the caller's unit.
   `ownerExport`'s doc cites `forExport` for the rule instead of restating it.
8. **A pass that ends on a replacement goes on later** (review 6127b, from before this PR).
   `#run` set "go on later" by the generation it handed `#carry`, which may be the one given
   up for a migration, so the fresh one kept no `retry_at` and the lane came back at once.
   Every "go on later" (continue, busy, failed) is now one rule, `#later`: the generation under
   way, of which there is one. Tested: a pass with no time left on the replacement leaves the
   lane due `MANIFEST_CONTINUE_S` later.
9. **A changed control record marks the owner at once, wherever it is kept** (Found 7).
   One keep, `keepControl` (`control-gate.ts`): `SqlKeeper.keep` writes the text only when it
   changed and says whether it did, as every `ControlKeeper` now does (review 6127c: the rule
   had lived in two compares, and `keep`'s comment gave the gate's old any-write rule as its
   reason); on a write it runs `changed` in the caller's unit, before anything after it reads
   a generation. The binding and `objectKeeper` both go through it, with the object's one hook,
   `#changed(sql, due)` (`owner-do.ts`), which the write gate's `onChange` also calls: mark
   (`Backups.mark`), then sync the schedule on the first change or when `due` (a changed
   record is due on the lane, as the binding already said). It marks on any text change, not
   only when a hold was rung: a changed record is rare and costs at most one generation, as
   the start's `readCodeMoved` does. Telling trigger rows from the keep's own row
   (`rowsWritten > 1`, or `total_changes()`) would tie the gate to one table's triggers.
   A reader already open keeps its own generation (tested to its end, the run still held).
   Codex's research also leaves open what an existing clean generation can prove about its
   age, and generation forwarding: neither is this finding, and neither changes here.
   `control-row.md` Decided 4 gave the gate's old any-write rule as `SqlKeeper.keep`'s reason
   for reading first; it now gives this one (review 6127d).
10. **The doors' keeper compares against the copy kept, the location's included** (Found 8):
    `keep` reads `kept()`, which looks in the cache when the isolate holds nothing. The keeper
    is a factory, `doorsKeeper()`, its memory its own, so a test makes a fresh isolate's;
    the doors keep one. Tested: a fresh isolate keeping the cached text, and one dropping a
    copy none holds, write nothing and answer false; M19 (the compare on memory again) fails.
    The doors' module state is now `KEEPER`: isolate-wide, its memory the copy last served,
    exempted by design in `doors/guards/rules.ts` `MODULE_STATE` (Found 9), as `held` was.
    A drop that finds no copy anywhere sets the memory to `"none"`, so the cache is read once
    while none is held (Found 9); tested with a spy on the cache's `match`, and M20 (that line
    gone) fails it, the cache read twice.

## Retro-check (Fact 17)

- #6096 (`FORWARD` 55 `SCHEDULES_HELD`, a restore refuses across it), merged first
  (`c475aa79c`) and merged into this branch: an owner upgraded to its 55 has the 54 generation
  marked at that start, replaced for a new export and the lane due. Codex (7866169000) found
  that the schema-before test expected no mark whatever the newest migration was, so it failed
  with #6096 merged. It now expects the mark across a refusal: checked by merging #6096's
  `6cd03ea9` into the head before, then on main with it. M8 (`migrate`'s unit always quiet)
  fails two restart cases without #6096, three with its 55 newest, and two again once #6123's
  null 56 is newest, "of the schema before" then reused (the PR body's mutation table). This
  PR ticks #6096's owed line for it (`vendor-limit-move-2.md`, Owed).
- #6123 (`FORWARD` 56 null, a table not exported), merged first (`d8b630e46`) and merged into
  this branch: its generation from before stays current and is reused, and it makes this
  PR's quiet `migrate` branch live (Decided 3). Merged into a scratch copy at `e9923ad1`, all
  12 restart cases and the gate test passed and M9 failed one; on this branch's head, all 14
  restart cases and the gate test pass and M9 fails "of the schema before".
- #6124, #6034: hunks in `owner-do.ts`, `backup.ts` and `export.test.ts` that do not meet
  these.
- `codex/export-control-change` (Codex's research branch, no PR): its first regression (a
  changed record rings a held run, and the next export reuses the old generation) is Found 7,
  fixed here; its restart sign-in case passes on this branch (Decided 2). Its other open
  questions (age of generations marked clean before adoption, forwarding) are untouched.

## Owed

- [x] Whichever of #6127 and #6123 lands second re-runs M9 (`owner-do.ts`'s `migrate` unit
  always marking, `const unit = false`) on the restart cases and sees "of the schema before"
  fail: the quiet branch is dormant until a null migration is newest (Decided 3).
