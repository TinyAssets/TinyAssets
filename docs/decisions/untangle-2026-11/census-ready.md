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
- **Where an owner's entry lands, at a center's top and at the image root** (the coordinator's
  follow-up: both are engineering calls, not the founder's). The old stack's owner-box move
  carried every center entry it had no rule for to the owner (`box_layout_migration.py`:
  `parts[0] in centers` is `("owner", center)`, but the credential and runtime names), and
  dropped a folder it could not place at the data root (`unknown_dir`). Dropping cannot be
  undone and carrying can (Fact 9), so here both are carried. The image root was the box's
  HOME, and the import already maps it to `imported/`: the root's ruled user entries land at
  `imported/<name>`, each center at `imported/<center>`, the root's stores at
  `imported/.records/`. So an owner's entry at the root lands at `imported/<name>`, beside
  them, and one at a center's top at `imported/<center>/<name>`. Two hazards there: the import
  writes its own files at `imported/` (`README.md`, `links.txt`, `renamed.txt`,
  `refused.tar`, `ignored.tar`, `policy.json`, written last, so an owner's `README.md` would
  have been replaced silently in the tree) and `.records` at both; a center's name cannot
  take any of them (`CENTER_NAME` has no dot), an owner's entry can. And a folder at the root
  that holds a center's own entries is what the old daemon takes for a center whatever the
  list says (`erasure.ts` reads it so): carried as plain files it would carry the platform's
  stores, credentials and runtime silently. A center's credentials are not all stores: the
  review of `c70ea1017` found `.credentials`, `.credentials.json`, `.credential-vault.json`,
  `.oauth-refresh`, `.provider-authority` and `subscriptions.json` are `drop` rules, so a test
  of stores alone carried a folder holding only a credential (on main, an `unknown_entry`).
- **The erasure read refused every folder at the root whose name no center has**
  (`erasure.ts`, `erasure_unread`, which stops the whole run), so an owner's carried folder
  named `my drafts` would have stopped every owner. The read is the safe superset of what a row
  could name: a folder of any name read for tombstones is as safe as one of a center's name.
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
   family's member is no schema name, so neither is one (nor, since `untangle/census-settle`,
   a name a `user` rule also gives: `census-settle.md` decision 6). An unknown entry
   whose name is one is written as `<level>/<name>`, in the table and the report; any other
   keeps its digest in the table alone. The report gains `unknown_entries`, a count per
   `<level>/<name>` and per `<level>/#` (`withoutDigest`), so the log says, for example,
   `center/.gitconfig: 1, center/#: 70`. No digest leaves the host. Rejected: a second list of
   candidate names beside the rules, which every rule added would have to leave in step; and
   printing a file's extension (the old migration's report did), which is part of a name the
   owner chose.
5. **What the report can say of an owner's name: decided.** An entry is printed by name only
   when a platform rule in this public file gives that name. An owner whose own entry happens
   to carry one (a folder they named `scratch` in a center) is printed as that public word at
   its level: the log tells only that the word is there, which the rule already publishes, and
   nothing the owner wrote. Every other name stays a digest on the host. This is an
   engineering call, not the founder's (the coordinator's follow-up), and it stands.
6. **The window waits for every box to sleep before the backup** (`checklist.md`, "Then every
   box sleeps, its snapshot published, before the backup"; `tasks.md` Step 10). Its check is a
   read-only query of `owner_volumes` on the droplet that prints each work kind the census would
   count and how many boxes hold it, nothing else; the backup is then taken by hand
   (`sudo systemctl start tinyassets-backup.service`, `deploy/DEPLOY.md`'s trigger). A line
   that does not clear stops the window and goes to the founder (Step 10's edge cases). The
   census's `refusals` now say the same for `pending_work`, since its fix is the old stack's.
7. **The `canary` line is stated first and in bold** in step 4 of the credentials, with
   `reh2`'s count beside it.
8. **An owner's name at the image root or a center's top is theirs, by one named rule**
   (`rules.ts` `OWNER_NAMED`, a `user` rule whose reason is Fact 9; `ownerNamed(at, name)`).
   It holds only at `ROOT` and `CENTER`, the two folders the agent worked in, for a UTF-8 name
   no rule of that level gives and no platform rule gives anywhere (`published`). So it is not
   a default: `ruleOf` still answers `null` for such a name, which the center-name check and
   the erasure read rely on, and a platform name out of place is still refused and named
   (decision 4), so platform junk is never carried silently. At every other level (the shared
   root, an account, a sessions folder, a folder a `dir` rule walks) a name no rule gives is
   refused as before. (Since `untangle/census-settle`, a folder at the shared root holding
   folders alone is the move's leftover, dropped: `census-settle.md` decision 4.) The census
   counts what it carried, per level and nothing else: `files.owner_named: { root, center }`
   in the report, `owner_named_root` and
   `owner_named_center` per owner in the table; none of them is an `unknown_entry`.
9. **Where it lands** (research above): `imported/<name>` from the root, `imported/<center>/<name>`
   from a center, walked as any owner's file is (`walkUser`: links listed, names a Windows
   computer cannot hold made portable, names the files plane cannot store kept in
   `refused.tar`). A name the import makes there (`survey.ts` `MADE` and `RECORDS`; `build.ts`
   derives its paths from `MADE`) is carried under the next free name (`README (2).md`,
   `.records (2)`) and listed in `renamed.txt`, never in the import's place. Rejected:
   refusing such a name (it would stop an owner for a file named `README.md`), and moving the
   import's own files into a folder of their own (every owner's tree and README would change
   for a rare name).
10. **What still refuses**: a name that is not UTF-8 (`unknown_entry`, by its digest); a name
    a platform rule gives, out of place (`unknown_entry`, by its name); a listed center that is
    no folder (`unknown_entry`); a `dir` rule's entry that is no folder (`unknown_entry`); and
    a folder at the root holding, at its top, any name a center's rule gives the platform
    (`rules.ts` `platformNamed(CENTER, name)`: every rule but `user`, by `ruleOf`, so a store,
    its backup copy, a credential, a runtime record, a heartbeat), which the centers list does
    not name (`unknown_center`, by its digest): a center's by what it holds, never carried as
    plain files. The test is the same predicate `published` is built from (`platforms`), so
    no second list. An owner's folder that holds a common platform word at its top (`runs`,
    `status.json`) is refused too: a refusal is settled on the host and undone, a credential
    carried into the owner's files is not.
11. **The erasure read takes every folder at the root that is not dotted, whatever its name**
    (`erasure.ts` `imageTombstones`): a carried owner's folder is read for tombstones, never a
    stop. A link or a special entry there is still unreadable (its target cannot be told), and
    so is a name that is not UTF-8.
12. **A name made from a platform file's name is the platform's, whatever was appended**
    (the reviews of `85b495465` and `8bedc4759`, and their root cause). An orphan SQLite log
    (`.auth.db-wal` at the image root, `.subscription_state.db-wal` at a center's top) reached
    `OWNER_NAMED`, since `visitLevel` claims a sidecar only while its store is there; a list
    of suffix shapes then still missed the old code's other copies of its stores
    (`.workflow.db.legacy-<stamp>` and its log, `.effector_consents.db.premigration`,
    `<name>.cutover`, `<name>.sha256`), each a whole store carried past its table rules. The
    rule now is the prefix itself (`rules.ts` `fromPlatform`): a name that begins with a
    platform file's name (one holding a `.`: a store, a record, a dotted folder), then `.` or
    `-`, is made from it, whatever follows, so a new suffix after a full platform name needs
    no new row.
    A plain word is no base (`runs`, `state`, `scratch`, `reviews`, `accounts`, `import`):
    the platform copies files, and its files are dotted, while an owner's `state.md` or
    `runs.txt` is an ordinary name. A bare stem is no base either: `status.md`,
    `universe.md`, `ledger.xlsx`, `requests.md`, `activity.md` are ordinary owner names, so a
    stem matches only with the shapes the old code builds on one (`with_suffix`'s suffixes
    and `memory/episodic.py`'s backup, the rows left, below), and those rows are only as whole
    as the sweep below. A name those shapes make, a plain word's stem among them
    (`scratch.new`), is a prefix base in turn, so `scratch.new-notes.md` is refused ("What
    the prefix rule refuses of an owner's names", below).
    `platformNamed(at, name)` holds for a name made from one a rule of `at` gives the
    platform (a name `at` rules exactly keeps its own rule); `ownerNamed` refuses one made
    from a name any platform rule gives (`published`) or its own level's rule does (`ruleOf`:
    a minted heartbeat, a store's backup copy). So `OWNER_NAMED` never takes a derived name,
    and a root folder holding only an orphan log is an `unknown_center`. `published` stays the
    exact names: it is what the census prints, and what was appended can carry a tag no rule
    publishes, so a derived name is refused by its digest (`<level>/#`). The derivation is
    closed under itself (the review of `0de006804`, the fourth finding of this class: a
    derived name's own derived names): a prefix base counts when a rule holds it or the
    `stem` row makes it (an episodic backup's `-journal`), every leading dot is read off,
    and the `stem` row is closed under its own shapes; "Derived names" below says how that
    was checked.

## Derived names (the check)

The suffixes the old code and SQLite append to a name of the platform's own, swept from
`tinyassets/` (`mkstemp`, `with_suffix`, `with_name`, `backup_dir`, f-strings building a name
beside a store, `+ ".tmp"`, `.lock`, `.bak`, `.new`, `.partial`, `.legacy-`, `.premigration`,
`.cutover`, `.sha256`) and SQLite's own files; swept again at `546628f46` for every write
beside a `ROOT_STORES` or `CENTER` store (the review of `c9a6540b4`). Each below is a
platform file's name, or a name the `stem` row makes, then `.` or `-`, so the one prefix
rule takes them all, with a test row each in `guards/rules.test.ts` ("takes a name derived
from a platform name for the platform's"), holding for platform bases and not for an
owner's:

| Appended | Made by | Test row |
|---|---|---|
| `-wal`, `-shm`, `-journal` | SQLite (`SIDECAR`); claimed only while the store is there | SQLite's log, shared memory and rollback journal |
| `-mj<hex>` | SQLite's super-journal | SQLite's super-journal |
| `.bak-<tag>`, `.<tag>.bak` | `classify` (`BACKUP_COPY`); a repair's copy | a store's backup copy |
| `.legacy-<stamp>` and its log | `storage/__init__.py` `_legacy_backup_path` | a copy under any suffix |
| `.premigration` | `storage/platform_state_move.py` | a copy under any suffix |
| `.cutover`, `.sha256` | `box_layout_migration.py`, `agent_file_migration.py`, `restore_credentials.py` | a copy under any suffix |
| `.legacy`, `.restore`, a store's sidecars | `restore_credentials.py` (`.legacy`, `.restore`, `target_db` suffixes), `agent_file_migration.py`, `storage/__init__.py` (an adopted store's), `memory/episodic.py`, `conversation_custody.py`, `sqlite_readonly.py` | a copy under any suffix; SQLite's log |
| `.<pid>.tmp` | `box_layout_migration.py` | the name kept |
| `.gz`, `.1`, `.pid` | `storage/rotation.py` (a log's archive and rotation), `singleton_lock.py` (a lock's owner) | a copy under any suffix |
| `.<tag>.tmp`, `.tmp`, `.partial`, `.new` | `mkstemp` with the name as prefix, `control_plane/tick.py`, `boxes/session_key.py` | the name kept |
| `.lock` | locks beside a name | a lock beside a name |
| any of these stacked, on a platform name or on a name the `stem` row makes | `<store>.bak-1-wal`, a temporary's lock; `episodic.episodic-neutral.<stamp>.bak-journal` and `-wal` (`memory/episodic.py` `_backup_sqlite_database`: SQLite's journal beside the copy while it is written, its log once opened) | shapes stacked; `census.test.ts` "refuses the logs of a backup built on a store's stem" |
| on a minted family's member | `.worker_supervisor.<q>.json.tmp` (`ruleOf`'s `MINTED`) | the name kept |

Two shapes are no prefix and separator, so they stay as rows (`rules.ts` `DERIVED`):

- `dot`, a leading dot before the name (`.<name>.<tag>.tmp`, `.subscriptions.json.lock`:
  `subscription_lease.py`, `universe_files.py`, `activity_shape_migration.py`): the name is
  read without it too, each leading dot in turn.
- `stem`, a name built on the stem, the store's extension gone:

  | Built | Made by | Test |
  |---|---|---|
  | `<stem>.tmp` | `with_suffix`: `scoped_reset.py`, `starter/muse/checkins.py`, `onboarding/session_store.py` | `rules.test.ts` "the name kept" |
  | `<stem>.json.tmp` | `with_suffix`: `published_apps.py`, `engine_mcp_http.py` | the name kept |
  | `<stem>.new`, `<stem>.lock` | `with_suffix`: `boxes/images.py`, `boxes/state.py` | the name kept |
  | `<stem>.<tag>.<stamp>.bak` | `memory/episodic.py` `migrate_episodic_schema_to_domain_neutral` (`episodic.episodic-neutral.<stamp>.bak` beside the root's `episodic.db`, its `backup_dir` the store's folder unless given) | "takes a store's backup under its stem"; `census.test.ts` "refuses a copy the old code made" |

  Matched only in these shapes: a stem then `.` as a base was checked and fails, since it
  refuses ordinary owner names at the root and a center's top (`status.md` beside
  `status.json`, `universe.md`, `ledger.xlsx`, `requests.md`, `activity.md`, `episodic.md`).
  The row is closed under its own shapes: one of them made from a name of the row has that
  name's Python stem, the stem then `json` or `<tag>.<stamp>`, so any number of those may
  come first (`<stem>.<tag>.<stamp>.tmp`). It is written with no overlapping choices (pairs
  of segments, at most one `json`), since the first, overlapping form took exponential time
  on an owner's `rules.json.json…x` (a test holds it under 500 ms); a script compared it with
  the closure computed segment by segment on 137,256 tails, and they agree. So this row is
  the one list here that can fall behind the code: the sweep above found no other
  stem-built name beside a store, and a new one needs a shape (`rules.ts` says so).

**Derived of derived** (the review of `0de006804`). A script applied every composition of up
to three of twelve derivations (`-wal`, `-journal`, `.bak-1`, `.<pid>.tmp`,
`.legacy-<stamp>`; a leading dot with `.<uuid>.tmp` or `.lock`; `with_suffix` to `.tmp`,
`.json.tmp`, `.new`, `.lock`; the episodic backup on the stem) to every dotted name a rule
gives the platform at the root and a center's top: 158,132 names at the root and 116,591 at
a center, each `platformNamed` and never `ownerNamed`. At `0de006804`, 881 of the 1,884
compositions missed at each level (a stem-built name then a suffix, a third leading dot, a
stem-built name's own stem-built name). A plain word (`scratch`, `founder_offers`) stays no
prefix base by design, so the script leaves it out; only the `stem` row's shapes on it are
taken (`scratch.tmp`, and a name beginning `scratch.tmp.`). The rules close because a prefix of a
prefix is a prefix of the name, a leading dot is read off before the other rows, a prefix
base may be one the `stem` row makes, and the `stem` row is closed under its own shapes.

The sweep's other writes beside a store or at a level's top land where no owner name is
carried or are covered already: `platform_state_move.py`'s `.consents-move.json` and
`starter_release.py`'s `.failed-provision-<hex>` in `.universe-sidecars`, and
`restore_credentials.py`'s `connection.restore` in `.ta-cli`, all dropped whole;
`broker/browser_vault.py`'s `.key-<hex>` in the broker's; `api/universe.py`'s
`.<name>.meta.json` and `ingestion/extractors.py`'s `.<name>.reviewed` in the owner's
`canon` folder, below a folder of theirs; `boxes/volumes.py`'s `.<uid>.<step>` in the box
host's volume store, no owner's image.

And one temporary under a fixed prefix, not a name: `.provdef-<8>.json.tmp` at a center's
top (`providers/definition.py`), a minted `CENTER` family (`MINTED_IN`, `drop`). The other
fixed-prefix temporaries land where no owner name is carried: `.assignment.*.tmp` in
`.provider-authority` and `.fence.*` in the broker's state, both dropped whole; `.vault-*.tmp`
in the broker's; `.cutover-*` and `.platform-layout-*` in the shared data root the
deployment owns (`cutover_control.py`, `restore_recovery.py`), where a name no rule gives is
refused.

**What the prefix rule refuses of an owner's names**, at the image root or a center's top
(below a folder of theirs nothing is tested), three kinds of name:

- a name that begins with a dotted platform name, then `.` or `-`: a platform store's or
  record's name (`status.json.draft`, `ledger.json-old`, `.tinyassets.db.mine`,
  `requests.json.txt`) or a dotted tool folder's (`.config-backup`, `.npm-cache`,
  `.local.bak`);
- a name in the `stem` row's shapes on a platform stem (`status.lock`, `universe.new`,
  `status.v2.final.bak`, `status.v2.final.tmp`);
- since `f616e4652`, a name that begins with one of those `stem` row names, then `.` or
  `-`, as a prefix base may be one the row makes (`universe.new-ideas.md`,
  `status.lock.txt`, `ledger.new.xlsx`). The stems include a plain platform word's, since
  an undotted name is its own stem (`scratch`, `state`), so `scratch.new-notes.md` and
  `state.tmp.md` are refused too, though a plain word is no prefix base by itself.

The third kind was carried at `0de006804`; each kind is an `unknown_entry` by its digest
(`<level>/#`). Each is covered by decision 10's call: refused, not carried, by its digest on
the host, which the operator settles, reading such a name as possibly the owner's own file;
a name the owner built on a platform file's own name or a platform shape is the rare case,
and carrying it would be the irreversible one. Not refused:
a name built on a plain platform word or a bare stem in any other way (`state.md`,
`runs.txt`, `scratch-notes.md`, `reviews-q3.md`, `accounts.xlsx`, `import.csv`, `status.md`,
`status-report.md`, `universe.md`, `status.md.bak`, `status.draft.tmp`, `notes.tmp.md`),
since a bare stem or plain word then `.` would take ordinary owner names, and
`chapter.v2.final.bak` (no platform stem). A name no platform name begins (`notes.md`) is
carried (`guards/census.test.ts`, "refuses a copy the old code made of a store under any
suffix").

## Mutations

Each run against `guards/census.test.ts` and `guards/rules.test.ts`, then restored:

- `blobs` renamed in its rule: 3 tests fail.
- `BOX_HOME` without `.npm` and `.npmrc`: 3 fail. The tools' center names renamed: 3 fail.
- `unknownAt` always the digest: 1 fails; always the name: 5 fail; `published` counting
  `user` rules' names: 1 fails.
- `withoutDigest` keeping the digest: 1 fails.
- `pending_work`'s words removed: 1 fails.
- `OWNER_NAMED` taking a published name: 2 fail; holding at the root alone: 3 fail; the root's
  owner names refused as before: 2 fail; not counted: 1 fails; the table's row dropped: 1
  fails.
- No import-made names held at the root: 1 fails; a held name not renamed: 1 fails.
- No center-by-content check: 3 fail. The check by a center's stores alone (as at
  `c70ea1017`): 1 fails, the credential and runtime cases. `platforms` counting `user` rules:
  4 fail.
- At `8bedc4759`, each suffix shape cut alone: the sidecars, 4 fail; the super-journal, 1; the
  backup copy, 2; a repair's copy, 1; the tagged temporary, 2; the name kept with `.tmp`,
  `.partial`, `.new`, `.lock`, 3; the stem shape, 2. No leading dot tried off: 1. No base
  derived again: 9. `ownerNamed` by `published` alone (no level rule): 1; by the exact name
  alone: 9; `platformNamed` by the exact name alone: 9. Without the `.provdef-` family: 1
  (its test written first, failing).
- The prefix rule (its two tests written first, failing): cut, 11 fail; `-` not a separator,
  5; a plain word taken as a base, 1 (the owner's `state.md`, `runs.txt`); a bare stem taken
  as a base, 1 (`status.md`); no leading dot read off, 1; no `with_suffix` stem row, 2.
- At the review of `c9a6540b4`, the `stem` row's `<stem>.<tag>.<stamp>.bak` cut (its two
  tests written first, failing): 2 fail.
- At the review of `0de006804` (each test written first, failing): a prefix base counted
  only when a rule holds it, 2 fail (the episodic backup's `-journal` and `-wal`, shapes
  stacked); one leading dot read off, 1; the `stem` row not closed under its shapes, 2
  (shapes stacked, and the long-name test, whose name then no longer matches). The
  overlapping form of the closed row: the long-name test did not finish in 600 s.
- `holdsCenterEntry`'s bare catch back (every error read as the file system's): no test fails.
  A file system error cannot be made here cheaply (the tests run as root, so no folder is
  unreadable), and an error of the code's own would need a hook only a test uses; the rethrow
  is the one `walkUser` has, through the same `systemError`.
- The erasure read refusing a folder no center's name has, as before: 3 fail.

## Untangle

- One place for each unknown entry's place: the four sites that wrote
  `<level>/${hidden(name)}` call `unknownAt`; the format of a digest and its cut to `#`
  (`withoutDigest`) sit beside `hidden` in `survey.ts`, so the census reads no format of its
  own.
- No second list: the names the census may print are `rules.ts`'s own (decision 4).
- A copy, kept and cited: the drain read in `checklist.md` repeats the census's exemption
  (`survey.ts` `noImage`: no snapshot and work `create` or `erase`). A doc cannot import it;
  it names its source, and was run against the old schema (checked above).
- One place for the import's own names: `MADE` beside `RECORDS` in `survey.ts`, which
  `build.ts` derives its paths from, so the names an owner's entry never takes and the files
  the import writes cannot drift apart.
- One walk: the owner-named entries at a level's top go through the body `walkNode` already
  used for every child (`carryChild`), so a top-level name is renamed, refused or carried
  exactly as a name one folder down is.
- A special case removed: the erasure read's two branches for a folder at the root (a root
  rule's, or one with a center's name) were one once the name test went.
- One test of a file system error: `systemError`, which `walkUser` and `holdsCenterEntry`
  both use, so neither reads a bug's error as an unreadable folder.
- One predicate for the platform's own rules: `platforms` in `rules.ts`, which `published`'s
  names and `platformNamed` both use.
- One derivation: `fromPlatform`, which `platformNamed` and `ownerNamed` both go through. Its
  prefix rule replaced seven suffix rows; the two shapes it cannot see are `DERIVED`'s rows,
  the episodic backup one alternative in `stem`, not a rule of its own. A prefix base the
  `stem` row makes goes through the same `stemmed` test as a whole name, not a copy of it.
  `SIDECAR` stays for `visitLevel`'s claim and `BACKUP_COPY` for `ruleOf`'s, each one place.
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
- An owner-named entry that is a link at the image root still stops the run in the erasure
  read (`erasure_unread`), as any link there does: its target cannot be read from the copy,
  so whether a universe's tombstones lie behind it cannot be told. The old stack makes none;
  an agent's `ln -s` at HOME would, and the operator then reads it by hand.
- Every other path where the owner-named carry could take a platform name, re-checked after
  the review: at a level's top, a name a platform rule gives anywhere is refused by its name
  (`ownerNamed` requires `!published`), so `.credential-vault.json` at the root or a center's
  top is an `unknown_entry`; a root folder holding one is an `unknown_center`. Below an
  owner-named folder at a center's top, as below a ruled `user` folder there (`workspace`),
  every name is carried: the daemon writes its own entries only at a center's top, so what
  lies below is the agent's own act, carried on main for the ruled folders alike. A name
  ending in a dot (`status.json.`) is refused at the root or a center's top, the prefix rule
  taking it as made from `status.json` (the safer side; `rules.test.ts` "a copy under any
  suffix"); only below an owner's folder is it made portable (`status.json`) and carried
  under `imported/`, never read as the platform's.
- The README lists each center and archived store; an owner's own entries need no line, being
  their files where they were.
- PR #6138 (`untangle/s6-app-serving-2`) merged as `502a8053e`, and this branch merged it:
  its edits to `census.ts`'s `published_app` words, `checklist.md`'s close and `tasks.md`'s
  S6 lines touched none of this PR's lines.

## Owed

- [x] ~~Re-run `census` on `reh2` once this merges (live: the operator's dispatch), and read its
  `unknown_entries` and `owner_named`: each `<level>/<name>` is a platform name out of place,
  ruled with its reason (`untangle/census-ready-2`); each `<level>/#` is either a name not
  UTF-8 or a name made from a platform file's name (decision 12), refused by its digest, and
  both, with each `unknown_center`, are read on the host and settled there.~~ Re-run as Actions
  run 50547805271: `unknown_entry: 51`, `owner_named` root 27 and center 4 (carried, not
  problems). Its 23 platform names out of place are each ruled with its reason in
  `untangle/census-ready-2` (`census-ready-2.md`); the census's table on the host now says
  where each refused entry and unknown center is, and `checklist.md` how to read them there.
- [x] ~~The 28 `#` entries of run 50547805271 (`center/#: 22`, `sessions/#: 2`, `shared/#: 4`),
  and any `unknown_center`, read on the import host from the table's `place` lines and settled
  there, with what the next census newly refuses: a file in a shared folder the move emptied
  or in an image's `.platform`, an upload left in the shared run-file custody, an unknown file
  in an image's, and each `orphan_row` of `shared_rows` (live:
  the operator, after the next `reh2` census; `census-ready-2.md`, Owed; `checklist.md`).~~
  The next census (run 50562970643) newly refused none of those and left 22 `#` entries
  (`center/#: 16`, `sessions/#: 2`, `shared/#: 4`), no `unknown_center` and no `orphan_row`.
  The read needs the host only for an entry its shape cannot settle: the census's report
  describes each refused entry, unknown center and orphan row in words that hold no name an
  owner may have chosen, only a platform rule's (`described`, `census-host-read.md`), and
  `checklist.md` settles each from the log. The old code's four minted temporaries no rule
  named are ruled in `rules.ts` (`census-host-read.md` decision 4).
- [x] ~~The 22 `#` entries of run 50562970643 settled from the `described` of `reh2`'s next
  census: a platform file by a rule in `rules.ts` from the old code that writes its shape,
  anything else in the window's decision log by count and kind (live: the operator, after the
  next `reh2` census once `untangle/census-host-read` merges; `checklist.md`).~~ That census
  ran as Actions run 50574054820 (main `69db7df54`), `unknown_entry: 22`. Its 18 at a center's
  top and in a sessions folder are platform files, each ruled from its writer in
  `untangle/census-settle` (`census-settle.md` decisions 1 to 3). Of the shared root's 4, the
  3 folders holding no file are the move's leftovers, taken by shape (decision 4), and the
  commons wiki drops whole as the commons' (decision 5), both the coordinator's calls.
- [x] ~~Re-run `census` on `reh2` once `untangle/census-settle` merges: `unknown_entry: 0`, no
  `described` line, so nothing else unknown; `ready` still false on that copy's
  `pending_work: 1` alone (a box awake at its backup, which the same copy counts again), so
  `ready: true` is the proof run's below (live: the operator's dispatch).~~ It ran after
  #6160 merged, as Actions run 50584226385 (main `e59a6f55f`): its stores all intact, then
  `refused: a content id names other stored content`, exit 2, before the census's counts. The
  cause is the census's own storage binding empty bytes as NULL, fixed in
  `untangle/census-content-id` (`census-content-id.md`). Its counts are still owed below.
- [x] ~~Re-run `census` on `reh2` once `untangle/census-content-id` merges: no refusal,
  `unknown_entry: 0`, no `described` line, so nothing else unknown; `ready` still false on that
  copy's `pending_work: 1` alone, so `ready: true` is the proof run's below (live: the
  operator's dispatch).~~ It ran as Actions run 50597833880 (main `d7f5de1df`), exit 3: its
  1,262 stores intact, its 8 owners imported, `problems` holding `pending_work: 1` alone,
  so no `unknown_entry`; `described` empty and `ready: false`; no `refused:` line.
- [x] ~~Founder call: what the import does with entries an owner or their agent named at a
  center's or the image root's top, which no public rule can name and `rules.ts` forbids a
  default for, and whether an owner's entry that happens to carry a platform rule's name may
  be printed as that word (decision 5). The old stack's own owner-box move carried every entry
  of a center as the owner's (`box_layout_migration.py`); the shape follows the answer,
  researched first (`untangle/census-owner-names`).~~ Engineering calls, settled in this PR:
  carried as the owner's by `OWNER_NAMED` (decisions 8 to 11), and decision 5 stands.
- [x] ~~The drain read run on the droplet at the window (live: the founder's window), or first in
  a proof run: `clean` `reh2`, then `census` on a backup taken after the read prints nothing,
  which then shows `ready: true` end to end (live: the operator's runs).~~ The read is now
  `install-host-services.yml`'s, printed right before the backup that step takes
  (`run_backup`), so an agent runs it with the backup in one dispatch
  (`census-host-read.md` decision 5); it has not run yet.
- [x] ~~The proof run: `clean` `reh2`; dispatch `install-host-services.yml` with `run_backup`
  until its `drain read:` lines list no work kind; then `census` on a new run, which shows
  `ready: true` end to end once the `#` entries are settled (live: the operator's runs; a box
  that never sleeps without the window's stop waits for the founder's window).~~ The `#`
  entries are settled: run 50597833880 above met no `unknown_entry`. The rest is owed below.
- [ ] The proof run: `clean` `reh2` ran as Actions run 50599055013 (main `d7f5de1df`), green:
  "the run's copy is unmounted and deleted", "the run's import host (Droplet 631763058) is
  destroyed". Owed: dispatch `install-host-services.yml` with `run_backup` until its
  `drain read:` lines list no work kind; then `census` on a new run, which shows
  `ready: true` end to end (live: the operator's runs; a box that never sleeps without the
  window's stop waits for the founder's window).
