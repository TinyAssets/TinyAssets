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
   one `fileList` page of `/workspace/agents`; each folder a package by the install's own rule
   (decision 7), from its `manifest.json` and `agent.json` entries (`fileStat`, no bytes) and
   the manifest read by the doors' `wholeFile`; a folder whose manifest is no file (a file among
   them, a folder holding none, one named `manifest.json`) is no package and not told; one the
   rule refuses otherwise is `refused` by its folder in the install's words; the folders past
   one page are told in `refused`; no agents' folder is no package. `MAIN_AGENT`'s first, then
   the listing's order.
   Rejected: the page parsing each manifest (a second reader, showing what the copy may refuse),
   and an owner door with a `package_list` tool (a door, row, handler and release order, and a
   tool every engine carries, for what `file_list` and `file_read` already do).
4. **A manifest is at most 8 KiB of text** (`PACKAGE_MANIFEST_MAX`), held by its one reader,
   `agentPackage`, so the copy refuses past it too: a 1,024-character description fits at its
   widest escaping (6,163 bytes), and a list draw reads at most `MAX_LIST` x 8 KiB. The list
   tells a larger file from its size (`folderPackage`), reading none of it past `PACKAGE_FILE_MAX`,
   the text's bound and a byte-order mark's three bytes, which `definitionText` drops, so the list
   and the copy refuse the same files in the same words (the words name the bound, not the size,
   which differ by the mark). Two `limits-audit.md` rows derive both, the route's with its
   measured CPU.
5. **`definitionText` and `MAIN_AGENT` moved to the contract** (`agent-definition.ts`,
   `text.ts`), since the doors' list decodes and orders as the owner object does, and the doors
   never import `owner/src`.
6. **Gone with the form:** the `capabilities` route and `CAPABILITY_WORDS`, each with one caller.
7. **One package rule** (review 6100, thread 4906337721): `folderPackage`, beside
   `agentPackage`, takes what a folder holds (its `agent.json` and `manifest.json` entries, and
   the manifest's bytes where `packageRead` says) and gives the package or its refusal in one
   set of words: a manifest that is no file is no package (`not_found`, "<folder> holds no
   manifest.json: a package is an agent's folder holding its agent.json and a manifest.json");
   one without an `agent.json` file is refused `invalid` in the same words; then the manifest's
   bound and its reader. The list and the install both call it and keep no test or words of
   their own. As first built, the list took any folder with a manifest that read, so it listed a
   folder the install refuses. The list reads `agent.json`'s entry only: at most four reads of
   the owner object a folder, 4 x `MAX_LIST` + 1 (4,001) a draw, inside Workers Paid's 10,000
   subrequests (its `limits-audit.md` row). The install's own "is no folder" refusal went: a path
   that is no folder holds no manifest. Its answer for a folder holding no manifest is now
   `not_found`, not `invalid`; the app's texts and `package_copy`'s `package` field say the
   rule's words.

## Untangle

- Removed, a second rule: `AGENT_NAME`, a stricter copy of `AGENT_ID` in the page.
- Removed, a second path: the page building and writing an agent's definition; `package_copy`
  is the app's one way to make an agent.
- Removed, dead code: `writeNew`, the `capabilities` route, `CAPABILITY_WORDS`.
- Fixed, copies waiting to happen: `definitionText` and `MAIN_AGENT` were the owner object's
  alone; the list would have been their second copy.
- Fixed, one rule in three places (review 6100, thread 4906337721): the list's test of a
  package, the install's, which disagreed on a manifest without an `agent.json`, and the
  install's "is no folder" check; now `folderPackage` alone.
- Fixed, a stale list of readers (review 6100, thread 4906337724): `wholeFile`'s doc and its
  `limits-audit.md` row named two of its three readers, not the manifest's.
- Fixed, an unbounded read: `manifest.json` had no bound; one draw of a list could have read
  `MAX_LIST` files at a chunk each.
- Fixed (Fact 17), a stale count: `limits-audit.md`'s summary said 183 technical ceilings of 212
  rows against 189 of 219 on main; recounted with this branch's two (191 of 221).
- Fixed, a test that hid the change: the e2e's mcp.json step created `helper/mcp.json` "only if
  absent"; `helper` is now a copy of `main` and holds main's, so the step writes against its etag
  and puts it back.
- Found, kept: `AGENT_ID` takes a name the files layer refuses (`con`, `a.`); each rule is its
  own layer's (an agent's id, a portable file name), and the app shows whichever refuses.
- Found, kept (review 6100a, thread 4906659500): the list reads `agent.json`'s entry, not its
  text, so a folder whose `agent.json`, `mcp.json` or `hooks.json` does not read is still a
  choice, and the install refuses it `agent_file_invalid` in that file's reader's words, shown
  on the Agents screen. What makes a folder a package is `folderPackage`'s rule, which both
  keep; whether the copy's definition reads is the definition's readers' (`checkDefinitionFile`),
  which the install runs and which a run's admission runs again. Running them in the list would
  read every folder's three files whole in one draw: a whole read (`wholeFile`, a `fileRead`
  and at most one `fileReadChunks`) replaces `agent.json`'s `fileStat`, so a folder takes the
  manifest's stat and whole read and three more whole reads, 1 + 2 + 3 x 2 = 9, and a draw
  9 x `MAX_LIST` + 1 (9,001), inside Workers Paid's 10,000 subrequests but within 20% of them,
  which the untangle skill's rule for a measure near its ceiling refuses; and the install
  already gives the refusal in the readers' words (review 6100b, thread 4906695939, corrected
  a count of 10,001 here).
- Found, kept: `/workspace/agents` written as a file makes the route throw `not_directory`, shown
  on the Agents screen in its words; the owner then has no agents there either.
- Added: none of the four kinds.

## Owed

None: call 8 is done. The package directory stays owed on `packages.md`'s line
(`untangle/package-directory`).
