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
3. **The one lift of an MCP revoke is named where the module says how a revoke ends**: the
   grants module's header says the owner lifts it by setting the grant again (`set`), which
   keeps its fence, and the row is forgotten only past the revoked bound. `forgetKey`'s doc and
   its refusal say the same: "only the owner lifts an MCP client's revoke, by setting its grant
   again".
4. **The proofs move, none is lost.** The eviction test now holds the fence it moves: exactly
   the forgotten revoke's time, a pre-revoke or unknown sign-in refused, a sign-in after it
   recorded `full`. The fence's newest-wins test deletes around the module. The held-row test
   goes through `grantForget` of a revoked API key a held registration holds. The door's own
   tests go: the session-only test, the 1-to-100 test and the three widening-proof entries.
5. **The `limits` row** stays owed on the four sibling lines in `limits-guard.md`'s Owed; its
   state names four caps and no longer this branch. No row changes state, so
   `commitments-table.md` decision 3's counts stand.

## As built

- `platform/contract/doors.json`, `platform/owner/doors.json`: the rows gone.
  `platform/contract/src/requests.ts`, `platform/owner/src/door-map.ts`: regenerated.
  `platform/contract/src/owner-doors.ts`: `Dropped = never`.
- `platform/owner/src/grants.ts`: `MAX_FORGET`, `forgetRevoked`, `ForgetRequest` and the
  `grantForgetRevoked` handler gone; the header, `forgetKey`'s doc and its refusal rewritten.
- `platform/owner/test/grants.test.ts`, `platform/owner/test/proofs.test.ts`: as decision 4.
- `openspec/changes/clean-sheet-platform/limits-audit.md`: the `MAX_FORGET` row gone.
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
- The fence trigger's `MAX` taken out: not mutable. The trigger is in migration 1, and an
  applied migration whose text changed refuses to run, so every test fails before this one.

## Owed

None. The `limits` row stays owed on `limits-guard.md`'s four open lines.
