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
- **The guard's own files go with it.** A delete of `python_names.py`, plus edits of
  `owed.ts` and `ci/guards/rules.ts`, take out the `cutover` guard's name and helper.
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
`llms.txt`) are no founder call: they are owed rows, for the site's cutover PR (review).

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
- [ ] The dry run applies every edit (`edited`) and runs the edited tests instead of setting
  them aside. That needs the TS, JSON and Markdown names made exact too
  (untangle/manifest-apply).
- [ ] The manifest as one file per area under `platform/cutover/`, read as one
  (untangle/manifest-split-files).
- Founder question (not an owed item): IQ1 and IQ2 on the founder's page (`founder_batch.md`
  item 13). Each history keep is then confirmed or made a delete; a keep of history names what
  goes for good, so only the founder's answer ends it.
- [ ] The window opens only once `ci/guards/rules.ts` owes the cutover guard nothing
  (tasks.md §9 step 10). Until then only the deletion PR's own checks fail on a row left
  (`rules.ts`' edit takes the helper; `owed.ts`' takes `"cutover"` from `GUARDS`), inside
  the window. The window's runner refuses to open while a row is owed
  (`untangle/window-owed-check`).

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
  - and every heredoc a step runs is read, each Python one compiles, and one it cannot read
    fails. The rule, whose source of truth is the code (`ci/guards/cutover.test.ts`
    `stepHeredocs`, `heredocs`, `readersOf`, `readsInput`, `READERS`): every heredoc whose
    text bash would feed to Python as its program is compiled. Bash is the judge: a step's
    script is parsed as bash parses it (unbash, pinned to 6.0.5, the newest version at least
    14 days old), each `${{ }}` stood in for by an expansion as long, since GitHub puts it in
    before bash runs.
    - The default is to refuse (Fact 8). A heredoc is Python's when the walk proves its text
      reaches a Python reader's program input; it is not Python's only when the walk proves
      every command its text reaches runs a literal program that is no Python reader (or a
      shell's, whose heredocs are read in turn), out to the step's output. Anything else is
      refused.
    - A heredoc is on its own fd, and on each fd a dup (`<&N`, `<&N-`, `N>&M`) on its command,
      or on a command in the compound it is on, copies from one it is on, in any order
      (`{ python3 - <&3; } 3<<'PY'`, `python3 /dev/fd/4 <<'PY' 4<&0`): more fds is loud. A
      reader reads it as stdin (`-`, `/dev/stdin`, a shell's `-s`, no argument) only when fd 0
      is one, and as `/dev/fd/N` or `/proc/self/fd/N` when fd N is one. A reader that names
      an fd path other than 0 the heredoc is not on is refused (`heredoc-parser.md`).
    - One walk out from what it is the input of (`readersOf`) finds the commands its text
      reaches: every command in it; from each node on the way to the script's root, every
      command in the later elements of a pipeline it is in, and in a compound's
      redirections (`{ cat <<'PY'; } > >(python3 -)`); out of a function's body, each
      command that calls it, and on. A substitution's text (a file, `<(...)`, or its
      output, `$(...)`) is in a word: a command that takes the word as an argument takes it
      and passes it on (`echo "$(cat <<'PY'...)" | python3 -`); a here-string or a
      redirection gives it to its command or compound as input (`python3 - <<<"$(...)"`,
      `{ python3 -; } < <(...)`). A call to a function the step defines runs its body's
      commands on what it takes (`f() { python3 -; }; f <<'PY'`). Refused: a word anywhere
      else (an assignment, `x=$(cat <<'PY'...)`), a node the walk does not know (a
      coprocess), a command whose name is not a literal word (`"$PY" -`,
      `${{ inputs.py }} -`), which only the run knows, a builtin that reads it into a
      variable (`read`, `mapfile`, `readarray`), where the walk cannot follow it, and a call
      to a function the step defines more than once (again, or in `if` branches), whose body
      only the run picks.
    - A step that changes its own commands or fds past what the parse shows is refused
      whole: one that defines an alias, or turns on `expand_aliases` (non-interactive bash
      expands no alias otherwise; sh expands any it defines), and one that runs a bare
      `exec`, whose redirections stay on the shell for every later command (`exec <<'PY'`,
      `exec 3<<'PY'`, `exec > >(python3 -)`).
    - A reader runs Python on its input when it runs Python with no script: its options,
      read by the data in `READERS` (the signs, the letters that take a script or a value, a
      shell's `-s`, the long options that take a value), followed by `--` or not, then `-`,
      a path that is stdin, or nothing. A word with an expansion may hold any of these, so
      it is read as if it does (loud). A word that is a command line in turn
      (`ssh h 'bash -s'`) is parsed again, and a heredoc fed to a shell (`bash -s`,
      `source /dev/stdin`) is read in turn.
    - In a heredoc fed to a shell, a command that runs Python on its input and takes the
      shell's stdin (`inherits`: not one run with `&`, a later pipeline element, in `>(...)`,
      or given its own input) is refused: bash gives it the rest of the script, which it
      then does not run, and dash a part (`heredoc-parser.md`).
    - By the step's `shell:` (its own, else its job's or its workflow's default, else its
      runner's: pwsh on Windows, bash on any other): bash and sh are parsed; `python {0}` is
      compiled whole; pwsh, powershell and cmd run no bash and are not scanned; any other
      shell is refused. A runner is the labels `runs-on` names (a label, a list, or an
      object's `labels`, never a group's name), each value a matrix gives read, and its OS
      the one its whole labels name (`windows`, `windows-*`; `ubuntu`, `macos`, `linux` and
      theirs). A runner whose labels name no OS or two, one an expression hides, and runners
      that are Windows and not, are refused.
    - Not read, and refused: a script bash cannot parse, a heredoc with an empty delimiter or
      no end line, and one Python reads after a shell expands it (its tag, or the tag of a
      heredoc it is in, is not quoted).
    - Over main, the guard reads every heredoc that reaches Python's input, never fewer. Two
      of the hand scanner's documented over-reads go, since bash shows neither feeds Python:
      a heredoc after a `python3` on its line, and one before a `| python3 -` that the pipe
      does not reach. The third, a heredoc on another fd that nothing moves to stdin, is
      refused rather than compiled. A `<<` shift in arithmetic is no heredoc. No workflow
      has these forms.
    - The residue, which the walk takes as a literal program's own end, goes unchecked:
      - text a program runs from an argument, not its input: a `-c` argument
        (`python3 -c "$(cat <<'PY'`, a shell's), or `eval "$(cat <<'SH'`;
      - a file it is written to and run later (`cat > x.py <<'PY'`);
      - a wrapper whose program is a variable (`sudo "$PY" - <<'PY'`): a reader is found at
        any word of a command, with no list of wrappers, so a wrapper's program is not told
        from its other arguments, and only a command's own name is held to be a literal
        word; many a command takes its input with an expansion among its arguments
        (`gh api "$url" --input -`, `ssh "$user@$host" 'bash -s'`). Rejected: an expansion
        read as a possible program wherever the words after it would read Python's input
        (measured: it refuses six real `ssh "${DO_SSH_USER}@${HOST}"` steps in five
        workflows, and `gh api "$url" --input -`), and a list of wrappers with each one's
        program position (a list of special cases, each needing its own options read);
      - a program the step's text does not define (`. ./lib.sh; run_py <<'PY'`,
        `./run-py.sh <<'PY'`): a literal name with no definition in the text, as a system
        tool is, so a rule that refused it would refuse every heredoc fed to a tool; the
        file it names may be written, fetched or on the runner (`heredoc-parser.md`).

      Main's list, item by item: Python named by a variable (`"$PY" -`) and an alias are now
      refused; a function and a pipe past the heredoc's tag line are read; an fd held across
      lines (`exec 3<<'PY'`) is refused; the `-c` argument and the file written stay.
    - The probes are `ci/guards/fixtures/heredoc-forms.ts`, each with what is read of it and
      whether its Python compiles: every form the reviews of #5982, #5989, #5991 and #5994
      found, the forms the parser's research (`heredoc-parser.md`) found that no review had
      named, each refusal,
      and the residue. The hand scanner it replaced (`heredocs`, `commandOf`, `past`,
      `wordLength`, a regex `readsInput`) split words by hand, and every review round found a
      shell form it missed.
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
