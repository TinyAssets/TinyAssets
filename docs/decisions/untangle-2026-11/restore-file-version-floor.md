# Restore before the first file version

An admitted Owner can sign in and finish an export before its starter writes a file. A billing-suspended Owner can also finish such an export. Both backups were listed as restorable. On main `d65c2413`, loading either backup into a wiped Owner reached finalization and failed with “a file version never repeats.” The existing populated-backup control passed.

[ea6d6af0](https://github.com/TinyAssets/TinyAssets/commit/ea6d6af0539e86aaacb059b33a4c41bc7350378b) changes `Files.restored()` to advance the allocator only when an entry or history row has a larger version. The separate change-feed floor update and the database trigger that rejects equal or decreasing allocations stay in place. No migration changes.

The two permanent Worker regressions passed on the staged source. Each restored the original admission state and then wrote and read a file with current control data. The suspended case retained its billing hold until explicitly lifted. The populated control also passed. In a local combination with the other restore changes, four focused Worker checks passed. Full platform TypeScript passed on both trees.

A separate Node 24 SQLite comparison applied all 50 frozen migrations. The 80 cases varied the allocator, feed floor, highest entry and highest history version, including missing rows. Main refused 27 unchanged allocations. The staged source finished all 80 cases and all 80 repeat calls. On each tree, the strict trigger continued to refuse all 160 direct attempts to repeat or lower an allocation.

This change addresses loading the versions in the backup. Reader cursors or run launches observed after the backup cutoff are separate questions. The historical generation forwarding policy is unchanged.
