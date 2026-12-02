# Detecting dropped triggers in restore compatibility checks

The Owner migration guard checks that an unchanged export format can pass
through each migration marked for identity forwarding. On main
`d662e63e`, dropping `object_owner_logged_insert` escaped the table-name
check: the statement names the trigger alone. In an independent SQLite
replay, inserting the owner still succeeded, but the export change log lost
the insertion. A drop can also affect another exported table through a
trigger that updates it.

The guard now applies the migrations in memory and uses SQLite's own trigger
catalog to identify which table a removed or replaced trigger observed. It
checks that table with the existing test for writes that reach exported
tables. It inspects individual statements because removing a trigger and
recreating it can leave an identical final catalog. Workerd accepts multiple
statements in one SQL string, including trigger bodies with semicolons.

Across all 35 migrations on main, Node 22 and 24 replayed 662 SQL entries.
The sole removal in the 20 migrations marked for identity forwarding was on
the unexported action_requests table in migration 18. The two dropped-trigger
regressions exercise a direct export and a trigger maintaining another
exported table. A separate case drops and restores the same capture trigger
in one SQL string. The previous lookup missed the direct change. The new
migration and frozen-bound guard files passed all 14 cases on Node 22.

This check strengthens the prerequisite for the live-run ceiling review on
`codex/sandbox-wait-answer`. Demonstrating that a proposed predicate change
admits existing generations still requires replaying their rows in the
actual restore order.

All 448 ordinary Owner guards and full platform types passed standalone on
Node 24 and with the staged sandbox changes on Node 22. The joined guard
entry initially reported 445 passes and three failures. The sparse rehearsal
lacked the tracked limits-audit file, and the starter's successful child
process wrote the host's experimental proxy warning to stderr. Using the
file from the joined base and suppressing that warning alone cleared all
three. The earlier joined typecheck exited 137 and passed on a bounded-heap
retry. The checked-in guard leaves the migration definitions unchanged.

The companion [restore comparison](https://github.com/TinyAssets/TinyAssets/commit/4e479fb513bb103d4730de53f9ba04acc0ab2c90) exercised the two predicates on writer schemas 31–35. The existing predicate distinguished two layouts with the same final run rows on every writer version. With the experimental predicates both layouts restored and reached the expected settled state on all five versions. This is a behavioral compatibility result for those fixtures. Deciding how the next migration brings an older generation forward remains open, and the guard still checks every changed trigger.

## Indexes on exported tables

Dropping `runs_by_request` removes the database constraint on repeated, non-null run requests. Dropping `collection_changes` prevents the collection feed from reading a page because its SQL names that index. SQLite accepted both drops on the five writer schemas from 31 through 35. On each schema, Node 22 and 24 verified that the second request row was refused before the drop and accepted afterward, and that the ordinary collection page query changed from an empty result to a missing-index error. Rolling back restored both behaviors. This tests the SQL constraint separately from any caller's deduplication logic.

The previous guard accepted both drops as an identity-forwarded migration. The [updated guard](https://github.com/TinyAssets/TinyAssets/commit/b84df8919c1aab4341da263073e632a716d36c16) attributes named indexes and triggers to their tables using the same catalog scan. The regression failed before the change with eight other guard cases passing. All 449 Owner guards and full platform types passed on the standalone Node 22 candidate and on Node 24 combined with the sandbox branch at `0e48b639`. No migration was added. The generation-forwarding decision remains open.

## Mixed-case names in SQLite

At [f32b1c6e](https://github.com/TinyAssets/TinyAssets/commit/f32b1c6efe6c76901084a42c91d327a68b3014ff), the review follows the trigger's table from the SQLite catalog and compares names without regard to case. A hypothetical read-only predicate on `"Object_Owner"` passed the previous guard and refused a formerly valid owner row on reload. An update to `"Log_Capture"` also changed that row through a trigger on the internal table. Dropping the trigger stopped the indirect write. Both Node 22 and Node 24 confirmed those results on separate databases for each of schemas 31 through 35.

The new regression failed before the correction, with nine migration guards passing. Afterward all 16 migration and frozen-bound cases passed. All 450 Owner guards passed standalone on Node 24 and in the combined restore, cursor and sandbox rehearsal on Node 22. Full platform types passed on standalone Node 22 and combined Node 24. The earlier combined typecheck exited 137 while Worker tests were running and passed serially. These checks change the migration review. The live-run predicates and the forwarding decision remain experimental.

## What the change log records at the live ceiling

Thirty local SQLite runs compared the frozen insert predicate with the two experimental AFTER predicates while actual generation capture was enabled. Each of Node 22 and 24 used the real migrations through writer schemas 31, 32, 33, 34 and 35. Each schema ran its frozen predicate, the experimental pair, and the pair with the three original capture triggers reinstalled verbatim in the opposite creation order.

With the experimental pair, reaching 1,000 live runs recorded one queued row. A refused 1,001st live insert and a refused promotion of a waiting row each left the entire change log, capture counters and target rows unchanged. A new waiting row at the ceiling entered the log once. After one live row settled, promoting the original waiting row recorded one queued state and returned the live count to 1,000. Both trigger creation orders produced the same four captured states. With the frozen trigger, inserting the waiting row at the ceiling failed. A direct SQL promotion could instead reach 1,001 live rows and was captured. This last operation bypassed the Owner's normal tier admission. These results cover statement rollback and capture behavior for the tested histories. They do not decide historical forwarding or supply launch evidence after a restore.

The [combined restore and Sandbox checks](https://github.com/TinyAssets/TinyAssets/commit/05eef6e175ab3d2662eec8c07948797939f1bc2b) distinguish the ceiling from occurrence history. With the experimental predicates, the Worker restored 1,000 formerly live receipts as unknown/lost and started the later waiting input once. Ten historical fixtures carried a one-time schedule in either the base or the change log at each writer schema from 31 through 35. After the Owner lost its database, each identical sealed generation started its occurrence again under a different run ID even though the first run had already settled. Four SandboxControl checks confirmed that the released lease's launch rows disappear after one or two starts. The generation-forwarding choice remains open. An occurrence witness would have to outlive both the selected Owner state and the released lease before it could settle these histories.

## Indirect writes across a migration statement

The [regression](https://github.com/TinyAssets/TinyAssets/commit/697f18a76290709459047dc367cdcfb2d0f7cf58) showed that a migration naming only internal log_capture could change an exported owner through UPDATE OR IGNORE inside a trigger. The prior guard accepted it. Ten neighboring migration checks passed. Across writer schemas 31 through 35, both Node 22 and Node 24 independently verified 45 actual SQLite outcomes: five UPDATE conflict policies, two comment/quoting variants, a read-only control and an internal-only write. The initial internal control named a nonexistent column and was corrected before counting these results.

The [replacement check](https://github.com/TinyAssets/TinyAssets/commit/24aacbca61bbdbea818c365ac5a8b8ef53f48621) prepares insert, update of all writable columns, and delete against each relevant table on both sides of the migration statement. SQLite compiles the nested trigger programs. The guard maps their write cursors and table clears back to the catalog's table and index roots. A prototype that cached trigger effects at creation missed an existing UPDATE OF trigger activated by a later added column. The staged tests cover that case, the dropped trigger that performed a nested insert and delete, and ordinary safe reads.

On SQLite 3.54.1 the compiled application-table writes agreed with Node 24's SQLite authorizer for all 1,230 preparations over every application table of schemas 31–35 (243, 246, 246, 246 and 249). A first unfiltered comparison also counted SQLite's own sequence bookkeeping. The bytecode comparison is specific to the SQLite engine tested. Recheck it with a toolchain change. All 453 Owner guards and full platform types passed standalone on Node 22 and on the four-branch combination on Node 24. An earlier prototype suite had 450 passes and one starter stderr mismatch from the environment's proxy warning. The final runs suppressed that specific warning.

The executable change is confined to migration review. The live-ceiling AFTER predicates and generation-forwarding choice remain experimental. Restoring the earlier recurring wait can still relaunch a cancelled or completed run, even with its ID intact ([pin and undo evidence](https://github.com/TinyAssets/TinyAssets/commit/dba6c29de000b7009861f8271d6ad9bd17f5b9d6)).

## December 1 comparison with current main

At [4e6d1ac7](https://github.com/TinyAssets/TinyAssets/commit/4e6d1ac7a5925836785111041d031d6e424f1e69), the Owner has 43 migrations. The actual generation eligibility function refused schemas 31 through 42 at migration 43 and accepted 43. Migration 43 added the schedule's due_s field. Earlier schema-35 fixture passes belong to the historical candidate. A decision about future forwarding must start from this current floor.

Main counts queued, running and away runs as live. On three new Node 24 SQLite databases with all 43 real migrations applied, one waiting row preceded 1,000 away rows. The stock trigger refused a later waiting insert and a queued insert, but a direct SQL promotion of the earlier wait to away succeeded, leaving 1,001 live. Installing the November experimental predicates admitted all three operations, leaving 1,002 live. Including away in both experimental predicates admitted the later waiting insert and refused the queued insert and promotion, leaving 1,000 live. The promotions exercised the database constraint directly. These are synthetic SQLite checks, not evidence that an ordinary submission can reach this layout or that a release is ready.

The stored due_s field is a duration, not evidence that the scheduled occurrence started or finished. The previous combined page result (68 restores passed, three failed, all 14 change-log checks passed) remains evidence for that four-branch combination. Current-main Worker behavior at the ceiling, recovery of a live device receipt, and durable occurrence evidence across restore remain separate verification tasks. No migration or forwarding rule is selected here.

### Schema-43 Worker checks

Two local Worker runs combined the schema-43 device settlement at `fad03570` with the unissued live-row references from `74d7ff92` adapted to include away. Each began with 999 away receipts on a paired device (one ordinary launch and 998 seeded receipts). Two ordinary device-only submissions waited. A second device reported room for one run. It launched the first, then that run went away when its heartbeat lapsed. The second still waited. The ordinary backup writer recorded all 1,001 rows.

On restore to a fresh Owner, the stock trigger raised `runs_full`. In the second run a disposable schema-43 target used the tested AFTER insert and transition predicates counting queued, running and away. Restore completed with 1,000 unknown/device-revoked receipts, the later run still waiting, and zero grants. Both expected outcomes passed. The source generation's writer and restore reader both used schema 43. The corrected predicates were installed only on the second test target. This experiment selects neither a migration nor forwarding from an older schema.

See the ordinary device branch [for the standalone loader failure and all four replacement controls](https://github.com/TinyAssets/TinyAssets/commit/c2c40ab864718d3b5f1466324bb51c67bce13e52). [The two-generation handoff check](https://github.com/TinyAssets/TinyAssets/commit/2baaedfec1323b9fed7305e7150be75007f94be6) shows an agent finishing work after its earlier backup recorded unread mail. Retries from a pinned wait still need evidence of what happened after the cutoff.

### Opening an existing database and rebuilding the same rows

Node 24.22.3 applied the real migrations from [4e6d1ac7](https://github.com/TinyAssets/TinyAssets/commit/4e6d1ac7a5925836785111041d031d6e424f1e69) through each of 31, 32, 33, 34, 35 and 43 on separate SQLite databases. Each frozen schema accepted a waiting row followed by 1,000 live rows. Promoting that first row in SQL produced 1,001 live. Installing the experimental AFTER predicates in place retained all 1,001. A live-to-live update succeeded, and settling one run brought the count to 1,000. Schema 43 counted away alongside queued and running.

A fresh same-schema target with the same predicates refused the pre-settlement rows in both ascending and descending sequence order. The load transaction rolled back. After settlement, both orders admitted all 1,001 receipts and matched the source for every seeded column in sequence order. These checks isolate the constraint with synthetic SQL and valid row references. They do not run a sealed restore, grant authority, or establish ordinary admission reachability at every writer version. The existing-database upgrade can drain a state that a fresh target cannot rebuild. The forwarding decision remains open.

### Sealed schema-43 generations above and at the ceiling

Three local Worker cases used the schema-43 writer from `4e6d1ac7`. A due schedule first waited under a device-only policy. The tests seeded 1,000 away run receipts, then ordinary placement promoted the waiting run and handed it to a pull agent. The backup writer sealed all 1,001 live receipts. For the drained control the owner cancelled one seeded run before the backup, so exactly 1,000 of its 1,001 receipts were live. This fixture measures a real scheduled promotion and backup of seeded device history.

The experimental target combined fresh, unissued row references for the current three live states with the AFTER predicates. Its ordinary restore of the drained backup finished and retained all 1,001 receipts with zero run grants and zero sandbox leases. The over-limit backup raised `runs_full` during apply. Another restore step met the immutable-admission constraint with the same stored cursor and live-row count. A separate pin, wipe and restore of the over-limit backup reached the same state. A correctly confirmed wipe then returned the active apply step, and beginning the pin's undo was refused because a restore was already underway. The fresh generation a pin writes follows its own live-run cleanup. Only the separate ordinary backup measures a single settlement.

All three observations passed in local Workerd. A thrown apply error and a recorded failed restore have different recovery behavior. Reconcile page atomicity and the handling of historical rows above the ceiling before selecting a forwarding rule. The fixture establishes neither a launch after the backup nor an outcome for the restored handoff.

### What an atomic page changes at the ceiling

On the same synthetic schema-43 source, the old page writer left exactly 1,000 live rows after the over-limit insert threw. Eviction retained those rows and the apply cursor. The next step failed at immutable run admission. A separate two-generation comparison restored the earlier cutoff with 1,000 live and one waiting receipt. When the writer promoted the wait and finished a newer backup, it listed only the newer generation as recoverable, removed the earlier root, and kept its lost marker at zero. Five Worker observations passed, including the drained and pinned controls. The [ordinary fallback regression](https://github.com/TinyAssets/TinyAssets/commit/c7d7a90aea7e820b724319beb121852ae3c18cae) also exercises selection with one ordinary sandbox run on main.

Combining the unissued live-row references and three-state target predicates with the [staged page transaction](https://github.com/TinyAssets/TinyAssets/commit/c89ff18c0173423aceb34b266d0a9840b01b193b) left zero live rows from the failing page in this fixture. After eviction the retry raised the same `runs_full` at the same cursor, including under a pin. The initial test assumed at least one earlier live row had committed. Four cases passed and those two assertions failed. Correcting the assertions to the observed zero gave six passes and full platform TypeScript passed. The drained backup and the three ordinary single-job cutoffs loaded on this combination. A confirmed wipe of the pinned, persistently failing apply still returned apply and its undo remained unavailable. Page rollback, operator recovery from a permanent refusal, retention of a loadable generation and evidence of a later launch are distinct obligations.

### Which run row would a forwarder change?

Three schema-43 Worker cases each sealed three generations of the same synthetic Owner. An ordinary export held each of the first two roots while the next was written. Before promoting the waiting schedule, exactly 1,000 of the 1,001 receipts were live. The ordinary promotion made all 1,001 live. Cancelling one of the seeded away runs then brought the count back to 1,000. The public source listed all three generations. On the experimental fresh-row, atomic-page, three-state ceiling target, restoring the first or third cutoff finished with all 1,001 receipts and zero run grants. Restoring the middle one raised `runs_full`. Each restore choice was exercised on its own repetition.

Exactly 1,000 middle run rows matched the first generation by key and all exported fields. Exactly 1,000 matched the third. Together the controls contained every one of the middle generation's run rows. Three further Worker cases verified the same inclusion for the complete parsed run lines, 1,001 row lines in each generation. A deterministic rule using only one such line and the common schema cannot reduce the middle generation below the ceiling while preserving each control row's live status. Reordering alone still leaves 1,001 distinct live IDs. This comparison concerns parsed run lines and excludes generation headers, other tables and effects after the cutoff. It does not establish a forwarding policy.

Two separate pin controls checked the actual undo bytes through recovery. Selecting the pin's fresh generation directly admitted the Owner with all 1,001 receipts, no run grants and no sandbox leases. After the selected over-limit generation threw, an ordinary confirmed wipe still returned apply. As a diagnostic only, setting the restore record to the documented failed state allowed the normal confirmed wipe and fresh-generation undo to complete with the same counts. The present loader has no demonstrated ordinary transition from this ceiling refusal to that failed state. See [the five ordinary selection tests](https://github.com/TinyAssets/TinyAssets/commit/c4180992a11e4bf6af52f600fb2524f94472ff2e) for the separate stock-loader failure with a single real sandbox submission in local Workerd.

### Row-ID triggers, foreign-key actions and the first devices table

At [680fd423](https://github.com/TinyAssets/TinyAssets/commit/680fd423cb8ad8f04f439196c76dddef27c02d04), the guard prepares writes through each unshadowed row-ID spelling and checks tables with foreign-key actions even when SQLite lists no named trigger. Four regressions failed on the prior guard with 13 existing cases passing. Seven independent local Worker cases checked row-ID spellings, declared and generated names, WITHOUT ROWID parents or children, and cascading or restricted writes. All 18 focused migration checks, all 458 Owner guards and full platform TypeScript passed on the schema-35 task branch.

Combining that guard with main [4e6d1ac7](https://github.com/TinyAssets/TinyAssets/commit/4e6d1ac7a5925836785111041d031d6e424f1e69) and retaining its schema-43 export shape and restore floor gave 459 passing Owner guards and one failure. Full platform types passed. Migration 37 introduces the exported devices table. Main allows a table first introduced by the migration because an earlier generation has no rows for it. Integrating the new guard must preserve that case and continue detecting changes to existing exported tables. The experimental ceiling predicates and the disposition of older generations remain open.

[7caf7653](https://github.com/TinyAssets/TinyAssets/commit/7caf76538261706dfd3fa6e78d5bd9b6b45d7ee8) uses the catalog before and after each statement to allow a genuinely new empty table, its indexes and its capture triggers. A later insert, creation from a query, reuse of an older name or a trigger reaching a previously exported table still requires review. The two new checks failed on the preceding correction. All 460 Owner guards on the task branch and all 462 with main's schema 43 passed, along with full platform types on both trees.

An independent replay used the actual [schema-36 writer](https://github.com/TinyAssets/TinyAssets/commit/12c390ab9367c6e5820590ac8a65c8d17555e892) and [schema-37 reader](https://github.com/TinyAssets/TinyAssets/commit/dd4118d7d3ef328d4b6fd6c456e82aa3645030c4) in separate local Worker processes. The writer sealed a file with zero device lines. After loss of the synthetic Owner database, the reader finished the same generation, admitted the Owner, recovered the exact file bytes and left both device tables empty. Four checks on main's existing guard accepted this first creation and detected recreation of runs, a direct write to runs and a write reaching file_chunks through a second trigger. Current main still refuses a schema-36 generation at a later migration.

### A seed in the new table and writes through a retired table

A disposable variant of the schema-37 migration inserted one synthetic device with no key or grant. Main's first-creation check accepted it. The in-place upgrade kept the row and the user file. On a fresh target the reader listed the original schema-36 generation as restorable, then refused to begin because devices was nonempty. It wrote no restore record. Removing the seed in the test allowed that generation to finish with zero devices. In a separate fixture a schema-37 backup containing the dummy device restored on a cleared target and kept its identifier with revoked_at set. The first combined control lost the newer generation's root after the older restore. Both isolated Worker controls passed. The shipped migration creates empty tables. These results are specific to the seeded variant.

The [historical-table correction](https://github.com/TinyAssets/TinyAssets/commit/a28b628c83d520e5e7d78c5443ea4d5083b04a74) uses SQLite's tables at each statement. In a test using the real schema-25 migration prefix, the pre-correction guard missed an update through model_reservations, a name removed at 26. On independent databases for each of schemas 1–25, raising one synthetic succeeded reservation's cost from 7 to 8 changed both the daily and monthly exported counters from 7 to 8. Migration 26 removed the reservation table. The 43 real catalog boundaries on main contained 3,466 application table observations and no foreign-key declarations. Eight historical table names occur in those catalogs but are absent from today's export and omission lists. This comparison covers schema boundaries, excluding temporary tables within a migration.

All 462 standalone and 464 combined Owner guards and both full platform typechecks passed. In a separate check of 15 real migrations with their declaration temporarily set to null, migration 37 was accepted and all 14 other selected migrations reported an exported table. The actual FORWARD declarations, ceiling predicates and generation eligibility were unchanged.

### Which older tables the writer actually exported

The archived [schema-18 export](https://github.com/TinyAssets/TinyAssets/commit/f934871ad44b9a198070d55de517be85d8e107f6) declares file_temps and model_reservations. A disposable deletion from the schema-18 file_temps table passed the earlier guard because no current exported table was reached. The [guard correction](https://github.com/TinyAssets/TinyAssets/commit/3a066bd07e3c0c700e363c116570daa48533d184) also checks the historical writer's capture triggers at each statement. The new regression failed before the change and passed after it. Deleting rows from the historical private tier table remained a passing control. On the task branch all 463 Owner guards passed. Against schema-43 main all 465 passed. Full platform types passed on both.

The actual schema-18 writer's 41 declared tables exactly matched the 41 complete insert/update/delete capture triples (123 triggers). On main's schema 43 the same comparison gave 42 tables and 126 triggers. Replaying each of the 43 real migrations with its own declaration temporarily set to null produced no findings for all 22 actual null entries and findings for 18 of the 21 held entries. Migrations 2, 3 and 5 still have the shared historical refusal for the period before generation forwarding. This check bounds what the guard detects. It supplies no basis to loosen those refusals.

A local schema-35 combination used [the sandbox-wait source](https://github.com/TinyAssets/TinyAssets/commit/9953780c6060f3cc87e9501a0035165bbaf22536), the [page transaction](https://github.com/TinyAssets/TinyAssets/commit/c89ff18c0173423aceb34b266d0a9840b01b193b) and the corrected guard. In the overlapping insert code the fresh-column names still come from the row generators' keys, and the existing generators still produce the values. In the overlapping test block all 62 wait-source test declarations and the three page additions kept their bodies. Four of six selected Worker checks passed: retry of the first log segment, rollback/retry of the immutable receipt page, and both queued and running callbacks. The pinned conversation replay launched the settled turn twice. Applying the later waiting row at the live ceiling threw runs_full. Neither test used the experimental AFTER predicates.

The historical schema-18 Worker produced a finished backup with a synthetic file_temps row. Both the ordinary ownerExport stream and the decoded generation parts returned the stored name, expiry and writer. Two earlier attempts stopped at dependency verification. The passing run used the historical dependency lock, including three archives verified against their locked hashes. Files.tempDir had no production door caller in that writer, so this demonstrates a recoverable historical format, with no evidence about actual production rows. The model_reservations check covered its historical declaration, capture triggers and restore loader only.

A second selection on the same schema-35 wait/page/guard combination had five passes and three failures. Holding cancellation before or after the sandbox handled it preserved a lost running receipt. The three fresh-generation undo controls passed. The earlier pin started an already-fired one-time schedule with a second run ID. For a recurring wait followed by cancellation or completion, restoring the earlier pin started the original ID one further time. Together the two disjoint selections had nine passes and five failures. All 23 migration checks and full platform TypeScript passed. On schema-43 main, run_schedules exports due_s and last_run, while run_offers stays private and settlement deletes the offer. Selecting an older generation still requires evidence of the later occurrence or launch outside that rollback. The run-ceiling forwarding and recovery decisions remain open.
