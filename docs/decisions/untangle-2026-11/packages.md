# packages as built (2026-12-13)

`untangle/packages`, founder call 9 (`founder-answers.md`; ADR-039 decision 3): "A package is
the starter format generalized: a folder of agent files plus a manifest. Any owner can publish
one, and installing it copies it. The format and install by copy come before the cutover."

## Research, in short

- The starter was the only package: a workspace seed plus one agent, `main`, kept current by
  the dpkg conffile rule (`owner/src/starter.ts`). An agent is the files under
  `/workspace/agents/<agent>/` (ADR-034 decision 2); the only way to make one was the owner
  app's "New agent" form, which wrote two files from the page.
- The market (read 2026-12-13): Claude Code's plugin manifest requires only `name`
  (code.claude.com/docs/en/plugins-reference); OpenAI's adds `version` and `description`
  (developers.openai.com/codex/plugins/build); both find components by the folder's layout,
  install by copying the folder into a cache, and are shared as a repository or a zip outside
  their reviewed directories (code.claude.com/docs/en/plugin-marketplaces). A GitHub template
  repository is a copy with no link back. Agent Skills and the agent files of VS Code and
  GitHub require a `name` and a `description`.
- "Package" already names the npm packages a Worker may import (`worker-packages.md`). This
  format's file is `manifest.json`, never npm's `package.json`, and its names are
  `agentPackage`, `packageCopy` and `package_copy`.

## Decisions

1. **A package is an agent's folder plus `manifest.json`.** The manifest is
   `{"description": <printable text>}` and nothing else, read whole by `agentPackage`
   (`contract/src/agent-definition.ts`), one of the agent's definition files
   (`AGENT_FILES.package`): a manifest that does not read is refused `agent_file_invalid`,
   naming the file. It widens nothing, so a starter version that adds one installs it.
   - No `name` (review 6319109940): the folder names the package, as it names the agent. A
     `name` was a second copy of it, which the install would have had to rewrite and a
     `file_rename` would have left stale: a copy of `main` as `writer` still said `main`. The
     vendors' manifests need a name because a plugin lives in a cache or a marketplace's list
     apart from its folder's name; Agent Skills, whose skill is a folder like ours, require
     the name to equal the folder's. The template picker lists the packages of
     `/workspace/agents/*/` by folder and description (`doors/src/app.ts` `packageList`,
     `template-picker.md`), and the package
     directory (owed below) will name a published one by its owner and folder; the installer
     names the copy either way.
   - No `version` (a copy is never updated from its package), no list of files (the folder's
     layout is the list), none of the starter's `class`, `widens` or `retired` (its update rule
     over a workspace it keeps current, which a copy never has).
2. **The starter's `main` is the first package** (starter version 17): its folder ships a
   `manifest.json`, so every owner holds the default agent as a package from their first wake.
   Its `AGENTS.md` names its `SOUL.md` as "`SOUL.md` in `/workspace/agents/<you>/` (`you`
   from `agents_list`)", no longer `agents/main/`, so a copy reads its own on every engine
   (decision 7). The line is 6 characters longer than main's: the key details now end at
   510 of the 512 characters ChatGPT asks them in (`owner/guards/starter.test.ts`).
3. **Install by copy is one door, `package_copy`** (`owner/src/packages.ts`
   `packageCopy`), on every profile (the directory's, the custom connector's and a run's)
   and the owner app's `tools/<name>`. Its words say copy, not install: nothing TinyAssets
   serves an agent asks it to install anything (`doors/guards/served.test.ts`, the
   connector directories' rule), and the install is a copy. It is a write in the owner's
   trees (`ownersTree`, as `file_write` there): the owner in its session, a full grant or its
   runs; never a narrowed grant. It reads the manifest and the agent's JSON files whole and
   checks each by its reader; which folder is a package is `folderPackage`'s one rule, which
   the app's list keeps too: one whose manifest is no file is none (`not_found`), and one with
   a manifest but no `agent.json` file is refused `invalid` (`template-picker.md` decision 7).
   Then the files plane copies the folder in one transaction (`Files.copy`):
   - each file the same stored content, no byte read or sent;
   - as the caller's write under its quota (the owner's index and a client's share alike);
   - never over anything (`exists`), and refused `conflict` when a file it checked changed
     meanwhile;
   - no path past `MAX_PATH_BYTES`, which no door could name (`invalid`, before anything is
     written; review 6319582591), held by the one check a rename and a sync's conflict copy
     use too (`files.ts` `rebased`);
   - every entry, a starter's pending update (`<file>.ta-new`) beside its file too: the
     copied `AGENTS.md` carries the `.ta-new` rule, so the copy's agent adopts it only when
     its owner asks. Review 6319109940 had the copy skip it; review 6319764500 reversed
     that, since the skip was a special case (`files.ts` importing the volatile
     `starter-package.ts`) and dropped a file from a copy answered as whole.
   History reads `mkdir` and `write` (no new op, so no migration).
4. **The whole read is shared.** `Launcher.#whole` moved to `owner/src/whole.ts`, and
   `definitionText` to `contract/src/agent-definition.ts`, since the app's list decodes as the
   object does (`template-picker.md` decision 5); the admission and the install both call
   them, the read under the recorded
   ceiling `ADMITTED_FILE_BYTES` (its `limits-audit.md` row and its `holds.ts` comment name
   both). No new limit.
5. **Publishing is sharing the folder**, as the vendors' plugins are shared outside their
   directories: a package is plain files, which its owner shares as a repository, a zip, or an
   upload into another owner's files. One owner finding another's package inside TinyAssets is
   traffic between owners, which goes only through the postmaster (call 16): a capability, after
   the cutover under its bar ("Missing capabilities can follow"), owed below.
6. **A copy is not updated from its package.** It is the owner's own agent; a newer package
   installs again under another name, or the owner's agent merges it as it merges a starter
   `.ta-new`. No commitment names updates, so none is owed.
7. **`agents_list` names the caller's own agent, `you`** (review 6320111140), from
   `actingAgent`: a run's own, a client's the one its grant names (`main` unless the owner
   names another, so the owner's connector's `main`), the owner's own session `main`. The
   owner's connector is told `AGENTS.md` as raw MCP `instructions`, with no path
   (`owner/src/definition.ts`, `doors/src/mcp.ts`), and after a copy `/workspace/agents/`
   holds several folders, so "beside this file" pointed nowhere there; before this no tool
   told an agent its name. One fact for every engine and caller, so one definition (Direction
   2), and the text is never templated per caller. It also lets `AGENTS.md` and
   `rooms-and-board` say which `room_id` is the owner's room, as `withRooms` answers it
   (review 6320500344): in a run, the `owner_agents` entry named `you`; as a connection,
   yours under `agents`, every room null until its `agent_register` is approved. Rejected:
   - naming the `tinyassets://agent/<agent>/SOUL.md` resource: it still needs the name, and
     only a client that surfaces resources shows it, which is why `instructions` exists;
   - neutral wording ("beside this file"): true in a sandbox, nowhere on the connector, and
     the review's point left open.
   The tool's description names `you`; `doors.json`'s `answer` does not, since it declares
   only the fields the doors' own code reads (`doors/guards/answer-reads.test.ts`).

## Untangle

- Fixed, a hidden link: `main`'s `AGENTS.md` named its own folder, so any copy read main's soul.
- Fixed, a copy waiting to happen: the whole read of an owner's JSON file was the launcher's
  private method; the install would have been its second copy. One function now.
- Fixed (review 6319582591), a bound left out twice: `Files.rename` built each moved path with
  no length check, and `Files.copy` copied that; a move into a longer name could commit a path
  past `MAX_PATH_BYTES` that no door can name. Rename, copy and the sync's conflict copy now
  share one check (`rebased`), each refusing before it writes.
- Removed (review 6319764500), a special case: the copy skipped `*.ta-new` by the starter's
  suffix, a stable module importing a volatile one; it copies every entry now.
- Fixed (review 6320111140), a hidden link: line 4 found `SOUL.md` by where `AGENTS.md`
  sits, which the connector's `instructions` never carry. `agents_list`'s `you` names the
  folder on every engine. "Your own `agents_list` entry" in `AGENTS.md` and
  `rooms-and-board` named no entry; it now says which, and that a connection has no room
  until its registration is approved (Fact 17; review 6320500344).
- Removed (review 6320721052), a special case: `Ledger.#identity` answered null for an
  identity with "more" than one enabled agent, which the registry's unique key
  (`outside_client`, `outside_family`, since migration 44) never allows, and that dead
  branch read as a second null case the text did not name. It takes the identity's one
  enabled agent now; the text was true and stays (`ledger.test.ts` "is one agent per outside
  identity").
- Found, left as decided: `main`'s `AGENTS.md` sits within 20% of two fixed bounds a guard
  holds, the 512 characters (510) and the starter's instructions budget (3,261 of 3,276
  bytes). Both are fixed copy that never grows with use.
- Kept: the app's "New agent" form, until the template picker replaced it (call 8,
  `template-picker.md`).
- Added: none of the four kinds. `Files.copy`'s `expected` is the install's check that what it
  copies is what it read; `packageCopy` is `Files.copy`'s one caller, and the picker calls
  `package_copy` (`template-picker.md`).

## Owed

- [x] The "New agent" form becomes a template picker over the owner's packages, `main` first,
  calling `package_copy`; its UI-only `AGENT_NAME` goes (call 8, `untangle/template-picker`,
  `tasks.md` Step 5, before the window). Done: `template-picker.md`.
- [x] ~~A package directory: one owner's published package found and installed by another,
  through the postmaster, once it lands (`tasks.md` Step 5, call 16, `untangle/postmaster`),
  on branch `untangle/package-directory`.~~ The postmaster's rule landed (call 16, `untangle/postmaster`);
  its Worker did not, so the directory's wait moves to the line below.
- [x] ~~A package directory: one owner's published package found and installed by another,
  through the postmaster's Worker, which lands with its first sender (`postmaster.md`'s Owed
  line, `untangle/postmaster-worker`), on branch `untangle/package-directory`.~~ The Worker
  landed (`untangle/postmaster-worker`, `postmaster-worker.md`); the directory is owed anew below.
- [x] ~~A package directory: one owner's published package found and installed by another,
  through the postmaster's Worker (`postmaster-worker.md`): its doors on the publisher's
  object, each at a step whose caller takes the `visitor` kind; the sender's half, unless
  another sender lands it first (`postmaster-worker.md`'s Owed line); and how a package's bytes
  cross owners, researched first; on branch `untangle/package-directory`.~~ Split by
  `untangle/package-directory` (`package-directory.md`): researched; the publisher's half
  landed, `published.json` and its two doors at a `visitor` step, a package's bytes crossing
  as their paged answers; the sender's half and the install are owed below.
- [x] ~~One owner's published package installed by another: the sender's half
  (`postmaster-worker.md`'s Owed line, a queue ring, never a service binding), and the
  installer's listing of another owner's packages and `package_copy` of one through it, the
  copy landing whole, verbatim and the installer's own; on branch
  `untangle/package-directory-2`.~~ Split by `untangle/package-directory-2`
  (`package-directory-2.md`): the sender's half and the listing (`package_list`) landed; the
  copy is owed below.
- [x] One owner's published package installed by another: `package_copy` from another owner
  through the outbox, the copy landing whole, verbatim and the installer's own, its staging of
  a page's bytes researched first (`package-directory-2.md`, Found 4); on branch
  `untangle/package-directory-3`. Done: `package-directory-3.md`.
