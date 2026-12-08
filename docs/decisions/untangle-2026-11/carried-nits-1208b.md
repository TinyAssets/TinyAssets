# carried-nits-1208b as built (2026-12-08)

`land/carried-nits-1208b`: review notes from merged PRs, each promised to the next PR in its
area and still open on `main` at `5de87b0a5`.

## Decided

- **A lost run keeps the error its batches left (#5940's review).** `Runs.lost` writes the
  rule that found it (`LOST_WHY`), then `; ` and the error the run's batches left, if any, the
  whole cut by `cut` to `ERROR_BYTES`, as every other error write is. The reason leads, so a
  cut keeps it whole. Reverses `run-lost-signals.md`'s "replaces any engine error it held":
  the receipt still has one error field, and the engine's error is the clue to why the reports
  stopped (Fact 8).

## Not made

- **Narrowing migration 45's refusal to the keyed places (#5933's review).** Migration 45 is
  pinned (`owner/migrations.json`, `deployed` 45) and the stage applied it (run 47760137755).
  Editing its text fails the locks guard (`ci/guards/locks.test.ts`) and stops every stage
  owner on its next start (`contract/src/migrate.ts` `MIGRATION_CHANGED`); a later migration
  cannot narrow it, since 45 runs first wherever it runs. `old-names.md` §2 decided the same.
  Whether a narrowed match is needed for the cutover at all, and in what form, is a design
  call past the note, so it is reported, not built.
- **Holding migration 45's two triggers to a freshly migrated object's (#5933's review).** A
  fresh object and the test's 44-then-45 one run the same `MIGRATIONS` text, and no trigger is
  made outside them, so the comparison cannot fail: with it first, 45's
  `egress_reservations_charge_kept` made again without `month` passed it, and only the
  existing comparison to the 44-migration object's text failed. That one is the fresh
  comparison the review asked for.
