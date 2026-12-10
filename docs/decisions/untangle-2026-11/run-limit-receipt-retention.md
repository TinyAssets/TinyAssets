# Run limit after a call receipt expires

On main `5c8d5eb5`, an account refusal takes precedence over an upstream refusal for the same run. The [ordinary regression](https://github.com/TinyAssets/TinyAssets/commit/fd1da62707d283518d6f12ce261806eb2370a03c) shows that the next scheduled run depends on whether the first call still fits in the Owner's shared window of 2,000 settled calls. Both refusals were received by the Owner. No vendor was contacted.

| Successful unrelated calls between refusals | Run classification | Recurring schedule after the same failed run |
| --- | --- | --- |
| 1,998 | Account | Held, no next time |
| 1,999 | Upstream | Enabled, retains its next time |

The full Node 24 Owner runs file returned 64 passes and one failure. Only the new eviction case failed. Full platform types passed. The permanent cases seed the unrelated rows and use normal settlement for the two refusals. The first checkout lacked nested workspace dependencies and stopped before tests. An independent local Worker used a second run to open and settle all 1,999 intervening calls through the ordinary Owner entrypoints. Its account-hold assertion failed in the same way. That rehearsal initially stopped on a test-class timeout override and then on a fixture that assumed the peer opened a fresh sandbox. Using the registered large class and the existing shared-lease fixture removed those setup failures.

Two further local Workerd cases sealed and restored the states on either side of eviction. Both reproduced their original run classification and schedule time, with no run grants restored. Restore did not repair the earlier scheduling decision.

## What older data can establish

In a separate native SQLite check, the production settlement and pruning methods processed three variants of the first refusal on the frozen schema-50 catalog with two run rows. An account, upstream or unnamed first refusal was followed by the same 1,999 successful calls and the same final upstream refusal. Before eviction each variant produced its expected class. After eviction all three produced upstream. With capture off, all 90 tables had identical row contents across the three variants. This was a synthetic database comparison, separate from the sealed Worker controls.

With change capture spanning the refusals, each journal retained a settled image of the original call and its later deletion. The remaining call rows were identical but the journals differed. A generation whose capture began later need not contain that witness. A surviving account refusal proves an account limit. A surviving upstream refusal cannot rule out an earlier account or unnamed refusal. A completely empty window cannot establish that no refusal occurred.

## Open design

`Egress.refusedOf` counts calls that are still kept. `Egress.limitOf` reads that same window to classify the whole run. Single-run receipts, the probe, schedule holds and notices consume the classification. An individual run and an individual call are retained on different schedules. The run's reset timestamp, code and spend totals do not identify whose limit was reached.

Review a bounded classification on the run, updated in the same unit that settles the refusal. Preserve the precedence of account over unnamed over upstream, late settlement, the existing reset rules and the documented behavior in which a different run can lift an earlier hold. Keep the per-call window bounded. Any migration must separately address already-pruned histories, the exported run row and capture triggers. No migration, forwarding rule or runtime change is selected here.

## Ordinary settlement and older writers

[The permanent peer-run regression](https://github.com/TinyAssets/TinyAssets/commit/94c9767b9dfcb276e0bb442a0e0b0fe87eeb95f6) now opens and settles the 1,999 intervening synthetic calls through the Owner. Both eviction tests failed and both controls passed. Rehearsing them on main `c15dc3f7` alongside the three device restore cases gave five passes and the same two failures. Four additional free-model fallback controls and full types passed there.

A local fresh-run experiment kept the strongest observed class on the run during settlement. Six Workerd checks and full types passed, including both eviction cases and a later, different run lifting a hold. The fixture added a column for new runs. It did not migrate older owners or verify export, capture or restore of that proposed column.

Separately, the frozen schema-49 writer and schema-50 writer emitted two pages each for the same two settled calls. All eight lines were accounted for. Apart from the header, only the two new null classification fields differed. In Workerd the current reader refused the schema-49 backup on its normal compatibility check. An in-place upgrade kept the earlier 429 as unknown and the 200 as no limit. A new schema-50 backup of that upgraded owner then restored both answers after full local storage loss. Both final Worker cases passed. Earlier fixture attempts selected the wrong namespace or lost the private namespace holding four chunks while rebuilding the old catalog. Preserving the source namespace and data key before the upgrade made the complete restore test valid.

An old refusal with no recorded class cannot be backfilled as an account refusal or an upstream refusal. A lost call may leave even less evidence. The fresh-run storage design, treatment of historical uncertainty and generation-forwarding policy remain open.

The same fresh-run experiment was reconciled with the fallback changes on main `c15dc3f7`. Five selected Workerd checks and full platform types passed on that combination, including the seeded boundary pair, the ordinary peer-run eviction case, upstream refusal and release of a hold by a later run. No runtime or migration code from the experiment is staged.
