# place-app-moves as built (2026-12-13)

`untangle/place-app-moves`, PL9's last cut after `place-app-names.md`: the owner's app names the
AI app a move hands a waiting run to ("Move to your Claude agent"), from the rule that will
place it (ADR-040 decisions 2 and 4). ADR-040 holds the decisions; this file holds what the
research found (Fact 14), the design chosen from it, the words, and what is owed.

## Research on main 03651b73e

- **`movable` threw the place away.** `Runs.choices` (`owner/src/runs.ts`) ran `#pick` once per
  kind given that move and kept only whether it placed the run: `movable` was a list of kinds,
  so the app could say "Move to your AI app" and nothing more. `#pick` already returns the
  place (`main:<agent_id>` for a vendor's own agent), and `#appAt` already names a place's app
  (`RunHost.appOf`: the client's vendor as its sign-in knew it, `place-app-names.md` decision 2).
- **The contract** declares `movable` a bare array (`contract/doors.json`, `agentStatus` and
  `runMove`), as it declares every array: an item's shape changes neither it nor
  `requests.ts`. Every owner answer that carries it is `Launcher.chosen`'s.
- **The app's words** for a vendor's own agent were spelled inside `placeWords` alone.
- **Market leaders** (read 2026-12-13): Claude Code's "Continue in cloud" and "Open in >
  Terminal" (code.claude.com/docs/en/claude-code-on-the-web); Codex's "Work in > Cloud"
  (learn.chatgpt.com/docs/cloud). The hand-off names the surface the user knows, on the
  control itself.

## Decided

1. **`movable` is a list of moves** (`Choices`, `Move`): for each kind of place a move to it
   alone would place the run at now, `{ kind, place, app, app_verified }`: the kind the door
   takes, the place `#pick` chose given it, and that place's AI app (`#appAt`), null at any
   place but a vendor's own agent, or when its sign-in named none. One shape for every kind.
   `Runs.choices` builds it from the one `#pick` per kind it already ran: the name and the
   placing are one reading, and the rule is unchanged.
2. **A kind no move would place the run at is not listed** (as before): no button and no
   guessed app (Fact 8). A main place whose sign-in named no app carries `app: null`.
3. **The app words each move from its item** (`app.js` `runMoves`, `MOVES`): an AI app's
   button by `agentWords`, the words `placeWords` now uses too, so a run's place and its move
   are named alike. A button per move, the push agent's before the pull agent's; of two
   worded alike (two agents whose sign-ins named the same app, or none), only the first
   (`offered`, by the words the owner reads): the owner could not tell them apart (review
   6101's thread 4906604463, which found one AI app's button hiding a second app the answer
   named).
4. **The move still names a kind** (`runMove`'s `place`, unchanged): if what is there changed
   between the read and the click, the move's answer says where it went ("Moved: it runs on
   your <app> agent now.").
5. **The spec**: the owner-object requirement that holds `app` holds each move's too, with a
   scenario.

**Against the intent.** Direction 2: the name is `apps.json`'s, from the sign-in; no code names
a vendor. Direction 3: the app shows the door's answer in words. ADR-040 decision 4 holds:
naming is display, and `#pick` is untouched. Decision 2 holds: the move is the owner's one-run
choice.

**Rejected.** A second list beside `movable` keyed by kind (two lists kept in step); the app
working out the app from Connected apps (a second guess beside the rule); the move door taking
a `main:<id>` (a change of `runMove`'s arguments for a race its answer already reports); one
button for both main kinds (first built: it hid the pull agent's app when the push agent's
was another, review 6101); a button per main kind whatever its words (two worded alike would
read as two identical buttons).

## The words

| What | Words |
|---|---|
| a move to a vendor's own agent with its app | Move to your <app> agent |
| its app not verified | Move to your <app> agent (its own name, not verified) |
| no app named | Move to your AI app's agent |
| two moves worded alike | one button, the push agent's |
| a computer, the sandbox | Move to your computer, Move to your TinyAssets sandbox (unchanged) |

## Untangle

Fixed in scope: `choices` discarding the place `#pick` chose, now carried with its app; the
vendor's agent's words spelled in `placeWords` alone, now `agentWords`, which the move reads
too. The diff adds no shim, alias, copied value or special case: one `#pick` per kind names
and places, and every place is named by the one `#appAt`.

Found in review 6101 (thread 4906604463) and fixed here: one AI app's button for both main
kinds, so an owner whose push agent's sign-in named Claude and whose pull agent's named Muse
could not hand the run to Muse (decision 3).

## Owed

None.
