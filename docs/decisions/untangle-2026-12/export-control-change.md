# Account exports after a control change or restart (2026-12-12)

The public export may reuse a finished generation while the owner has not changed since it began. The same generation also drives the nightly backup. An export already open has its own cursor and generation. Its reader must continue to receive that snapshot.

Two ordinary Worker regressions on main `d65c2413` expose a change the next export misses.

- An ordinary submitted run waits for placement. A completed generation and an export with unchanged control agree on that hold. A fresh control record supplied to the next export rings the waiting run through the common account binding. The live receipt has a null hold, yet that first export page selects the old generation. In a separate end-to-end stream the exported row still held place. The first-page check removes subsequent paging and a possible later retry from the comparison.
- An Owner whose saved engine sign-in became obsolete starts again. It deletes the old sign-in and writes the ordinary cleanup notice. The next account export still contains the signed-in row and omits the new notice. Its account binding carries the same control throughout.

Both permanent cases failed together on `37566774`. With just the first regression, the non-size public export file passed 24 existing cases and failed that regression, with four size cases excluded. Full workspace types passed on that first test revision.

## Cause and remaining design work

The account binding can write the platform control cache while the export selects its generation in a quiet transaction. SQLite eligibility triggers on the cache can change exported run rows synchronously. The backup change callback normally runs at the end of a non-quiet transaction. Cold-start cleanup runs before registration of the callback. Both paths can change the state visible to a new reader without invalidating the eligible generation. The serving restart case is distinct from the held-restore startup guard.

Any correction must recognize the first exported mutation before choosing the new reader’s generation, preserve existing readers’ cursors, and update nightly scheduling. Quiet bookkeeping alone should keep a clean generation reusable. Moving the end-of-transaction hook or special-casing the status or export handler does not cover both reproductions. No change to a frozen migration, old-generation forwarding or historical launch policy was selected here.

## Checks on the reader's exact snapshot

A query after the first export RPC returned was too late on the combined candidate. The run had already returned to a placement hold. Regression `a9877216` records the run at the SQLite insertion of the export reader. On both main and the combined startup and atomic-page candidate, the reader selected the earlier generation while the live run held null in that same transaction. The cold sign-in case also failed on both. The final regression file passed full workspace TypeScript and all four separate ordinary export size cases on the standalone source.

Node 24 applied all 50 frozen migrations. Schemas 18–37 lack the run placement-hold column. In each of schemas 38–50, a synthetic waiting run retained its hold on identical control text and deletion of the cache, and cleared it on initial insertion or changed text. Those checks describe the row transitions the schema can express. They do not determine whether a run executed.

Two disposable Workerd tests installed change-marking SQLite triggers from the export table and column list. They marked existing clean generations on insert, delete or a null-safe difference in an exported column. Both transaction-level regressions passed. The first version of the experiment used the post-return assertion and had one pass and one timing failure. With the corrected assertions, the broader experimental non-size export file passed 25 and failed one. The existing busy-writer fixture expected a new reader to select the generation the harness had just finished. The extra triggers also observed the harness's separate writes and selected a newer generation.

Two independent busy-writer comparisons confirmed that the generated stream agreed with its recorded cutoff, and the live notice rows had changed again by completion. The ordinary new export reused the cutoff notices. The experimental new export contained the live notices. In two further ordinary-file controls, a reader opened before a later file edit kept exactly the same remaining lines and cursors. A new reader included the edit. Both the ordinary and experimental variants passed.

The triggers were local diagnostics. The current gate also arranges a future manifest job on the first change, and schema acceptance and retention have their own rules. The checks do not establish a migration or a complete replacement for change tracking.

## Restore and nightly consumers

The standalone non-size export suite on the final regression source passed all 24 pre-existing cases and failed both new ones. The four size cases and full workspace types passed separately.

Two synthetic Workerd tests on the startup-guard candidate reopened an Owner with an obsolete sign-in. Startup removed the sign-in and wrote its notice. The generation newly offered by export was pinned, which also made a distinct fresh undo generation. Wiping the synthetic Owner and restoring the offered generation recovered the obsolete stored row and omitted the notice. Repeating with fresh undo recovered the absence of the stored row and the exact notice. The comparison stopped at stored rows after restore completed.

A third comparison started with a freshly finished clean generation and an empty nightly lane. The ordinary owner filed a policy proposal and scheduled the next nightly job. With the disposable export-table triggers installed the same proposal succeeded and the change timestamp was set, but the nightly job remained absent after 50 observations. The gate queues schedule reconciliation only when its own mark changes an unmarked generation. The row trigger had already made that change. Preserve both the export reader's snapshot and this first-change wake when choosing where to record exported changes.

## Caller and retention checks

Regression `8a1b4430` checks the first ordinary policy proposal after a nightly generation finished and its lane became idle. The standalone check passed. On the startup and atomic-page combination the full non-size export file passed 25, failed the same two export cases and excluded four size cases. The standalone and combined full workspace typechecks both passed. In two local controls a later eviction and reopen recovered the missing nightly job on the trigger experiment and preserved its time on the ordinary source.

Four more Workerd controls covered the two quiet RPC entries in the door map. Renewing a session and ending an export each cleared the waiting run's placement hold when given changed control, while the previous generation kept a null change timestamp. With identical control neither call cleared the hold. Each observation came from the run row's own change inside the RPC. Scope a correction across control binding, startup and generation selection.

Two local restore-source checks used the existing 29-day restorable lifetime and a simulated clock. After startup removed an obsolete synthetic sign-in, the unmarked generation continued to be listed as restorable one second before, exactly at, and one second after the lifetime measured from that cleanup. When the experimental triggers captured the cleanup, the generation was restorable one second before the boundary and ineligible at and after it. This is an eligibility check, separate from the two actual restores above.

A SQLite authorizer inspected each schema's own migrations and exported-column declaration. It prepared an insert, a delete and an update of each individual column for all real tables. The schema-18 and schema-35 fixtures each prepared 813 statements, schema 50 prepared 860, and all prepared successfully. On 18 and 35 the only excluded tables whose triggers could write an exported column were the two file-scope accounting tables. Schema 50 also had four excluded tables with conditional paths to a waiting run's hold: client sign-in presence, retained control, sandbox leases and wake callbacks. These are compiled paths. Only the Workerd controls establish which paths actually changed live synthetic rows; the prepared statements themselves made no writes.

## Existing generations at adoption

Three synthetic cold-start comparisons applied the same observation at different points. Tracking installed before cleanup made the next export agree with the live rows. Installing it after cleanup left the earlier generation marked clean and the new export still returned the obsolete row without its notice. A control owner with nothing to clean correctly reused its original generation. A later ordinary file edit gave all three owners an export agreeing with their current rows. An installation that observes future writes alone cannot classify generations already marked clean.

Two separate clock-controlled Workerd tests placed a normal policy proposal seven days after the cleanup. On the ordinary startup-guard source, the proposal recorded the later day as the first change. Restore eligibility lasted until day 36 measured from cleanup. With the experimental triggers installed beforehand, the timestamp stayed at cleanup and eligibility ended at day 29. Permanent regression `940b6d58` expects the old generation to be ineligible after the original lifetime. It failed through the ordinary restore-source RPC on the main-based branch. The full standalone workspace typecheck passed. On the preceding test revision the complete standalone export file had 29 passes and the two original failures including all four size cases.

Reconcile fresh-reader selection, already open readers, eligibility for previously retained generations and the first-change nightly wake together. The existing restore full-page retry checks establish stored row identity. The sandbox launch decision records two interrupted histories with the same runner files and different child outcomes. Neither a change timestamp nor reuse of an export generation supplies a durable launch result. Generation forwarding remains open.

The complete export file on `940b6d58` passed 29 and failed three on both the ordinary main-based source and the combination of the atomic restore pages and startup guard. All four size tests passed on both. The failures were the wait at reader creation, the obsolete sign-in and absent notice, and the later proposal extending restore eligibility. Both copies of the test file matched the published blob. The first combined invocation stopped before tests because the workspace-local locked dependency links were missing. Restoring the same installed package layout yielded the complete run. The standalone full typecheck passed. The final combined typecheck first exited 137 under load and then exhausted a 1.4 GB heap when run alone. The preceding combined test revision passed its full typecheck.

The final isolated combined typecheck completed with exit 0 using a 2.9 GB heap allowance. Both final candidates passed full workspace types.
