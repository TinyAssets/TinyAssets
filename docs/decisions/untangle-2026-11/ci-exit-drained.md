# ci-exit-drained as built (2026-12-20)

`runner-exit-drained.md` owes it: the ci kit's `record.ts`, `coverage.ts` and `window.ts`, and
the memory legs `gateway/memory/egress.mjs` and `owner/memory/leg.mjs`, print to a workflow's
log and end by `process.exit`, which drops what a pipe has not yet taken. This branch ends each
of them by the runner's `exitDrained`, and holds them with the exits guard.

## Research

### What each layer may import (`ci/kit/layers.ts`, held by `ci/guards/isolation.test.ts`)

- **The ci kit** (`platform/ci/**`, its guards and the wrangler module aside): the ci kit, the
  contract, `deploy/control.json` and `cutover.json`. Not the sandbox.
- **The memory legs** (`platform/<ws>/memory/**`, in the layer "a workspace's tests and memory
  legs"): `TESTS_MAY` (their own workspace, the contract, the source records, the ci kit but
  its guards), and what their workspace's other layers may (`inherits`): for the gateway and
  the owner, a Worker's source, which is its own `src/`, the contract and the records. Not the
  sandbox.
- **`exitDrained`'s callers today**: the runner's core (`hook-main.ts`), the runner, the
  probes, the template, the pause probe (the sandbox's tools) and the deploy kit, whose `may`
  names `sandbox/runner/core/exit.ts` alone (#6157). The device's runner reaches it through the
  core.
- **A place every one of them may import**: only the contract, which each layer lists. But the
  contract names none of the runtime's I/O: `process` is one of its banned names
  (`contract/guards/rules.ts`, held by `contract/guards/isolation.test.ts`), since every Worker
  runs it. An exit there would need an exception to that rule for one module.
- **The ci kit as the home**: the runner's core may not import it, and should not: the core
  ships, bundled into the sandbox's runner and the device's app, and the ci kit runs only in CI.
  A shipped module importing CI's tooling points the wrong way.
- **A new module of its own** (say `platform/exit/`): a new layer that each of seven layers'
  `may` lists, and every caller's import moved, for nothing the next point does not give.

So no single home is allowed today without breaking a rule. The smallest sound shape: the
helper stays where it is, and the ci kit's `may` and the memory legs' layer's `may` each gain
that one path, as the deploy kit's did. It imports nothing (`process` is Node's global), so the
path reaches nothing else of the core; the path is exact, never `core/**`. The ci kit and the
legs change often and the helper rarely, so the import points the right way. One helper, one
copy.

### How these files run

- Node runs them as they are, with type stripping: `node ci/record.ts check` (`record:check`),
  `node ci/coverage.ts`, `node --experimental-strip-types ci/window.ts`, `node ci/dry-run.ts`,
  `node memory/egress.mjs` and `node memory/leg.mjs` (`test:memory`). The legs already import
  `.ts` files of the ci kit by their extension, so they import `exit.ts` the same way. `exit.ts`
  has no import and no syntax Node cannot strip.
- `exitDrained` returns before the process ends; `process.exit` never does. So code that
  follows an exit today (a usage line before the arguments are used, `window.ts`'s refusal
  before its "may open" line) goes in an `else`, or it would run too.

### The exits guard's reach

The guard reads folders (`GUARDED`), so a command added there later is held too. It gains:

- `ci`, its guards and tests aside. Its exits: `record.ts`'s usage line and its end,
  `coverage.ts`'s usage line and its end, `window.ts`'s refusal, `dry-run.ts`'s usage line
  (exit 2, one line on stderr), all ended by `exitDrained` here; and `own-workerd.mjs`'s three,
  allowed in the table with their reasons: at a signal (a leg being stopped must not wait on a
  reader), and when workerd exits early or cannot start, from the child's handler mid-leg, at
  once so none of the leg's code runs on against ports that may answer for another process.
- Every workspace's `memory` folder (`*/memory/*`, as the layer names `<ws>/memory/**`): the
  two legs' ends. The other files there (`leg-workers.ts`, `baselines.mjs`, `probe.ts`) exit
  nowhere.

A test holds the reach to its users: every module that imports `core/exit.ts` is one the guard
reads, so the guard cannot be narrowed off a command that ends drained.

Checked against the intent: every one of these commands' output reaches its log whole, a lost
write is a failure, the drained exit is one function, and a bare exit coming back in any of
these folders fails CI.

## Decided

1. **`exitDrained` stays in the runner's core** (`sandbox/runner/core/exit.ts`); the ci kit's
   and the memory legs' layers may import that one path.
2. **Each owed site ends by `exitDrained`**: `record.ts`'s end, `coverage.ts`'s end,
   `window.ts`'s refusal, and each leg's failure. The usage lines of `record.ts`, `coverage.ts`
   and `dry-run.ts` too, so the files' every exit is one way.
3. **The exits guard reads the ci kit and every memory folder**; `own-workerd.mjs`'s three
   exits are in its table with their reasons; and every importer of `core/exit.ts` is held.
4. **`core/exit.test.ts` proves the drain**: a command writing 4 MiB to stdout and to stderr,
   then `exitDrained(0)`, read through pipes, arrives whole and exits 0. Before, the drain was
   proven only by the device's hook program's test, in the desktop's workspace.
