# uncalled-doors-drop as built (2026-12-19)

`untangle/uncalled-doors-drop`, owed by `uncalled-doors.md`'s live line: once the stage and its
rollback target serve doors from that tree, `grantForgetRevoked` goes whole, `MAX_FORGET` with
it (the `limits` commitments row, `limits-guard.md` review 6319490113, `limits-audit.md`).

## Research (Fact 14), in short

- **The live condition holds.** The uncalled-doors change is 8a260e885 (#5853). Stage deploy
  run 49178528309 (2026-12-13, mode `routes`) deployed 80f2ca925, and its rollout record, as
  its apply job printed it, takes every Worker back to a3d5259b9 on a rollback. Both hold
  8a260e885, so neither the doors served nor the rollback target calls `grantForgetRevoked`
  (`dropped: true`). `deploy/handed.ts` `doorProblems` lets the owner stop taking a door the
  doors' version before marks dropped.
- **What it held.** The door was the owner's forget of revoked outside clients, in session,
  1 to `MAX_FORGET` (100) at a time. `uncalled-doors.md` dropped it: the bound already forgets
  the oldest revoked row past `maxOwnerClients` (`evictRevoked`), and the owner lifts an MCP
  client's revoke by setting its grant again (`grants/set`, the app's "Let it connect again"),
  which keeps its fence. `MAX_FORGET` was a cap of no Fact 15 kind on a door no one calls.
- **Outside.** RFC 7009 (read 2026-12-19) defines no reinstatement of a revoked grant: the user
  authorizes again. Neither Claude's nor ChatGPT's connectors offer a "forget revoked apps"
  control (`uncalled-doors.md`'s research).
- **What the door's tests also proved.** `admit`'s fence for an MCP client with no row, its clock
  margin, the fence trigger's newest-wins, and `#forget`'s refusal of a row a held registration
  holds were tested only through the door. Each is code that stays, reached by the bound's
  eviction, by a delete around the module, or by the binder's forget of a deleted key.

The whole research, with file and line for each claim:
`ta-work/untangle/uncalled-doors-drop.research.md`.

## Decided

1. **Both rows go** (`contract/doors.json`, `owner/doors.json` with its rule `outside_forget`),
   and with them the generated `DoorRequests` and door-map entries. `contract/src/owner-doors.ts`
   `Dropped` is `never` again: the step a leaving door takes stays, with no door in it.
2. **`Grants.forgetRevoked`, its handler, `ForgetRequest` and `MAX_FORGET` go**, and the
   audit's `MAX_FORGET` row with them.
3. **The two ends of an MCP revoke are named where the module says how a revoke ends**
   (review 6421978978): the owner sets the grant again (`set`), which keeps its fence; or the
   revoked bound forgets the row as the oldest revoke past it (`evictRevoked`), which moves the
   owner-wide fence. After either, only a sign-in after the revoke is admitted. The grants
   module's header and `forgetKey`'s doc say so, and its refusal: "an MCP client's revoke ends
   only by the owner setting its grant again, or by the revoked bound".
4. **The proofs move.** The eviction test now holds the fence it moves: exactly the forgotten
   revoke's time, a pre-revoke or unknown sign-in refused, a sign-in after it recorded `full`.
   The fence's newest-wins test deletes around the module. The held-row test goes through
   `grantForget` of a revoked API key a held registration holds. The door's own tests go: the
   session-only test, the 1-to-100 test and the three widening-proof entries. One proof was lost
   at first (review 6421978978): `#forget`'s refusal of a row an agent holds was reached only
   through the door. No path that stays reaches it: every revoke removes an API key's agents
   (`clientGone`), the binder's forget takes only an API key's row, and the bound passes only
   rows no agent holds. So the branch goes, and the held-row test now shows a revoke taking its
   key's agent. The schema still refuses deleting a row an agent holds
   (`outside_clients_kept`), which the same test asserts. A held registration can outlast a
   revoke (a restore's fence revokes without ending cards), so that check stays.
5. **`#forget` takes no session** (review 6421978978): with the door gone, both its callers (the
   binder's forget and the bound) passed `null`, so its receipt writes `session_id: null` itself.
6. **The owner-object spec says what the code does** (review 6422160582). Its requirement
   "Only the owner's own act lifts a revoke" and its scenario "The owner forgets a revoked MCP
   client" still required the deleted forget. The requirement is now "A revoke ends only by the
   owner's set or the revoked bound": the owner's `set` keeps the revoke's time as its fence,
   the bound's forget moves the owner-wide fence, the fence holds after either, and the binder's
   forget is an API key's alone. Its scenarios: "A grant revoked and granted again" (`set`) now
   refuses an unknown sign-in time too, and the revoked bound forgets the oldest MCP revoke,
   raising the fence to at least its time, in place of the owner's forget. The test
   describe carries the new title. Two pre-existing errors in the requirement above it went in
   the same edit (Fact 17): a set row is kept while it stands, not "until the owner's own act
   forgets it", and the revoked set rows are bounded apart, the oldest forgotten, where the spec
   said a grant change "never deletes a row to make room"; the refusal at the live bound names
   revoking one, not forgetting revoked clients, and a revoked row never counts toward it. The
   bound test now pins that refusal whole. No other spec, doc or skill names the deleted door.
7. **The `limits` row** stays owed on the two sibling lines still open in `limits-guard.md`'s
   Owed (`untangle/inbound-agent-width` and `untangle/fallbacks-vendor-limit` landed first); its
   state names two caps and no longer this branch. No row changes state, so
   `commitments-table.md` decision 3's counts stand.

## As built

- `platform/contract/doors.json`, `platform/owner/doors.json`: the rows gone.
  `platform/contract/src/requests.ts`, `platform/owner/src/door-map.ts`: regenerated.
  `platform/contract/src/owner-doors.ts`: `Dropped = never`.
- `platform/owner/src/grants.ts`: `MAX_FORGET`, `forgetRevoked`, `ForgetRequest` and the
  `grantForgetRevoked` handler gone; the header, `forgetKey`'s doc and its refusal rewritten;
  `#forget` without its session and its agents check; the orphaned `outside_revoke` doc moved
  onto `revoke`, which it describes (found pre-existing by review 6421978978, Fact 17).
- `platform/owner/test/grants.test.ts`, `platform/owner/test/proofs.test.ts`: as decision 4.
- `openspec/changes/clean-sheet-platform/limits-audit.md`: the `MAX_FORGET` row gone.
- `openspec/changes/clean-sheet-platform/specs/owner-object/spec.md`: as decision 6.
- `docs/commitments.md`: the `limits` row's state. `uncalled-doors.md`: its line ticked.
  `fact15-defaults.md`: its ticked line says `MAX_FORGET` is gone.

## Mutation runs

Each run once on this branch, restored with `sed`, the file's hash compared before and after.

- `forgetKey`'s refusal worded "forgets" again: fails `never lets the binder's forget lift an
  MCP revoke`, "expected 'only the owner forgets an MCP client…' to be 'only the owner lifts
  an MCP client…'".
- `admit`'s fence check off (`fence < 0`): fails `forgets the oldest revoked row past the
  revoked bound, moving the fence` and `keeps the fence at the newest revoke forgotten`,
  "expected the call to fail".
- `admit`'s clock margin off (`<= fence`): fails `keeps the fence at the newest revoke
  forgotten`, "expected the call to fail".
- `#forget` ignoring a held registration (`row.agents > 0` alone): fails `never forgets a
  revoked row an agent or stamped work holds`, the delete trigger's refusal in place of the
  hold's.
- `const MAX_FORGET = 100;` back in `grants.ts`: fails `ci/guards/limits.test.ts`,
  "platform/owner/src/grants.ts:102: MAX_FORGET is 100, in no row of the limits audit and not
  listed as no cap".
- The owner's step row back alone: fails `owner/guards/doors.test.ts`, "the door table is
  broken: grantForgetRevoked: the steps of no door".
- Review 6421978978's round: the refusal worded "only the owner lifts an MCP client's
  revoke, by" again fails `never lets the binder's forget lift an MCP revoke`, "expected 'only
  the owner lifts an MCP client's…' to be 'an MCP client's revoke ends only by …'";
  `#forget`'s held check off (`row.held < 0`) fails `never forgets a revoked row an agent or
  stamped work holds`, the delete trigger's refusal in place of the hold's; a revoke keeping its
  key's agents (`removeKeyAgents` commented out in `client-gone.ts`) fails the same test,
  "expected 1 to be +0".
- Review 6422160582's round: `#forget`'s receipt writing a session id (`session_id: "s"`)
  fails `forgets an API key's revoke at the binder's word that the key is deleted`, its receipt
  `['forgotten', …, 's']` against `['forgotten', …, null]`; the live bound's refusal naming
  another way out ("revoke one to free a place") fails `bounds the rows the owner sets at the
  owner's own change, never at a revoke`.
- The fence trigger's `MAX` taken out: not mutable. The trigger is in migration 1, and an
  applied migration whose text changed refuses to run, so every test fails before this one.

## Owed

None. The `limits` row stays owed on `limits-guard.md`'s two open cap lines, beside
`untangle/limits-literals`.
