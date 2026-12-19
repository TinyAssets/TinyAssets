# manifest-content as built (2026-11-21)

`untangle/manifest-content`. The founder's bar for the cutover is "a clean break from all old
bad shapes". `platform/cutover.json`'s guard held only that each edit's `names` exist, so the
manifest could leave old text behind and nothing failed (verify-break, items 1 to 4 and E13).
Research came first (Fact 14); it is section 1, and the build follows from it.

## 1. The research

**The gap, measured on `45d2b1bcf`.** Three scratch scripts applied each edit's names to its
file and scanned every tracked file for the paths the manifest deletes.
- Literal removal leaves broken text: `AGENTS.md`'s Fact 10 tail, an empty table cell in
  `architecture.md`, `pyproject.toml` keys falling into `[build-system]`, and host-actions'
  sections whose headings go but whose bodies stay.
- `scripts/queue_attempts.py` loses its import of `NO_TEST_RAN`, but line 167 still reads it.
  The merge queue's own workflows would raise `NameError` after the cutover.
- A plain substring scan for every deleted path gives 190 files. Most hits are noise:
  `deploy/` in `platform/` means `platform/deploy/`, and `data/`, `archive/Products/...` and
  `pages/concepts/page-` are not tracked paths at all. Resolving each mention against the
  tree (below) leaves 95 files: 49 decision logs, the platform's ported-from citations, and
  about 45 real ones.

**What an edit should be.** Three shapes were weighed.
- **(A) Names as anchors, as now.** The result is undefined, so neither the guard nor the
  dry run can check it, and the cutover has to guess from `what`. Rejected.
- **(B) The edit names the file's content after the cutover.** The dry run could apply it
  exactly. But it is a second copy of about 110 files, one of them 1,047 lines
  (`tests.yml`), and it drifts with every PR that touches one. It would make the manifest a
  conflict hotspot ten times over. Rejected, as the verifier also found.
- **(C) The file less its names, made exact.** Chosen. `ci/kit/cutover.ts` `edited` defines
  what each name takes:
  - a name that is whole lines takes the block it heads: a Markdown heading's section, a TOML
    table, or else the lines indented deeper than it, with the line at its indent that closes
    it (`)`, `}`, `fi`);
  - a name with leading whitespace counts only at the start of a line;
  - any other name goes as its own text.

  The result is derived, never stored, so there is no second copy. The guard can compute and
  check it, and the dry run can apply it (owed, below). Today's heading and job-key names
  already mean "this section" and "this job". (C) makes that literal.

**Where the result is checked.** Only where a parser can say the result holds:
- Python must compile and bind every name it reads. Ruff's F821 would do this, but ruff is
  declared only in `pyproject.toml`'s dev extra, which the cutover deletes. So the check is
  stdlib `symtable` plus `ast`, in `ci/kit/python_names.py`, and it adds no dependency.
- TOML must parse (`tomllib`).
- An edited workflow must be YAML.

Markdown, shell, TS, JS and JSON are not parsed. A name there may still anchor a sentence or
a line the cutover rewrites. The guard holds that nothing that goes is left unanchored. A
line by line apply there is the dry run's, under its typecheck (owed).

**The verifier's four proposals.**
- **(a) Check the residue.** Yes, through `edited`, every phase's names applied.
- **(b) Build "what goes" from the manifest.** Yes, from the tree: every tracked file under a
  delete, and its folders.
  - A mention counts only when it names one of those paths, and no staying path from the root
    or from `platform/`.
  - A one-word folder counts only with a path below it.
  - Python imports of deleted modules are found by `pythonLoads` on the residue.
  - Under `platform/`, the old stack's own paths are still left out. Platform comments cite
    the code they were ported from, at a commit (b24-manifest item 1). Whether that history
    stays is IQ2, founder call pending.
- **(c) Scan every tracked file.** Yes, for the deleted paths and Python imports. The window's
  vocabulary and the "deleted at the cutover" marker stay `platform/` and `.github/` only:
  `"import"` is ordinary code everywhere else. In an edited file, the marker marks what the
  edit takes, so it counts as an anchor of its own.
- **(d) Split the files that are mostly old stack.** Yes, for `docs/architecture.md`,
  `docs/host-actions.md` and `tests.yml`: the old part moves now into a file of its own, and
  the manifest deletes that file. Open PRs touch all three (#5696, #5343, #5720, #5722), so
  the splits are owed. `pyproject.toml` needs no split: its entry now names whole tables and
  lines, and the result is the tool tables alone.

**Two new kinds of record.**
- **`keep`** records a path that stays as it is although it names what goes, and why. It is
  data, not a special case. A keep that names nothing that goes fails, so a keep cannot
  outlive its reason.
- **The `cutover` guard's owed list** (`ci/guards/rules.ts`, the repo's ratchet,
  `ci/kit/owed.ts`). The guard can land before every entry is fixed. Each owed row is one file.
  A row that stops failing must be deleted, and none may be left when the cutover runs.

**The conflict hotspot (the coordinator's input).** #5709 conflicted with #5710, and #5712
with #5709: every PR appends to the same few lists. Two shapes were weighed.
- **Keep entries sorted.** Two PRs that add neighbouring paths still collide. The one-time
  re-sort is a whole-file diff.
- **One file per area under `platform/cutover/`**, merged by `ci/kit/cutover.ts` into the one
  manifest the guard and the dry run read. An area's PRs then touch only that area's file.
  Chosen.

It is not built here. It moves every entry and every reference to `platform/cutover.json`:
the layer message, the deploy literals' `KEPT`, the `about`, the gates doc and the decision
logs. #5714 and #5722 are editing `cutover.json` now. Owed, below.

## 2. What was built

- **`ci/kit/cutover.ts`:**
  - `edited` and `taken`. A move with `names` takes each name's reach into its `to`, so
    `peer_agent.py`'s carry-out is checked too.
  - `pythonModules` (module to file). `pythonLoads` now reads from it, so the Python check
    finds modules the way the guard does, and the rule is not written twice.
  - The `keep` entry.
- **`ci/kit/python_names.py`.** It reports:
  - a file that does not compile;
  - a global or builtin name that nothing binds;
  - `from x import n` where `x` does not define `n`;
  - `m.n` through `import x as m` where `x` does not define `n`;
  - TOML that does not parse.
- **`ci/guards/cutover.test.ts`:**
  - `leaves` builds each phase's tree: deletes, carry-outs, named moves and edits.
  - `leftProblems` scans it, and holds keeps and edited YAML.
  - `pythonProblems` runs the Python check per phase, over what stays when the hold ends.
  - Both are held against the owed list.
  - The old scope case lives on in the new probes, with cases for the reach rules, the keep
    and the Python check.
- **`ci/kit/sources.ts` `treeFiles(roots)`.** The guard reads `["."]`.

## 3. The entries fixed

- **The verified case, `scripts/queue_attempts.py`.** The oracle's line is now data,
  `STOPPED_LINES = (NO_TEST_RAN,)`. The edit takes the import line and `NO_TEST_RAN,`, which
  leaves `()`. `str.startswith(())` is False, so a job stops counting as "stopped before tests"
  only by the oracle's line.
- **Python made exact:**
  - `invariants_run.py`: whole import lines and list items;
  - `render_marks.py` and `brand_parity.py`: the tray and app-badge lines, defs and the
    `if/else`;
  - `test_scope_guard_policy.py`: the tuple item with its comma;
  - the `peer_agent.py` carry-out: the whole `API_KEY_PROVIDER_ENV_VARS` tuple and the
    `def`, with the import line taken in full;
  - new edits for `provider_context_feed.py` (the old brain's and concerns' sources) and
    `wt.py` (the old specs in the note template).
- **TOML:** `pyproject.toml` names its five old tables, the UI-frame ignore with its comment,
  `testpaths` and the three old markers.
- **YAML:** `platform-deploy.yml`'s hold names `routes, h2, handback, `. The old name left
  `[plan, dark, , control]`, which is not YAML.
- **Anchors added where a mention was left:**
  - 25 platform edits: the import window's paths, `"import"` and `"discard"`, `IMPORT_*`,
    `platform/cutover.json`;
  - two new platform edits, `contract/src/content.ts` and `policy-document.ts`;
  - `secrets-expiry-check.yml`, `.gitignore`, both `cloudflare.md` copies, two `docs/ops`
    files, `executable-gates.md` (#5713's new sentence), `canary_handles.json` and
    `pre-commit`.
- **The guard's own files go with it.** A delete of `python_names.py`; `owed.ts`' edit takes
  out the `cutover` guard's name, and `ci/guards/rules.ts`' its docstring's three lines on the
  manifest's guard and the window's gate (`cutover.json`; its helper went with its rows in
  `site-spec-links.md`).
- **A file fixed now:** `sandbox-template.yml`'s comment cited the deleted
  `tests/test_workflow_production_environment.py`. It now cites its platform home,
  `ci/guards/environment.test.ts` (b24-dry-run item 6).
- **The clean-break item** (`scripts/test_shape.py` and its import in `test_hygiene_gate.py`
  become a delete) was #5722's, which deleted the shape checker and its carried test. Merging
  it in dropped the ratchet's rows for `test_shape.py` and `test_inventory.py`, which the
  manifest now deletes.

## 4. Founder call pending

Each of these stays as it is, recorded as a `keep` in the manifest:
- `docs/decisions`: ADR-001 to ADR-031's status (IQ1) and the decision logs (IQ2);
- `ideas`, `output` (IQ2);
- `openspec/changes/clean-sheet-platform/{tasks,main-agents,sandbox-probe}.md`: the plan and
  its research (IQ2).

The site's links to the deleted `openspec/specs` (the developers page, `lib/site.ts`,
`llms.txt`) are no founder call: they were owed rows, and went before the window
(`untangle/site-spec-links`, `site-spec-links.md`).

`templates/` names nothing that goes, so it needs no keep. Not touched either:
- the verbatim old-store archives (IQ8);
- the shells (IQ5);
- the Direction text (IQ6), including the `AGENTS.md` paragraph whose `` `tinyassets/` ``
  name the manifest still holds;
- the platform's ported-from citations (IQ2; section 1 (b)).

## 5. Owed

- [x] `docs/architecture.md` and `docs/host-actions.md`: split each old part into a file the
  manifest deletes, and drop their owed rows (untangle/manifest-split-docs, after #5696 and
  #5343).
  - #5343 was not waited for: it is a stale draft whose doc hunks fall inside the moved old
    parts, now in `docs/retiring/`, where they re-apply if it is revived
    (`manifest-split-docs.md`).
- [x] `.github/workflows/tests.yml`: the old suite's jobs into a workflow of their own the
  manifest deletes (untangle/manifest-split-tests).
  - Done by exact whole-line edits, not a split (section 6). `required-tests` gates the old
    suite through its `needs`, which cannot reach another workflow: a split needs a new
    required context and two ruleset changes, or a called workflow that adds a job to a
    chain already at the queue's ceiling.
- [x] The hygiene gate's pytest half; `pr-scope-guard.yml`'s old-suite comment; and the
  process tests' old-suite fixtures (`test_queue_attempts.py`'s `qa.NO_TEST_RAN`,
  `test_review_check.py`, `test_rulebook_ratchet.py`). Each row in `ci/guards/rules.ts` is
  dropped as the ratchet asks (untangle/p6-tests-beside).
  - `pr-scope-guard.yml`'s part is done, its row dropped (untangle/manifest-split-tests,
    section 6).
  - The hygiene gate's ledger rules are one function, `_ledger_delta`, which the edit names
    whole with `LEDGER` and its call; the two tests name nothing that goes. Three rows dropped
    (untangle/p6-tests-beside).
  - `test_queue_attempts.py`'s part was untangle/p6-queue-helpers' (#5979), which dropped its
    row: both its problems test `queue_attempts.py`'s old half (the old-suite split's
    research, section 4).
- [x] `secrets-expiry-check.yml`'s Cloudflare and Pushover rows, and its issue body, name
  `platform/deploy/checklist.md` as their runbook; the manifest's edit then takes only the old
  host's rows. checklist.md names `CLOUDFLARE_API_TOKEN` and both Pushover keys but not
  `CLOUDFLARE_ZONE_ID`, so this item adds the zone id there or takes that row. Until it lands,
  the cutover's expiry issues name no runbook: the edit cuts each kept row's `runbook` line and
  the body's `Rotation runbook:` line (untangle/expiry-runbook-checklist).
  - As built: the zone id's row goes whole at the cutover, since only the two DNS workflows it
    deletes read that secret, and so does its line in `environment.test.ts`'s harmless list,
    which the list's in-use check would otherwise fail. The kept rows name checklist.md's
    `#before-you-run-it`, which now says how to replace each; the body reads `item["runbook"]`,
    no fallback, and `load_metadata` checks each row's name and runbook first. `cutover.test.ts`
    holds each kept row's runbook file and anchor on each phase.
- [x] `scripts/main_red.py`'s junit and quarantine reading (untangle/p6-queue-helpers).
- [x] ~~The dry run applies every edit (`edited`) and runs the edited tests instead of setting them
  aside. That needs the TS, JSON and Markdown names made exact too (untangle/manifest-apply).~~ Done
  in part (section 7): the dry run applies every entry but those marked `anchors` and the moves of
  files nothing deletes, which re-point their importers (owed on the import line), from the guard's
  own tree (`applied`), and runs each edited test as its edit leaves it; a named move lands `at` a
  line of its `to`; an applied JSON edit must parse; npm's lock is held to npm. The 92 entries whose
  names are not exact yet are marked, and owed anew below by area.
- [ ] The import window's anchored entries made exact: the edits in `contract/`, `owner/`, `doors/`
  and `deploy/`, their guards' import cases among them, but `contract/guards/rules.ts` and
  `deploy/guards/literals.test.ts`, which the ci line below takes, and `deploy/checklist.md`, which
  the docs line takes (the `IMPORT_*`, `import` and `discard` names, the two `doors.json`
  regenerated from their sources), the named move of `SUSPENSIONS`, and the contract's three moves
  into `owner/`, which the dry run does not make: their importers' new paths are no removal, so no
  entry can name them yet. Research first, per area (untangle/manifest-apply-import).
- [ ] The contract's three moves into `owner/`, each a move of a whole file nothing deletes, which
  re-points every mention of its path in the files that resolve it (`repointed`): its importers'
  imports and its own, the code and configs that stay, and the living docs whose paths a guard holds
  (the limits audit's Where cells); history under a `keep`, `docs/decisions` among them, is left as
  written (the limits audit's naming `contract/src/policy-document.ts` and `file-defaults.ts`, which
  the limits guard's cutover check reads so; `untangle/manifest-apply-import`, with the moves).
- [ ] The hold's anchored entries made exact: `deploy.ts`' routes, `h2` and handback code,
  `cloudflare.ts`, `canary.ts`, `alarm.ts`, `handed.ts`, `platform.json`, their tests and
  `scripts/canary_handles.json` (untangle/manifest-apply-hold).
- [ ] Markdown and the other unparsed files made exact: the docs, skills and READMEs, the brand
  receipt (regenerated, not cut), `.gitattributes`, `.gitignore`, `pre-commit` and
  `canary_secret_keys.txt` (untangle/manifest-apply-docs).
- [x] ~~The ci workspace's anchored edits (`owed.ts`, `rules.ts`, `layers.ts`, `imports.ts`,
  `environment.test.ts`, `isolation.test.ts`, `legs.test.ts`), and the two guards that read the
  manifest (`contract/guards/rules.ts`, `literals.test.ts`), last: `rules.ts`' edit takes the helper
  its owed rows call. With them, once `untangle/stage-end` has taken out the routes phase's three
  `stage.` edits (below), no entry is anchored, so `kept`, `setAside` and the mark go too
  (untangle/manifest-apply-ci).~~ `rules.ts`' edit is exact (`untangle/site-spec-links`): its
  rows and helper went, and the edit cuts its docstring's lines on the manifest's guard and the
  window's gate. The rest is owed anew below.
- [ ] The ci workspace's anchored edits (`owed.ts`, `layers.ts`, `imports.ts`,
  `environment.test.ts`, `isolation.test.ts`, `legs.test.ts`), and the two guards that read the
  manifest (`contract/guards/rules.ts`, `literals.test.ts`). With them, once
  `untangle/stage-end` has taken out the routes phase's three `stage.` edits (below), no entry is
  anchored, so `kept`, `setAside` and the mark go too (untangle/manifest-apply-ci).
- The routes phase's `stage.` edits are anchored until `untangle/stage-end` takes them out
  (`stage-host.md`, owed there), with mode `logs` (`stage-logs.md`): applied alone,
  `deploy/guards/logs.test.ts` and the binder's goldens fail, as they are meant to.
- [ ] The manifest as one file per area under `platform/cutover/`, read as one
  (untangle/manifest-split-files).
- Founder question (not an owed item): IQ1 and IQ2 on the founder's page (`founder_batch.md`
  item 13). Each history keep is then confirmed or made a delete; a keep of history names what
  goes for good, so only the founder's answer ends it. The table's owed rule reads `tasks.md`
  and the decision logs (`scripts/commitments.py` `scheduled`) until no row of
  `docs/commitments.md` is owed, so neither becomes a delete before then.
- [x] The window opens only once `ci/guards/rules.ts` owes the cutover guard nothing
  (tasks.md §9 step 10). Until then only the deletion PR's own checks fail on a row left
  (`rules.ts`' edit cuts its docstring's lines on the manifest's guard and the window's gate,
  its helper gone with its rows in `site-spec-links.md`; `owed.ts`' takes `"cutover"` from
  `GUARDS`), inside
  the window. The window's runner refuses to open while a row is owed
  (`untangle/window-owed-check`). Done there (`window-owed-check.md`): `platform/ci/window.ts`,
  the founder's hand-run gate that opens the window, run again by the real census before any
  host is reached, refuses
  while `rules.ts` owes the cutover guard a row. The
  site's three rows went before the window (`untangle/site-spec-links`, `site-spec-links.md`).
- [x] The window's runner refuses to open while a manifest entry is marked `anchors` too (section 7;
  untangle/window-owed-check). Done there: the same gate refuses while the kit's `anchored`
  finds one, in any phase.

## 6. As built: untangle/manifest-split-tests (2026-12-08)

The guard checked mentions, Python names and that an edited workflow parses. It read no
steps, so four workflow edits left commands that fail once applied: `required-tests` red on
every event (steps that lost only their names, reading needs that left), `Diff scope
declared` red on every PR (`python  --base`), a release reading `Get-Content  -Raw`, and an
expiry script with `"name": ,`. The research is the old-suite split's (2026-12-08); this PR
is its first item.

- **`ci/guards/cutover.test.ts` `workflowProblems`,** run on each phase's tree, so a file a
  later phase deletes is held as the earlier one leaves it (`restart-daemon.yml`, the hold's
  rollback). The "edited YAML parses" check moved here from `leftProblems`. In an edited
  workflow:
  - (a) a job that stays is cut only by whole items of its lists (a step, a need, a matrix
    leg) and whole lines of a `run`: `cutInside` compares each job before and after and names
    any value cut inside it (`strategy.matrix`, `env`, a step's `name`, `if`, `with`, `uses`);
    a step that loses only its name is one such case. A list's item is gone exactly when a cut
    covers its start, and those left pair in order with the items after: a match guessed by
    likeness paired a step that lost its `if` with a later step alike but for its `run`;
  - (b) no job needs a job the edit removes, and none reads `needs.<job>` of a job its `needs`
    lacks;
  - (c) no step that stays loses a deleted path from a line of its `run` that keeps the rest:
    the command that loses its argument;
  - and in each step a cut can reach, Python that does not compile fails, and so does anything
    there the guard does not read. The rule, whose source of truth is the code
    (`ci/guards/cutover.test.ts` `yamlProblems`, `reached`, `stepHeredocs`, `heredocs`), and
    why it is this shape (#6000, `heredoc-parser.md`, after five review rounds each found bash
    data flow a walk of it missed):
    - Which steps: a cut outside every job (`on`, `env`, `defaults`, any top-level key)
      reaches every step; a cut anywhere inside a job (a `run`, a whole step, its `strategy`,
      `env`, `container`) reaches all its steps, since a step passes `$GITHUB_ENV`, outputs and
      files on, and the steps of each job that needs it, as far as `needs` goes. A job no cut
      reaches runs as it did, so its Python is as it was, and it is not read. In a workflow
      with an alias (`*name`), a cut reaches every step. On the manifest that is 66 steps of
      the 8 workflows, none refused.
    - A local reusable workflow or action a reached job or step calls (`uses: ./...`) is read
      whole, each of its steps as a reached step, by its path with `..` resolved; one whose
      code is not in the tree, not composite steps, or outside the repository is refused. An
      edited local action or called workflow (`workflow_call`) is refused: its callers are not
      read.
    - By the step's `shell:`, a bare name (its own, else its job's or its workflow's default,
      else its runner's: pwsh on Windows, bash on any other): bash and sh are parsed (unbash,
      pinned to 6.0.5, the newest version at least 14 days old), each `${{ }}` stood in for by
      an expansion as long, since GitHub puts it in before bash runs; `python` is compiled
      whole; pwsh, powershell and cmd are not parsed, and one whose text names Python is
      refused; any other shell is refused, a template (`bash -c "python3 {0}"`) among them. A
      step that may set `PYTHONINSPECT` is refused. A runner is the labels `runs-on` names (a
      list, or an object's `labels`, never a group's name), each value a matrix gives read,
      and its OS the one its whole labels name (`windows`, `windows-*`; `ubuntu`, `macos`,
      `linux` and theirs). A runner whose labels name no OS or two, one an expression hides,
      and runners that are Windows and not, are refused.
    - One form is read: a heredoc on fd 0 of a command named by a literal Python interpreter
      (`python`, `python3`, `python3.N`, any path) whose first argument is `-` or none, with
      nothing else setting fd 0, by the fd each redirection sets (`0>&3` and `0>f` do, as `<`
      does) (`python3 - "$a" <<'PY'`). Bash's grammar makes its text Python's program, with no
      walk of where data goes. Its tag is quoted, a line ends it, and its text compiles.
    - Refused there, true or not: a script bash cannot parse; every other heredoc; and a name
      of Python (an interpreter's or launcher's as a path's last part or glued to options:
      `python3`, `python3.13t`, `pypy3`, `ipython`, `pyston`, Windows' `py` and `python.exe`,
      `uv run`, `-vSpython3`, a closed list; or one that may begin before an expansion or a
      glob: `python3.$V`, `py$x`, `{python3,}`, `pyt*n3`) in a command's words as bash gives
      them (quotes and escapes taken out, joined as it runs them; the one form's but its name)
      or in a word no command runs (an assignment's value), in the text as a shell that parses
      it again may spell it (`spelled`: `py""thon3`, `p\ython3`, `C:\Py\python.exe`,
      `pyt%X%hon3`), but as a file's
      runner: the name, spaces or tabs, a path of path characters ending in `.py`, then a
      space or the end (`python3 x.py`, `sudo python3 /tmp/x.py`; not `-m`, whose module may
      read stdin, nor `python3 >out.py`). So every form the reviews named (a reader through a
      pipe, a substitution, a function, an fd path or dup, a shell fed its script, `-c`, `-m`,
      `eval`, a file a heredoc writes, a sourced file, a variable's program, a quoted, escaped
      or braced name) is refused in a step a cut reaches. Each place the rule lets a name or a
      form pass is listed in `heredoc-parser.md` ("Every allowance"), with its edge's probes.
    - The residue: data that reaches a job other than through `needs` (a cache, an artifact,
      a run another workflow starts), and a remote action's or workflow's code; Python a step
      a cut reaches runs from no heredoc, where no word's text names it (an interpreter an
      expansion or expression names or makes, `"$PYTHON" -c '...'`, `$(echo pyt)hon3`, pwsh's
      `("pyt" + "hon3")`; a program outside the closed list of names that runs Python, a
      wrapper script among them; Python a read program makes from
      data); and a file's program, whatever wrote or links it, since a file's runner names
      Python freely (`printf ... > x.py; python3 x.py`).
    - The probes are `ci/guards/fixtures/heredoc-forms.ts`, each with what is read of it as the
      script of a step a cut reaches: every form the reviews of #5982, #5989, #5991, #5994 and
      #6000 found, the forms the parser's research found that no review had named, each
      allowance's edge, and the residue; and the `reached` probes beside it in
      `cutover.test.ts` (a top-level `env` cut, an `on` input, a matrix `include` leg, a
      `$GITHUB_ENV` line, `${{ env.X }}`, an alias, local calls, a `..` path, and an edited
      action and called workflow).
  It reads the cuts by `ci/kit/cutover.ts` `reaches`, now exported, against the steps'
  positions in the YAML. All four checks failed on main's manifest first. Two probes run the
  real `tests.yml` edit with a reviewer's case each: without its leaving `needs` name
  (`required-tests` then needs six jobs that are gone), and with main's import-leg name
  (`npm run test -w import`, which left `command:  -- --shard=1/1`).
- **(c) is narrowed to cuts inside a line (the coordinator's option 1).** The research's
  rule, "take the step whole", would take `desktop-chat-release.yml`'s signing and
  version-format checks and the whole of `secrets-expiry-check.yml`'s expiry check, whose
  Cloudflare and Pushover rows the manifest keeps. A cut of whole lines from a `run` is the
  script's to hold: the YAML parses and the Python compiles here, and the PR's body proves
  each edited shell.
- **`tests.yml`:** each old job's and step's comment moved inside it; `required-tests`'
  `needs` is a block list. The edit's names are whole lines only. Its leaving `needs` are
  one multi-line name with their comment, since `      - cutover-dry-run` is a prefix of
  `      - cutover-dry-run-checks`. The checkout and Python only the old steps use are one
  multi-line name, so no step is renamed (the research asked for names): no running job's
  text changes but comments and the `needs` layout. `      - name: Upload junit` also names
  `heavy-tests`' step, which leaves with its job. Every required context and watchdog is as
  it was.
- **`pr-scope-guard.yml`:** the `Test shape` step by its whole line, its comment inside it;
  the release-critical names carry the bar that joins each, leaving
  `^(\.github/workflows/|scripts/review_checks\.py$|platform/deploy/)`, held by a case that
  no other path matches; the old-suite comment as one multi-line name.
- **The retro-check (Fact 17):** `desktop-chat-release.yml` names its two version-policy
  lines whole; `secrets-expiry-check.yml` the old host's four rows whole and each runbook
  line; `restart-daemon.yml` its converge step and the `install_watchdog` input whole, so its
  edited form parses and keeps `reason`. `main-red.yml`, `okf-watch.yml`,
  `platform-deploy.yml` and `openspec/config.yaml` change only comment text and parse.
- The rows for `tests.yml` and `pr-scope-guard.yml` are dropped from `ci/guards/rules.ts`.

## 7. The research and as built: untangle/manifest-apply (2026-12-13)

Section 5's item: the dry run applies every edit and runs the edited tests, which needs the TS, JSON
and Markdown names made exact. Research first (Fact 14), on `7353a8fda`.

**What the dry run did.** `ci/dry-run.ts` `apply` (lines 27 to 59) took the kit's `dryRun`
(`ci/kit/cutover.ts` 224 to 246): it moved the carry-outs, removed the deletes, rewrote
`platform/package.json`'s workspaces to those left and regenerated the lock. It applied no edit:
`kept` (228 to 236) held every file an edit's `imports` names, and what that loads, and `setAside`
(240 to 241) removed every test an edit cuts. `tests.yml`'s `cutover-dry-run` (each platform leg
less the gone workspaces) and `cutover-dry-run-checks` (the typecheck, `pytest scripts/tests`) then
ran on today's files less what goes, never on the files as their edits leave them. The guard built
that tree a second time (`cutover.test.ts` `leaves`), with every name applied, but checked only
mentions, Python, TOML and YAML there.

**How each kind names its target** (every edit's `reaches`, measured):

| Kind | Edits | Whole-line cuts | In-line cuts | Held by |
| --- | --- | --- | --- | --- |
| Python | 10 | 45 | 2 | `python_names.py` |
| YAML | 10 | 33 | 10 | `workflowProblems` |
| TOML | 1 | 10 | 0 | `tomllib` |
| TS | 52 | 6 | 305, in all 52 | nothing |
| JSON, JSONC | 14 | 0 | 68, in all 14 | nothing |
| Markdown | 30 | 10 | 74, in 25 | nothing |
| the rest (`.mjs`, `.gitattributes`, `.gitignore`, `pre-commit`, `.txt`) | 5 | 2 | 34 | nothing |

Every name applied, six JSON files no longer parse (both `doors.json`, `handed.json`,
`package.json`, its lock, `scripts/canary_handles.json`) and the platform's typecheck reports 1,067
errors in 32 files (`owner/src/files.ts` 446, `owner-do.ts` 291, `collections.ts` 71,
`deploy/deploy.ts` 34). Where a name is not exact:
- an identifier or string used as an anchor (`"import"`, `IMPORT_KEY`, `importRows`, `mtimeMs`) goes
  everywhere it stands, as text, leaving `x.`, `"caller": ,`, half a union or an import of nothing;
- a statement's head written as if it took the statement (`const h2 = step`, `export function
  handback`, `describe("a routes run"`): a name that is not its whole line goes as its text, so
  these take the head and leave the body;
- in Markdown, a path cut from a sentence leaves "see ``";
- a generated file is regenerated, not cut: the brand receipt records its generator's hash.

Some in-line names are exact: `stage.` makes `stage.tinyassets.io` the zone, and ``
`check_shapes.py`, `ci_structural_guards.py`, `` leaves a whole list. So "whole lines only" would be
wrong. Whether a name is exact is what the file holds once it is applied: the typecheck and the legs
for TS and the JSON they read, a parse for JSON nothing reads, and review for Markdown.

**What apply and run needs.**
- The edited tree is the checkout, as now: each dry-run job applies on its own runner and pushes
  nothing. `apply` writes each file the entries change from the guard's own tree, now one function
  in the kit (`applied`, the guard's `leaves` moved), so the two cannot differ.
- The tests are the jobs that exist: every platform leg, the typecheck and `pytest scripts/tests`,
  each edited test now as its edit leaves it. No job or step is added. `apply` adds string work that
  takes milliseconds, against watchdogs of 27 and 11 minutes.
- A failure is the leg's own, on the applied file. `apply` names each file it edited.
- `package.json` and its lock, named by whole lines with their blocks, give npm's lock byte for byte
  (`npm install --package-lock-only` on the pair changed nothing). So `apply` drops its workspace
  rewrite, and checks the lock instead: it runs npm and fails if the lock changes.

**The options.**
- (a) Make every name exact here, then apply them all. That is about 440 cuts in 98 files: the
  import window's removal from four workspaces, the hold's routes code, every doc. Much of it is a
  rewrite that needs its own research per area (`files.ts` threads `mtimeMs` and `openUploads`
  through its signatures). Too much for one PR. Rejected.
- (b) Apply only the edits a static rule calls exact ("whole lines, and JSON parses"). That rule is
  wrong in both directions: `stage.` is in-line and exact, and a TS cut of whole lines can still
  fail the typecheck. Rejected.
- (c) Owed rows in `ci/guards/rules.ts`, which the dry run reads. The ratchet needs a finding it can
  compute to call a row stale, and per (b) no static check finds exactness. A PR that made names
  exact would also edit two files for one fact. Rejected.
- (d) The entry says it. An edit, or a named move, marked `anchors` is not exact yet. The dry run
  applies every other entry but a move of a file nothing deletes (owed on the import line), and
  leaves an anchored entry's own names unapplied (its file still takes its other entries' cuts): it
  keeps what the entry loads and sets aside a test it cuts, whole, as it did for every edit until
  now. The mark sits on the entry it describes, so making the names exact and dropping the mark is
  one change in one place. The guard's checks still read every name. Chosen.

**Found by applying.** This is the item's purpose: breaks that would have shown up first inside the
window showed up here.
- `scripts/peer_agent.py`: the named move added `base.py`'s helper at the file's end, after the
  script's `__main__` call. `python_names.py` passed, since the name is bound in the module, but the
  script raised `NameError` at run time, and `test_peer_agent_self_check.py` failed two cases. A
  named move now gives `at`, a line of its `to` today. Its text goes in before that line, which is
  the import of it that `to`'s edit cuts, so the helper stands where its import did. Restructuring
  the script cannot fix this, because a script's `__main__` call comes last, and "the first cut"
  would be a guess.
- `contract/identity.json`'s `stage.`, with the plugins' two `mcp.json`: applied,
  `deploy/guards/logs.test.ts` fails ("the stage is over: delete mode logs") and so do
  `doors/test/binder.test.ts`'s issuer goldens. Both belong to `untangle/stage-end`, which takes the
  routes entries out (`stage-logs.md`, `stage-host.md`). The three stay anchored until then.

**As built.**
- `ci/kit/cutover.ts`:
  - `applied`, the tree each phase leaves, which the guard and the dry run share.
  - `applicable`, the manifest less its anchored entries.
  - `dryRun` over that: `written` (each file that stays, as the entries leave it), with `kept` and
    `setAside` from the anchored entries alone.
  - The `anchors` mark and a named move's `at`.
- `ci/dry-run.ts` writes the tree, removes the deletes and holds the lock to npm.
- `ci/guards/cutover.test.ts`:
  - the shape takes `anchors` and `at`;
  - a named move has an `at` that starts exactly one line of its `to`, and nothing else has one; for
    a move not marked `anchors`, an applied edit of `to` in the move's phase cuts that whole line
    (`cutBy`, by the cutter's own reach);
  - `jsonProblems`: an applied JSON edit parses in each phase;
  - the dry run's case: an anchored entry beside applied ones, and the same manifest unmarked.
- The manifest: names made exact for `package.json`, its lock, `budgets.json` and
  `brand-parity.test.mjs`; `at` on both named moves; 92 entries marked. The dry run now applies 28
  files' edits: ten Python, nine YAML, `pyproject.toml`, six Markdown edits in four files and those
  four (27 written: the hold deletes `restart-daemon.yml` after its edit).
- Proof, on a copy of this tree made the dry run's tree: the typecheck, `pytest scripts/tests` (454,
  the two edited tests among them), and the ci, contract, deploy and doors legs. CI runs every leg.
