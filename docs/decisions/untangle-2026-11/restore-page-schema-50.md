# Atomic restore pages on schema 50

This local Workerd rehearsal used main `b3bce958`, the device quit change `d926ee3d`, device revocation settlement `83fdef37`, and the fresh live-row references from `74d7ff92` adapted to the current loader. The atomic candidate added the page transactions from `10b99ee4` and its immutable-receipt regression at `b86076dd`. The exact-row comparison kept the current fresh-column generators. The rehearsal did not change which generations the reader admits.

Without atomic pages, the ordinary restore and change-log files returned 79 passed and one failed, with four size cases excluded. Restoring the earlier waiting pin sent a launch frame for a completed run as well as the independent fresh run.

With atomic pages, the two focused Workerd tests and full platform types passed. A failed first log segment rolled its staged bytes and cursor back together. A failed load page rolled back the first immutable receipt and its counter, then resumed from an identical receipt left by an older loader. The separate size case for a success receipt that had aged out failed. The restored wait again sent the original run ID alongside the fresh control.

Four additional synthetic backups distinguished receiving a quit message from receiving the command’s end. A still-running receipt at the cutoff settled as unknown on device revocation. A receipt already marked unknown after its heartbeat lapsed retained the quit reason. A recorded exit of 143 retained failure and a recorded zero retained success. All four restores left zero run grants and sandbox leases.

The first full atomic-page invocation exited 137 during concurrent testing. The completed Node 24 ordinary retry returned 81 passes and one failure, with four size cases excluded. Running all four size cases separately added three passes and one failure. Across the two files all 86 distinct tests ran. Restore had 73 passes and two failures. All 11 change-log cases passed. Both failures were the earlier device wait launching again, once with the original success still retained and once after it expired. The three other size cases passed, including restoring a segmented log whose total bytes exceeded the limit while its final rows fit.

Atomic application keeps a page and its cursor consistent. Retry of an earlier waiting generation still lacks a durable answer about its later launch. No generation-forwarding or launch-replay rule was selected.
