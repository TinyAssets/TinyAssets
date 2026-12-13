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
  and by each run as it starts, each against TinyAssets' own paths, `OwnPaths`): a folder there
  now, named by its own real path; not the user's home folder nor one holding it, on every
  system, wherever the data folder is (it holds their keys and their shell's startup files, as
  Cowork warns [CW1]); and none of TinyAssets' own folders, inside one, nor holding one: the
  data folder (`runner/layout.ts` `dataFolder`: every engine's sign-in, the runner's state, the
  app's settings), the engines' installs and the pinned Node's folder (`confine.ts`
  `engineReads`, which a run only reads and each hook check starts), and the protected install.
  So never `/`, `~/Library` or `/Applications`. The window judges against every runner's own
  paths and the app's own files (`app/folders.ts` `appOwnPaths`: the data folder, the app's
  Node, the protected install, and the files the app runs unconfined: packaged, its `.app`,
  the app being packaged for a Mac alone (`build/package.mjs`), and a packaged app on Linux
  refused loudly, since no packaging there decides its files yet (owed below; Windows runs no
  agents yet, `runner/layout.ts` `deviceSystem`, `untangle/device-windows`); unpackaged, the
  npm workspace the app is in, found as npm finds it, with every workspace's sources and the
  hoisted `node_modules`), so it refuses at least what a run, judging against its own, leaves
  out. Each refusal is said in the window's words.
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
  `runner/helped.ts`). An older helper that refuses the op is said in its words and stands off:
  none is in force, the window says why once, and it lists the grants kept, each with its own
  refusal if any and its Withdraw. The grants stay kept and come
  back when the app next starts once the protected copy is updated (`app/setting.ts`), as the
  window now says (and the runs at once's refusal too, which said the same wrong thing). A
  grant meanwhile joins them: a setting keeps the owner's value beside the one in force
  (`Setting.chosen`), and `grant` and `withdraw` build on it.
- **Read at each launch.** The runner hands each run the grants as they stand
  (`runner/device.ts`, the `folders` setter); the run checks each again (`heldFolders`) and
  leaves out, said in the runner's log, one gone, swapped for a link, or moved into the data
  folder since. Each held folder joins the run's reach, written (`runReach`, the one place a
  run's reach is made, so the CLI and each hook check alike), as `Reach.granted`: the path its
  run checked, which Seatbelt's rule takes as it is, never resolved again (`confine.ts`
  `seatbelt`), so a grant swapped for a link between the check and a spawn leads nowhere.
  Each also goes to the CLI as record data: `cli.folders`, required on every engine record,
  `argv_each` (a flag then exactly `{folder}`, or the one argument `-flag={folder}`, nothing
  else) or a `reason` (`sources/src/check.ts` `foldersSpec`;
  `sandbox/runner/core/engine.ts` `invocation`'s new `folders` option, none in a sandbox).
  Claude Code and Codex take `--add-dir`, Gemini `--include-directories`; pi has no such flag,
  and its tools reach any path the confinement lets them. A record's `split` names a
  character its CLI splits that argument at, which no granted path may hold.
- **The doors never learn them**: no field in the report, the start or any frame.

## What the build settled past the research

- A withdrawal does not stop a live run: Seatbelt cannot change a running process's profile,
  and a run stopped mid-write is worse than one that finishes. The window says so.
- `argv_each` is held to a flag then exactly `{folder}`, or one `-flag={folder}`: four free
  arguments per grant (the first draft) would let a record edit ride any flag on each grant, and
  review found the looser "a flag and `{folder}`, last" still took
  `["--yolo", "--include-directories={folder}"]`.
- Review found the rule re-resolved each grant at each spawn (`reach.write.map(real)`), after
  the hook checks and status commands that follow the check, so another run writing a parent
  grant could swap a granted folder for a link to the data folder and the rule would follow it.
  Grants are now their own `Reach.granted`, passed literally: each is a real path when checked,
  and Seatbelt matches each access's resolved path, never the rule's.
- **A grant inside another grant is allowed.** With each rule the literal checked path, a
  nested grant reaches nothing its outer grant does not; a run that swaps it for a link (by
  writing the outer one) reaches nothing more, since Seatbelt resolves the access, not the
  rule; and the next run's check leaves the link out. Refusing nesting would cost the owner a
  real case (a project granted, then a second one inside a granted parent kept apart in the
  list) and close no reach.
- Review found the home folder refused only because it held the data folder, so with
  `XDG_DATA_HOME` outside it `~` could be granted, and that a grant could cover the engines or
  the pinned Node, which every run's hook checks start (granting `/Applications` would let a
  run rewrite them). Both are refused now in the one `grantRefused`, with the same `within`
  test, on every system.
- The approving review (6319574850) found four more, fixed here: the window did not refuse
  the app's own bundle (`Contents/Frameworks`, through Go to Folder), which the app runs
  unconfined; a grant after a helper's refusal started from none and overwrote the kept list;
  `Reach.granted`'s promise was Seatbelt's alone, so a new owed line on the Linux launcher's
  branch says how it keeps it (`device-confine.md`); and `app/setting.ts` named only two of
  its settings.
- The second approving review (6319722105) found three more, fixed here: a header still
  named `app/main.ts`; the app's own files were right only for a packaged Mac app (unpackaged,
  `app.getAppPath()` missed the workspaces and `node_modules` the dev app loads; packaged
  elsewhere, two `dirname`s climbed past the app); and after a helper's refusal the window
  listed no grant while saying they were kept. The window now lists the kept grants.
- The third approving review (6319829802) found the packaged non-Mac case a guess at a
  packaging nothing builds (an AppImage's `$APPIMAGE` is outside `resourcesPath`): it now
  throws, naming why (Fact 8). And each listed grant shows only its own refusal; the one
  alert says why none is in force.
- The fourth approving review (6320037119) found the throw unreachable on Windows, where
  `deviceSystem` refuses first at the app's load (`untangle/device-windows`), so the throw,
  its test and the owed line are Linux's alone, as `device-confine.md` §5 leaves Windows. Its
  stand-in older helper took `folders: null`, which a real one refuses: the stand-in now
  refuses every `folders` op, and an owner with no grants gets one log line and an unchanged
  setting. And `HelperStore.close()` left `#attached` set until the socket's `close` event,
  so an ask after it wrote to a socket being destroyed and was refused only in libuv's close
  phase, after the relay test's one `setTimeout(0)` on a loaded host (Fact 17: the root fix,
  not a longer wait). `close()` now loses the connection at once (`#lost`), so an ask after
  it is refused before any timer, and the test waits on the log line itself.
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
- `runner/folders.test.ts` also: with the data folder outside home, home and a folder holding
  it refused; the data folder, the engines and the Node folder, inside each and holding each,
  refused; a grant inside a grant taken; the window's own paths holding the packaged Mac
  `.app` (its `Contents/Frameworks`, itself and the folder holding it refused, a sibling app
  taken), a packaged Linux app refused loudly and, unpackaged, this tree's npm
  workspace (its workspaces' sources and `node_modules`, and not the folder holding it);
  grants a helper's refusal stood off listed and withdrawable, the refusal said once, kept,
  and a grant after it joining them, across a restart too.
- `runner/device.test.ts`: a Claude Code run takes the granted folder into `TA_REACH`'s
  `granted` and `--add-dir <folder>`, and leaves out a link, a gone folder, the workspace, a
  folder holding the data folder and the pinned Node's folder, each said; a withdrawal and a
  grant each hold from the next run; a granted folder swapped for a link to the data folder
  after the run's check is still the literal path in the Seatbelt arguments, and the data
  folder in none. `runner/confine.test.ts`: `seatbelt` writes a grant that is a link as given.
- `runner/host.test.ts`, `runner/capacity.test.ts`, `runner/helper.test.ts`: each road hands
  the folders at open (or connect) and at each change, none as none; an older helper's refusal
  is said and stands off; the helper takes only the contract's shape.
- `sandbox/runner/runner.test.ts`: every record's folder arguments, each once and in order, and
  none in a sandbox. `sources/guards/sources-attacks.test.ts`: a record with no `folders`, a
  flag with no folder, the folder twice, first, bare, with another flag before or after it,
  with text before it, held in a second flag, one argument not `-flag={folder}`, in another
  argv, both forms at once, an `http` cite, a reason with no cite, a `split` that is a letter,
  two characters or beside a reason, each refused.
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

- [ ] A Linux packaging decides `appFiles` (`app/folders.ts`) for its format: its own files,
  which the window refuses, where a packaged app there throws now
  (`untangle/device-confine-linux`).
- [x] The agent told which folders it has, every engine alike: Claude Code and Gemini name them
  to the model by their flags, but Codex under full access and pi do not. The runner sets
  `TA_FOLDERS` and the starter's `AGENTS.md` names it, after #6075's starter edit lands
  (`untangle/desktop-folders-told`). Done (`desktop-folders-told.md`): `invocation` sets it on
  every road to the folders the run took, as JSON (`[]` in a sandbox), and main's `AGENTS.md`
  names it (starter 18).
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
