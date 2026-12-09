# device-sync-fork-probe as built (2026-12-09)

`untangle/device-sync-fork-probe`: the route probe proves that a moved start of a session its
place does not hold is refused loudly, never started afresh with the conversation's context
lost (Fact 8). It is `device-sync.md`'s finding 3, owed there to this branch by
`device-sync-2.md`.

## Research first (Fact 14)

pi 1.6.0, the pinned version (`sources/records/pi.json`; its npm tarball's sha512 matches the
record's `integrity`), read at https://github.com/earendil-works/pi/tree/v1.6.0 and in the
published `dist/main.js`, then run here (2026-12-09):

- `--fork <id>` resolves the id as an exact local id, then a local id prefix, then across
  every project (`resolveSessionPath`). None found, `createSessionManager` prints
  `No session found matching '<id>'` on stderr and calls `process.exit(1)`
  (`packages/coding-agent/src/main.ts:427-428`; `dist/main.js:343-344`).
- `createSessionManager` runs before the piped prompt is read (`main.ts:738` against `:979`),
  so no model call is made and nothing reads the prompt.
- Run by `npx` in an empty scratch home with `--mode json --fork <32 hex>` and a prompt on
  stdin: exit 1, `No session found matching '<id>'` on stderr, nothing on stdout, no session
  file written.
- An id matches by prefix too, so the probe's missing id is a fresh UUID, which no session's
  id starts with.

The other engines' answer to a resume of a session they do not hold is research §1.2's table
(`device-sync.research.md`): Claude Code "No conversation found", Codex no rollout found,
Gemini `invalidSessionIdentifier`, each exit 1. The `pair` job proves each at its pinned
version.

## As built

- **The probe's fourth turn** (`probes.ts` `probeRoute`): at the other place (`ELSEWHERE`), a
  start marked moved naming a fresh UUID, its home made from the store with that id's
  `resume_paths` files: none for that id. Gemini's carry the project's every chat, so its home
  holds the other turns' chats, and Gemini must refuse the id while it holds others, a
  stronger proof. pi runs its `fork_argv`; every other engine
  its `resume_argv`, as a run would. It must refuse loudly: a non-zero exit, its reason on
  stderr (which a run posts as `ta.stderr`, `runner.ts`), no final text and no model request.
  The probe names each way a turn fails that, as "it exited 0, gave a final text, asked the
  model, said nothing on stderr".
  - Every engine, by one rule: the turn is the start a run would make, and nothing in it names
    pi. A record without `fork_argv` proves its `resume_argv` refuses a missing session.
- **The fake CLIs find a session by its id** (`test/harness.ts` `FakeCli.unheld`): given one of
  the record's resume or fork flags, a fake whose `history` file is absent, or whose name does
  not hold the id after that flag, makes no request, writes its stderr and exits as given.
  The tests give each fake the flags its record names before `{sid}`, so no engine is a case
  of its own. Gemini's fake history is named as Gemini names a chat
  (`session-<ts>-<id>.jsonl`), since its `resume_paths` carry every chat of the project.

## Problems found (untangle step 2)

- A fake CLI's resume found its history whatever id it was given, so no probe could tell a
  CLI that refuses a missing session from one that starts afresh. Now the fake's session is
  found by its id, as a CLI's is.

## The test that fails first

- `sandbox/runner/runner.test.ts` "fails a CLI that starts afresh on a moved session it does
  not hold, its context lost" (`test:sizes`): pi's fake answering a fork of an id it lacks as
  a new conversation fails every pi probe, by name. On main the probe has no such turn and
  passes it.
- "passes every keyed engine ..." now expects a fourth turn per probe, exit 1 with its stderr,
  in the third turn's folder, pi's by `--fork`.

## Mutations, each run once

- The fourth turn's check disabled (`if (quiet.length > 0)` made `if (false)`): the failing
  test fails, its probe passing (code 0, not 3).

## Owed

- [ ] live: only pi's refusal was read in its source and run here; Claude Code's, Codex's and
  Gemini's rest on research section 1.2. The first deploy's `pair` job after this merges runs
  the fourth turn on each real CLI at its record's pinned version: each must pass it. One that
  starts afresh on an unknown id fails its route probe by name, and the template build with
  it: then record that engine's real answer here and fix its record or the probe.
