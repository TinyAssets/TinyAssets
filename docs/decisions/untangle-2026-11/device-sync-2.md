# device-sync-2 as built (2026-12-09)

`untangle/device-sync-2` is the second of the four PRs `device-sync.md` splits a conversation's
sessions across places into: the research's part B (`device-sync.research.md` §6 B, the
untangle lane's, read 2026-12-08), and the contract step of runner protocol 9, whose expand
step #5978 took. It follows the precedent of each protocol's two steps
(`runner-protocol-7.md`, `template-move-protocol.md`, `model-fallbacks-2.md`).

## As built

- **Protocol 9 spoken.** `runner-speaks.json` is 9 and the Worker's `speaks.json` `[8, 9]`:
  every protocol the Worker speaks is within one of its runner's (`state-format.test.ts`), so
  7 goes, as 6 went at protocol 8's contract step.
  - `deploy/handed.ts`'s `ordered` holds the two deploys: this tree's runner of 9 deploys only
    onto a serving sandbox Worker that speaks 9 (#5978's, `[7, 8, 9]`), and this tree's Worker
    speaks the serving runner's 8. So this PR merges after #5978's stage deploy (run
    48225258057). Nothing in the kit changes.
- **The runner hands the core the start as written.** `runner.ts` no longer overwrites
  `session_moved` with false, so the core's `invocation` resumes a moved pi session by its
  record's `fork_argv` (`--fork <sid>`) in the sandbox too. Every other engine has no
  `fork_argv` and keeps `resume_argv`, moved or not.
- **`SandboxStart.session_moved` required.** Every owner since #5978 hands it, so the sandbox
  Worker refuses a start without it (`control.ts`), and its document carries the owner's value
  with no default. The device's `launchStart` still reads a start without it as not moved: an
  owner from before #5978, as it reads `fallbacks` (`model-fallbacks-2.md`).
- **The route probe's third turn** (`probes.ts` `probeRoute`). After the new conversation and
  its resume, a third turn resumes the session the owner would keep (the second turn's, or
  the first's) at another place: its home made from the store with the record's
  `resume_paths` alone, as every resumed turn's is; its agent folder under a second workspace
  root (`ELSEWHERE`, `/var/lib/ta-route-elsewhere`), so its working folder is another, as a
  device's is; its start saying the session moved, so pi runs its `fork_argv`.
  - It must exit 0 with its final text, and its requests must carry the first turn's own word
    (`nonce`): a CLI that silently starts afresh fails, as at the second turn.
  - The probe checks its own place: a third turn in the first turn's working folder fails the
    probe ("the turn at another place ran in the first turn's working folder"), so no engine's
    resume across folders can pass unproven.
  - This is PL5's "each engine's cross-place resume probed": the deploy's `pair` job runs the
    template's checks, this probe among them, on the pinned template with this runner beside
    it (`template/checks.ts pair`) before the deploy that ships it, so at each engine's pinned
    version.

## Problems found (untangle step 2), with the fix above each

- **One function names an agent's folder at a place** (`core/project.ts` `agentFolder`).
  - `core/engine.ts` `invocation` and `core/project.ts` `project` each joined the workspace,
    `AGENTS_DIR` and the agent by hand, as `runner.ts` did for its `agent.json` check, and
    the probe's third turn needed the same rule for its second root. All four now call it.
  - Not this rule: the owner's stored path of an agent's folder, `${AGENTS_DIR}/${agent}`
    (`owner/src/runs.ts` twice, `owner/src/owner-do.ts`, beside `contract/src/agent-definition.ts`
    `agentPath`), is the owner's name for it, the same at every place.
- **Protocol 9's window, closed.**
  - `runner.ts` overwrote `session_moved` with false (the expand step's hold).
  - `control.ts` read a missing `session_moved` as false, and `SandboxStart.session_moved` was
    optional (the window's).
  - `protocol.ts`'s `StartDoc.session_moved` said a runner of 8 hands the core none of it.
- **The probe's agent folder** was `AGENTS_DIR`'s alone, and its turn gave the run's user that
  folder by name. A turn now gives the folder its invocation runs in (`call.cwd`).

## Left, with reasons

- **What #5978 owed this branch beyond the research's B**, each now owed on its own line in
  `device-sync.md`:
  - `runEvents`' `sent_at` required: `live:` protocol 8's drop. Keying it per run was
    decided first (coordinator, 2026-12-09) and is not buildable cheaply: the owner takes a
    run's posts (`owner/src/runs.ts` `runEvents`, through the egress doors), and only the
    sandbox Worker knows the runner's protocol (`control.ts` `#speaking`); its start's answer
    (`Started`) names none and the owner keeps none for a run. A device's runner has no
    protocol of these, so the drop must also find no desktop from before #5978 posting.
  - The probe of pi's `--fork` of an id it cannot find exiting 1 (`device-sync.md` finding 3):
    `untangle/device-sync-fork-probe`, after this one merges (coordinator, 2026-12-09). The
    research's B has no such turn, and the probe's fake CLIs cannot exit 1 on a missing
    session without a harness change of its own.
- **Codex's compaction before the third turn.** The second turn compacts Codex's session
  (`cli.compaction`), so the third resumes the compacted one. Codex 0.166.0 keeps the
  conversation's user messages in its compacted history, so the first turn's word should
  come back; the `pair` job proves it at the pinned version, and fails the probe by name if
  it does not.
- **Gemini's project folder at the third turn's folder** (Gemini CLI 0.66.0, read at
  https://github.com/google-gemini/gemini-cli/tree/v0.66.0 on 2026-12-09). Its chats sit in
  `~/.gemini/tmp/<id>/chats/`, and in a home made from `resume_paths` the id depends on the
  working folder's name alone, never its path:
  - The project root is the working folder: `targetDir: cwd`, `cwd = process.cwd()`
    (`packages/cli/src/config/config.ts:590`, `:967`), and the temp folder is the registry's
    id for it (`packages/core/src/config/storage.ts:299`, `getProjectTempDir` `:230`).
  - A path the registry (`~/.gemini/projects.json`) and the ownership markers
    (`tmp/<id>/.project_root`) do not know claims `slugify(basename(path))`
    (`packages/core/src/config/projectRegistry.ts:308-309`, `claimNewSlug`), and a folder of
    that name with no marker is claimed, not refused (`ensureOwnershipMarkers`, `:372`).
  - The record's `resume_paths` (`{home}/.gemini/tmp/*/chats/`) carry neither the registry nor
    a marker, so a resumed home holds only the chats, and the id is the working folder's
    basename: the agent's name at every place (`agentFolder`). The third turn's folder,
    `/var/lib/ta-route-elsewhere/agents/route-probe`, claims `route-probe`, the first's.
  - A device's long-lived vendor home is the user's own: its registry and markers may give
    the agent's name to another folder (the user ran Gemini in a `~/<agent>` there), and its
    folder then takes `<agent>-1` (`claimNewSlug`), as one whose data folder moved does. So a
    session gathered or fetched into a home goes under that home's own id for the agent's
    folder, read from its `projects.json` and markers or decided as Gemini would, never the
    source's id; the owner's files hold a fresh home's (record data, `cli.session_folder`;
    `untangle/device-sync-3`, `device-sync-3.md`).
- `template-move-protocol.md`'s `untangle/runner-protocol-6-contract` line (the Worker
  speaking 6 alone) was past: #5950 dropped 5, and the Worker speaks `[8, 9]`. Ticked there
  as past, so `--owed` lists it no more (an open owed line deleted unticked is refused).

## The tests that fail first

- `sandbox/runner/runner.test.ts` "forks a pi session its start says moved, never resuming it
  by --session" (`npm run test:root -w sandbox`): a pi start marked moved runs
  `--fork p-1`. On main the runner of 8 runs `--session p-1`.
- `sandbox/runner/runner.test.ts` "passes every keyed engine whose CLI completes its turn, its
  resume, its compaction and its resume at another place on the door" (`test:sizes`): every
  probe has three turns, its third in another working folder than its first, and pi's third
  alone runs `--fork`. On main every probe has two.
- `sandbox/test/sandbox.test.ts` "refuses a run ...": a start without `session_moved` is
  refused. On main it is taken as not moved.

## Mutations, each run once

- The third turn at the same folder (`ELSEWHERE` replaced by `SANDBOX` in its call): every
  probe fails, "the turn at another place ran in the first turn's working folder"; the route
  probe's test fails.
