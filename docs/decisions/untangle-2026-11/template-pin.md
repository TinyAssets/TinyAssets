# template-pin as built (2026-11-28)

`land/template-pin`: the sandbox template moves from `s8661fc8113e20662` (#5752) to
`tinyassets-sandbox:sb31f0bce0edffd2a`, pi 1.6.0 with each engine's model arguments as written
(#5858). One founder-approved `sandbox-template.yml mode=build` on main f81d40aa6 (run
46112336531) built it and passed every standing check on throwaway sandboxes, the nine pi route
probes among them. `passed.json` is that run's `passed-json` artifact byte for byte, and
`sandbox/wrangler.jsonc` pins the tag. A moved pin adds a forward change naming the sandbox
(`deploy/guards/forward.test.ts`), so this is the first entry in `platform.json`
`forward.changes`.

## What the forward change does (Fact 14), read from `deploy/deploy.ts`

- **The next stage deploy** (`dark` or `routes`) tags the sandbox's version `-f1`
  (`versionFlags`). The version it serves now is tagged with no forward count (none was ever
  written before this entry; an untagged one counts as unknown, which goes at once too), so the
  sandbox goes to 100% at once, with no 0% step (`atOnce`). Its plan line ends "since the run's version
  is marked -f1 and its version before with none". The rollout record holds the sandbox's
  `forward: 1` and every other Worker's `0`.
- **A rollback of that run** goes callers first: the doors, then the owner, then the sandbox. It
  stops at the sandbox (`forwardOnly`). The doors and the owner go back. The sandbox stays on the
  run's version, and so do the Workers deployed before it (gateway, files, codemode), each named
  in the plan. If the owner is also forward-only in that run, only the doors go back. If the doors
  are (a secret the run sets on them, say), nothing goes back and the kit says "nothing can be
  rolled back". In every case the way out for what stays is to roll forward with a fix.
- **Later runs.** A run whose sandbox version before is already `-f1` is staged as usual (0%,
  then 100%). Its rollback can go back to an `-f1` version. Only going below this version is
  refused, and only by the kit: a rollback by hand (`checklist.md`) is not checked.
- **This is what the stage wants.** The pair check passed one combination: this image with this
  tree's runner and probes (`pairTag`). An older sandbox Worker would resume sandboxes created
  from this image with its own older runner and engine records, a combination no check passed.
  Refusing that rollback is right.
- **No gap that this change owes.** The other direction is a new Worker resuming a sandbox made
  from the old image. The stage owner has one. Its row records no template, so this Worker
  adopts its own runner where nothing is running and resumes it on the old image's engines. Moving
  an owner's sandbox to the pinned template is #5857 (`untangle/template-move`, open). Until then,
  the protocol rule covers the runner side (`template-move-protocol.md`), and pi's separate
  `--provider`/`--model` form runs on both 1.4.0 and 1.6.0 (#5858).

## Problems found (untangle step 2), with the fix above each

- **The deploy tests build their own forward list.** `deploy/guards/deploy.test.ts` loads the kit
  over a `platform.json` with no forward change (`TREE.platform`). A case about forward changes
  loads one with its own list (`kitOver`), the same way the stage host's cases load an identity.
  - The file read the tree's own list through `facts.ts` `FORWARD`. The first real entry made 15
    cases fail (dark, routes, stages, rollback) that are not about forward changes.
  - The forward rollback case faked `-f1` by editing the record and the tag by hand, so no kit run
    ever tagged, staged or recorded a forward count. It now runs the kit over a list that names
    the sandbox, and holds what this change does on the stage: the `-f1` tag, 100% at once, the
    record's counts, and a rollback that takes back the doors and owner, leaves the sandbox and
    its callees, and refuses a record whose count is not the tag's.
  - The stage loader called `doUnmock` on the identity, so every later load in the file saw the
    real host. `kitOver` sets both mocks on every load.
  - `FORWARD == forwardCounts(platform.forward.changes)` in the facts case duplicated
    `deploy/guards/forward.test.ts:64`. Under the fixture it only repeats `facts.ts`'s own
    expression over the mocked list, and `forward.test.ts:64` keeps the same check over the
    real tree, so the line goes.

## Left, with reasons

- `deploy/guards/canary.test.ts` uses the same `doUnmock` pattern, with one load and none after
  it, so nothing reads past it. Decided to keep it as it is.

## As built

- `platform/sandbox/template/passed.json`: run 46112336531's artifact, appended as entry 12.
  `platform/sandbox/wrangler.jsonc` sets `E2B_TEMPLATE` to `tinyassets-sandbox:sb31f0bce0edffd2a`.
- `platform/deploy/platform.json`: `forward.changes[0]`, `{workers: ["sandbox"]}`.
- `platform/deploy/guards/deploy.test.ts`: `TREE`, `kitOver`, and the forward case run over its
  own list.

## The pin before

- [x] live: the dark redeploy runs its pair check on this pin. Superseded: the pin moves to
  sb31f0bce0edffd2a, and the line below carries the wait.
- [x] live: the next stage deploy runs its pair check on sb31f0bce0edffd2a and deploys the
  sandbox at 100% at once, marked -f1. Superseded: the pin moves to s17d0baa06d4a3de1, and the
  section below carries the wait.

## The pin to s17d0baa06d4a3de1 (2026-12-07)

The loader moved to the system CA bundle (#5941, `runner-trust.md`), so the image's tag moved.
`sandbox-template.yml mode=build` on main 4b32a89f0 (run 47825964697) built
`tinyassets-sandbox:s17d0baa06d4a3de1` and passed every standing check, `door-probe` among them
(the shipped runner's post through E2B's proxy to the stage door, answered 401
`egress_token_unknown` in 353 ms). `passed.json` is that run's `passed-json` artifact byte for
byte; `sandbox/wrangler.jsonc` pins the tag; `platform.json` `forward.changes` gains the fourth
entry, naming the sandbox.

- [x] live: the next stage deploy runs its pair check on s17d0baa06d4a3de1 and deploys the
  sandbox at 100% at once, marked with its new forward count; the canary's full run then ends
  `completed`.
  - That count is 3: the sandbox's version is marked `-f3` (`facts.ts` `forwardCounts`: three
    of `platform.json`'s four `forward.changes` entries name the sandbox).
  - Met by stage deploy 48024760976 (2026-12-08): the pair check passed, the sandbox serves
    `7124c1e6436f-m8.2-f3` at 100%, and the full run passed (`answered on pi`).

## The pair for the forwarder (2026-12-07)

The door forwarder (#5950, `sandbox-door-forwarder.md`) moved the runner and its probes, not the
image, so the tag stays `s17d0baa06d4a3de1` and a new pair is due. `sandbox-template.yml
mode=build` on main a44b8d743 (run 47937474384) found E2B's ready build of the tag, built nothing,
and passed every standing check on it with this tree's runner and probes: the pair
`tinyassets-sandbox:s17d0baa06d4a3de1-r010507744b01f0ca-p14029e0e50a82528`. Each route probe
listed its MCP tools through the forwarder, and the door probe's forwarded leg answered.
`passed.json` is that run's `passed-json` artifact byte for byte. The pin and `forward.changes`
do not move; the live line above still holds the wait for the canary's full run.

## The pair for model fallbacks (2026-12-08)

Model fallbacks part 2 (#5958, `model-fallbacks-2.md`) moved the runner to protocol 8 and its
engine records, not the image, so the tag stays `s17d0baa06d4a3de1` and a new pair is due.
`sandbox-template.yml mode=build` on main 7ee917290 (run 48020412680) found E2B's ready build of
the tag, built nothing, and passed every standing check on it with this tree's runner and probes:
the pair `tinyassets-sandbox:s17d0baa06d4a3de1-r39fb95f384ef4cfe-pcd8a1c7487f03364`. All twelve
route probes answered and resumed, each listing its MCP tools; the door probe's forwarded leg
answered. `passed.json` is that run's `passed-json` artifact byte for byte. The pin and
`forward.changes` do not move; the live line above still holds the wait for the canary's full run.

## The pair for the egress probes and the resend (2026-12-10)

The egress probes (#6012) and the forwarder's resend (#6015, `egress-held.md`) moved the runner
and the probes, not the image, so the tag stays `s17d0baa06d4a3de1` and a new pair is due.
`sandbox-template.yml mode=pair` on main f822116a1 (run 48497362554, job 148982857100) passed
every standing check on the tag with this tree's runner and probes, the `egress` sandbox's
`edge`, `hold` and `held` among them: the pair
`tinyassets-sandbox:s17d0baa06d4a3de1-r9ef1ccf89f4f3b4f-p874793b2014ac872`. `passed.json` is
that run's `passed-json` artifact byte for byte. The pin and `forward.changes` do not move.

## The pair for the sender's place (2026-12-10)

Moving the sandbox's sender beside the forwarder (#6020, `sandbox-sender-place.md`) moved the
runner and the probes, not the image, so the tag stays `s17d0baa06d4a3de1` and a new pair is
due. `sandbox-template.yml mode=pair` on main 743c4f4f3 at #6020's merge (run 48512986328, job
149035718727) passed every standing check on the tag with this tree's runner and probes, the
`egress` sandbox's `edge`, `hold` and `held` among them (`held_ms` 672): the pair
`tinyassets-sandbox:s17d0baa06d4a3de1-r990e216b0d6db929-p7c7f8a4a7abaa8bd`. `passed.json` is
that run's `passed-json` artifact byte for byte. The pin and `forward.changes` do not move.

## The pin to s8de6e430d45a5232 (2026-12-12)

Every engine is installed by the core (#6032, `engine-install-one.md`), so the image's tag
moved. `sandbox-template.yml mode=build` on main 8ebbf09de (run 49019052933) built
`tinyassets-sandbox:s8de6e430d45a5232`, each engine installed and run as `ta-run-0`, and passed
every standing check: `door-probe` (706 ms, its forwarded leg 392 ms), three logins, the
`egress` sandbox's `edge`, `hold` and `held`, and all twelve route probes, each answered and
resumed. The pair is `tinyassets-sandbox:s8de6e430d45a5232-r3b00fde5f6d5ade7-pd22a01a503fcbdd4`.
`passed.json` is that run's `passed-json` artifact byte for byte; `sandbox/wrangler.jsonc` pins
the tag; `platform.json` `forward.changes` gains the fifth entry, naming the sandbox (`-f4`).

- [x] live: the next stage deploy runs its pair check on s8de6e430d45a5232 and deploys the
  sandbox at 100% at once, marked `-f4`; the canary's full run then ends `completed`. Done
  (run 49035968664: the pair passed its standing checks, the sandbox served at 100% at once as
  `-f4`, and the canary's full run passed on pi).

## The install's staging off `/tmp` (2026-12-13)

Claude Code's own temporary folder joined its record's `home_env` (#6047, `device-confine.md`
§10). The core's install reads `home_env`, so the image moved. `sandbox-template.yml
mode=build` on main 6c9582304 (run 49049745559, job 150875679197) failed at `[builder 11/13]`:
`Error: Cannot find module '/tmp/ta-install/install-engines.mjs'`.

**What the log shows.** Steps 1 to 5 were `CACHED` from #6032's build, step 5 being `COPY
install-engines.mjs /tmp/ta-install/install-engines.mjs`, whose bundle had not changed. Step 6
(`engines.json`, which holds the records' `home_env`) and every step after it ran fresh, on
step 5's layer restored from the cache. At step 11, the file step 5 had copied into `/tmp` was
not there. What the cached steps 2 to 4 left outside `/tmp` was: the Node under
`/usr/local` (step 2) ran the install and failed only to find its module. #6032's build
passed because it cached nothing, so steps 5 to 11 ran on one machine without a restore.

**What E2B says.** Each layer command (`.copy()`, `.run_cmd()`) makes a layer, cached by its
command and inputs and reused when they match "any previous build". A copy's files are cached
by their content (docs.e2b.dev/template/caching, read 2026-12-13). E2B documents nothing about
`/tmp` in a restored layer, and the build host's mount of it is not ours to read. The base
image is Debian (`e2bdev/base`, its history read from the registry). There `/tmp` may be a
tmpfs or cleaned at each boot. The Filesystem Hierarchy Standard leaves it so ("Programs must
not assume that any files or directories in `/tmp` are preserved between invocations"), and
promises that `/var/lib` keeps its files across reboots.

**The fix.** The install's staging folder moves to `/var/lib/ta-install` (`image.ts`
`install_dir`). It is still removed by the step that runs the install, so the image keeps
none of it. Nothing else in the recipe stages across layers: step 2 fetches, checks, unpacks
and removes Node's tarball in `/tmp` within its one command, and the loader is copied to its
own path. The recipe moves (`template.test.ts` `RECIPE`), and with it the tag, to
`tinyassets-sandbox:sf3784618f138a34a`. Steps 1 to 4 stay cached; steps 5 to 13 build fresh.

A build runs from `main` alone, so the pin follows it in a PR of its own:

- [x] ~~`sandbox-template.yml mode=build` on main at this fix's merge builds
  `sf3784618f138a34a` and passes its standing checks; its `passed-json` artifact, byte for
  byte, then the pin in `sandbox/wrangler.jsonc` and a sixth `forward.changes` entry naming
  the sandbox: `land/template-pin-claude-tmpdir`.~~ Built and pinned: "The pin to
  sf3784618f138a34a" below. The entry is the seventh in `forward.changes` and the fifth
  naming the sandbox, so the sandbox's mark is `-f5` (`facts.ts` `forwardCounts` counts the
  changes naming each Worker).

## The pin to sf3784618f138a34a (2026-12-13)

Claude Code's temp folder moved into its home (`CLAUDE_CODE_TMPDIR`, #6047,
`device-confine.md`) and the install's staging moved off `/tmp` (#6048, above), so the
image's tag moved. `sandbox-template.yml mode=build` on main 6a78f7e41 (run 49052680945)
built `tinyassets-sandbox:sf3784618f138a34a`, steps 1 to 4 cached and the rest fresh, and
passed every standing check: `door-probe` (554 ms, its forwarded leg 306 ms), three logins,
the `egress` sandbox's `edge`, `hold` and `held` (`held_ms` 714), and all twelve route
probes, each ok. The pair is
`tinyassets-sandbox:sf3784618f138a34a-r610e257e6bbe5c39-pf99caf47238b3ed8`. `passed.json` is
that run's `passed-json` artifact byte for byte; `sandbox/wrangler.jsonc` pins the tag;
`platform.json` `forward.changes` gains its seventh entry, the fifth naming the sandbox (`-f5`).

- [x] live: the next stage deploy runs its pair check on sf3784618f138a34a and deploys the
  sandbox at 100% at once, marked `-f5`; the canary's full run then ends `completed`. Done
  (run 49055498074 on main b81cc34f3: the pair passed its standing checks, the sandbox served
  at 100% at once as `-f5`, and the canary's full run passed on pi).

## The pair for the MCP leg (2026-12-13)

The route probe calling each record's MCP door tool (#6057, `probe-mcp-leg.md`) moved the runner
and the probes, not the image, so the tag stays `sf3784618f138a34a` and a new pair is due.
`sandbox-template.yml mode=pair` on main d0697b72f at #6057's merge (run 49073124450, job
150951026145) passed every standing check on the tag with this tree's runner and probes:
`door-probe` (536 ms, its forwarded leg 321 ms), three logins, the `egress` sandbox's `edge`,
`hold` and `held`, and all twelve route probes, each with `mcp: "answered"`: the pair
`tinyassets-sandbox:sf3784618f138a34a-r5051925e9c4ad9e3-p9aa6a4409e08819d`. `passed.json` is
that run's `passed-json` artifact byte for byte. The pin and `forward.changes` do not move.

## The pin to s3f36f8dae01ad1cd (2026-12-19)

`homeDirs` makes a home's temporary folder by `homeTmp` alone, and `engineEnv` tells every
engine's own command (sign-in, sign-out, status check, the install's check of its CLI) that
folder as `TMPDIR`, over the runner's own (#6142, `home-tmp-image.md`). Both are in the
image's install bundle, so the image's tag moved. `sandbox-template.yml mode=build` on main
805c57979 (run 50537846663) built `tinyassets-sandbox:s3f36f8dae01ad1cd` and passed every
standing check: `door-probe` (665 ms, its forwarded leg 199 ms), three logins, the `egress`
sandbox's `edge`, `hold` and `held` (`held_ms` 408), and all thirteen route probes (pi on an
owner's declared endpoint, #6120, the thirteenth), each ok with `mcp: "answered"`. The pair is
`tinyassets-sandbox:s3f36f8dae01ad1cd-r403b366539410f9d-p13adfb2dd8b0e23d`. `passed.json` is
that run's `passed-json` artifact byte for byte; `sandbox/wrangler.jsonc` pins the tag;
`platform.json` `forward.changes` gains its eighth entry, the sixth naming the sandbox (`-f6`).

- [x] live: the next stage deploy runs its pair check on s3f36f8dae01ad1cd and deploys the
  sandbox at 100% at once, marked `-f6`; the canary's full run then ends `completed`. Done
  (run 50550759829 on main 39382b672: the pair passed its standing checks, the sandbox served
  at 100% at once as `-f6`, and the canary's full run 50552208881 passed).

## The pin to s5b3331b3841fc566 (2026-12-20)

`fsafe.ts` `commit` lets its temp file go where its close or rename is refused, so the sync's
own `committed` went (#6149, `fsafe-commit-temp.md`), and the contract's frozen widths are
named as frozen bounds, their code caps removed (#6150, `limits-literals-frozen.md`). Both are
in the image's install bundle, so the image's tag moved. `sandbox-template.yml mode=build` on
main 303d1606f (run 50562968932) built `tinyassets-sandbox:s5b3331b3841fc566` and passed every
standing check: `door-probe` (485 ms, its forwarded leg 295 ms), three logins, the `egress`
sandbox's `edge`, `hold` and `held` (`held_ms` 505), and all thirteen route probes, each ok
with `mcp: "answered"`. The pair is
`tinyassets-sandbox:s5b3331b3841fc566-r16c189b37246ca15-pc733b5fecdd89240`. `passed.json` is
that run's `passed-json` artifact byte for byte; `sandbox/wrangler.jsonc` pins the tag;
`platform.json` `forward.changes` gains its ninth entry, the seventh naming the sandbox
(`-f7`).

- [x] live: the next stage deploy runs its pair check on s5b3331b3841fc566 and deploys the
  sandbox at 100% at once, marked `-f7`; the canary's full run then ends `completed`. Done
  (run 50565799182 on main 5c619ec26: the pair passed its standing checks, the sandbox served
  at 100% at once as `-f7`, and the canary's full run 50568786081 passed).

## The pin to s5a015cb6e45fe005 (2026-12-20)

The contract's literal caps are named or removed, each with its row or its Not caps kind
(#6153, `limits-literals-rest.md`, slice 1). The contract is in the image's install bundle,
so the image's tag moved. `sandbox-template.yml mode=build` on main 33580e163 (run
50580121913) built `tinyassets-sandbox:s5a015cb6e45fe005` and passed every standing check:
`door-probe` (440 ms, its forwarded leg 269 ms), three logins, the `egress` sandbox's `edge`,
`hold` and `held` (`held_ms` 765), and all thirteen route probes, each ok with
`mcp: "answered"`. The pair is
`tinyassets-sandbox:s5a015cb6e45fe005-rea28b46e7ff4f5bc-p3bbeebb1ea8a95d7`. `passed.json` is
that run's `passed-json` artifact byte for byte; `sandbox/wrangler.jsonc` pins the tag;
`platform.json` `forward.changes` gains its eleventh entry, the eighth naming the sandbox
(`-f8`).

- [x] live: the next stage deploy runs its pair check on s5a015cb6e45fe005 and deploys the
  sandbox at 100% at once, marked `-f8`; the canary's full run then ends `completed`. Done
  (run 50588253237 on main 1adc1be5b: the pair
  `tinyassets-sandbox:s5a015cb6e45fe005-r84790c460cfde88e-p584d2f81833db988`, its runner
  and probes both moved since the pin's pair, passed its standing checks; the sandbox served
  at 100% at once as `-f8`, and the canary's full run 50591739866 passed).

## The pin to s164a77ef7646403d (2026-12-26)

The install's literal caps are named or removed (#6169, `limits-literals-sandbox.md`), and the
image's install takes only what it reads of the contract (#6167, `image-limits-link.md`). Both
move the image's install bundle, so its tag moved; the stage deploy on main aee3cf818
(run 52011939336) stopped before deploying anything, its pinned template not this tree's image.
`sandbox-template.yml mode=build` on main aee3cf818 (run 52011888511) built
`tinyassets-sandbox:s164a77ef7646403d` and passed every standing check: `door-probe` (1071 ms,
its forwarded leg 429 ms), three logins, the `egress` sandbox's `edge`, `hold` and `held`
(`held_ms` 706), and all thirteen route probes, each ok with `mcp: "answered"`. The pair is
`tinyassets-sandbox:s164a77ef7646403d-r45e78ad4164a3f7e-p2586cee243324924`. `passed.json` is
that run's `passed-json` artifact byte for byte; `sandbox/wrangler.jsonc` pins the tag;
`platform.json` `forward.changes` gains its thirteenth entry, the ninth naming the sandbox
(`-f9`).

- [x] live: the next stage deploy runs its pair check on s164a77ef7646403d and deploys the
  sandbox at 100% at once, marked `-f9`; the canary's full run then ends `completed`. Done
  (run 52016709679 on main 84ea6e281: the pin's own pair
  `tinyassets-sandbox:s164a77ef7646403d-r45e78ad4164a3f7e-p2586cee243324924` passed its
  standing checks; the sandbox served at 100% at once as `-f9`, and the canary's full run
  52017430796 passed).
