# Archived handoff replies as built (2026-12-03)

The runs lane recognizes a reply to a retained handoff even after the original
message moves into a mail archive and its run has settled. It uses the same
archive reader as the room door. That reader locates the exact message and
returns its metadata. The reader can fetch a whole small record and discard
its body before returning. The original native sender and
the handoff client message ID identify the message. Only the current offer
can accept the recipient’s reply as a result.

On main `4e6d1ac7`, a recipient read and acknowledged a handoff and the owner
stopped its run. The ordinary archive lane moved the handoff. A later reply
left the original outcome unknown and created a second run. The regression
failed with two run IDs. With the archive lookup, all nine ordinary handoff
Worker cases and full platform TypeScript passed. A reply to an ordinary
archived message from the same native agent in the same room still started
one mail run linked to that exact reply.

The [historical waiting-promotion comparison](https://github.com/TinyAssets/TinyAssets/commit/c5c17b419bc397d05504b21930ad10b1ccbf4d6d)
found that the recipient can receive the same input twice under different
message IDs once the first handoff is archived. Recognizing its later reply
does not establish what the recipient executed, or what happened after a
selected backup. Old-generation forwarding, a read without a result at the
deadline, and evidence missing from both mail stores retain their existing
dispositions. A local combination with admission branch c5c17b41 passed all 14 handoff Worker cases and full platform TypeScript. The test file required both branches’ helper imports. Both runtime changes applied cleanly.

With the platform changes from [PR #5911 at 43bb872c](https://github.com/TinyAssets/TinyAssets/pull/5911), both placement files passed together (29 cases) and full platform TypeScript passed. The local combination kept the shared contract’s handoff ID helpers, the PR’s placement choices, and the test imports from both versions. On the standalone fix, all 59 selected ledger-boundary and write-gate guards passed.

A separate local Worker replay on the staged runtime traced the older failed promotion through archival and successful admission. The recipient still received the replacement handoff with a fresh message ID. Replying to the archived original created zero additional runs. Replying to the current parent then settled the original run with that answer.

Two further Worker cases sealed and restored different points in that same history. Each used pin, confirmed wipe, a fresh connection and the ordinary restore steps. Both recovered the first archived handoff under its exact message ID, native sender and run-derived client key. The earlier backup restored the single run waiting with a null result, and the replacement message was absent. The completed backup restored the single run succeeded with its answer and the replacement message present. Both restored an empty run-offers table. These cutoffs establish which records the generation contained. They do not establish recipient execution after a cutoff.

A separate withdrawal check moved an unread handoff past its due and observed the original run continue in the synthetic sandbox. Its recipient’s later reply to the archived parent created a second run on main, failing the one-run assertion. On the staged source the same check passed. The original continued in the sandbox with a null result. An ordinary archived note in that room still accepted a reply as new mail work. The separate decision about a delivery read without an answer at its due remains open.

On the staged source, a local Worker accepted a late reply through the room door before Files refused the runs lane’s archive read. The reply remained unread and unacknowledged and the Owner kept only the original run. The runs job was due later. Evicting the Owner preserved the reply. After advancing the test clock to retry, the Owner consumed it and the stopped run remained unknown. A reply to an ordinary archived note then started one new mail run. The test command passed one case and the Files gate logged its injected busy refusal. This checks a temporary refusal with the original archive still present.

The [permanent regression](https://github.com/TinyAssets/TinyAssets/commit/c3f52e88c67b6ff83dcba4ed89739a2d5305e02f) refuses the archive read separately for each parent. The stored 60-second retry time and each queued, unread recipient survived eviction. Driving the due alarm consumed the handoff reply and started exactly one run for the ordinary reply. All nine standalone Worker cases passed. Full platform TypeScript initially rejected the test cleanup’s return value. Returning void corrected it and the full typecheck passed.

The expanded retry test also passed with the admission transaction (14 Worker cases) and the placement changes from PR #5911 at 43bb872c (29 Worker cases). Both local combinations passed full platform TypeScript. Four schema-43 restore comparisons then selected the generation sealed while the reply was still queued or the one sealed after the due retry. With the ordinary reader on this branch three passed. The consumed ordinary reply had started a live run, and the fourth restore hit the live receipt’s SQLite lease constraint during apply. With fresh unissued references for live rows and the staged page transaction all four passed. Both retained parents remained readable after restore. Only the consumed ordinary reply’s cutoff retained a run linked to that reply by ID. No active offer was restored.
