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
   exported table) and an idle restart.
2. **Four readers, two rules.** `forExport`, `next` and the pass's begin (`#run`) judged
   the newest generation by `changed_at` alone (`#changed`); `restorableAt`, which
   `restore.source` and the kept list read, also asks whether a restore loads it
   (`unforwardable`, the staged log). An older schema alone is not stale: `adopt` keeps a
   restored older-schema generation as the newest, for exports, and the finding's own
   controls show the compatible reuse right (53 to 54, and #6123's 55).
3. **What a migration changes of a generation is already declared.** `FORWARD` is null only
   where a migration names no exported table (`guards/migrations.test.ts`), and
   `unforwardable` refuses a generation across every other. So "a migration changed exported
   data" is "a restore no longer loads it".
4. **The start's own writes were never marked, by call order.** `onChange` was installed after
   the start's units because the gate counted any statement but a `SELECT` as a write, and
   every start runs ones that change nothing (`migrate`'s `CREATE TABLE IF NOT EXISTS`,
   `objectStarted`'s ring), so an earlier hook would have marked every wake.
5. **`rowsWritten` is whole at `exec`.** Measured in workerd here: 0 for a no-op `UPDATE`,
   `CREATE TABLE IF NOT EXISTS` on an existing table and a conflicting `DO NOTHING`; triggers'
   rows included; a RETURNING's rows counted before they are read, as SQLite makes all of a
   statement's changes at its first step. A RETURNING cursor left unread in a unit fails its
   commit (`SQLITE_BUSY`), so every unit reads them.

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
3. **`migrate` runs quiet.** What a migration changes of a generation from before it is its
   `FORWARD` entry's to say (Found 3), through `currentAt`. A migration that changes an
   exported table but brings each line forward (a form not yet built, `schema.ts`) leaves its
   older generations loadable, and restored, they are the migrated owner, so the predicate
   holds for it unchanged.
4. **An open cursor keeps its generation**, unchanged: its pages go through
   `openExports.named`, never `forExport`.
5. **The fallback's test reads its premise from a record.** `restore.test.ts`'s "lets the
   fallback go a day before plain collection could reach a chunk it names" held the newest
   (unrestorable) unchanged so that no night tried another: the old behaviour this replaces.
   A fallback now reaches its end only while each night's try is given up, so the test records
   that (`owner_backup_state.began_at`, the last try begun on the fallback's last day).

## Retro-check (Fact 17)

- #6096 (`FORWARD` 55 `SCHEDULES_HELD`, exported rows): once this lands, an owner upgraded to
  its 55 has the 54 generation replaced for a new export and the lane due. It needs a merge of
  main, nothing else.
- #6123 (`FORWARD` 55 null, a table not exported): the 54 generation stays current and is
  reused. It needs nothing.
- #6124, #6034: hunks in `owner-do.ts`, `backup.ts` and `export.test.ts` that do not meet
  these.

## Owed

None: the fix is whole here.
