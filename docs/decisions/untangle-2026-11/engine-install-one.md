# untangle/engine-install-one as built (2026-12-12)

The owed line of `device-install.md`: "One script-free install for every place". Built from
its research (Fact 14, 2026-12-10, its §6 code PR) on `main` at `442fc4d6f`, once #6022 merged.
Every place that installs an engine now installs it by the core's `installEngine`
(`sandbox/runner/core/install.ts`): the app's window, the protected install and the sandbox's
template. No place runs npm or an install script, so the build account is gone.

## The design, as built

- **How an engine runs at a place** is the install's input (`Runs`: uid, gid, PATH). The
  install's check of the CLI (`verify_argv`) runs as that user, on that PATH, in a home of its
  own given to that user and removed after, never as the installer's own process on
  `process.env`'s PATH. The window passes its own ids and the runner's PATH; the protected
  install passes the registered user and the install's own Node; the template passes the first
  run user (`ta-run-0`) and the image's Node.
- **Umask-proof:** every folder the install makes is made by `safeDirs` (its mode set on an
  open descriptor), and the marker by `safeWrite`, so a root umask of 077 makes the same tree.
  The protected install writes its whole tree on a umask of its own (022), the entry's too.
- **Root never walks a tree another user may write** (`fsafe.ts`): the check's home is given
  to its user, whose processes could swap a folder in it for a link mid-walk. So it is removed
  by `removedTree`: a folder this process owns entry by entry, one another user owns emptied by
  that user in a bounded child started in it (`find -delete`), then removed by `rmdir`. What
  that user may not remove stays, and the install is refused, the refusal naming the child's
  exit code or the signal that killed it, with its time and its bound, or that this process is
  not root and so emptied nothing (review 6314668738). The protected install removes a
  cut-short `<root>.next` the same way (found in review 6314447519).
- **`InstallRecord`**, the record's fields the install reads (id, `install`, `home_env`, `env`,
  `no_update`, the registry hosts), with `installRecord()` to pick them. `spawnBounded` moved
  to `core/spawn.ts`, `engineEnv`/`homeDirs` to `core/engine-env.ts`, and `HEARTBEAT_MS` to
  `contract/src/limits.ts`, so the install's closure holds no record, catalog, protocol or
  frames module.
- **The protected install** (`desktop/install/install.ts`) awaits `installEngine` for every
  npm record, each lock bundled in the installer (`LOCKS`), so a release carries no lock file.
  The tree is made root's after. The entry (`tinyassets-install.sh`) sets its own umask (022),
  makes its work folder 0700, and runs the installer's Node with `--use-env-proxy`.
- **The template** (`template/engines.ts`, bundled on its own by `build/bundle.mjs`
  `engines`, which `image.ts` imports and builds once a process, in-process) is staged as
  `install-engines.mjs` with `engines.json` (the spec's `InstallRecord`s) and the locks;
  `image.py` runs it as root, then removes what it was handed. The check runs on
  `<node prefix>/bin` first. The image's tag follows the install's code and those fields
  alone, never a model's change or the runner.
- **Deleted:** the build account (`BUILD_USER`, `buildAccount`, `asBuildAccount`,
  `sweepBuildAccount`), `CERTIFICATE` and `certificatesOf`, the desktop's own npm
  `installEngine`, the system table's `makeAccount`, `asAccount`, `endSession`, `openedPath`,
  `accountId`, `dsclId`, `freeSystemId` and `Ids`, the release's lock files (`lockFiles`),
  `lifecycle_scripts` in the records, schema and check, and the build account's trials.

## What the build settled past the research

- **The installer's entry needed its own umask:** `sudo` keeps a caller's 077, which made the
  install's folders 0700, so the registered user could not reach the engines to check them
  (the release 1 trial under a caller's 077 found `EACCES`). `umask 022` in the entry; a
  fourth umask defect beside the research's three. The marker's write was umask-masked too.
- **`HEARTBEAT_MS` moved to `limits.ts`** (now `lease.ts`'s: `image-limits-link.md`), so
  `spawn.ts` (the kill grace) need not import `frames.ts`. The install's check has its own
  bound (`VERIFY_MS`, 60 s).
- **The installer needs the user's gid**, so `main.ts` reads the account (`accountOf`); the
  Linux root trials add their users to the namespace's own `/etc/passwd`, which keeps the
  `/etc` overlay in `root.mjs`.
- **`desktop/test/engines.ts` keeps its PATH write:** the install no longer needs it, but its
  sign-in leg runs the CLI by `engineEnv`, which takes the process's PATH, as the app's host
  sets it for its runner.
- **`core/layout.ts` imports `./fsafe.ts` with its extension:** the desktop's scripts
  (`packaged.mjs`, the e2e tests, the release tools) load it in Node as it is, which resolves a
  specifier only as written; CI's Mac app jobs and desktop app leg found it.
  `desktop/guards/node.test.ts` now walks each `.mjs` and `.cjs` script's whole graph, by every
  import Node runs (`from`, `export ... from`, `import()`; no type-only one), and each relative
  specifier must name a file: read, not run, as the window fixture's modules import Electron
  (review 6314668738).
- **The image's install bundle was a second Node and esbuild each call** of `tag()` and
  `stage()` (review 6314447519): one in-process `buildSync`, kept for the process. The deploy
  guard "names the pair it deploys…" went from about 1.55 s to about 1.1-1.3 s alone.
- **The installer's Node said "EnvHttpProxyAgent is experimental"** on each run;
  `--disable-warning=UNDICI-EHPA` keeps that off the user's terminal.
- `image.ts`'s own lock-digest and bin-path checks went: the sources guard and
  `installEngine` hold both.

## How it was proved

- `core/install.test.ts`: the check runs as another uid on its PATH, in a home that uid owns;
  a CLI not naming its version is refused; a tree made under umask 077 is 0755/0644.
- `template.test.ts`: the new recipe; a core install change and a record's install field move
  the image's tag, a model's change does not; the engines' bundle carries no record, catalog,
  `served.ts`, protocol, frames or session.
- `core/install.test.ts` also: a home its user left, holding a folder only root may empty
  and a link out, is removed with that user's rights alone, and refused until it can be; the
  refusal names the emptying's exit code, the signal that killed it, or this process not
  being root.
- The Linux root trials: release 1 installs under a caller's umask 077 through a `CONNECT`
  proxy given by `HTTPS_PROXY` (`connect-proxy.ts`), every engine marked, root's, fetched by
  the proxy and run by the user naming its version; the stand-in install written under a umask
  of 077 is every folder 0755 and every file 0644 or 0755; a cut-short check home its user
  holds, with a folder only root may empty, stops the next install, root removing none of it.
  The macOS root trial runs its installer the same way (umask 077, the proxy) and every engine
  as the user.
- Each mutation was run once against its test and failed it (the PR body holds the table).

## Owed

- [x] The pin: `sandbox-template.yml mode=build` on this PR's merge commit, then
  `land/engine-install-one-pin`: the image tag, the runner and probes digests, `passed.json`
  byte for byte, `wrangler.jsonc` `E2B_TEMPLATE`, `platform.json` `forward.changes` naming the
  sandbox (`-f4`), and a section in `template-pin.md`.
  - Done 2026-12-12: run 49019052933 on 8ebbf09de built `tinyassets-sandbox:s8de6e430d45a5232`
    and passed every standing check, `door-probe` among them; the pin PR carries the tag, the
    pair (runner `3b00fde5f6d5ade7`, probes `d22a01a503fcbdd4`) and the fifth forward change.
- [x] ~~`live:` the next stage deploy's pair check on the new tag, the sandbox at 100% marked
  `-f4`, and the canary's full run `completed`.~~ Moved: `template-pin.md`'s section for
  s8de6e430d45a5232 owes it, as it owes each pin's live wait.
- [ ] `live:` the next `desktop-v<N>` release installs by the core on a real Mac, with no
  build account made (the macOS root trial in CI shows it until then).
- [ ] `live:` the one machine that ran `desktop-v1`'s installer may hold the old account; it is
  removed by hand, never by a special case in the installer: `sudo dscl . -delete
  /Users/tinyassets-build` then `sudo dscl . -delete /Groups/tinyassets-build` on macOS, or
  `sudo userdel tinyassets-build` on Linux.
