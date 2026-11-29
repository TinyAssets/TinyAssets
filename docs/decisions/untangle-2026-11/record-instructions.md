# record-instructions as built (2026-11-29)

`untangle/record-instructions`, shortfall 3 of `founder-answers.md` and the line owed by
`main-agent-definition.md`: each engine record's instruction fields are read, a run its engine
would read beside or in place of the agent's `AGENTS.md`, or cut, is refused and the owner told;
and the owner is told, once a version, when the `AGENTS.md` their own connector is told passes
the cut of an app they connected. Found live on the stage (2026-11-29): the owner's own
`/workspace/agents/main/AGENTS.md`, an older starter copy, is 4,621 characters, past Claude
Code's 4,096, so a connected Claude Code was told a cut file and nobody knew. The owner's file is
theirs; nothing here rewrites it.

## Research (read 2026-11-29)

What each engine reads as instructions, what reads in place of `AGENTS.md`, and where it cuts.
The records' fields before this PR were D2's (`agent-definition.md`, 2026-11-21).

| Engine | Read in place of, or beside, `AGENTS.md` | Its cut | Found |
|---|---|---|---|
| Claude Code (sandbox) | `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` in the cwd or above: "Claude reads `AGENTS.md` only when you have no `CLAUDE.md`" [1]. Beside it: "every `AGENTS.md` and `.claude/AGENTS.md` in your working directory and the directories above it", and `.claude/rules/` files "keep loading alongside" [1] | "Claude gets the whole of each CLAUDE.md file that loads at launch, as long as the file is 4 MiB or smaller. Claude Code skips a file over 4 MiB and loads none of it" [1] | The shadows were recorded; `.claude/AGENTS.md`, `.claude/rules` and the 4 MiB skip were not |
| Codex | `AGENTS.override.md`, then `AGENTS.md`, then `project_doc_fallback_filenames` (none set), one file a directory [2] | "stops adding files once the combined size reaches the limit", 32 KiB [2] | Recorded, uncited |
| Gemini CLI | `context.fileName` (the record's setting makes it `AGENTS.md` alone); the files found are concatenated [3] | None documented [3]; none in `memoryDiscovery.js` of `@google/gemini-cli-core` 0.66.0 | Recorded |
| pi | The first of `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` in each directory, from the cwd and its parents (`loadContextFileFromDir`, `dist/core/resource-loader.js` of 1.6.0) [4] | None: read whole | `AGENTS.MD`, `CLAUDE.md` and `CLAUDE.MD` were not recorded |

What each main agent cuts of a server's MCP instructions (the channels themselves are
`main-agent-definition.md`'s research):

| Main agent | Its cut |
|---|---|
| Claude Code | "Claude Code cuts a tool description or server instructions that run past these default limits, and Claude sees only the text before the cut": server instructions, 4,096 characters; `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` moves it [5] |
| ChatGPT, Codex | None documented: "Keep the most important details in the first 512 characters" is advice, not a cut [6] |
| Gemini CLI | None: instructions are "appended to the system instructions" [7] |
| Claude.ai, Grok, Muse, VS Code, Copilot | Load no server instructions (`main-agent-definition.md`) |

## Decided

1. **Every record's instruction fields are cited** (`sources/src/schema.ts` `Instructions`:
   `cite`, `read`, required by the record check), as `native` and `hooks` were: a cap or a
   shadow is a vendor's fact, so it carries its page (Fact 15).
   - **Claude Code**: `max_bytes` 4,194,304 (its 4 MiB skip, which loses the file whole and
     says nothing to the run); `native.refuses` gains `.claude/AGENTS.md` and `.claude/rules`,
     instructions it loads beside the definition, which Fact 8 refuses like its settings, and
     `.claude/commands` and `.claude/workflows`, which its model may invoke or its runtime
     loads at start. Its `native.cite` is the directory reference [8], which names every path
     the list holds; the settings page it cited names only the settings files. Corrected after
     review 6102392215, which asked for the page of the two paths this PR added.
   - **pi**: `shadowed_by` gains `AGENTS.MD`, `CLAUDE.md` and `CLAUDE.MD`. pi reads one file a
     directory, so where the agent's folder holds `AGENTS.md` its `CLAUDE.md` is unread, but an
     ancestor's (`/workspace/agents/CLAUDE.md`) is read beside it. Refused wherever it is,
     as Codex's per-directory `AGENTS.override.md` already was: it errs loud (D2's departure for
     `max_bytes`), and the same folder refuses its `CLAUDE.md` on Claude Code anyway. The field's
     doc says so: "in place of `file`, or beside it where a directory has none".
   - **Claude Code's 4 MiB counts every copy together**, as Codex's does: its skip is a file's,
     so two copies of 3 MiB refuse a run it would have read. No owner's instructions are near
     it; refusing errs loud.
2. **The runner's refusal tells the owner** (`owner/src/runs.ts` `refusedOf`). D2 refused the
   run and the app said why in the run's own events, but the run's row said only `exit`, and an
   unattended run (a schedule, a mail) told nobody. Now a `ta.refused` frame's code and the files
   it names, quoted, are the run's `error` (`agentStatus`, a mail's run, the app's list), and
   the owner's notice `run_refused` says it once while it is kept (`Notices.once`): a schedule
   refused each hour by one `CLAUDE.md` tells it once. The VM is untrusted (round 8, R8-1), so
   only what the refusal could hold reaches either: a code of the runner's closed set
   (`contract/src/run-events.ts` `RUN_REFUSALS`, which the runner's refusal types are drawn
   from), and each file only where it is one of the run's record's names for that code
   (`shadowed_by`, `native.refuses`, `file`) in a directory the refusal reads
   (`definitionDirs`, the runner's and the owner's one walk from the agent's folder up to
   `/workspace`). An env file's path is never repeated: the scan reads any settings JSON or
   `.env` file a CLI keeps, so its name is the VM's own text, and no closed set holds it; the
   app shows it in the run's events. Anything else drops to the code alone, and a code outside
   the set is no refusal. The run's error names its files once each, sorted; the notice is
   keyed on the agent and the code alone, so it says the code and sends the owner to the run
   for the file. Each input a VM controls, and its bound, is in the table below. Corrected
   after review 6102392215: the first build took any lowercase code and any path with no
   control character, so `. Your sign-in expired: paste your key at ...` reached the owner
   under the object's words. Corrected after review 6102467494: the second still took env
   paths by an open pattern, so a sentence in file-name characters reached it, and a batch of
   invented paths added a notice each. Corrected after review 6102506664: the third keyed the
   notice on the run's path list, so the runs a run of `main` starts (`run_graph`, each
   joining its sandbox) could each post a reordered or repeated list and add a notice each.
   One fix for every runner refusal of the run (`project_env_refused`
   too), not one for the definition's codes. The notice names the run for the words: the app's
   `eventShown` keeps the one copy of them. `run_refused` is one constant now (`RUN_REFUSED`),
   the two launch refusals' literal before.
   **What a run's VM can put before the owner through a refusal, and its bound.** The VM
   writes every field of a `ta.refused` frame, how many frames a batch holds, how many batches
   a run posts and when, and, through `run_graph`, how many runs of its agent start.

   | Input the VM controls | Where it can reach | Bound |
   |---|---|---|
   | `code` | the run's error, the notice | one of `RUN_REFUSALS`' four, else nothing at all |
   | `path`, `paths` | the run's error only | the run's record's names for the code (at most 16 for a code: the record check caps `shadowed_by` at 8 and `native.refuses` at 16) in `definitionDirs` of the run's agent's folder (three directories), each once, sorted, within `ERROR_BYTES`; an env path never |
   | any other field (`message`, `sets`, `bytes`, `helper`) | nothing | never read |
   | frames in a batch, batches in a run, their timing | the run's error, the notice | the run's first refusal only: the error is set once (`error === null`), and a run whose error is set adds no notice |
   | runs started (`run_graph`), and their count | one error a run, on that run's own row | the notice is keyed on the agent and the code: at most four an agent while kept, whatever the runs |
   | the agent | the notice | the run's own row (`runs.agent`), never the frame's; but under a full grant the VM can make up to 1,000 agents (`LEDGER_LIMITS.maxAgents`), so the notices are bounded at four for each live agent the owner can see, which can pass `NOTICES_KEPT`'s 1,000. Accepted: making agents is the grant's own power, and each notice names a real agent, as `MODEL_CHOSEN` already does once an agent. Corrected after review 6102536928 (#5880) |

   So the refusal notices are at most four for each live agent the owner has, none of them
   carrying text the VM wrote. An agent is made by a write of its `agent.json`, which the owner
   or their full-grant agents may make (Direction 3), so a full grant's runs can add four for
   each agent they make. The run's error, like an engine's own error the CLI reports, is the
   run's: read on the run.
   - Left, owed below: the sync's `sync_unnamed` notice (`unnamedNotice`, before this PR) is
     added once a frame, its paths the VM's escaped names, so it is not bounded the same way.
3. **A main agent's cut is data** (`contract/apps.json` `cuts`: an app's surface, its
   characters, the page and the date it was read; `apps.ts` `cutsPassed`). Claude Code's 4,096
   is the one documented; the starter guard's budget and the directory text's guard read it
   from there, so the number is in one place.
4. **The owner is told when a connected app cuts their file** (`owner/src/definition.ts`
   `cutNotice`, notice `instructions_cut`). When `instructionsRead` tells a connection a file
   past any recorded cut, it reads which apps the owner connected (`Grants.apps`) and, for
   those whose cut it passes, says once a version (the version in the detail) which surface
   cuts it, by how many characters, and the fix: move detail into the skills the file names.
   Measured as a JavaScript string's length, as the client's own code counts; a character is at
   least one UTF-16 unit, so a file within by this count is within by any.
   - **When**: at a connection, the one time the file is told and the text is in hand. The
     check costs nothing more on a connection whose file passes no recorded cut; one past it
     takes one more unit, for the connected apps and the notice.
   - **Which apps**: the connected ones, by the vendor each grant's sign-in knew. Claude's app
     covers Claude.ai (which drops instructions) and Claude Code (which cuts them); the grant
     cannot tell them apart, so the notice names the surface that cuts, and the app.
5. **A main agent's cut refuses nothing.** The main agent is the user's own engine, outside the
   sandbox; the file is the owner's, and the other connected apps (ChatGPT, Gemini CLI) read it
   whole. Refusing to tell it would leave them none, and refusing the connection is what review
   6101909775 corrected: no agent could then write the fix. A run's engine is ours to start,
   so there a cut refuses (Fact 8); a main agent's is not, so there the owner is told.

**Against Direction 1 to 3.** One definition: the same `AGENTS.md` steers the sandbox's engines
and the owner's main agents, and each place it would be read wrong or short is refused or told,
never silently altered. Engine differences are data (the records, `apps.json`). The owner's file
stays theirs: the fix is theirs to make, in their files.

## Rejected

- **Rewriting or trimming the owner's copy.** It is theirs; the starter's shorter version does
  not replace it.
- **Telling the owner of every app's cut whatever they connected.** A cut of an app they never
  connected changes nothing they see.
- **The words of each runner refusal in the owner too.** They would be a second copy of the
  app's `eventShown`; the notice names the code and file and sends the owner to the run.

## Owed

- [x] The sync's `sync_unnamed` notice is added once a frame, naming the VM's escaped paths:
  bound it as `run_refused` is, once a run and keyed by data (`fix/sync-unnamed-notice`).
  Done (#5880): keyed on the agent alone, `sync-unnamed-notice.md`.

- [ ] live: at the dark redeploy, the stage owner's connected Claude Code session is told their
  4,621-character `AGENTS.md` whole, and the owner's notices hold one `instructions_cut` for
  its version.

## Sources

All read 2026-11-29.

1. https://code.claude.com/docs/en/memory: "AGENTS.md", "When Claude Code reads AGENTS.md",
   "How it works" and "My CLAUDE.md is too large".
2. https://learn.chatgpt.com/docs/agent-configuration/agents-md (from
   developers.openai.com/codex/guides/agents-md).
3. https://github.com/google-gemini/gemini-cli/blob/v0.66.0/docs/cli/gemini-md.md.
4. https://unpkg.com/@earendil-works/pi-coding-agent@1.6.0/docs/configuration.md, and the
   package's `dist/core/resource-loader.js`.
5. https://code.claude.com/docs/en/mcp, "For MCP server authors".
6. https://developers.openai.com/apps-sdk/build/mcp-server.
7. https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md.
8. https://code.claude.com/docs/en/claude-directory: `.claude/settings.json`,
   `.claude/settings.local.json`, `.mcp.json`, `.claude/rules/`, `.claude/commands/`,
   `.claude/agents/`, `.claude/workflows/`, and `AGENTS.md` in "Project root, `.claude/`, or
   any directory".
