# Atomic restore pages on schema 50

This local Workerd rehearsal used main `b3bce958`, the device quit change `d926ee3d`, device revocation settlement `83fdef37`, and the fresh live-row references from `74d7ff92` adapted to the current loader. The atomic candidate added the page transactions from `10b99ee4` and its immutable-receipt regression at `b86076dd`. The exact-row comparison kept the current fresh-column generators. The rehearsal did not change which generations the reader admits.

Without atomic pages, the ordinary restore and change-log files returned 79 passed and one failed, with four size cases excluded. Restoring the earlier waiting pin sent a launch frame for a completed run as well as the independent fresh run.

With atomic pages, the two focused Workerd tests and full platform types passed. A failed first log segment rolled its staged bytes and cursor back together. A failed load page rolled back the first immutable receipt and its counter, then resumed from an identical receipt left by an older loader. The separate size case for a success receipt that had aged out failed. The restored wait again sent the original run ID alongside the fresh control.

Four additional synthetic backups distinguished receiving a quit message from receiving the command’s end. A still-running receipt at the cutoff settled as unknown on device revocation. A receipt already marked unknown after its heartbeat lapsed retained the quit reason. A recorded exit of 143 retained failure and a recorded zero retained success. All four restores left zero run grants and sandbox leases.

The first full atomic-page invocation exited 137 during concurrent testing. The completed Node 24 ordinary retry returned 81 passes and one failure, with four size cases excluded. Running all four size cases separately added three passes and one failure. Across the two files all 86 distinct tests ran. Restore had 73 passes and two failures. All 11 change-log cases passed. Both failures were the earlier device wait launching again, once with the original success still retained and once after it expired. The three other size cases passed, including restoring a segmented log whose total bytes exceeded the limit while its final rows fit.

Atomic application keeps a page and its cursor consistent. Retry of an earlier waiting generation still lacks a durable answer about its later launch. No generation-forwarding or launch-replay rule was selected.

## In-place compatibility and restore into an empty database

A separate native SQLite rehearsal used each frozen writer schema from 44 through 50. Each stock database had an early waiting run and 1,000 live runs. It refused one more waiting insert. Promoting the earlier wait produced 1,001 live rows. Installing the experimental AFTER predicates in place retained that data on all seven versions.

On a fresh database of the matching version, those predicates refused the same overfull rows in either insertion order. The transaction left no partially restored rows. After draining the excess, both the drained set and the drained set plus a waiting row restored exactly. These were direct SQL fixtures. The current schema-50 reader independently refuses headers 44 through 49 and admits 50 at its schema check.

Passing the current header check does not prove the historical rows will load. Retaining the old rows during an in-place upgrade does not prove they can be restored after loss. Neither page atomicity nor a count of current live rows establishes whether a specific run launched after a waiting pin was taken. Both the forwarding rule and the source of durable launch evidence remain open.

## What the two sealed generations record

On the local combination of `442fc4d6`, atomic pages, device revocation settlement and the fresh live-row references, a Workerd check read every part and change-log segment of both the pinned backup and the fresh backup made before the wipe. When the completed run's success was still retained, the earlier backup named it in its waiting run row and saved input. The fresh backup named it in its successful run row and the conversation's last-run field. Restoring the fresh backup passed the ordinary undo control.

When a later run occupied the same conversation and the original success aged out, the earlier backup still named that ID in the waiting row and input. **No line** of the fresh backup contained the original run ID. Restoring the earlier backup sent the completed ID and the independent new run ID to the replacement device. The ordinary assertion expecting just the independent launch failed again.

A separate control cancelled the waiting run before attaching any device. The ordinary status was failed with code cancelled, and no original launch frame was sent. After the same later activity and eviction, the two sealed backups had the same pattern of references to that run ID. Selecting the earlier backup sent its first launch and the independent new launch. The first control attempt had expected a distinct cancelled state and failed before eviction. The corrected control passed. This compares references to the individual run across the two histories. It does not assert byte equality of the backups or claim a physical CLI start from a launch frame.

Two controls put the later work in a different conversation. After the ordinary receipt expired, the fresh backup still named the completed run in its conversation's last-run field. It had no such reference for a run cancelled while still waiting. This distinguishes these two histories. It does not establish command entry. Two more Worker checks replayed the messages of the [exit-one desktop cases](https://github.com/TinyAssets/TinyAssets/commit/ad78c8ab718667ed3619317087cf86d19b437087). The first heartbeat marked each run running. The final post recorded a failed exit of 1 in both cases. Their frames differed, but after receipt eviction the fresh backup in both cases named the run only in the conversation's last-run field. The Owner can set that pointer before the command enters.

Three joined Workerd checks compared the same [desktop exit-143 messages](https://github.com/TinyAssets/TinyAssets/commit/e6907e3004cf03720f5e87fd9d9edc33d41c6ebb) on either side of an Owner cancellation. If the terminal post arrived first, the sealed and restored receipt was failed with code exit and exit status 143. If the Owner accepted Stop first, the run was still running with its cancellation flag set, no exit and no grant. A late terminal post was refused as run_ended. With or without the late attempt, restoring that pending cutoff left the flag set and settled the run as unknown with code device_revoked and no exit. All three restores had zero run grants and sandbox leases. The initial expectations of code cancelled at that fence and an accepted late end both failed. The earlier empty-report reattachment check settles a missing exit after cancellation as unknown with code cancelled before backup. The order of those two observations matters.

Neither the cancellation flag, the conversation pointer nor an empty device report proves a process began. The independent [desktop regression](https://github.com/TinyAssets/TinyAssets/commit/e41bfc0438d4317d0318f044684be7f5554ea4e1) checked both sides of actual process entry. Preserve cancellation intent and the refusal of late callbacks while reviewing old generations. No change to generation forwarding follows from these results.

## A cancelled run at the live-row ceiling

Four Workerd fixtures combined an ordinary device start, first heartbeat and Stop or exit with directly seeded peer receipts. Each used the real backup writer, deleted the Owner database, began a restore from the sealed generation and stepped the normal page reader. Only the experimental targets replaced the stock insert trigger with the proposed AFTER insert and promotion predicates. The first attempt set a custom timeout and the test harness rejected all four before execution. All four then passed using the ordinary timeout.

| Saved cutoff | Target | Result |
| --- | --- | --- |
| Stop accepted before exit, 1,000 live and one later waiting | Stock trigger | Restore refused with runs_full |
| Same state and row counts | Experimental predicates | Restore finished. The original run was unknown/device_revoked, with its cancellation flag set and no exit. |
| Exit 143 received before backup, 999 live and one later waiting | Stock trigger | Restore finished. The original failed/exit receipt retained exit 143. |
| Stop accepted, later waiting row also promoted, 1,001 live | Experimental predicates | Restore refused with runs_full |

The original run had no surviving grant in any of the four saved cutoffs. All four targets had zero run grants and sandbox leases at the observation. Cancellation can revoke a grant while its receipt still occupies a live place. Discarding such a receipt or treating it as already terminal would change the writer's state. Allowing the later waiting receipt through the trigger does not settle that question or establish which commands ran. Generation forwarding and historical launch policy remain open.
