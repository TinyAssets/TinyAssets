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
   `{"name": <an agent id>, "description": <printable text>}` and nothing else, read whole by
   `agentPackage` (`contract/src/agent-definition.ts`), one of the agent's definition files
   (`AGENT_FILES.package`): a manifest that does not read is refused `agent_file_invalid`,
   naming the file. It widens nothing, so a starter version that adds one installs it. No
   `version` (a copy is never updated from its package), no list of files (the folder's layout
   is the list), none of the starter's `class`, `widens` or `retired` (its update rule over a
   workspace it keeps current, which a copy never has).
2. **The starter's `main` is the first package** (starter version 17): its folder ships a
   `manifest.json`, so every owner holds the default agent as a package from their first wake.
   Its `AGENTS.md` names its `SOUL.md` as the one in its own folder under `agents/`, no
   longer `agents/main/`, so a copy reads its own; the line is 8 characters shorter, inside
   the 512 ChatGPT asks the key details in (`owner/guards/starter.test.ts`).
3. **Install by copy is one door, `package_copy`** (`owner/src/packages.ts`
   `packageCopy`), on every profile (the directory's, the custom connector's and a run's)
   and the owner app's `tools/<name>`. Its words say copy, not install: nothing TinyAssets
   serves an agent asks it to install anything (`doors/guards/served.test.ts`, the
   connector directories' rule), and the install is a copy. It is a write in the owner's trees (`ownersTree`, as
   `file_write` there): the owner in its session, a full grant or its runs; never a narrowed
   grant. It reads the manifest and the agent's JSON files whole and checks each by its reader;
   a folder with no manifest or no `agent.json` is no package (`invalid`). Then the files plane
   copies the folder in one transaction (`Files.copy`): each file the same stored content, no
   byte read or sent, as the caller's write under its quota, never over anything (`exists`),
   and refused `conflict` when a file it checked changed meanwhile. History reads `mkdir` and
   `write` (no new op, so no migration).
4. **The whole read is shared.** `Launcher.#whole` and `definitionText` moved to
   `owner/src/whole.ts`, which the admission and the install both call, under the recorded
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

## Untangle

- Fixed, a hidden link: `main`'s `AGENTS.md` named its own folder, so any copy read main's soul.
- Fixed, a copy waiting to happen: the whole read of an owner's JSON file was the launcher's
  private method; the install would have been its second copy. One function now.
- Kept: the app's "New agent" form, until the template picker replaces it (call 8).
- Added: none of the four kinds. `Files.copy`'s `expected` is the install's check that what it
  copies is what it read; the copy has no other caller yet, and the picker will be one.

## Owed

- [ ] The "New agent" form becomes a template picker over the owner's packages, `main` first,
  calling `package_copy`; its UI-only `AGENT_NAME` goes (call 8, `untangle/template-picker`,
  `tasks.md` Step 5, before the window).
- [ ] A package directory: one owner's published package found and installed by another,
  through the postmaster, after it lands (`untangle/package-directory`, `tasks.md` Step 19).
