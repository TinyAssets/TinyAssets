# untangle/device-signin-macos-store as built (2026-12-12)

`untangle/device-signin-macos-store`, owed by `device-install-helper-signin.md`: on a keychain
Mac the app's own runner kept no Claude Code sign-in. The research came first (Fact 14), read
from `main` at `815e8b52a` and #6040's head `c362fc803`. Its first design failed on CI, so it
was researched again, from Apple's Security sources and a probe of every candidate on CI's
three Macs, before this one was built. The sources are below.

## The research, in brief

- **Why it failed.** Each engine runs with `HOME` its engine home (`engineEnv`). A keychain's
  search list and default are per-home preferences, so with that `HOME` the user's own Aqua
  session (contexts J, A and G of the `keychain-probe` job) sees the System keychain alone and
  **no default keychain**. A keychain write with no default, where UI can show, asks
  SecurityAgent to make one (`defaultKeychainUI`, then `makeLoginAuthUI`): a prompt nobody
  answers in CI. Claude Code 2.1.309 gives up past its 2000 ms `security` bound and skips the
  write, with no file fallback, so its sign-in landed nowhere. Under the helper's daemon (D)
  the session is root's, so `security` uses the system preference domain, whose default is
  the System keychain, which the user cannot write: the write is refused at once (195,
  `errSecWrPerm`) and Claude Code takes its documented fallback, `.credentials.json` (0600)
  under `CLAUDE_CONFIG_DIR`.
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
  (e) give every engine home the view D already has, the System keychain its default.
- **(e) by `security` failed.** `security default-keychain -d user -s
  /Library/Keychains/System.keychain`, with `HOME` the engine home, exits 1 within about 45 ms
  in every user-session context: "Will not set default: file /Library/Keychains/System.keychain
  is owned by UID=0, but we have UID=501" (run 49032906959, job 150820879005, macOS 15).
- **What Apple's sources say** (`Security-61439.140.12`: `StorageManager.cpp`,
  `DLDBListCFPref.cpp`, `SecKeychain.cpp`):
  - The set of the session's own domain calls `keychainOwnerPermissionsValidForDomain`, which
    refuses a keychain the caller does not own, client-side. A search list's set has no such
    check, and neither has a read: the default is whatever the preferences name.
  - The preferences are `~/Library/Preferences/com.apple.security.plist`, `~` from `HOME`,
    read with `open` and `read` (not `cfprefsd`) and reloaded on a changed mtime. Its
    `DefaultKeychain` and `DLDBSearchList` are arrays of entries (`DbName`, `GUID`,
    `SubserviceType`); with no search list, the default alone is searched.
  - A write goes to the default where it opens (the System keychain: `errSecWrPerm`, 195),
    and to SecurityAgent's prompt where there is none, or where it does not open and
    interaction is allowed.
  - `security` never makes `Library/Preferences`, and writes nothing, exiting 0, where it is
    not there. That is why D's set "succeeded" under (e) and changed nothing: in D the user
    domain is not the session's, so the set took the path with no owner check.
- **The candidates** the probe recorded at 5ff6c9edf, each in J, A and G, on macOS 15 (job
  150823565246), macOS 26 (150823565275) and macOS 15 Intel (150823565174): nine records a
  candidate, the same on all three Macs except where said.

| Candidate | View (`-d user`) | Raw add, `HOME` the engine home | Claude Code's write |
| --- | --- | --- | --- |
| e2: the plist written, its entry's `GUID` wrong (`ca2`) | System keychain, listed and default | hung, killed at 10 s | nowhere in 8 of 9, `mcp add` 0 after 2.2 to 2.9 s; Intel J alone in the file (2788 ms) |
| **e2s: the plist written with the entry `security` itself writes (`GUID` `ca3`), as search list and default** | **System keychain, listed and default** | **195 within 15 to 72 ms, find 44** | **in `.credentials.json` (0600) in 9 of 9, within 142 to 1475 ms (Intel slowest); status signed out** |
| e3: a default that is not there | that path | hung, killed at 10 s | nowhere, 2.1 to 3.0 s |
| e4: an empty search list, set by `security` | none, no default | hung, killed at 10 s | nowhere, 2.1 to 3.3 s |
| g: no view, securityd denied | none, no default | hung, killed at 10 s | nowhere, 2.1 to 2.7 s |
| e2g: e2's view, securityd denied | as e2 | hung, killed at 10 s | nowhere, 2.2 to 2.7 s |

  - Every raw add that exited 0 was the probe's own control, with `HOME` the user's real home:
    added to, found in and deleted from their login keychain, proving it is searched there.
    No candidate's raw add exited 0, and no Claude Code item was found under either `HOME`
    after any write (44), so no write went to the user's keychain.
  - A `claude mcp add` that exits 0 after about 2.2 s is a skipped write: past its 2000 ms
    bound Claude Code counts the keychain as transient and keeps nothing.
  - g and e2g were taken under a profile whose own self-test does not yet hold on CI
    (#6045, `untangle/device-confine`, found it fails with `profile_failed`), so they are no
    reading of a working profile; e2's wrong entry also leaves e2g saying nothing of e2s.
  - D at 5ff6c9edf: the engine home's `-d user` view empty (above), the raw add 195, both
    writes in the file, status signed out, the login shown and cancelled.
- **Chosen: e2s, written as a file.** Only a view whose entry is the one `security` writes
  makes the System keychain the default a write meets: the wrong `GUID` reads back as the
  System keychain but does not open, so the write falls through to the prompt. Writing the
  file needs no `security` call: no spawn, no bound, nothing that can hang the runner, and no
  owner check to meet. It is one property of the macOS place, the same for every engine: no
  engine code, flag, credential or timing dependency (Direction 2). It also gives keychain
  mode, the protected install and Linux one store, `{home}/.claude/.credentials.json`, the
  path Claude Code's record's `secret_paths` already names, so a device that changes mode no
  longer signs in again.
- **The risk the probe guards.** The file is the engine home's, never the user's; the probe
  asserts the user's real search list and default unchanged in each context.
- **Founder questions: none.** No spending, nothing irreversible on real data, no outward
  act. The sign-in stays a 0600 file in a 0700 tree, as the vendor documents whenever its
  keychain refuses, as D already does, and as Linux and the sandbox do.

## The design, as built

- **The data** (`install/system.ts`): each system's entry names `homeKeychain`, the view a
  home gets, beside `terminal`: macOS's is the preferences' path in a home
  (`Library/Preferences/com.apple.security.plist`) and the System keychain's entry, the
  view's one source; Linux's is null. `keychainPlist` beside it makes the file from the entry,
  naming it the search list and the default.
- **The step** (`runner/signins.ts` `homeKeychain`): makes the file from the entry, reads the
  home's file and writes it whole (0600, atomically, by the core's `safeWrite`, which refuses a link on its way) only
  where its content differs. A write that fails throws, so the home takes no run (Fact 8). It
  runs nothing and never adds, finds or deletes an item.
- **Two places a device makes a home:** `engineHome`, after its folders, which every vendor
  home's caller reaches (a run, a sign-in, a sign-out, a status check, the probe); and
  `DeviceRun.#keyRun`, after the core's `makeHome`, so a key run's CLI never meets the prompt
  either. The core's `makeHome` and the sandbox are unchanged.
- **The rule, reworded:** nothing of TinyAssets touches a keychain item with `HOME` an engine
  home; the device writes only that home's keychain preferences (`layout.ts`
  `engineHomeName`, `device-runner.md` §2, `device-shell.md` §5).

## What the build settled past the research

- **The step runs in place, synchronously**, so `engineHome` stays a plain call and none of
  its callers changes. `signIn` needs that: its start runs before its first await so a cancel
  or a code finds its CLI. Writing a file, it has no hang to bound.
- **The entry is data, checked against `security`.** The probe has `security list-keychains
  -d user -s` write its own entry for the System keychain in a throwaway home (its folder made
  first) and asserts the file the device wrote in the engine home, read back as it lies,
  names that entry as its search list and its default, on every Mac. So a macOS that changes
  the entry, or a file that drifts from it, fails the job.
- **Each probe context writes its own view.** The engine home is the same in every context,
  so each child first removes the home's `Library/Preferences` (the probe's own throwaway
  home).
- **The second write.** The probe's second `claude mcp add` (another server) must add an
  entry to the same file, read as each top-level key's count of entries, never their names
  or values.

## The probe

`desktop/test/keychain-probe-macos.ts`, the `keychain-probe` job of
`platform-desktop-macos.yml` on `macos-15`, `macos-15-intel` and `macos-26`, also run by a
change to `runner/run.ts`. D, J, A and G (where `gui/<uid>` exists) each fail the job unless:

1. the user's real search list and default keychain are as they were before the child ran;
2. the view is written within 2000 ms, and the engine home's default and search list are
   then the System keychain;
3. the engine home's file names, as its search list and its default, the entry `security`
   writes for the System keychain;
4. every `security` call returns within 2000 ms; a raw add with `HOME` the engine home is
   refused (195) and its find gives 44;
5. Claude Code's write, and a second, land in `.credentials.json` (0600), the second adding
   to the first, with no `Claude Code-credentials-<hash>` item with either `HOME` (44);
6. `claude auth status` answers signed out within `COMMAND_MS`, and the login shows its page
   and ends at its cancel, nothing of it left;
7. kept to the engine home by the device's own profile, as that context's runner keeps an
   engine's own command (**`confined`**: `engineCommand` with `homeReach`, each `security`
   call bounded at 10 s), the confinement holds, a raw add is refused and its find gives 44,
   each within 2000 ms, Claude Code's write lands in `.credentials.json` (0600) with no item
   of its, and `auth status` answers signed out.

D also keeps its check of the user's login keychain, searched in the job's session right
after D, which J's own raw item, added to and found in that keychain, shows is searched there.
Recorded only: how many `SecurityAgent` processes ran before and after the raw item and each
write.

## How it was proved

- `runner/signins.test.ts` (Linux): the system table's view (macOS's path, entry and file,
  naming the entry the search list and the default; Linux's none); `engineHome` writing it
  where none is (0600) and leaving it untouched once it is (the same inode), rewriting it
  where it differs, failing where a link stands in the home's `Library`; and on Linux
  writing nothing.
- `runner/device.test.ts` (Linux): a key run's own home holds the view, made from the entry,
  when its CLI starts, the system table given macOS's view by a module mock.
- The probe, above, on CI's three Macs, green at 1888fa8d7: jobs 150831638839 (`macos-15`),
  150831638831 (`macos-26`) and 150831638945 (`macos-15-intel`); the Mac app built on both
  arches (150831639220, 150831638784).
- Each mutation was run once against its test and failed it (the PR's body holds the table).

## Owed

- [x] ~~`untangle/device-confine` reads each context's `confined` record under a profile whose
  self-test holds, for its profile's securityd stance (its research's §1 and §6, "Keychain
  choice": the file everywhere, securityd denied only if Claude Code's writes still land with
  the view as built): `untangle/device-confine`.~~ Read at 5cea28cf8, every context's
  confinement held (job 150845034795): under `confined`'s profile, which denies securityd
  alone, the raw add hangs to 10 s and Claude Code's write is skipped (about 2.2 s, no file).
  Under the device's own profile, with the view as built, the package check's write lands in
  `.credentials.json` within 500 ms (jobs 150845034910, 150845034699; `device-confine.md` §8).
- [x] ~~Each context's record taken under the device's own profile, not `confined`'s, so the
  stance holds in the helper's and the user's sessions alike, not only the job's:
  `untangle/device-confine-trial` (`device-confine.md` Owed).~~ Done and asserted (item 7
  above) at 12461c5c0: D, J, A and G each held on `macos-15`, `macos-15-intel` and `macos-26`
  (jobs 150864651198, 150864651173, 150864651126), the raw add refused and its find 44 within
  2000 ms, and Claude Code's write in `.credentials.json` (0600).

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
- apple-oss-distributions/Security `Security-61439.140.12`:
  `OSX/libsecurity_keychain/lib/StorageManager.cpp`, `DLDBListCFPref.cpp`, `SecKeychain.cpp`.
- `security(1)`: https://keith.github.io/xcode-man-pages/security.1.html
- The `keychain-probe` job's runs: #6040 (`058674160`, `491cd0cca`); #6044's run 49032906959
  (job 150820879005, option (e)); and 5ff6c9edf's jobs 150823565246, 150823565275 and
  150823565174 (the candidates); codes, times and paths alone.
