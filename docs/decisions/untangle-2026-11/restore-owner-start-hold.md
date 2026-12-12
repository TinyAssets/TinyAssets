# Owner startup while restore holds the account

Staged source and two permanent Workerd regressions are at `caba018e`, based on main `d65c2413`.

A run submitted when its agent had no available place waited with `held='place'`. A cold Owner normally clears that hold so its placement rules can reconsider the run. During restore, the same startup action changed an exported receipt after the reader had loaded it. An eviction before verification made an otherwise restorable generation fail the row comparison. An eviction after verification changed the row past that check. The regular schedule already recognizes the restore hold.

The constructor now checks the same restore hold before applying startup changes to sign-ins, placement holds and connection reads. Schema migration still precedes that check. The existing finish, release and ordinary startup paths determine what happens once the hold ends.

## Evidence

- Two permanent cases stopped after an ordinary waiting receipt had loaded, during apply or during chunk verification. Both failed on main because the reopened receipt had lost its hold. Both passed on the staged branch, along with three existing ordinary startup tests for obsolete sign-ins and connection reads. Full platform TypeScript passed.
- An ordinary Owner accepted 256 distinct waiting submissions into one conversation. An injected error on the cursor write after loading all 256 inputs left all inputs on main and prevented its retry. The atomic-page candidate rolled back the input page. After eviction, the same candidate restored every input, but failed the first run's row check. An uninterrupted atomic restore passed. A follow-up with 1, 2 and 256 submissions isolated the only changed exported column of the first run to `held` on reopening. The original fixtures stopped at submission because they omitted the follow-up agent ID. The completed checks supplied it.
- With the atomic page and the startup fix together, the interrupted and uninterrupted 256-input restores both reached done with all prompts, byte counts, origins and run IDs equal to the source. Full platform TypeScript passed on this combination.
- When an unwiped pin spanned a restart, main removed a synthetic obsolete sign-in during the hold. The staged Owner preserved it while pinned and immediately after release. The next ordinary restart removed it. If a code change spans a pin, this can defer sign-in cleanup and a version-specific connection recheck. Only the sign-in timing was exercised across release.

## Compatibility still open

The startup change prevents new mutations during a held restore. A destination an older reader has already altered may fail verification, or may have passed the affected row's last check already. The tests establish neither a repair of that older state in place nor which historical waiting runs have executed. The startup fix supplies no durable launch evidence and makes no decision about generation forwarding.

## Two Worker processes opening the same restore

A Workerd process running main `d65c2413` generated four synthetic backups from ordinary waiting submissions and interrupted their restores. Each pair stopped during apply or during chunk verification. For one Owner in each pair the old process reopened the object before exit. The other Owner stayed untouched until a separate process running the staged Owner opened it. The test pool used a shared temporary persistence directory and consistent synthetic test keyrings. The second process read the first process's Owner databases and backup objects. Neither the Owner rows nor the restore cursors were reconstructed by the fixture.

| Cursor when the old process stopped | Did the old process reopen the Owner? | Result after the staged Worker took over |
| --- | --- | --- |
| Apply | No | Completed with the placement hold intact |
| Chunk verification | No | Completed with the placement hold intact |
| Apply | Yes | Row verification failed on the changed run |
| Chunk verification | Yes | Completed with the hold already cleared |

All four producer and four reader assertions passed. The reader's sandbox recorder saw no start for these fixtures. This comparison concerns an Owner with no eligible place. A separate same-version control confirmed that on main the changed receipt can survive through done, while on the staged revision the hold remains present through done.

The on-disk comparison makes the compatibility gap specific. A deployment of the startup guard alone can preserve the state it receives, including a mismatch that an older reader has already carried past the last row check. A completed cursor cannot certify those historical rows. Whether to recheck existing interrupted or completed restores, and what to do when their original generation is no longer available, remains open.

## Completed suite and recovery checks

On staged source `caba018e`, all 58 standalone restore cases passed, including the size case. The same source with the staged atomic-page reader passed all 61 combined restore cases, including its size case. Both candidates passed 451 Owner guards and full platform TypeScript. Both initial whole-suite invocations lost the test Worker after six passes. The totals come from completed split runs. Two additional combined restores exercised 256 inputs through ordinary submissions and preserved their IDs, origins, prompts and byte counts across uninterrupted and interrupted reads.

Two copies of a disposable Owner whose old reader had already cleared the hold reached the same completed restore. Each accepted and returned a new file through the ordinary file API. On one copy, restoring the original generation recovered the placement hold and removed the later file. On the other, restoring the pin’s fresh undo preserved the file contents and the cleared hold. Each completed with zero recorded starts by return. Selecting the original generation also recovered the hold on a disposable Owner whose old reader had stopped in apply and subsequently failed verification.

A separate serving Owner exported the same waiting run and input before and after an ordinary cold start. Both backups finished. Its exported run fields matched except for the placement hold, which the ordinary restart legitimately cleared. The receipt code and a cleared hold alone cannot establish whether an old restore changed the run. These comparisons leave historical repair, preservation of later edits, durable proof of launch and generation forwarding open.

## What the operator can observe

Main `d65c2413` and staged `caba018e` independently resumed copies of the same persisted chunk-verification cursor, Owner database and encrypted generation. Both reached done. All eight fields of the final `restore.step` reply and all five fields of `restore.source`, including every nested value, were equal. The stored waiting receipt's hold was null on main and place on the staged reader. Neither reply distinguishes these two histories. The first pair completed but the test harness omitted console output. A second pair stored the replies locally after completion and supplied the full comparison.

A four-connection Workerd fixture also exercised the version-specific model read through an unwiped pin. All four deadlines started 30 minutes in the future. On main the held-start assertion failed because the two previously failing reads and the stale connection scope became due immediately. The healthy connection kept its deadline. On the staged Worker all four deadlines survived the held restart and pin release. After the next serving restart the ordinary connection lane processed the three affected reads and retained the healthy connection's deadline. This was a local gateway fixture. Whether a released pin should accelerate a deferred check before the next ordinary start or its existing deadline remains open.

The account owner's ordinary `agentStatus` was also checked on separate copies of the same completed generation. An initial assertion expecting the staged hold to survive the status call failed. In the completed paired comparison all 25 response fields matched, including waiting state and null start time. Immediately before the ordinary call the old reader's run had a null hold and the staged reader's run still held place. Immediately afterward both holds were null and both sandbox recorders had zero starts. The call supplied the ordinary test account control record. This separates the hold at restore completion from its state after serving an account request. These fixtures cannot determine whether another historical run launched.

### Why the first serving read rang the waiting run

On `caba018e`, an account status request carrying the ordinary control record was refused during chunk verification. Both the placement hold and the empty control cache survived. After completion, an account status call with no control and another with explicit null returned equal responses and preserved the hold. The first notice-list call carrying the current record inserted it into `control_kept` and cleared the hold. Repeating status with that same record returned the earlier response. The sandbox recorder observed zero starts. All assertions ran on the same waiting run. The initial test run exited 1 on an unhandled expected refusal. With its rejection handler attached directly the Workerd case passed cleanly.

The platform control cache is excluded from the Owner export. The common account binding fills it on a fresh read, and the existing SQLite insertion trigger rings runs waiting on placement or capacity. The status handler requires no special rule. Whether the next account export contains an eligibility change made during an otherwise quiet read is a separate question.
