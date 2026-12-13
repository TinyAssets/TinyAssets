# template-picker as built (2026-12-13)

`untangle/template-picker`, founder call 8 (`founder-answers.md`): "The "New agent" form becomes
a template picker that writes the agent's files. Its UI-only name rule (`AGENT_NAME`) goes with
it." On call 9's format (`packages.md`; ADR-039 decision 3).

## Research, in short

- The form (`doors/app/app.js`) wrote an agent itself: a folder, a two-line `AGENTS.md` and an
  `agent.json` built in the page from an engine select and capability checks, after its own
  name rule, `AGENT_NAME`, stricter than the platform's `AGENT_ID` (`Writer` and `notes.v2`
  refused in the app, taken by every door). So the app had a second way to make an agent, unlike
  `main`, beside `package_copy`, which it already reached through `tools/<name>`.
- No door listed packages: `agents_list` is the ledger's registry, not the folders. The app's
  list of owner files has a precedent, `sources` (`custom-source-app.md`): one listing, each file
  read by the contract's own reader, each that does not read told in `refused`, every draw
  bounded (`limits-audit.md`; review 6319762180 found a draw reading 4 GiB at one chunk a file).
  `manifest.json` had no bound.
- The market (read 2026-12-13): GitHub's "Use this template", Replit's Remix, Vercel's template
  list, Claude Code's and Codex's agent files: one source picked by its name and a short
  description, one name for the copy, the server's name rule shown as its refusal, and a plain
  copy the user then owns. Agent Skills caps a description at 1,024 characters
  (agentskills.io/specification). The research in full is in the PR's body.

## Decisions

1. **New agent is a picker.** The Agents screen lists the owner's packages, `main` first and
   chosen, each by its folder's name and its manifest's description, a Name, and "Make the
   agent": `tools/package_copy` `{package, agent}`, the one write, then the new agent's page. The
   copy's engine and scopes are its package's (main's `auto` and its seven); the owner changes
   them as files. The engine select, the capability checks and `writeNew` went.
2. **One name rule.** `AGENT_NAME` went. The name goes as typed; `agentId` and the files layer's
   `unportable` refuse a bad one, and the app shows the refusal through `report`.
3. **The list is a doors route, `packages`** (`doors/src/app.ts` `packageList`), as `sources` is:
   one `fileList` page of `/workspace/agents`; each folder's `manifest.json` read by the doors'
   `wholeFile` and checked by `agentPackage`; an entry holding none, a file among them, is no
   package (no kind test: a file's `manifest.json` is `not_found` as a bare folder's is); one that
   does not read (or is a folder) is `refused` in its reader's words; the folders past one page
   are told in `refused`; no agents' folder is no package. `MAIN_AGENT`'s first, then the
   listing's order.
   Rejected: the page parsing each manifest (a second reader, showing what the copy may refuse),
   and an owner door with a `package_list` tool (a door, row, handler and release order, and a
   tool every engine carries, for what `file_list` and `file_read` already do).
4. **A manifest is at most 8 KiB of text** (`PACKAGE_MANIFEST_MAX`), held by its one reader,
   `agentPackage`, so the copy refuses past it too: a 1,024-character description fits at its
   widest escaping (6,163 bytes), and a list draw reads at most `MAX_LIST` x 8 KiB. The list
   tells a larger file from its size (`packageFits`), reading none of it past `PACKAGE_FILE_MAX`,
   the text's bound and a byte-order mark's three bytes, which `definitionText` drops, so the list
   and the copy refuse the same files in the same words (the words name the bound, not the size,
   which differ by the mark). Two `limits-audit.md` rows derive both, the route's with its
   measured CPU.
5. **`definitionText` and `MAIN_AGENT` moved to the contract** (`agent-definition.ts`,
   `text.ts`), since the doors' list decodes and orders as the owner object does, and the doors
   never import `owner/src`.
6. **Gone with the form:** the `capabilities` route and `CAPABILITY_WORDS`, each with one caller.

## Untangle

- Removed, a second rule: `AGENT_NAME`, a stricter copy of `AGENT_ID` in the page.
- Removed, a second path: the page building and writing an agent's definition; `package_copy`
  is the app's one way to make an agent.
- Removed, dead code: `writeNew`, the `capabilities` route, `CAPABILITY_WORDS`.
- Fixed, copies waiting to happen: `definitionText` and `MAIN_AGENT` were the owner object's
  alone; the list would have been their second copy.
- Fixed, an unbounded read: `manifest.json` had no bound; one draw of a list could have read
  `MAX_LIST` files at a chunk each.
- Fixed (Fact 17), a stale count: `limits-audit.md`'s summary said 183 technical ceilings of 212
  rows against 189 of 219 on main; recounted with this branch's two (191 of 221).
- Fixed, a test that hid the change: the e2e's mcp.json step created `helper/mcp.json` "only if
  absent"; `helper` is now a copy of `main` and holds main's, so the step writes against its etag
  and puts it back.
- Found, kept: `AGENT_ID` takes a name the files layer refuses (`con`, `a.`); each rule is its
  own layer's (an agent's id, a portable file name), and the app shows whichever refuses.
- Found, kept: `/workspace/agents` written as a file makes the route throw `not_directory`, shown
  on the Agents screen in its words; the owner then has no agents there either.
- Added: none of the four kinds.

## Owed

None: call 8 is done. The package directory stays owed on `packages.md`'s line
(`untangle/package-directory`).
