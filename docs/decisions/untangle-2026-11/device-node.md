# untangle/device-node as built (2026-12-09)

PR C of the device-install research (read from `main` at `ce8170b33`, Fact 14): the desktop
app carries the release's own pinned Node, its `RunAsNode` fuse goes off, and every engine a
device runner starts by `#!/usr/bin/env node` runs on that Node, from either starter. It runs
in parallel with `untangle/device-install` (PR A, engines installed in the app), which owns the
engines' install and the runner fetched by digest.

## The design, from the research (§4)

- **One pin for both Nodes:** `install/runtime.ts` `NODE_RELEASE` (v22.23.5), the protected
  install's, so a device runs one Node whichever mode it is in.
- **Where:** `TinyAssets.app/Contents/Helpers/node`, Apple's place for a helper tool (Apple,
  "Placing content in a bundle"); a folder holding `node` alone, so it can go first on a PATH.
- **Signed** with the protected install's runtime entitlements (`install/system.ts`
  `RUNTIME_ENTITLEMENTS`: V8's three, no `get-task-allow`), never the app's.
- **`layout.node`** is that Node, handed by the app's host in the runner's `open`; the helped
  runner's is the install's `runtime/node`, the Node it runs on, as before. No
  `ELECTRON_RUN_AS_NODE` anywhere.
- **The engines' `node`** (the research's §4.3 defect, fixed here, Fact 17): the runner's PATH
  is the Node's folder, then the system's own folders, set by both starters. Before, an app
  opened in Finder had launchd's PATH, where macOS has no `node`, so Codex, Gemini and pi could
  not start; and the helped runner's PATH began with `/usr/local/bin`, which Homebrew gives an
  Intel Mac's user to write, so a ruled run of theirs started a `node` any process of the
  user's could replace. So a device run sees the system's own tools alone, never
  `/opt/homebrew/bin` or `/usr/local/bin`, even when the app is opened from a terminal or the
  tree.
- **`RunAsNode: false`** in `build/mac.mjs` `FUSES`.

## As built

- `app/runner-bundle.ts`: `runnerAt` names the Node beside the runner's bundle, `APP_NODE`
  (`Helpers/node`, from `Contents/`) in a packaged app and `TREE_NODE` (`out/bin/node`) in a
  run from the tree, so there is no dev special case: the tree runs the release's Node too.
- `build/node.mjs` `placeNode`: the pinned tarball fetched and checked against its pinned size
  and SHA-256 (`runtime.ts` `pinnedNodeTarball`, which the root trials now use too, in place of
  their two copies of that fetch), its `bin/node` alone unpacked. `build/package.mjs` places it
  in `Contents/Helpers/` beside the fuse flip; `build/runner.mjs` (`npm run build:runner`)
  places it in `out/bin/`, fetching it again only when the one there does not answer the pinned
  version, as after a new pin.
- `build/mac.mjs` `OWN_ENTITLEMENTS`: code signed with entitlements of its own, by path, whatever
  the kind; `build/sign-app.mjs` signs it so, and refuses an entry whose code is not in the app.
  The entitlements file is written by `install/system.ts` `entitlementsPlist(keys)`, which the
  signer had a copy of.
- `install/env.ts` `runnerPath(node)`: the runner's PATH, one place, which the app's host
  (`app/runner-host.ts`, the utility process's `env`) and the helper (`helper/helper.ts`
  `runnerEnv`, its spawn's `env`) both set. A Node in a folder whose name holds a `:` is refused
  loudly, since no PATH can name it: the app's host then starts no runner and logs why, and the
  app runs on.
- `runner/layout.ts` `deviceLayout(folder, node, engines?)`: `node` is `[node]`.
- `ci/kit/layers.ts`: the app may take `runnerPath`; the desktop's build may take the Node's
  pin (`NODE_RELEASE`), its fetch and the runtime's entitlements, and `APP_NODE`/`TREE_NODE`.

### Electron with `RunAsNode` off

Electron 45.3.2's `docs/tutorial/fuses.md` (read on GitHub at `v45.3.2`, not run): "With this
fuse disabled, `child_process.fork` throws, as it depends on this environment variable to
function. Instead, we recommend that you use Utility Processes". The app starts its runner by
`utilityProcess.fork` (`app/runner-host.ts`), and nothing in `app/`, `runner/`, `helper/`,
`install/` or the runner's core calls `child_process.fork` (the one `fork` under
`sandbox/runner/core` is a test's, in Node). The package check's launch proves it on both Macs.

### The pin and nodejs.org's signature (the research's PGP gap)

The protected install checks Node by its pinned SHA-256 alone, at build and at install
(`tinyassets-install.sh`, `install/main.ts`), and the pins live in reviewed code; nothing
verifies a PGP signature at run time, and this PR adds no step that would (no new dependency,
no keyring to keep: Direction 6). The pin is what is checked, once, when it is set. So this PR
checked the current pin: `SHASUMS256.txt.asc` for v22.23.5, verified with gpg against
`nodejs/release-keys`' `gpg/pubring.kbx` (2026-12-09): a good signature, made 2026-11-11, by
key `5BE8 A3F6 C8A5 C01D 106C 0AD8 20B1 A390 B168 D356` (Antoine du Hamel), and its four lines
for `darwin-arm64`, `darwin-x64`, `linux-x64` and `linux-arm64` are exactly
`NODE_RELEASE.sha256`. A pin bump does the same and records its fingerprint here.

## What the checks prove

The package check (`platform-desktop-package.yml`, both Macs) gains three steps:

6. `runtime`: `Contents/Helpers/node` says `NODE_RELEASE.version`, its signature has the
   hardened runtime (`runtimeOpen`) and exactly `RUNTIME_ENTITLEMENTS`;
7. `as-node-off`: the app's binary started with `ELECTRON_RUN_AS_NODE=1 … -e <script>` on a
   new home starts as the app (it takes its instance lock) and never prints the script's mark
   (corrected: since `untangle/device-install-macos-signed` the app takes no argument, so it
   starts as the app, refuses them and exits 1, saying why, and never prints the mark, which
   its script makes only at run time; and its binary runs only as launchd starts it, so the
   check opens it by `open --env ELECTRON_RUN_AS_NODE=1 … --args -e <script>`);
8. `engines`: each engine's lock installed by npm (scripts off), and each whose CLI starts by
   `#!/usr/bin/env node` runs its `verify_argv` on launchd's PATH as the host replaces it
   (`runnerPath` of the app's Node) and says its record's version: Codex, Gemini and pi.
   Claude Code's CLI is native (its stub, unplaced with scripts off, is passed over).

Step 2 reads `RunAsNode` off with the other fuses. `test/app.e2e.mjs` runs the hook program on
the tree's pinned Node, which answers as Node does. `runner/host.test.ts`: the runner is forked
on `runnerPath` of its Node and handed it at `open`, and none starts while the Node is missing.
`test/root-macos.ts`: Codex runs as the user on the helper's `runnerEnv`, on the install's
Node, while a `node` planted in `/usr/local/bin` never runs.

### What the runs showed

- On both Macs, the packaged Node said `v22.23.5` with `flags=0x10002(adhoc,runtime)` and the
  three runtime entitlements; the binary started as Node took its lock as the app and ran no
  script; Codex (`codex-cli 0.166.0`), Gemini (`0.66.0`) and pi (`1.6.0`) ran on it from
  launchd's PATH, Gemini without its optional native builds, as the research inferred. The
  macOS root trial's Codex ran on the install's runtime, the planted `node` unrun.
- Signed with the app's entitlements alone (`allow-jit`), the Node still ran every engine: only
  step 6 tells the two signatures apart.
- Mutations, each run once: `RunAsNode` left on fails step 7 ("the app exited (0) before it
  made its lock: the app's binary ran this as Node"); the Node signed with the kind's
  entitlements fails step 6; the runner's PATH without the Node's folder fails step 8 ("env:
  node: No such file or directory"); all on both Macs. `/usr/local/bin` back first on the
  helper's runner PATH fails the macOS root trial (the planted `node` ran). The host forking
  the runner without `runnerPath` fails `runner/host.test.ts`, and so does the host calling
  `runnerPath` unguarded on a Node whose folder holds a `:` (it threw out of `#follow`).

## Owed

- [x] Step 8 installs the engines by npm, as nothing else installs them on a Mac yet: once
  the script-free install lands, the step installs them by it instead
  (`untangle/device-install`). Done in #6007: `desktop/test/engines.mjs --packaged`, the
  runner's core install, each engine run on the app's Node (`device-install.md`).
- [ ] From the `desktop-v<N>` app opened in Finder on the founder's Mac, a Codex run placed on
  that computer starts its CLI on the app's Node (`live:` the founder's first Codex run on a
  device, after `untangle/device-signin`).

## Sources (read 2026-12-09)

- Electron `v45.3.2`: `docs/tutorial/fuses.md`, `docs/api/utility-process.md`.
- Node: https://nodejs.org/dist/v22.23.5/SHASUMS256.txt and `.asc`;
  https://github.com/nodejs/release-keys `gpg/pubring.kbx`.
- Apple: "Placing content in a bundle"
  (https://developer.apple.com/documentation/bundleresources/placing-content-in-a-bundle).
