# Restore before the first file version

An admitted Owner can sign in and finish an export before its starter writes a file. A billing-suspended Owner can also finish such an export. Both backups were listed as restorable. On main `d65c2413`, loading either backup into a wiped Owner reached finalization and failed with “a file version never repeats.” The existing populated-backup control passed.

[ea6d6af0](https://github.com/TinyAssets/TinyAssets/commit/ea6d6af0539e86aaacb059b33a4c41bc7350378b) changes `Files.restored()` to advance the allocator only when an entry or history row has a larger version. The separate change-feed floor update and the database trigger that rejects equal or decreasing allocations stay in place. No migration changes.

The two permanent Worker regressions passed on the staged source. Each restored the original admission state and then wrote and read a file with current control data. The suspended case retained its billing hold until explicitly lifted. The populated control also passed. In a local combination with the other restore changes, four focused Worker checks passed. Full platform TypeScript passed on both trees.

A separate Node 24 SQLite comparison applied all 50 frozen migrations. The 80 cases varied the allocator, feed floor, highest entry and highest history version, including missing rows. Main refused 27 unchanged allocations. The staged source finished all 80 cases and all 80 repeat calls. On each tree, the strict trigger continued to refuse all 160 direct attempts to repeat or lower an allocation.

This change addresses loading the versions in the backup. Reader cursors or run launches observed after the backup cutoff are separate questions. The historical generation forwarding policy is unchanged.

The complete standalone restore and change-log files passed all 69 tests. The migration, backup-cutoff and revision guard files passed all 17 tests. The full private-pin and schema-50 combination passed 106 of 110 Worker tests with no exclusions. All 11 change-log cases passed. The same four restore failures were present on the [previous combination](https://github.com/TinyAssets/TinyAssets/commit/88160bf172256217c2dab467ada6d00f2e62bd1f). Three older waits replayed after a later cancellation or success, with the success receipt retained or expired. An explicit retry of a submission absent from the selected backup produced a new ID. Neither the staged allocator nor the proposed run predicates supply the missing launch evidence.

Both historical schema-44 readers also failed the two ordinary empty-backup cases before the change, at the strict file-version trigger. Applying only the staged allocator change to each local reader gave four passes each, including both of its existing sealed-message compatibility controls. The historical pin reader still rejects a message lacking its required place at apply. The historical ledger reader still omits a pin-format message's place. These controls do not establish cross-writer compatibility or authorize a backport.

The [file-feed regression](https://github.com/TinyAssets/TinyAssets/commit/a80e211339d4ed08185c707e4fb524e1a2d2f80f) separately shows why the feed floor rebuilt from a backup cannot identify an offline reader that saw a later version before restore.
