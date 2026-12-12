# untangle/device-signin-macos-store as built (2026-12-12)

`untangle/device-signin-macos-store`, owed by `device-install-helper-signin.md`: on a keychain
Mac the app's own runner kept no Claude Code sign-in. The research came first (Fact 14), read
from `main` at `815e8b52a` and #6040's head `c362fc803`; its sources are below.

## The research, in brief

- **Why it failed.** Each engine runs with `HOME` its engine home (`engineEnv`). A keychain's
  search list and default are per-home preferences, so with that `HOME` the user's own Aqua
  session (contexts J, A and G of the `keychain-probe` job) sees the System keychain alone and
  **no default keychain**. A keychain write with no default, where UI can show, blocks on a
  system popup nobody answers in CI; Gemini CLI's own source says so ("Probing via the
  `security` CLI avoids a blocking OS-level popup that occurs when calling @github/keytar
  without a configured keychain"). Claude Code 2.1.309 gives up past its 2000 ms `security`
  bound and skips the write, with no file fallback, so its sign-in landed nowhere. Under the
  helper's daemon (D) the default is the System keychain, which the user cannot write: the
  write is refused at once (195, `errSecWrPerm`) and Claude Code takes its documented fallback,
  `.credentials.json` (0600) under `CLAUDE_CONFIG_DIR`.
- **No switch forces Claude Code's file store.** Its docs ("Credential management", the
  environment variables, the docs' own search for `keychain`) and changelog to 2.1.346 name
  none; the file is what it writes "when the Keychain rejects the write". Codex already pins
  its file store as record data (`cli_auth_credentials_store="file"`); Gemini's keychain module
  is not built and it has no device sign-in; pi keeps `auth.json` alone. So Claude Code is the
  one engine whose macOS sign-in depends on the keychain, and the only one with no switch.
- **The options.** (a) a documented setting: none exists for Claude Code. (b) a keychain file
  per home: a password TinyAssets must keep and feed to `unlock-keychain`, more calls that can
  hang, and one confinement denies. (c) the real `HOME` with only `CLAUDE_CONFIG_DIR` moved:
  breaks the core's "a run's HOME is its engine home", reaches the user's dotfiles, and puts
  the sign-in in the login keychain where every run as the user can read it. (d) a helper-like
  process for keychain mode: heavier, and the runs still need the store. (f) a long-lived
  token: TinyAssets would carry a vendor credential, losing connectors and Remote Control.
  (g) confinement's securityd denial alone: unproven, and it would make keychain mode wait.
- **Chosen, (e): give every engine home the view D already has.** Its default keychain, in
  its own preference domain, is the System keychain (`security default-keychain -d user -s
  /Library/Keychains/System.keychain`, run with `HOME` that home). A CLI's read there answers
  "not found" (44) at once and its write is refused (195) at once, so each CLI keeps its own
  documented file store, as in D. It is one property of the macOS place, the same for every
  engine: no engine code, flag, credential or timing dependency (Direction 2). It also gives
  keychain mode, the protected install and Linux one store,
  `{home}/.claude/.credentials.json`, the path Claude Code's record's `secret_paths` already
  names, so a device that changes mode no longer signs in again.
- **The risk the probe guards.** If `security` wrote the user's real preference domain
  instead of the home's, the step would replace the user's own default keychain. The probe
  asserts the real search list and default unchanged in each context.
- **Founder questions: none.** No spending, nothing irreversible on real data, no outward
  act. The sign-in stays a 0600 file in a 0700 tree, as the vendor documents whenever its
  keychain refuses, as D already does, and as Linux and the sandbox do.

## The design, as built

- **The data** (`install/system.ts`): each system's entry names `homeKeychain`, the view a
  home gets, beside `terminal`: macOS's is the System keychain and the two commands that read
  and set a home's default (`/usr/bin/security default-keychain -d user`, then `-s` the
  keychain); Linux's is null.
- **The step** (`runner/signins.ts` `homeKeychain`): reads the home's default with `HOME` the
  home its whole environment (each command names `security` by its path), and sets it only when it names another or none. Each call is
  bounded by `COMMAND_MS`; a call that cannot start, outlasts its bound, or a set that exits
  non-zero throws, naming the home and the command, so the home takes no run (Fact 8). It
  never adds, finds or deletes an item.
- **Two places a device makes a home:** `engineHome`, after its folders, which every vendor
  home's caller reaches (a run, a sign-in, a sign-out, a status check, the probe); and
  `DeviceRun.#keyRun`, after the core's `makeHome`, so a key run's CLI never meets the popup
  either. The core's `makeHome` and the sandbox are unchanged.
- **The rule, reworded:** nothing of TinyAssets touches a keychain item with `HOME` an engine
  home; the device sets only that home's default keychain (`layout.ts` `engineHomeName`,
  `device-runner.md` §2, `device-shell.md` §5).

## What the build settled past the research

- **The step runs in place, synchronously** (`spawnSync`), so `engineHome` stays a plain call
  and none of its callers changes. `signIn` needs that: its start runs before its first await
  so a cancel or a code finds its CLI, which an awaited step would break. The cost is that a
  `security` call that hangs holds the runner for up to its bound (`COMMAND_MS`, the lease's
  TTL, past which the run is lost anyway) before the home fails loudly; the probe asserts the
  step ends within 2000 ms on every Mac.
- **A read that exits non-zero is not a failure.** A fresh home has no default, and
  `security` says so by exiting 1; the step then sets it. Only the set's exit decides.
- **Each probe context sets its own view.** The engine home is the same in every context,
  so each child first removes the home's `Library/Preferences` (the probe's own throwaway
  home) and records the file names the step leaves there.
- **The second write.** The probe's second `claude mcp add` (another server) must add an
  entry to the same file, read as each top-level key's count of entries, never their names
  or values.

## The probe

`desktop/test/keychain-probe-macos.ts`, the `keychain-probe` job of
`platform-desktop-macos.yml` on `macos-15`, `macos-15-intel` and `macos-26`, now also run by a
change to `runner/run.ts`. D, J, A and G (where `gui/<uid>` exists) each fail the job unless:

1. the view's step ends within 2000 ms, and the engine home's default is then the System
   keychain;
2. the user's real search list and default keychain are as they were before the child ran;
3. every `security` call returns within 2000 ms; a raw add with `HOME` the engine home is
   refused (195) and its find gives 44;
4. Claude Code's write, and a second, land in `.credentials.json` (0600), the second adding
   to the first, with no `Claude Code-credentials-<hash>` item with either `HOME` (44);
5. `claude auth status` answers signed out within `COMMAND_MS`, and the login shows its page
   and ends at its cancel, nothing of it left.

Recorded only: how many `SecurityAgent` processes ran before and after the raw item and each
write, a witness that no popup was raised. D also keeps its check of the user's login
keychain, searched in the job's session.

**C, recorded for `untangle/device-confine`:** J's raw item, Claude Code's two writes and
removes, and its status check, each run under `sandbox-exec -p '(version 1)(allow
default)(deny mach-lookup (global-name "com.apple.SecurityServer"))'`, the view set unconfined
first as the device sets it. Its record holds each `security` exit and time, and where the two
writes landed: the measured answer to whether a profile may deny securityd without breaking
Claude Code's writes (Claude Code skips a write after a read that exits other than 44 or 36).

## How it was proved

- `runner/signins.test.ts` (Linux): the system table's view (macOS's commands, Linux's none);
  and `engineHome` on a stand-in `security` that keeps a home's default in that home: set
  where none is, with `HOME` the home its whole environment, only read once set, set again
  where another is, and a refused set or a command that cannot start failing the home with
  its reason. On Linux no call is made.
- The probe, above, on CI's three Macs.
- Each mutation was run once against its test and failed it (the PR's body holds the table).

## Owed

- [ ] `untangle/device-confine` takes context C's record for its profile's securityd stance
  (its research's §1 and §6, "Keychain choice": the file everywhere, securityd denied only if
  C shows Claude Code's writes still land): `untangle/device-confine`.

The live step stays the founder's, owed in `device-signin.md` (`live:` the founder's first
device sign-in), now expected to pass for Claude Code on a keychain Mac.

## Sources (read 2026-12-12)

- Claude Code: https://code.claude.com/docs/en/authentication (Credential management),
  https://code.claude.com/docs/en/env-vars, https://code.claude.com/docs/en/troubleshoot-install,
  https://code.claude.com/docs/en/self-hosted-environments-testing,
  https://code.claude.com/docs/en/settings-reference, the docs' search for `keychain`, and
  anthropics/claude-code `CHANGELOG.md` to 2.1.346.
- openai/codex `rust-v0.166.0`: `codex-rs/config/src/types.rs`; the Codex config reference.
- google-gemini/gemini-cli `v0.66.0`: `packages/core/src/services/keychainService.ts`,
  `packages/core/src/mcp/token-storage/hybrid-token-storage.ts`.
- pi 1.6.0's published docs (`configuration.md`, `providers.md`, `security.md`).
- `security(1)`: https://keith.github.io/xcode-man-pages/security.1.html
- The `keychain-probe` job's runs on #6040 (`058674160`, `491cd0cca`), codes, times and paths
  alone (`device-install-helper-signin.md`, "What it found").
