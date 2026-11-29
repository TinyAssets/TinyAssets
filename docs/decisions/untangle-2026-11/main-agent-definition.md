# main-agent-definition as built (2026-11-29)

`untangle/main-agent-definition`, the founder's call 1 (`founder-answers.md`): the door serves
the owner's `AGENTS.md` and skills to the user's own main agent, in place of the fixed client
text and the starter paths it restated, and each profile names its instructions. The research
came first, as its own step (Fact 14); the design was chosen from it and checked against
Direction 1 to 3. `agent-definition-door.md` (#5733) built the resources, the `agent` prompt and
the Skills extension; this PR builds what reaches a main agent unasked. PL2 (`untangle/place-rule`)
builds on it: the starter's instructions per place, with ADR-040 decision 5's steer.

## Research: what each main agent loads, and how (read 2026-11-29)

"Auto" is loaded into the model's context with no step of the user's; "picked" needs the user
to choose it; "model" is fetched by the model itself through a tool. A dash is a page that
documents nothing for that channel.

| Main agent | Server `instructions` | Prompts | Resources | Skills extension |
|---|---|---|---|---|
| Claude.ai chat, Desktop, mobile (connectors) | Not passed to the model [1] | Picked from the + menu, where shown; a custom connector's are not shown at all [2] | Picked from the + menu on the web, then read by the model; Desktop chat offers none [3]; the model cannot read one itself [4] | Not documented; one report of the native picker working, with an approval, after an organization setting [5] |
| Claude Code (terminal, Desktop's Code tab, cloud sessions) | Auto: "Only tool names and server instructions load at session start"; cut at 4,096 characters [6]. This cloud session shows the stage connector's instructions in its own context | Picked: `/server:prompt` commands [6] | Picked by `@`, and model: "Claude Code automatically provides tools to list and read MCP resources" [6] | Model-loaded, in beta, but "cloud sessions" are not supported [6] |
| ChatGPT (apps, developer-mode connectors) | Auto since 2026-05-26: "ChatGPT now reads MCP server instructions returned during initialization" [7]; "Keep the most important details in the first 512 characters" [8] | - [8][9] | Only UI templates documented [8] | - (a plugin carries skills) |
| Codex | Auto: "ChatGPT and Codex use these instructions alongside tool metadata" [8] | - | - | - |
| Grok (grok.com connectors) | - : "Grok will discover the tools your MCP server exposes" [10] | - | - | - |
| Meta Muse | - : the connector docs cover tools only [11] | - | - | - |
| Gemini app (custom apps) | Read: developer mode "Lists the server instructions and all operations returned by your server's `tools/list`" [12] | - [13] | - [13] | - |
| Gemini CLI | Auto: "appended to the system instructions" [14] | Picked: slash commands [14] | Picked by `@` [14] | - |
| VS Code (Copilot chat) | - [15] | Picked: `/mcp.<server>.<prompt>`, but "isn't exposed in Copilot sessions" [15] | Picked: Add Context, MCP Resources [15] | Experimental and off by default; "Allow Skills from <server>?" before it loads [16] |
| Copilot cloud agent | - | No: "do not currently support resources or prompts" [17] | No [17] | - |

What this shows:

1. **No main agent loads a prompt by itself.** A prompt is always the user's pick, and Claude.ai
   does not show a custom connector's prompts at all [2]. A resource is the user's pick too,
   but in Claude Code, whose model reads resources through its own tools [6].
2. **Server instructions are the one channel that reaches the model unasked**, in ChatGPT,
   Codex, Claude Code (a main place of ADR-040, cloud sessions included), Gemini CLI and the
   Gemini app. Claude.ai chat drops them [1].
3. **Tools reach every main agent**, and are the only channel Grok, Muse and the Copilot cloud
   agent document.
4. **The cuts.** Claude Code cuts a server's instructions at 4,096 characters [6]. ChatGPT asks
   for the key details in the first 512 [8].
5. **A directory listing may not pull instructions in.** Anthropic's directory refuses software
   that directs Claude "to dynamically pull behavioral instructions from external sources" (2F),
   and asks to be told of a material change to a description after inclusion (3H) [18].
   OpenAI's review scans the instructions (`plugins/SUBMIT.md`).

## Decided

1. **The owner's own connector (`custom`) is told its agent's `AGENTS.md` as its
   `instructions`**, its bytes as stored. That is the agent the caller acts as: its grant's,
   `main` until the owner names another. Most main agents load that channel unasked and no
   other (2), so the owner's own definition steers their own main agent, with no platform text
   between, and an edit of the file is what the next connection is told.
   - This replaces `CLIENT_INSTRUCTIONS`. That text restated the shared-brain skill's rules,
     the starter's paths (`/workspace/goals/index.md`, `/workspace/index.md`, `USER.md`) and
     the onboarding skill's steps (`doors/onboarding.json`, which `plugins/build.mjs` made
     from the skill). The file and its generator are gone.
   - Its sentence naming the `agent` prompt went with it. The prompt, the resources and the
     Skills extension stay, for the clients where the user pulls them in (Claude.ai's +
     menu, Claude Code, Gemini CLI, VS Code) and for Claude Code's model, which reads
     resources itself.
   - Held where the grant reads files outside any command center (`may(grant, "read_files",
     {universe: null, agent})`): the owner and a full grant, the owner's own main agents. A
     scoped grant, an outside client's in a center, is told none and is served its tools
     still. An agent that is gone (the grant shows the owner `agent_live: false`) is told
     none, though its folder's `AGENTS.md` is still there, never another's in its place.
   - A file past `DEFINITION_BYTES_MAX` is refused `result_too_large`, and one that is not
     UTF-8 is refused `agent_file_invalid`, naming the file: never cut, never half-read
     (Fact 8). The owner's app reaches no MCP door, so the owner can always fix it.
2. **Each profile names its instructions, as data (`contract/profiles.json`,
   `profileInstructions`).** `custom` names the agent's instructions file (`AGENT_FILES`'
   key); `directory` names its fixed text; `run` names none. `doors/src/instructions.ts` is
   gone. `AGENT_PROMPT` is the contract's (`agent-definition.ts`), so the served-text guard
   reads it in node.
   - **`directory`** keeps a fixed text, reviewed with the listing (5). It names only this
     server's tools and no path of the starter's. A listing's plugin carries the starter's
     skills, onboarding among them (OpenAI's `onboardingSkill`). No grant names `directory`
     yet; `SUBMIT.md` says a listing's grants must name it before it goes live.
   - **`run`** names none: a run's engine reads its agent's `AGENTS.md` as its own instruction
     file (each record's `definition.instructions`, which the runner projects). The door's
     `RUN_INSTRUCTIONS` restated the starter's scratch rule, which `AGENTS.md` and the `scratch`
     skill hold.
3. **The object answers the instructions with the tools (`toolProfile`)**, in the one call
   each MCP request already makes. Its row is now `units` and `seeded`, so a new owner's first
   connection waits for the starter and is told `main`'s file. The answer's `profile` is
   `unread`: the doors read it no more, and their version before still does (the owner deploys
   first, `deploy/handed.ts`).
4. **The starter's `AGENTS.md` fits every cut (version 12).** It is 4,068 bytes, within Claude
   Code's 4,096 characters and within `INLINE_BYTES`, so each call's read of it touches no
   bucket. Its first 512 characters hold who the agent is and what it reads first: the
   profile, the map, the goals, then the shared brain. "Where you run" now covers a main agent,
   which reaches `/workspace` through the `tinyassets` tools. The starter guard holds the
   size. PL2 writes the per-place steer.

**Against Direction 1 to 3.** One definition for every engine: the sandbox's engine reads
`AGENTS.md` as its instruction file, and the user's own main agent the same file as its server
instructions (Direction 2). No provider-specific code: what each profile is told is data. The
agent's abilities stay editable files (Direction 3): the owner edits `AGENTS.md`, and their
ChatGPT, Claude Code and Gemini follow it at their next connection.

**Rejected.**

- **A tool that returns the definition.** It reaches every main agent, but it is tool text that
  steers, which call 1 rules out.
- **Platform text before the owner's file.** That is a fixed client text again, restating the
  starter.
- **Reading the file only on `initialize` and `server/discover`.** The SDK takes the
  instructions when the server is built, and the method is in a 2026-07-28 header but only in
  a 2025-11-25 body, so the read would need two era-specific peeks. One read in the call the
  doors already make costs a SQL row for a file the size of the starter's.

## What the recorders show

`rpc` and `rv` differ: `toolProfile` answers `instructions`. Declared in the body.

## Owed

- [ ] An owner's `AGENTS.md` past a main agent's recorded cut (Claude Code's 4,096
  characters) tells the owner, as one past an engine's cut refuses the run
  (`untangle/record-instructions`).
- [ ] live: the owner's edit of `AGENTS.md` steers a connected ChatGPT and a Claude Code cloud
  session at their next connection, and Claude.ai chat still drops server instructions
  (anthropics/claude-ai-mcp#93), at the dark redeploy.

`agent-definition-door.md`'s owed live check that Claude.ai's prompt picker shows `agent` waits
on anthropics/claude-ai-mcp#333 as well: Claude.ai shows no custom connector's prompts [2].

## Sources

All read 2026-11-29.

1. https://github.com/anthropics/claude-ai-mcp/issues/93 (open, `enhancement`, `backlog`):
   "Server instructions from initialize response not passed to model". Latest reports:
   2026-10-31, "I can confirm that 'custom connector' doesn't load server instructions";
   2026-11-12, instructions "never reach the model". #131 was closed as its duplicate on
   2026-03-31.
2. https://github.com/anthropics/claude-ai-mcp/issues/333 (open, `bug`, from 2026-05-21):
   prompts from custom remote connectors no longer appear; 2026-08-24, not in the + menu, the
   Connectors submenu or the `/` popup, while `prompts/list` answers.
3. https://github.com/anthropics/claude-ai-mcp/issues/1247 (open, 2026-11-10): "On claude.ai,
   the same remote connector on the same account works: its resources can be attached from
   the + menu and are read by the model"; Desktop chat calls `resources/list` and reads none.
4. https://github.com/anthropics/claude-ai-mcp/issues/23 (open, `enhancement`): the maintainer,
   2026-02-10, that resources and prompts are supported in the UI, where users add them, and
   model access is an enhancement with no short-term plan.
5. https://github.com/anthropics/claude-ai-mcp/issues/1160 (open, from 2026-10-19): "Support the
   Skills over MCP extension (SEP-2640) in Claude chat, Claude Desktop and Cowork"; 2026-11-25,
   "We selected a Flex MCP skill in the native picker, approved it once", after "Enabling Chat
   and Cowork unified".
6. https://code.claude.com/docs/en/mcp (undated): "Use MCP resources" (`@` mentions; "Claude
   Code automatically provides tools to list and read MCP resources when servers support
   them"); "Use MCP prompts as commands"; "Scale with MCP tool search" ("Only tool names and
   server instructions load at session start"; "Server instructions, and the description of a
   tool that loads upfront: 4,096 characters"); "Use skills from MCP servers" (public beta;
   not supported in "cloud sessions, `claude -p`").
7. https://developers.openai.com/plugins/changelog, 2026-05-26: "ChatGPT now reads MCP server
   instructions returned during initialization."
8. https://developers.openai.com/apps-sdk/build/mcp-server (undated): "ChatGPT and Codex use
   these instructions alongside tool metadata"; "Keep the most important details in the first
   512 characters"; resources only as UI templates; prompts not mentioned.
9. https://developers.openai.com/api/docs/guides/developer-mode (undated): tools, and "Use the
   MCP `instructions` field for server-wide guidance"; prompts and resources not mentioned.
10. https://docs.x.ai/grok/connectors (undated): "Grok will discover the tools your MCP server
    exposes"; nothing on prompts, resources or instructions.
11. https://platform.muse.ai/docs (undated): tools, their documentation and classification only.
12. https://developers.google.com/connected-apps/mcp/dev-mode (last updated 2026-10-28): the Tool
    Schemas tab "Lists the server instructions and all operations returned by your server's
    `tools/list` endpoint."
13. https://support.google.com/gemini/answer/17209137 (undated): a custom app by its MCP server
    URL; "The MCP server must follow the standard MCP specifications"; nothing on prompts or
    resources.
14. https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md: "Gemini CLI
    supports MCP server instructions, which will be appended to the system instructions";
    prompts "executed as slash commands"; resources referenced with `@`.
15. https://code.visualstudio.com/api/extension-guides/ai/mcp (2026-11-25): "The editor's
    `/mcp.<server>.<prompt>` completion flow isn't exposed in Copilot sessions. Use skills to
    distribute reusable workflows."
16. https://code.visualstudio.com/docs/agent-customization/agent-skills (2026-11-25): "Use skills
    from an MCP server" is "experimental", "off by default", and asks "Allow Skills from
    <server>?" first.
17. https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/extend-cloud-agent-with-mcp
    (undated): "Copilot cloud agent and Copilot code review only support MCP tools. They do not
    currently support resources or prompts provided by the MCP server."
18. https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy (updated
    2026-10-27): 2F, 2G and 3H.
19. https://modelcontextprotocol.io/specification/2026-07-28/schema (`DiscoverResult`) and
    2025-11-25 (`InitializeResult`): `instructions` is "a 'hint' to the model", which "MAY be
    added to the system prompt".
