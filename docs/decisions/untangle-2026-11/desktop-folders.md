# untangle/desktop-folders as built (2026-12-13)

The owed line of `desktop-app.md`: "Folder grants one at a time, through the system's folder
picker, never synced or counted". ADR-040 decision 8: the app "grants local folders one at a
time"; "Other local folders are off until granted, and are never synced or counted". Built from
the research (Fact 14, 2026-12-13, read against `main` at `a7486a7fe`), on the macOS confinement
of `device-confine.md` §9, as its §4 step 2 and §5 split it. Its research is summed up below,
with its sources.

## What it answers

Before this PR a device run reached its owner's TinyAssets files, its engine's home and the
network, and nothing else of theirs: Seatbelt kept it there (`runner/confine.ts`). No folder of
the owner's own could be given to their agents on their computer.

## The design, as built

- **One folder per pick, by the owner alone.** "Grant a folder…" in the window opens the
  system's own folder picker over it (`dialog.showOpenDialog`, `openDirectory` and
  `createDirectory`); the page sends no path, so neither it nor an agent can grant one
  (`app/window.ts` `answerFolders`). The pick is granted by its real path, once.
- **What may be granted** (`runner/folders.ts` `grantRefused`, asked by the window at the pick
  and by each run as it starts, against the same data folder): a folder there now, named by its
  own real path, that is neither TinyAssets' data folder (`runner/layout.ts` `dataFolder`),
  inside it, nor holding it. So never the home folder, `~/Library` or `/`, which hold it, and
  never an engine's sign-in, the runner's state or the app's settings. Each refusal is said in
  the window's words.
- **Kept** as each of the owner's settings on this computer (`app/folders.ts`,
  `Setting<string[]>`, `folders.bin` in the app's data, sealed by the keychain): never under
  `workspace/`, so never synced or counted; none kept as no file. Its shape (none, or absolute
  paths each once) is `contract/src/device.ts` `grantedFolders`, which the helper holds too.
- **Listed and withdrawn** in the window, under "Runs at once" and "Keep this computer awake":
  each folder, why a run goes without it now if it does, and Withdraw. The window says that a run
  reads and writes a granted folder as the owner would, so grant only folders they would let
  their agents change; that every other folder stays out of reach; that a withdrawal holds from
  the next run while a run going keeps what it started with; that the folders stay on this
  computer, never synced or counted; and that macOS may ask, or refuse a protected folder until
  it is allowed in System Settings. Its old line "none of your other folders", and the owner's
  app's (`doors/app/app.js`, Your computers), now name the granted folders.
- **Handed to the runner as the runs at once is.** The app's own runner by its `folders`
  message at its open and at each change (`app/runner-host.ts`, `runner/main.ts`); the protected
  install's runner through its helper's `folders` op at each connect and change
  (`app/store.ts`, generalised from the runs at once to both settings by one `#hand(op)`;
  `helper/helper.ts`, held per user, sent down its pipe, `runner/relay.ts`, taken by
  `runner/helped.ts`). An older helper that refuses the op is said in its words and stands off,
  so the window never shows a grant its runner does not take.
- **Read at each launch.** The runner hands each run the grants as they stand
  (`runner/device.ts`, the `folders` setter); the run checks each again (`heldFolders`) and
  leaves out, said in the runner's log, one gone, swapped for a link, or moved into the data
  folder since. Each held folder joins the run's reach, written (`runReach`, the one place a
  run's reach is made, so the CLI and each hook check alike), and goes to the CLI as record
  data: `cli.folders`, required on every engine record, `argv_each` (a flag and `{folder}`, one
  argument or two, nothing else) or a `reason` (`sources/src/check.ts` `foldersSpec`;
  `sandbox/runner/core/engine.ts` `invocation`'s new `folders` option, none in a sandbox).
  Claude Code and Codex take `--add-dir`, Gemini `--include-directories`; pi has no such flag,
  and its tools reach any path the confinement lets them. A record's `split` names a
  character its CLI splits that argument at, which no granted path may hold.
- **The doors never learn them**: no field in the report, the start or any frame.

## What the build settled past the research

- A withdrawal does not stop a live run: Seatbelt cannot change a running process's profile,
  and a run stopped mid-write is worse than one that finishes. The window says so.
- `argv_each` is held to a flag and `{folder}`, last: four free arguments per grant (the first
  draft) would let a record edit ride any flag on each grant.
- Gemini CLI 0.66.0 stops at its start on an `--include-directories` part that is no folder
  ("An unexpected critical error occurred: Error: Directory does not exist", probed here with
  `<folder>,missing`), so a granted path holding a comma would fail every Gemini run on that
  computer. The record says so as data (`cli.folders.split`, `","`), the grant is refused with
  its words, and the core refuses such a folder loudly if one ever reaches it.
- The owner's app's copy changed with the window's: both said "none of your other folders".
- The confined Claude Code trial on macOS (`runner/confined-run.test.ts`) now runs with one
  folder granted and writes into it, beside the read outside that stays refused, and its
  workflow runs on `runner/folders.ts` too.

## How it was proved

- `runner/folders.test.ts`: what may be granted (a sibling named like the data folder is not
  inside it); a run takes a grant only while it still is one; the setting kept, none as no
  file, a link picked granted as its folder, a gone folder said, each refused pick changing
  nothing, a kept list that is not one refused, a keychain's failure forgotten, no keychain
  held to the quit, and a helper's refusal standing off; the contract's shape.
- `runner/device.test.ts`: a Claude Code run takes the granted folder into `TA_REACH`'s
  `write` and `--add-dir <folder>`, and leaves out a link, a gone folder, the workspace and a
  folder holding the data folder, each said; a withdrawal and a grant each hold from the next
  run.
- `runner/host.test.ts`, `runner/capacity.test.ts`, `runner/helper.test.ts`: each road hands
  the folders at open (or connect) and at each change, none as none; an older helper's refusal
  is said and stands off; the helper takes only the contract's shape.
- `sandbox/runner/runner.test.ts`: every record's folder arguments, each once and in order, and
  none in a sandbox. `sources/guards/sources-attacks.test.ts`: a record with no `folders`, a
  flag with no folder, the folder twice, first, bare, with another flag, in another argv, both
  forms at once, an `http` cite, a reason with no cite, a `split` that is a letter, two
  characters or beside a reason, each refused.
- `test/window.e2e.mjs` (CI): a pick cancelled, one in TinyAssets' data refused and said, one
  granted, kept across a restart, handed to the runner, and withdrawn.
- Each mutation was run once against its test and failed it (the PR body holds the table).

## Untangle check

- One place decides a grant (`grantRefused`), asked by the window and the run. One place makes
  a run's reach (`runReach`). Engine differences are record data (`cli.folders`), with no
  provider branch. The two runner roads share one hand-off (`HelperStore#hand`).
- Special cases left: pi's `reason` (the record says why it needs no flag).
- Stated ceilings: a folder whose path holds a comma can't be granted, since Gemini splits
  `--include-directories` at commas and refuses to start on a part that is no folder (the
  record's `split`); the system's argument-size limit bounds how many folders one run takes.
  Neither is a TinyAssets limit (Fact 15).

## Owed

- [ ] The agent told which folders it has, every engine alike: Claude Code and Gemini name them
  to the model by their flags, but Codex under full access and pi do not. The runner sets
  `TA_FOLDERS` and the starter's `AGENTS.md` names it, after #6075's starter edit lands
  (`untangle/desktop-folders-told`).
- [ ] A granted folder under `~/Documents` read and written by a confined run on the founder's
  Mac, through the app's own runner and through the protected install's: what macOS's privacy
  consent asks, and of which process (Apple documents neither for an app's utility process nor
  for a root daemon's child), and whether a Gemini run still starts with it (Gemini stopped on an
  included folder that was not there), with the window's words corrected to what it does (`live:`
  the founder's first device run).

## The research, in brief

- **Cowork** [CW1] attaches workspace folders read-write, by the user alone through the
  picker ("This is a security boundary"), and advises against the home folder, which "holds SSH
  keys and shell startup files".
- **Claude Code** [CC1][CC2]: `--add-dir` grants "file access, not configuration"; a folder's
  skills and plugins load only through the `project` source, which a device run's
  `--setting-sources=` excludes, and its CLAUDE.md only by a variable no run sets.
- **Codex** [CX1] takes `--add-dir` under `workspace-write` (probed on 0.166.0); under a device
  run's `danger-full-access` it changes nothing, and Seatbelt is the bound.
- **Gemini CLI** 0.66.0 [GM1] takes `--include-directories`, comma-split, its file tools held to
  the workspace; it loads no memory from those folders by default, and stops at its start on a
  part that is no folder (probed).
- **pi** 1.6.0 [PI1] has no folder flag; its tools reach any path its process can.
- **macOS** [E1][AP1]: security-scoped bookmarks are Mac App Store only, so a grant is a plain
  path; TCC protects Desktop, Documents and Downloads per responsible process [CC3].

## Sources (read 2026-12-13)

- [CW1] https://claude.com/docs/cowork/3p/local-access
- [CC1] https://code.claude.com/docs/en/permissions
- [CC2] https://code.claude.com/docs/en/plugins/loading
- [CC3] https://code.claude.com/docs/en/agent-view
- [CX1] https://learn.chatgpt.com/docs/permissions and https://learn.chatgpt.com/docs/cli/reference
- [GM1] https://github.com/google-gemini/gemini-cli/blob/v0.66.0/packages/cli/src/config/config.ts
- [PI1] https://unpkg.com/@earendil-works/pi-coding-agent@1.6.0/docs/security.md
- [E1] https://www.electronjs.org/docs/latest/api/dialog
- [AP1] https://developer.apple.com/forums/thread/678819,
  https://developer.apple.com/forums/thread/853725,
  https://eclecticlight.co/2026/04/20/privacy-how-locations-are-protected/
- The pinned CLIs' own help, run in a scratch folder: Claude Code 2.1.309, Codex 0.166.0,
  Gemini CLI 0.66.0, pi 1.6.0.
