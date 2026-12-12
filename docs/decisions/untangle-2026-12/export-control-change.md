# Account exports after a control change or restart (2026-12-12)

The public export may reuse a finished generation while the owner has not changed since it began. The same generation also drives the nightly backup. An export already open has its own cursor and generation. Its reader must continue to receive that snapshot.

Two ordinary Worker regressions on main `d65c2413` expose a change the next export misses.

- An ordinary submitted run waits for placement. A completed generation and an export with unchanged control agree on that hold. A fresh control record supplied to the next export rings the waiting run through the common account binding. The live receipt has a null hold, yet that first export page selects the old generation. In a separate end-to-end stream the exported row still held place. The first-page check removes subsequent paging and a possible later retry from the comparison.
- An Owner whose saved engine sign-in became obsolete starts again. It deletes the old sign-in and writes the ordinary cleanup notice. The next account export still contains the signed-in row and omits the new notice. Its account binding carries the same control throughout.

Both permanent cases failed together on `37566774`. With just the first regression, the non-size public export file passed 24 existing cases and failed that regression, with four size cases excluded. Full workspace types passed on that first test revision.

## Cause and remaining design work

The account binding can write the platform control cache while the export selects its generation in a quiet transaction. SQLite eligibility triggers on the cache can change exported run rows synchronously. The backup change callback normally runs at the end of a non-quiet transaction. Cold-start cleanup runs before registration of the callback. Both paths can change the state visible to a new reader without invalidating the eligible generation. The serving restart case is distinct from the held-restore startup guard.

Any correction must recognize the first exported mutation before choosing the new reader’s generation, preserve existing readers’ cursors, and update nightly scheduling. Quiet bookkeeping alone should keep a clean generation reusable. Moving the end-of-transaction hook or special-casing the status or export handler does not cover both reproductions. No change to a frozen migration, old-generation forwarding or historical launch policy was selected here.
