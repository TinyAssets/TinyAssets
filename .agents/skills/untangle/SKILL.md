---
name: untangle
description: Find and remove hidden links, needless links, surplus and special cases, so a change lands in one place and nothing breaks unnoticed. Use when building, refactoring or reviewing any change in this repo, and when untangling a whole area.
---

# untangle

Untangle the code a change touches, or a whole area, and finish the job.

## How this project uses it

- **Every builder** runs step 2 on the code it touches and its callers before
  building, 3 and 4 while building, 5 on its diff before pushing. It fixes
  problems in scope and adds none: no shim, alias, copy of a value, one-caller
  parameter, test-only hook, optional binding or special case. A stale test,
  guard or rule never blocks a fix: change or delete it in the same PR. It is
  the PR's steward (the steward skill).
- **Admission.** Freeze the cutover backlog at the approved plan. Run
  `python3 scripts/cutover_backlog.py` on main. Pass `--baseline` the plan
  saved from the last approved scope to compare. Read linked work, including
  open decision items and commitments. Follow §10 order and explicit deferrals.
  Tie each PR to one existing outcome in its body. Add work only for founder
  direction, a required gate, a shared blocker or a demonstrated material risk
  to data, access, recovery, migration or uptime. Give the failure and exit
  test. Track additions separately from completions. Leave unrelated cleanup
  outside the release. Keep all gates and holds. Check changed evidence on
  integrated main, then use the authorized stage and canary before release.
- **The PR body** is the one document. Its **Untangle check** says what was
  found, fixed and left (and why), and that the diff adds none of the four kinds.
  Record only lasting choices and owed work in `docs/decisions/<log>/<pr>.md`.
  For each item left use a `- [ ]` naming its fix PR, branch or `live:` wait.
  Tick it on completion. Update existing task lines when applicable.
  `review_checks.py --untangle-check` allows the body before each push; edit it
  on the open PR, for CI.
- **Every reviewer**, whatever engine built the PR, follows `REVIEW.md`,
  which includes this skill. Review every head. Attack authorization, secrets,
  erasure, migrations, restore and delivery controls in depth. Target races
  and failure paths in queues, backups and billing. Check normal behavior
  against tests, mechanical changes for equivalence and evidence against
  deterministic checks. Keep the independent verdict and required CI for all.
- After merges, check for drift against open work in the affected paths and callers.
- CI is the one full run; a coordinator's prompt adds or drops no check this
  section names. Push a draft once it compiles, having run once only what the
  diff can break (the done-check: `docs/reference/executable-gates.md`), one
  mutation per declared change. Read only what applies.
- **Finish first.** Check active claims and open PR files before starting.
  Claim a PR on GitHub with role, session, head and time. Reread before acting.
  Earliest live claim wins. Release on completion or verified handoff.
  Every coordinator pass automatically reassign stale drafts per
  `docs/decisions/untangle-2026-11/stale-work.md` on main. A verified
  transfer changes the branch owner. Only the current owner may push.
  New work branches from main. Never stack. Target six unfinished PRs,
  cap at eight across all builders.
  Limit building to two per subscription, reviews to three total and fixes to two
  total. At capacity drain existing work, including fixes and shared blockers.
  Prioritize approved merges, findings, failed checks and oldest ready work.
- **Overlap.** A shared path alone blocks neither review nor landing.
  Compare edits, callers, contracts and live claims. Review stable heads
  in parallel. For conflicting changes, serialize writes and landing in
  dependency order, then live claim order, then oldest PR. Record the
  predecessor on the later PR. Only the later PR waits for that dependency.
  Before ready, recheck head, claims, dependencies, mergeability, CI and
  independent approval. Stop on unknowns or cycles and escalate to the coordinator.
  Reconcile on the later branch after its predecessor lands. A changed head
  needs fresh CI and review. Keep queue integration mandatory.
- An agent runs git only in worktrees it made; a reviewer reads the PR as git
  objects from its own worktree of `origin/main` and never runs its code (the
  peer-agents skill). On a shared host, heavy runs (`test:root`,
  `test:sizes`, `test:memory`, the deploy harness) take the host's run lock;
  a timeout under load is rerun under it, never a finding. When done, delete
  only what you wrote outside the repo, and your `node_modules`.
- A change bringing a measured time or size (a watchdog, budget, quota)
  within about 20% of its ceiling lands with its fix, or a reviewer blocks.
  CI is about 2.7x slower than a local host: a test past a third of its budget
  locally is near its ceiling. A test writing a full page of objects, or
  growing with each migration, is a size test: tag it `large`.

## 1. Scope

Check the change, its callers, comments and tests. Bound the search to this outcome and its dependencies.

## 2. List every problem

Don't change anything yet.

Go through the code asking one thing: **should these pieces change together?**
Write down every place the code gets the answer wrong, as in the example
below. There are three ways to get it wrong.

**Hidden links:** pieces that must change together, where the code doesn't show it.

- Copies of logic or values: change one and the others must change too, but nothing says so.
- A module that reads a global or file set by another module: change that module and this one breaks, but nothing shows it (self-contained code).
- A feature split across folders by layer, or related code in different folders: one change needs all of them, but the layout hides that (domain-driven code, colocation).
- A call order or convention callers just have to know: change it and callers break, but nothing warns them (explicit over implicit).

**Needless links:** pieces tied together that change for different reasons.

- Callers that depend on internals: the internals change for their own reasons, and the callers break anyway (encapsulation).
- Stable code that imports something more volatile: the stable code has to change whenever the volatile code does (dependency direction).
- A general function with a parameter only one workflow understands: the function has to change whenever that workflow does (caller vocabulary).
- A shallow module: its interface changes whenever its internals do, so its callers change with it (deep modules).

**Surplus:** pieces with no reason of their own to change.

- Wrappers: they only change when the thing they wrap does (pass-through wrappers).
- Extension points and config for things that never vary: nothing will ever change them (speculative generality).
- Dead code: nothing uses it, so nothing will ever need it to change.

Also write down every **special case**: code that exists for one situation
instead of following from how the system works. Each one is a requirement the
design never accounted for, so use them to work out what the system needs to be.

- An `if` for one value
- A parameter for a specific caller
- A swallowed exception
- A retry or sleep
- A disabled test

A test's sleep is one too: a test waits on an event it caused or a record it reads, a time bound is a liveness bound only, never raised, "has not happened" is read from a record, never an elapsed window, and time that must pass is the fake clock's.

## 3. Redesign from first principles

Work out the fixes as if the system had known today's requirements from the
start. Look for the one fix behind several problems, which often looks nothing
like them. Don't fix special cases one by one.

Ask the same thing of every fix, even one that looks better in the code: pieces
that change together end up together, pieces that don't aren't tied, and
everything depends on what changes less. Write each fix above the problems it
solves, as in the example.

## 4. Fix the scoped problems

Remove the special cases the redesign makes unnecessary, and keep the ones the
system still needs. Don't go looking for bugs separately. A structural fix may
fix some along the way, which is fine.

Comments:

- Comments that restate the implementation, like `// sort first so the binary search works`, only change when it does, so they have no reason of their own to change. Remove them, even if they're phrased as a why.
- Comments about something outside the code, like `// the proxy drops websockets, so we poll`, change when that does, and the code can't show it. Keep them.
- Comments that explain a workaround in the codebase, like `// wait 100ms because the cache isn't ready yet`, only change when the problem behind the workaround does. They go when the redesign removes that problem.

Tests, last, because they are your regression safety net. A test should fail on
a regression, and only then:

- Tests that repeat the implementation only change when it does, so they have no reason of their own to change. They check the same interpretation against itself, so remove them.
- Tests tied to internals break when the code changes but behavior doesn't, so they change for the wrong reason. Rewrite them to depend on behavior, which changes less.
- Tests that can't fail, whatever the code does, check nothing: remove them.

## 5. Check the outcome

Have subagents check the four kinds in scope. Stop when the outcome and
its regression checks hold, the diff adds none of the four, and all in-scope
findings are resolved or explicitly owed where allowed. Keep behavior apart
from intended changes, checked by CI's recorders (`ci/record.ts`). Repeat
only for affected code after a change or new evidence. The required §10
re-check and all existing obligations still apply.

## Decision records

Keep evidence on the PR. For a lasting decision, group the observed
problems under the fix that removes them, with paths and reasons.
