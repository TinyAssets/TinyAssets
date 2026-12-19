# untangle/home-tmp-image as built (2026-12-19)

The owed line of `device-scratch.md`: "`homeDirs` makes the home's `tmp` by `homeTmp`, so the
folder's path is written once, landing with the image build it needs: a new recipe, the build
and the pin (`untangle/home-tmp-image`)." Built from the research (Fact 14, 2026-12-19, read
against `main` at `41cc0dc6e`), summed up below.

## What it answers

`homeTmp(home)` (`sandbox/runner/core/engine-env.ts`) named a home's temporary folder, but
`homeDirs`, which makes it, still spelled `join(home, "tmp")` itself. `homeDirs` is in the
image's install bundle, so the change moves the image, and the two had been left apart to
avoid a build. Reading the callers turned up a second gap in the same rule: what an engine's
own command is told its temporary folder is. A run's `invocation` set it to the home's, and so
did the device's `engineHomeEnv` (sign-in, sign-out, status check), but the sandbox's own
engine commands (status check, sign-in, sign-out, the route probe's sign-in, the install's
check of a CLI) ran on `engineEnv`, which passed on the runner's own `TMPDIR` (`RUN_BASICS`
holds it). So the rule "every command started in a home has its temporary folder there" held at
the device and not in the sandbox, and was written once per place.

## The design, as built

- **`homeDirs` makes `homeTmp(home)`** (`core/engine-env.ts`): the folder's path is written in
  `homeTmp` alone.
- **`engineEnv` sets `TMPDIR` to `homeTmp(home)`**, beside `HOME`, over the runner's own:
  every engine's own command at every place starts on its home's temporary folder, as a run
  does. The home and its `tmp` are the command's user's (`homeDirs` makes `tmp` 0700; the
  sandbox's run session and the install's `givenTo` give the home to the user its command
  runs as), so the folder it is told is one it may write.
- **The device's `engineHomeEnv` goes** (`desktop/runner/signins.ts`): it only added `TMPDIR`
  to `engineEnv`, so with that in `engineEnv` it was a pass-through. Its callers (`signin.ts`,
  `signins.ts`, `desktop/test/engines.ts`, `desktop/test/keychain-probe-macos.ts`) call
  `engineEnv`.
- **The recipe moves once for both.** `engineEnv` is in the install bundle too, so routing it
  later would have been a second paid build; both changes ride this one (Direction 5).
  `template.test.ts` `RECIPE` moves from `f0c211e6…` to `4efc0280…`, and the image's tag from
  `sf3784618f138a34a` (pinned) to `tinyassets-sandbox:s3f36f8dae01ad1cd`.
- **The build and the pin follow on `main`**, in a PR of their own, as every recipe change has
  (owed below).

## The research, in brief

- **The code** (cites at `41cc0dc6e`): `homeTmp` and `homeDirs` (`core/engine-env.ts:46-60`);
  `homeDirs`'s callers: the run session (`core/session.ts:194`), the install's check
  (`core/install.ts:591`) and the device's engine home (`desktop/runner/signins.ts:41`).
  `engineEnv` copies `RUN_BASICS` from the runner's environment (`core/engine-env.ts:23-28`),
  and `RUN_BASICS` holds `TMPDIR` (`sources/src/run-env.ts`, pinned by
  `sources/guards/sources.test.ts:722`). Its callers in the sandbox: the status check
  (`runner.ts:495`), sign-out and sign-in (`runner.ts:1983`, `runner.ts:2010`), the route
  probe's sign-in (`probes.ts:269`) and the install's check (`core/install.ts:594`). The device
  wrapped it as `engineHomeEnv` (`desktop/runner/signins.ts:51-53`), and a run's `invocation`
  sets `TMPDIR` itself (`core/engine.ts:469`).
- **What the image is** (`template/image.ts`): its tag is the digest of everything its build
  reads, the engines' install bundle (`build/bundle.mjs` `engines`, which carries
  `core/install.ts` and so `core/engine-env.ts`) among them. `sandbox/guards/template.test.ts`
  pins the recipe E2B's SDK would serialize (`RECIPE`): "A new recipe is a new image: a paid
  build, then the pin PR."
- **How the image is built and pinned.** `sandbox-template.yml` (`workflow_dispatch`, `mode:
  build | pair`) runs only on `refs/heads/main`, in the `production` environment, whose
  `E2B_API_KEY` a branch never reaches (`ci/guards/environment.test.ts`); its header says each
  run spends a build and sandbox-minutes and is founder-approved. `mode=build` builds the tree's
  tag when E2B has no ready build of it, runs the standing checks (door probe, logins, egress,
  route probes) on throwaway sandboxes, and uploads `passed.json` as the `passed-json`
  artifact. The pin is a separate `land:` PR: that artifact byte for byte as
  `template/passed.json`, `E2B_TEMPLATE` in `sandbox/wrangler.jsonc`, and a
  `deploy/platform.json` `forward.changes` entry naming the sandbox (`template-pin.md`).
- **How earlier recipe changes landed.** #6048 moved `RECIPE`, its log owing the build and pin;
  the build ran on main at its merge (run 49052680945) and #6051 pinned it. #6032 then #6037
  the same. Until the pin, the deploy kit plans and refuses an apply ("the pinned template ... is
  not this tree's image", `deploy/deploy.ts` `templateLater`/`templateReady`); deploys are
  dispatched by hand (`platform-deploy.yml`), so nothing runs into that refusal unasked.

## How it was proved

- `sandbox/runner/runner.test.ts` "makes every engine's home with the temporary folder its own
  commands are told, the user's alone, over what the runner's own says": for every served
  record, `homeDirs` then `engineEnv` with the runner's own `TMPDIR` set to a folder outside
  every home (`/the-runners-own-tmp`); `HOME` is the home, `TMPDIR` its `tmp`, and that folder
  is a directory, 0700. On `main` it fails: `claude-code: expected '/the-runners-own-tmp' to be
  '<home>/tmp'`.
- `desktop/runner/device.test.ts` "gives its sign-in, status check and sign-out the home's own
  temporary folder, as a run" holds the device's commands on `engineEnv` now.
- `sandbox/guards/template.test.ts` holds the new recipe.

Each mutation was applied with `sed`, run against its tests, and restored with `sed`:

| Mutation | Failed |
|---|---|
| `homeDirs` makes no `homeTmp` (`engine-env.ts`) | the new runner test (codex's `tmp` missing) |
| `engineEnv` sets no `TMPDIR` (`engine-env.ts`) | the new runner test; the device's temporary-folder test |
| `homeDirs` makes its `homeTmp` 0755 (`engine-env.ts`) | the new runner test |

The first run of the new test shared one home among the records and let the first and third
mutations pass: Claude Code's record names `{home}/tmp` in its `home_env`
(`CLAUDE_CODE_TMPDIR`), so its folder stood for every other record's. Each record now gets a
home of its own.

## Untangle check

- Found: a home's temporary folder's path written twice (`homeTmp`, and `homeDirs`'s own
  `join(home, "tmp")`). Fixed: `homeDirs` makes `homeTmp(home)`.
- Found: "an engine's own command's `TMPDIR` is its home's" written per place, the device's
  alone (`engineHomeEnv`), so the sandbox's own engine commands ran on the runner's
  `TMPDIR`. Fixed: `engineEnv` sets it; `engineHomeEnv` went with it.
- Found: `homeTmp`'s doc said `homeDirs` still spelled the path out, a note about a workaround
  this change removes. Fixed: it names who sets and makes the folder.
- Left: a run's `invocation` sets `TMPDIR` by `homeTmp` itself (`core/engine.ts`), not by
  `engineEnv`: a run's environment is its own allow-list (`sandboxEnv`, filled), not the
  record's variables, so the two builders share `homeTmp`, the one rule, and nothing more.
- Left: `RUN_BASICS` keeps `TMPDIR`: `sandboxEnv` inherits it for a run's allow-list, where
  `invocation` then overrides it, as `engineEnv` now does; it is the runner's own basic, not
  the home's.
- Left: Claude Code's record names its own temporary folder `{home}/tmp`
  (`CLAUDE_CODE_TMPDIR`, `sources/records/claude-code.json`), the same folder by its record's
  data. It is the vendor's own variable, and `homeDirs` makes whatever a record's `home_env`
  names, so it holds whatever `homeTmp` says; a placeholder for it would be a word of the
  records' vocabulary for one record.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook, optional
  binding or special case.

## Owed

- [x] ~~`sandbox-template.yml mode=build` on `main` at this PR's merge builds
  `tinyassets-sandbox:s3f36f8dae01ad1cd` and passes its standing checks, the logins and the
  install's check of each CLI now on the home's temporary folder; then its `passed-json`
  artifact, byte for byte, as `template/passed.json`'s new entry, the pin in
  `sandbox/wrangler.jsonc`, and an eighth `deploy/platform.json` `forward.changes` entry naming
  the sandbox (its sixth, so `-f6`), in `template-pin.md`'s section for it (`land/template-pin-home-tmp`). The build
  runs on `main` alone with the `production` environment's E2B key, and spends: a
  founder-approved dispatch.~~ Built and pinned: `template-pin.md`, "The pin to
  s3f36f8dae01ad1cd" (run 50537846663, the eighth entry, `-f6`).
