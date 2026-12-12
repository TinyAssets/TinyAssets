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
