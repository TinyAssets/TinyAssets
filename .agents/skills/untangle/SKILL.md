---
name: untangle
description: Find and remove hidden links, needless links, surplus and special cases in code. Use when the founder asks for a cleanup or a refactor of a named area, and only then.
---

# untangle

Untangle the area the founder named, and finish the job. It is never a step of
another change, and never holds one.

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

Check the four kinds once in scope. Stop when the outcome holds and the diff
adds none of the four.

## Decision records

Keep evidence on the PR. For a lasting decision, group the observed
problems under the fix that removes them, with paths and reasons.
