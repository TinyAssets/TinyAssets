# device-sync-3 as built (2026-12-09)

`untangle/device-sync-3`, the research's part C (`device-sync.research.md` §6 C), the
device's half of a conversation's session across its places (`device-sync.md`, its owed
line). Built beside B (`untangle/device-sync-2`) and merged after it, on top of D (#5977). It
is built as the research set it, but for one decision the research did not settle: one copy
of a session per device, recorded with its traces and its proof in `device-sync.md`.

## As built

- **One `storeResume`, in the core** (research §3.2). `core/sync.ts` `storeResume(layout, run,
  rec, authority, session, home, others, door)`: the run's session home (`SessionHome`, a
  folder and its lock), the place's other homes, and the sync agent's boundary
  (`ResumeDoor`: `fetch`, `took`, `known`). The sandbox passes its store, no other home, and
  its sync-agent jobs (`runner.ts` `resumeDoor`, its fenced and failure errors kept); the
  device passes the run's home, the engine's other home, and direct calls over its mirror
  under the sync's turn (`run.ts` `#resume`). The sandbox's own copy is gone.
- **A device's two session homes** (`run.ts` `sessionHomes`): the engine's vendor home, under
  a lock keyed to it (`core/session.ts` `withLocked`, as `withStore` keys the store's), and its
  key store (`storeHome`). A vendor run's home is the first, a key run's the second; a key
  run's own home is made from the store after the resume, as the sandbox's is.
- **Staging by id, from both homes, with an owed set** (research §3.1 (I)). `stageSessions`
  takes its sources (`SessionSource`: an engine, a home, the paths kept): the sandbox every
  engine's store by its `session_paths` (`storeSources`), as before; the device both homes of
  each engine, by the `resume_paths` of the start's session id, each id its CLI's lines named
  (`readEvent`, `#ids`), and each id owed. It returns the unsent copies, and an id stays in
  `state/sessions-owed.json` while a copy of it in either home is unsent. An entry is
  `{engine, sid}`, not the research's `{engine, home, sid}`: both homes are staged, and a
  session a resume moved between them stays owed by its id. A refused session's
  `ta.sync_refused` (`secret_bytes`) is the device's run event, as the sandbox's is.
- **Gemini's `{sid:N}`** (research §3.4). `resume_paths` takes `{sid}` or its first N
  characters (`{sid:N}`, N 1 to 99) in a path segment (`check.ts` `RESUME_SEGMENT`), a
  resume path's alone. Gemini's are `chats/session-*-{sid:8}.jsonl`
  and `chats/{sid}/`. A resume's paths are walked on disk by `keptFiles`, which enters only
  folders a kept path can be under.
- **pi's resume by its file** (`{session_file}`). pi's `resume_argv` is `--session
  {session_file}`: the core fills it with the one file of the session its `resume_paths` find
  in the run's session home, named where the run's home holds it (`engine.ts` `sessionFile`),
  and fails the run loudly at none or two. The invocation is told that session home
  (`sessions`: the sandbox's store, a device's vendor home or store, a recovery's live home),
  since the sandbox's run and the route probe make the run's home from the store after the
  invocation: looked for in the run's home, the sandbox's pi resume and the probe's second
  pi turn found none (the protocol-8 box test caught it on this branch).
  pi opens a path as it is, so a session file whose working folder is gone (a device whose
  data folder moved) fails with `MissingSessionCwdError`, exit 1, never the fork prompt of
  finding 2 that `--session <id>` met there. A resume argv carries `{sid}` or
  `{session_file}` (the record check).
- **`run.ts`'s header** says the run as built: items 3, 5, 6 and 7 (the hooks by
  `placesAt`, the shared vendor home at once, the two homes and `storeResume`, staging by id).

## How it was proved

- `desktop/runner/device.test.ts`, "a conversation's sessions at this device" (fake Claude
  Code and pi CLIs that keep sessions as their engines do; the owner's files by
  `sandbox/runner/test/sync-door.ts` `feedOf`):
  1. a vendor run's own session staged by its id, never another conversation's session, the
     user's notes or history in the shared home;
  2. a session whose staging the commit refused sent by the device's next run, of another
     conversation;
  3. a resume's session the owner's files hold fetched into the engine's home before the CLI
     starts (the fake exits 1 without it), its row taken: its turn sent with no conflict copy;
  4. a home copy holding changes of its own never replaced, sent as a conflict copy;
  5. a key run's session through the store the same way;
  6. a session holding a secret's bytes never staged, its `ta.sync_refused` posted;
  7. pi moved forks (`--fork`), its fork's session staged; pi not moved, whose file names a
     folder gone, exits 1, never `Aborted.`;
  8. vendor, key, vendor recalls the key run's turns (trace 1); an unsent vendor copy carried
     into a key run (trace 2); two differing unsent copies fail the run loudly, each copy
     left byte for byte, nothing staged, and another conversation's run then succeeds
     (trace 3); a move cut short ended at the next resume, and its two equal copies staged
     once at another conversation's run.
- None of these is macOS-only: each runs on Linux in CI, as the rest of `device.test.ts`.
- `sandbox/runner/core/sync.test.ts`: Gemini's `{sid:N}` matches only the conversation's
  chats and its subagent folder, by name and on disk (`keptFiles`).
- `sandbox/runner/runner.test.ts` (`npm run test:root -w sandbox`): a sandbox's pi resume
  from the owner's files runs `--session` with the run's home's copy; the resume tests through
  the core's `storeResume`; pi resumes by its file, and fails loudly at none or two.
- Failing first: on main, ten of the first eleven device tests and both Gemini tests fail.
  pi's not-moved test passes there, since main fetches no pi session; its mutation shows it.
  The two cut-short tests, added after that run, each assert a session staged, which main
  never does at a device.
- Each mutation was run once against its test and failed it (the PR's body holds the table):
  (U) staging the whole home; staging none; no owed set; skipping the fetch; pi by `--session
  <id>`; no let-go of a synced copy; a let-go regardless of hash; two unsent copies with no
  refusal; both staged; equal copies refused as two; equal copies held back as two; Gemini's
  whole chats tree.
