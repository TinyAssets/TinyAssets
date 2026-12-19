# census-ready as built (2026-12-19)

`untangle/census-ready`: what the import window's census needs to read `ready: true`, after
the rehearsal census on run `reh2` (Actions run 50516782066) returned `ready: false` with
`unknown_entry: 82` and `pending_work: 1`. The research came first, as its own step (Fact 14):
the coordinator's note on that run (read at main `0cfdf2083`), then the old stack's code and
the engines' and tools' documented files, read here.

## Research, in short

- **Where the census's detail lands.** Each problem's place is written only to the per-owner
  table, 0600 on the import host (`cli.ts --table`, `window.sh`'s
  `$work/census/census.private.tsv`); the log gets the report's counts. Every unknown entry's
  place was `<level>/#<12 hex of its SHA-256>`, so even a name the platform made could be read
  only on the host, by hashing each name there.
- **One certain gap, from the old code.** `command_center_packages.py` `store_blob` writes each
  published package to `<root>/.command-center-packages/blobs/<sha256>.json`; `rules.ts` named
  only `packages.db` there. A sweep of the names the old code joins onto a data root found one
  more: `rollback.py` `_append_rollback_log` writes `<data root>/.agents/rollback.log`, and the
  owner box's data root is the image root (`owner_runtime.py`). The other names the sweep found
  sit below folders rules already take (the wiki's `pages`, `raw`, `log`), outside the image
  (the catalog's repository root is the data root's parent), or in an owner-written adapter's
  folder (`native-room-replies`).
- **The box's HOME was the image root.** `boxes/gvisor_runtime.py` starts every owner process
  with `HOME=/home/owner`, the owner mount (`owner_runtime.py` `OWNER_MOUNT`), and the owner
  daemon passes its environment to every tool it runs (`owner_process.py`). So what the box
  image's tools (`Dockerfile`: Python 3.11 with pip and pytest, Node 22 with npm and npx, git,
  gh, ripgrep, Playwright's Chromium) keep in HOME sits at the image root's top, where `ROOT`
  named none of it: pip's user install and cache (`.local`, `.cache`; the venv is read-only,
  so `pip install` falls back to the user site), npm's cache and settings (`.npm`, `.npmrc`),
  git's and gh's settings and stored sign-ins (`.gitconfig`, `.git-credentials`, `.config`),
  and Chromium's certificate store (`.pki`).
- **The agent's tools ran in its center.** `agent_loop/owner_tools.py` runs `bash` with `cwd`
  the center, so what those tools make in their working folder sits at a center's top: git's
  `.git`, npm's `node_modules`, `package.json` and `package-lock.json`, Python's
  `__pycache__`, pytest's `.pytest_cache`. `CENTER` named none of them. The old stack's own
  owner-box move carried every entry of a center to the owner (`box_layout_migration.py`,
  `("owner", center)`), so these are the owner's work.
- **The engine CLIs leave nothing at a center or root.** Claude Code, Codex, Gemini and Kimi ran
  as inference with their tools off (`providers/source_records/*.json`), `cwd` the image root,
  `HOME` a temporary folder per lease (`subscription_lease.py`), and their installs under
  `.ta-cli` (already dropped). Their own files (`.claude`, `.claude.json`, `CLAUDE.md`,
  `.mcp.json`, `.codex`, `.gemini`, `GEMINI.md`, `.kimi-code`; pi's `.pi`) are made only by
  their own runs in a project or HOME; the old stack never ran pi. So none is ruled here: one
  found would be an agent's own act, and shows as below.
- **What the rest of the 82 is cannot be read from the repo.** The likely rest is what the
  agent wrote at its center's top (`owner_tools.py`'s `write` takes any path under the root):
  names an owner or their agent chose, which no public rule can name.
- **`pending_work`.** The census refuses an owner whose `owner_volumes.work` is not null at the
  backup, but a box never run or an erased one's (`survey.ts` `noImage`). The backup pins each
  owner's published snapshot and "never serializes ordinary box work" (`platform_backup.py`).
  The window's stop ends requests (the tunnel), not the broker: a box mid-turn finishes, the
  host stops it once no work runs, and its snapshot is published `SNAPSHOT_QUIET` (900 s)
  after the stop, or at once when its newest is a day old (`owner_volumes.py` `deferred`); a
  scheduled wake can still start one. The broker's readiness skips `running`
  (`broker/routing.py` `readiness`, `include_running=False`), and its deploy drain
  (`BrokerLifecycle.deploy`) also selects a new image, so neither is the check. The old stack
  needs no fix: its own lifecycle drains it; what was missing is the window waiting for it.
- **`not_authkit: 1`.** `checklist.md`'s exclusion-list step already said the `canary` line is
  set when the census counts 1; the condition sat behind a long clause.

## Decisions

1. **The certain gaps are rules, each with its reason** (`rules.ts`): `blobs` in
   `.command-center-packages`, `drop`, as its `packages.db` table drops with the commons; `.agents`
   at the root, `drop`, the rollback engine's log (branches drop).
2. **The box's HOME names are root rules, `drop`** (`BOX_HOME`): caches, settings and sign-ins,
   as the engine CLIs' `.agent-home` drops. `drop` keeps each in the final backup alone.
3. **The box's tools' names in a center are `user` rules**: carried as the owner's files, and
   the sync's defaults (`DEFAULT_IGNORES`) leave `node_modules`, `__pycache__` and
   `.pytest_cache` in the final backup, as anywhere in the workspace. Each is a name the tool
   makes, not one the agent picks; `.venv` and `venv`, whose names the agent passes to
   `python -m venv`, are not ruled.
4. **The census names an out-of-place platform name, and counts the rest by level.** The
   public vocabulary is the one `rules.ts` already is: `published(name)` holds when a rule for
   the platform's own entries (any kind but `user`) gives that exact name, at any level; a
   `user` rule's names are the ones an owner or their agent writes under, and a minted
   family's member is no schema name, so neither is one. An unknown entry
   whose name is one is written as `<level>/<name>`, in the table and the report; any other
   keeps its digest in the table alone. The report gains `unknown_entries`, a count per
   `<level>/<name>` and per `<level>/#` (`withoutDigest`), so the log says, for example,
   `center/.gitconfig: 1, center/#: 70`. No digest leaves the host. Rejected: a second list of
   candidate names beside the rules, which every rule added would have to leave in step; and
   printing a file's extension (the old migration's report did), which is part of a name the
   owner chose.
5. **What the report can say of an owner's name.** An entry is printed by name only when a
   platform rule in this public file gives that name. An owner whose own file happens to
   carry one (a folder they named `scratch` in a center) is printed as that public word at
   its level: the log tells that the word is there, which the rule already publishes, and
   nothing the owner wrote. Every other name stays a digest on the host. Whether even that
   coincidence may be printed is part of the founder's call on owner-chosen names (owed below);
   until then it stands as the smallest that tells the operator which platform names are out
   of place.
6. **The window waits for every box to sleep before the backup** (`checklist.md`, "Then every
   box sleeps, its snapshot published, before the backup"; `tasks.md` Step 10). Its check is a
   read-only query of `owner_volumes` on the droplet that prints each work kind the census would
   count and how many boxes hold it, nothing else; the backup is then taken by hand
   (`sudo systemctl start tinyassets-backup.service`, `deploy/DEPLOY.md`'s trigger). A line
   that does not clear stops the window and goes to the founder (Step 10's edge cases). The
   census's `refusals` now say the same for `pending_work`, since its fix is the old stack's.
7. **The `canary` line is stated first and in bold** in step 4 of the credentials, with
   `reh2`'s count beside it.

## Mutations

Each run against `guards/census.test.ts` and `guards/rules.test.ts`, then restored:

- `blobs` renamed in its rule: 3 tests fail.
- `BOX_HOME` without `.npm` and `.npmrc`: 3 fail. The tools' center names renamed: 3 fail.
- `unknownAt` always the digest: 1 fails; always the name: 5 fail; `published` counting
  `user` rules' names: 1 fails.
- `withoutDigest` keeping the digest: 1 fails.
- `pending_work`'s words removed: 1 fails.

## Untangle

- One place for each unknown entry's place: the four sites that wrote
  `<level>/${hidden(name)}` call `unknownAt`; the format of a digest and its cut to `#`
  (`withoutDigest`) sit beside `hidden` in `survey.ts`, so the census reads no format of its
  own.
- No second list: the names the census may print are `rules.ts`'s own (decision 4).
- A copy, kept and cited: the drain read in `checklist.md` repeats the census's exemption
  (`survey.ts` `noImage`: no snapshot and work `create` or `erase`). A doc cannot import it;
  it names its source, and was run against the old schema (checked above).
- No special case, shim or test-only hook added.

## Checked and left

- The bundle builder reads the same survey, so the rules hold there too; `erasure.ts` reads
  image stores, not these names.
- A rehearsal stops nothing, so a re-census of `reh2` counts its `pending_work` again: the copy
  is fixed. Only a run whose backup was taken with every box asleep shows `ready: true` end to
  end (owed below).
- The drain query was run against a table made by the old stack's own `schema`
  (`owner_volumes.py`), with a row of each work kind: it printed `create`, `restore`, `running`
  and `snapshot` once each, and nothing for a never-run box, an erased one or a box asleep, as
  the census counts them. It has not run on the droplet (owed below).
- Open PR #6138 (`untangle/s6-app-serving-2`) edits `census.ts`'s `published_app` words,
  `checklist.md`'s close and `tasks.md`'s S6 lines; this branch touches none of those lines.

## Owed

- [ ] Re-run `census` on `reh2` once this merges (live: the operator's dispatch), and read its
  `unknown_entries`: each `<level>/<name>` is a platform name out of place, ruled with its
  reason (`untangle/census-ready-2`); each `<level>/#` count is a name an owner or their agent
  chose, decided by the founder below.
- [ ] Founder call: what the import does with entries an owner or their agent named at a
  center's or the image root's top, which no public rule can name and `rules.ts` forbids a
  default for, and whether an owner's entry that happens to carry a platform rule's name may
  be printed as that word (decision 5). The old stack's own owner-box move carried every entry
  of a center as the owner's (`box_layout_migration.py`); the shape follows the answer,
  researched first (`untangle/census-owner-names`).
- [ ] The drain read run on the droplet at the window (live: the founder's window), or first in
  a proof run: `clean` `reh2`, then `census` on a backup taken after the read prints nothing,
  which then shows `ready: true` end to end (live: the operator's runs).
