# runner-protocol-7 as built (2026-12-07)

`untangle/runner-protocol-7`: the expand step of runner protocol 7, split out of
`untangle/sandbox-door-forwarder`, as `template-move-protocol.md` split protocol 6's out of #5857.

## Why

The sandbox's door forwarder (`door-forwarder.md`, owed) is one detached process per sandbox,
`ta-runner forward`, as root. That is a new command the runner takes. Every protocol record names
each command its runner takes (`state-format.test.ts` "names every command the runner takes"),
and a record never changes once recorded, so the runner that takes `forward` speaks a new
protocol, 7.

The protocol rule (`sandbox/runner/state-format.ts`) ships such a change in two deploys while a run
can live across one, and the stage owner has a sandbox, so it can. The deploy kit holds the rule
(`deploy/handed.ts`): it refuses a tree whose runner speaks a protocol the serving sandbox Worker
does not. So a Worker speaking 7 deploys first, by itself.

## As built

- `sandbox/runner/protocol.json` records protocol 7: protocol 6's record with one more command,
  `forward`. Its exit codes, paths, documents, answers and `relayed` reads are 6's, unchanged.
  Its pin is in `state-format.test.ts`.
- `sandbox/runner/speaks.json`: the Worker speaks 5, 6 and 7. The runner stays on 6
  (`runner-speaks.json`), and nothing sends or takes `forward` yet.
- A Worker speaking 7 to a runner of 7 sends it only what it sends a runner of 6, which 7 takes
  alike. `forward` is the runner's own, never the Worker's. So a rollback of #5950's deploy lands
  on this Worker, which speaks protocol 7, the protocol of the runner a run living across it was
  started on.

## Problems found (untangle step 2)

None in scope. The new command is the forwarder's own and has no reason to touch the Worker's
commands, documents or answers.

## Owed

- [x] untangle/sandbox-door-forwarder: the runner speaks protocol 7 (`runner-speaks.json`), taking
  `forward`, and the Worker speaks 6 and 7, dropping 5; it lands once this has deployed.
  - #5950: `runner-speaks.json` is 7 and `speaks.json` is `[6, 7]`; it lands after this Worker's
    stage deploy, run 47930878050.
