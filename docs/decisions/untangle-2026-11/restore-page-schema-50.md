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
