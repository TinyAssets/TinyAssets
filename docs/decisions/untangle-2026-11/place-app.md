# place-app as built (2026-12-01)

`untangle/place-app`, PL9 of ADR-040's placement block (`tasks.md` Step 5), its minimal cut
before the founder tries the stage as an ordinary user: the owner app (`platform/doors/app/`)
says where each run is and how it stands, lists the owner's computers with their state and
protection, moves a waiting run to another place, and offers a waiting run the owner's key.
ADR-040 holds the decisions; this file holds what the research found (Fact 14), the design
chosen from it, the words, and what is owed.

## Research on main fc4327f58

- **What the app had.** The run list (`runList`) and a run's status already carry its
  `place` (`runs.place`: `sandbox`, `device:<id>`, `main:<agent>`, null while it waits) and
  its `state` and `code` (`place-shapes.md`, `place-rule.md`). The app showed the state as its
  code word (`succeeded (exit)`), the engine, and a place only on the agent's preview line
  ("in your sandbox", `placeWords`), where a vendor's own agent's place was shown raw. Waits
  and an away run's ends had words (`WAITS`, `AWAY_ENDED`, `device-run.md`).
- **Your computers** (#5877, #5882, #5901): each paired computer's name, system, "on now",
  "last seen" or "not seen yet", and, when its report names an install that is not proven,
  why it holds none of the owner's rules. A proven install said nothing, so a protected
  computer and one never checked read the same.
- **"Move to…"** (ADR-040 decision 2): one of the owner's three choices that make a metered
  source acceptable, "that run, once"; the offer "this run, or whenever no plan can?" names
  it ("This run" is a "Move to…"); and a pull-only main agent, in no attended order, is reached
  by it. Decision 1: "A run is placed once, at admission, and never moved while it runs. Only
  the next input is placed again". No door moved a run.
- **Where a move could live.** The places table (decision 3) holds the owner's standing
  choices keyed by an agent's name; a run's id is no key of it, and an entry for one run would
  outlive the run, so every settle would have to clear it (a hidden link from the runs to the
  policy document) or it would sit there stale. A column on `runs` would hold it past a wait
  for room, but needs a migration, which #5905 (PL7, in review) also adds. A waiting run is
  re-admitted whole at its turn (`Runs.admit` with `waiting`, the lane's `#pass`): a move is
  that turn taken now, at the owner's word, with the owner's one-run choice in the rule. Once,
  now: nothing is stored.
- **The fallback** (`places.metered.fallback`, `fallback_agents`) is the policy document's,
  written whole by `policy/write` in the owner's session, which the app's Connected apps
  screen already does. A policy write rings every run held for a place (migration 38's
  trigger), so a run waiting with the offer starts at the lane's next pass once it is saved.
- **The second admitter.** With a move, the lane and the owner may both take one waiting run.
  `admit` with `waiting` updated the row `WHERE state = 'waiting'` and then took its input
  with `one()`, so the second taker failed with a bare error, which the lane would rethrow.
- **The main places.** On main the rule enumerates no `main_push` or `main_pull` place
  (`#pick`); #5905 adds the hand-off. A `main:<agent>` place is already in the CHECK, so the
  app shows it in words now, and "Move to" a vendor's own agent waits on #5905.

## Decided

1. **The place and the state in words** (`app.js` `placeWords`, `STATE_WORDS`), on the
   agent's run line, its preview lines and every row of Past runs (a "Where" column; the
   state's code, when it has one, in its words after it).
2. **Your computers** say "off now, last seen …" for one not on, and "Protected: your rules
   hold on it." for a proven install; the rest as before.
3. **One door, `runMove`** (caller `session`, as a policy write), `{ run_id, place?, key? }`:
   the owner's "Move to…" of one run that waits for a place (`Runs.movable`): its turn taken
   now (`Launcher.move`, the lane's own admission of a waiting run, `#launched`), the rule
   (`#pick`) given the one-run choice (`Moved`): its places only the one named (a place its
   name may use, `placement.ts` `mayUse`, the one check `orderFor` reads too; a client's run
   only the sandbox), and with `key`, a key acceptable for it after every plan, as a fallback
   is. It answers the run as it stands (its answer declares the `state`, `place` and `code`
   the app reads): placed and started, or waiting again, held as before, with nothing kept.
   Its check rides in the admission's unit (`write-gate.test.ts` names `launcher.move`). Refused `run_not_movable` for a run that runs or waits behind its
   conversation's live run (decision 1), and for a place the owner's settings do not let its
   name use.
4. **The app's "Move to…"** on a run that waits for a place: "Move to your computer" (while a
   computer is paired) and "Move to your TinyAssets sandbox", each the door with that place.
   A run that runs shows Stop only.
5. **The offer** on a run that waits for a place (`place_waiting`) while the owner has a key
   with models: "No plan you connected can run this now. Use your key for this run, or
   whenever no plan can?", with "This run" (the door, `key`), "Whenever no plan can, for
   <agent>" (`fallback_agents` gains the name) and "Whenever no plan can, for every agent"
   (`fallback` on), each written by the owner in their session.
6. **`admit` refuses a waiting run no longer waiting** (`conflict`), before anything is
   written: the lane's catch settles nothing for it (`refuseWaiting` sees it taken), and the
   owner's move says it.

**Against the intent.** The founder tries the product as an ordinary user: every word is the
app's plain one, and a run's place says whose machine it is on. A key still runs only by the
owner's choice, made in their own session: this run, or a fallback they save. The sandbox
stays the last place: a move to it is the owner's word for that run alone.

**Rejected.**

- **A move stored in the policy document** (`places.runs.<run_id>`): an entry keyed by what
  the table is not keyed by, outliving its run, cleared only by a hidden link from every
  settle.
- **A move stored on the run's row**: a migration racing #5905's, to keep a choice past a
  wait for room that the owner can simply make again when it frees.
- **Moving a running run** (the brief's "waiting or running"): ADR-040 decision 1 places a run
  once and never moves it while it runs, and its input is not kept once it starts
  (`run_inputs` is taken at admission), so nothing could be run again elsewhere. A running
  run shows Stop; its conversation's next input is placed afresh.
- **The app working out which places a name may use** (a copy of `orderFor`): the door holds
  the owner's settings and refuses a place they do not allow, in words.

## The words

| What | Words |
|---|---|
| `sandbox` | in your TinyAssets sandbox |
| `device:<id>` | on your computer (never its name, which the computer chose) |
| `main:<agent>` | on your AI app's agent |
| no place yet | not started yet (Past runs' "Where"; the run line says only its state) |
| `waiting`, `queued`, `running`, `away` | Waiting, Starting, Running, Paused |
| `succeeded`, `failed`, `unknown` | Done, Failed, Stopped, outcome unknown |
| a computer not on | off now, last seen … |
| a proven install | Protected: your rules hold on it. |

## Untangle

Fixed in scope: the app's place words, which showed a vendor's own agent's place raw; the
state shown as a code; a protected computer reading as one never checked; `orderFor`'s
inline allowed-places check, now `mayUse`, shared with the move; the second taker of a waiting
run failing with a bare error. The diff adds no shim, alias, copied value or special case: the
move is the lane's admission of a waiting run, its choice one argument of the rule.

## Owed

- [ ] "Move to" a vendor's own agent (`main_push`, `main_pull`), and the app naming which
  one: once the rule enumerates them (#5905, `untangle/place-unattended`), the app offers them
  as it offers your computer.
- [ ] After the cutover: the full overrides UI (an agent's `places`, `default_places`, the
  owner's orders), the vendors' own connects first and an API key second with the one
  question a key-only owner's connect asks, a pin shown apart ("Always use this key for this
  agent"), the fallback switch on its own, and the steer before a sandbox opens
  (`tasks.md` PL9's line, `untangle/place-app-2`).
