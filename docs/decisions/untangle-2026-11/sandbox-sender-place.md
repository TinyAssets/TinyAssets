# sandbox-sender-place as built (2026-12-10)

`untangle/sandbox-sender-place` (#6020): the PR `egress-held.md` owes. The sandbox's sender
leaves the runner's core for the sandbox's shell, the core's layer refuses any package but
Node's own, and the two tests review thread 4868840875 on #6015 asked for land with it. Built
from the `sandbox-sender-place` research (outside the repo), read on origin/main `f822116a1`;
main moved only in `desktop/test/root-trials.ts` before the build, which this PR does not touch.

## What it does

- **The move.** `platform/sandbox/runner/send.ts`, beside `forward.ts`, holds the sandbox's
  sender: the undici pool, `afresh`, `sent`, `transformRefusal`, `UNTRUSTED`,
  `TRANSFORM_STATUSES`, `trustedFetch`, `sendWith`, `TRUST_ENV`, `unreloaded` and
  `reloadTrust`, its code unchanged. It takes `failureOf` from `core/failure.ts` and the
  types from `core/send.ts`.
  - `core/send.ts` keeps only the core's vocabulary, `SendInit`, `Send` and `Fetch`, and
    imports nothing. The core and the device import only those, so their lines do not change.
  - Seven import lines change: `forward.ts`, `probes.ts`, `runner.ts`, `runner.test.ts`,
    `test/box.test.ts`, `test/harness.ts` and `test/sync-door.ts`.
  - `core/send.test.ts` is `runner/send.test.ts`, which the sandbox's `runner` vitest
    project collects (`runner/**/*.test.ts`), as `npm run test:root -w sandbox` runs it.
  - The forwarder's `trustedFetch` case leaves `core/forwarder.test.ts` for
    `runner/send.test.ts` ("the sandbox's forwarder, which sends by it"), so no core test
    takes the sandbox's sender. It now warms a connection, narrows the door and sends a CLI's
    call through `Forwarder.open` as `forward.ts` opens it. The forwarder test's `open`
    loses its `send` parameter, which only that case passed.
- **The guard.** The core's layer (`ci/kit/layers.ts`) gains a `packages` list: the Node
  modules its non-test files import today (`node:child_process`, `node:crypto`, `node:fs`,
  `node:http`, `node:path`, `node:sqlite`, `node:stream`, `node:zlib`). Before it, a missing
  list meant any package, which is how `undici` reached the core in #6015 with no guard
  failing. `ci/guards/isolation.test.ts` gains the case of a core file importing `undici`
  and `../send`, each refused, and its allowed core case takes `node:crypto`. The device
  runner's layer gains its own list the same way (Untangle, below).
- **The two owed tests**, in `runner/send.test.ts` on its local doors:
  - "lets go of the old pool's warmed connections after a verify failure": a connection
    warmed at one door, narrowed, then a verify failure at a TLS door; the door's next call
    opens a new connection, never the warmed one, and nothing is resent.
  - "makes one fresh pool for refusals at once, and closes none a resend went out on": two
    warmed connections refused at once; the door holds both resends until both are in, so
    both are open on one fresh pool; the next pair then reuses exactly those two.

## Mutations, each run once

The sender's by `node root-tests.mjs runner/send.test.ts` in `platform/sandbox`; the
guard's by `npx vitest run guards/isolation.test.ts` in `platform/ci`.

| Mutation | Killed by |
|---|---|
| Delete `afresh(used)` in the verify path | the warmed-connections test: `/events` on `[1, 2]` |
| Drop `afresh`'s `pool === used` guard | the refusals-at-once test: `/next` on `[4, 5]` |
| Close the current pool, not `used` | the refusals-at-once test: `/next` on `[4, 5]` |
| Drop the core layer's `packages` | the new isolation case: no `imports undici` |
| Leave `undici` in `core/send.ts` | the whole-tree isolation check |
| Drop the device runner layer's `packages` | the device isolation case: no `imports undici` |
| Drop "the runner" layer's `packages` | its isolation case: no `imports electron` |
| Drop "the probes" layer's `packages` | its isolation case: no `imports undici` |
| Drop "the template" layer's `packages` | its isolation case: no `imports undici` |
| Drop "the ci kit"'s declaration | the every-layer-states case, the whole-tree checks, `tsc` |
| "a Worker's source" `Unlisted` | its isolation case: no `imports undici` |
| "the owner Worker's entry" `Unlisted` | its isolation case: no `imports cloudflare:workers` |
| "the desktop app" `Unlisted` | its isolation case: no `imports undici` |
| "the device's install and helper" `Unlisted` | its isolation case: no `imports undici` |

## Measured

By the repo's own build functions (`desktop/build/runner.mjs` `build`, `sandbox/build/bundle.mjs`
`build`) and `wrangler deploy --dry-run`, before (main `39de8f774`) and after, on one host.

| Bundle | Before (bytes / gzip -9) | After (bytes / gzip -9) |
|---|---|---|
| device runner (`desktop/runner/main.ts`) | 768,324 / 196,121 | 768,324 / 196,121, same SHA |
| device helped runner, helper, installer | 770,440; 254,536; 442,535 | the same, same SHAs |
| sandbox runner (`runner.mjs`) | 1,326,220 / 304,462 | 1,326,215 / 304,459 |
| probes (`probes.mjs`) | 6,342,328 / 983,789 | 6,342,323 / 983,792 |
| sandbox Worker, dry run (upload / gzip) | 1447.10 / 340.14 KiB | 1447.10 / 340.15 KiB |

The device's four bundles are byte-identical, and none of their inputs is undici or
`runner/send.ts`. The sandbox runner and probes hold the same code (diffed): only esbuild's
path comment for the sender changes, and the probes' copy of the runner's digest. So their
SHAs, and the pair's tag, move. No size gate trips.

## Untangle

- Fixed, a needless link: the sandbox's sender sat in the core, which holds only what runs
  unchanged at every place (`runner-core.md`).
- Fixed, a missing guard: the core's layer allowed any package.
- Fixed, a needless link: a core test (`forwarder.test.ts`) took the sandbox's sender; its
  `open` helper's `send` parameter and `vi.restoreAllMocks` served that case alone.
- Fixed, a stale comment: `core/send.ts`'s `Fetch` said "the runtime's in the runner"; the
  sandbox's is its sender's.
- Kept: `test/sync-door.ts` sends by `sendWith`, so the core's `sync.test.ts` and the
  device's `fold.test.ts` and `device.test.ts` load undici (tests only, never a bundle). Its
  client is the sandbox's sync agent's, built as `runner.ts` builds it
  (`sendWith({ [SYNC_HEADER]: token })`), so the sync tests send through the sender a sync
  really goes by. The device's own send, Electron's `net.fetch`, does not run in a Node
  test, so its fold tests take the same stand-in client.
- Fixed, a missing guard (review 6276068106): the device runner's layer allowed any package
  too, so undici could have reached the device's bundle unseen. It gains a `packages` list
  of what its non-test files import today (`electron`, `node:child_process`, `node:crypto`,
  `node:events`, `node:fs`, `node:net`, `node:os`, `node:path`, `node:readline`,
  `node:stream`), and the isolation test a case refusing `undici` from a device runner file.
- Fixed, a missing guard that predates this PR (review 6276437702): "the runner", "the
  probes" and "the template" layers allowed any package too, so any could have been bundled
  into `runner.mjs` or `probes.mjs` unseen. Each gains a `packages` list of what its non-test
  files import today, `undici` in the runner's alone (`send.ts`), and the isolation test a
  case each refusing a package not its own.
- Fixed, the root of those three, a missing guard that predates this PR (review 6276516664):
  a layer could state no `packages` and so allow any, which each review found one more of.
  `Layer.packages` is now required (`ci/kit/layers.ts`): a list, or `Unlisted`
  (`{ unlisted: <why> }`) for a layer that ships nothing on its own. `tsc` refuses a layer
  that states neither, the checker (`imports.ts`) throws on one, and an isolation case names
  any. Every layer whose code ships gains a list of what its non-test files import today:
  - "a Worker's source": `@cloudflare/workers-oauth-provider`, `@earendil-works/pi-ai`,
    `@earendil-works/pi-codemode`, `@modelcontextprotocol/server`, `agents`,
    `cloudflare:workers`, `node:buffer`, `node:crypto`;
    - Corrected by untangle/worker-packages (`worker-packages.md`): one list let each Worker
      import another's packages (review 6276643532, thread 4869777805). Each Worker now has
      its own list in `also`, and the shared list is empty.
  - "the owner Worker's entry": none;
  - "the desktop app": `electron`, `node:crypto`, `node:events`, `node:fs`, `node:http`,
    `node:net`, `node:os`, `node:path`, `node:timers`, `node:url`;
  - "the device's install and helper" (the helper runs as root): `@sigstore/bundle`,
    `@sigstore/protobuf-specs`, `@sigstore/verify`, `node:buffer`, `node:child_process`,
    `node:crypto`, `node:fs`, `node:net`, `node:path`, `node:url`. From main's files; #6021,
    which touches the helper, meets this list when it merges main.
  - Each of those four gains an isolation case refusing a package not its own.
  - Left `Unlisted`, each with its reason in the table:
    - "the deploy kit": it runs in CI's deploy jobs and on a host, never shipped;
    - "the ci kit": it runs the tests and checks in CI, never shipped;
    - "the ci guards", "a workspace's guards", "a workspace's tests and memory legs", "the
      desktop app's tests" and "the device runner's tests": they are tests, never shipped;
    - "a workspace's tools": generators and builds, run at a build, never shipped;
    - "the repository's scripts": the repository's own tooling, run by hand or in CI;
    - "a workflow's inline module" (`INLINE`): a workflow step's own module, run in CI.
- Fact 17 retro-check: this guard would have refused #6015's `undici` import in
  `core/send.ts`. No open PR adds a package import under `runner/core/`.
- Added: none of the four kinds. No re-export from `core/send.ts`, which would be an alias.

## Owed

- [x] live: the next pair check (`sandbox-template.yml` mode `pair`) on `s17d0baa06d4a3de1`
  with this tree's runner and probes, whose digests this PR moves from the pair
  `…-r9ef1ccf89f4f3b4f-p874793b2014ac872`, passes every standing check; its record
  (`passed.json`, the run's `passed-json` artifact, and a "pair for" section in
  `template-pin.md`) lands in its own PR after this one merges. Nothing is claimed passed for
  the new digests until then.
  Passed, run 48512986328, job 149035718727 (main 743c4f4f3 at #6020's merge, 2026-12-10): every
  standing check, the `egress` sandbox's `edge`, `hold` and `held` among them; the pair
  `tinyassets-sandbox:s17d0baa06d4a3de1-r990e216b0d6db929-p7c7f8a4a7abaa8bd`, recorded in
  `template-pin.md` and `passed.json`.
