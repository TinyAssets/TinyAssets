# ci/heredoc-parser-2 (#6000) as built (2026-12-09)

The cutover guard's heredoc reader (`platform/ci/guards/cutover.test.ts` `heredocs`), after
review 6257300499 blocked #6000's first head. Each review round since #5982 found shell
semantics the reader's walk missed; the last found two more (a fed script's stdin reaching
Python through another command, and an fd path in a command line a word holds). Under Fact 14
that is a shape problem, so the shape was researched again before any patch. Measured at main
a26182026, its 61 workflows and its manifest (`platform/cutover.json`).

## What the guard is for

`workflowProblems` holds each workflow the manifest edits, as each phase leaves it, to run:
the edit cuts whole lines, so a cut inside a Python program a step runs could leave Python that
no longer compiles, which nothing would notice until the step ran. That is the guarantee: a
workflow the cutover edits runs no Python the edit broke. Until now the guard read every
heredoc of every step of an edited workflow, and the repo test held all 61 workflows to that
reader, so a later edit would find none it could not read.

What the manifest touches today:
- **29 Python heredocs on main.** 22 are in workflows the cutover deletes. 7 stay through the
  cutover: `ios-release.yml` (5), `secrets-expiry-check.yml` (1) and `dns-canary.yml` (1,
  deleted at the hold).
- **8 workflows edited.** Their edits change the script of 3 steps, the same at both phases:
  `desktop-chat-release.yml`'s signing check (pwsh), `pr-scope-guard.yml`'s release-critical
  count (no heredoc) and `secrets-expiry-check.yml`'s expiry check, whose one heredoc,
  `python - <<'PY'`, loses five rows. `restart-daemon.yml`'s heredoc is in the step its edit
  takes whole.

So one heredoc on main is ever cut, and it is in the plainest form. But what a step runs
is more than its own text (review 6258114263): the workflow's `env` and `on` inputs, its job's
matrix, and what earlier steps and the jobs it needs write (`$GITHUB_ENV`, outputs, files). A
step is left alone only when no cut can reach what it runs with ("Which steps", below).

## The shapes measured

- **(1) Refuse a run that names Python, feeds a shell its script on stdin or uses an fd path,
  unless a reviewed list names its step.** On main it flags 185 of 399 run steps (174 name
  Python, 16 feed a shell, 21 use an fd form), 60 of them in workflows the cutover keeps and
  54 after the hold. Each needs a list entry. A list compiles nothing, so a listed step's
  heredocs still need a reader; and a list of steps is a special case per step.
- **(2) Move every Python heredoc into a checked-in file.** 7 heredocs move (the 22 others go
  with their workflows), across three workflows, one of them a release (`ios-release.yml`).
  `secrets-expiry-check.yml`'s rows, which the manifest cuts and `expiryRows` reads, move
  into a Python file, and the manifest's entry with them. The guard still parses each run to
  refuse a heredoc. Its reader goes (about -380 lines); the workflows and manifest change.
- **(3) Keep the walk and close (a) and (b) as the review proposes.** A fed script's stdin
  read as a heredoc on fd 0 of each command that takes it, through `readersOf` and `fdsOf`;
  a command line a word holds read with the outer fds and its own dups, and its words
  checked for fd paths. About +40 lines on 378. It reads all 61 workflows and refuses none.
  It keeps the shape every round has found wanting: the walk follows data through bash, and
  the next flows are already in view (a fed script's `read` or `head` taking lines of the
  script, dash reading it a block at a time).
- **(4) Read only the steps an edit can reach, and only one form there.** A job no cut
  reaches is not read: it runs as it did. In a step a cut reaches, a heredoc is read
  only as `python3 - <<'TAG'`'s, Python's program by bash's own rule, which needs no walk,
  and compiled; any other heredoc there is refused, true or not, and so is a word that names
  Python anywhere but as that command's name or a file's runner (`python3 x.py`). On the
  manifest it reads 66 steps of the 8 workflows and the one heredoc, which compiles, and
  refuses none (first built by a step's own text, 3 steps, which review 6258114263 found
  too narrow). The reader goes from 378 lines to 117 (138 with reviews 6257785972's and
  6258114263's fixes); no workflow changes.

## Decision

(4). It holds the guarantee by construction rather than by emulation: an edit either reaches
nothing a job runs with, or the job's Python is in the one form whose reader is the shell's
grammar, not its data flow. Every form a review has named, (a) and (b) among them, is refused
in a step a cut reaches, or read as Python when it is that form. (1) and (2) refuse or move
far more than the cutover touches; (3) keeps the open-ended walk.

What it gives up: the repo test no longer reads every heredoc of every workflow. That read
was the walk's own check that it could read the tree; under (4) a later edit that reaches a
step holding any other form is refused at the edit, loudly, and its author takes the step
whole or writes its Python as `python3 - <<'TAG'`. Measured over main's 61 workflows, each
read whole as a cut outside its jobs would have it, with the local workflows and actions it
calls: 26 hold 79 refusals, 6 of them kept by the cutover with 17 (`tests.yml` 7,
`ios-build.yml` 4, 3 of them in the `ios-review-video.yml` it calls, `ios-review-video.yml`
3, and 1 each in `app-store-review-account.yml`, `review.yml` and `sandbox-template.yml`).

## The rule as built

- **Which steps** (`reached`). In a workflow the manifest edits, as each phase leaves it,
  every step a cut can reach. A cut outside every job (a top-level key: `on`, `env`,
  `defaults`, `jobs` itself) reaches every step. A cut inside a job, anywhere in it (a step's
  `run`, a whole step, its `strategy`, `env`, `container`, `services`), reaches all its steps
  and those of each job that needs it, as far as `needs` goes. A job no cut reaches runs as
  it did, and is not read. Review 6258114263 found the first scope, a step's own shell and
  script, dodged by a cut to the workflow's `env` or a matrix `include` leg, and proposed an
  allowlist: skip a step when the cuts are only in `run`s or whole steps. That is not enough:
  a cut line or step that wrote `$GITHUB_ENV`, an output or a file changes what a later step
  or a needing job runs. So any cut reaches its whole job and the jobs that need it. On the
  manifest that reads 66 steps (`tests.yml` 11, `okf-watch.yml` 15, `platform-deploy.yml` 15,
  `restart-daemon.yml` 7, `desktop-chat-release.yml` 6, `pr-scope-guard.yml` 6,
  `secrets-expiry-check.yml` 3, `main-red.yml` 3), against 3 before, and refuses none. In a
  workflow with an alias (`*name`), a cut reaches every step, since an anchor's value is in
  each job that names it; main has none.
- **What a reached step calls** (review 6258739234). A local reusable workflow
  (`uses: ./.github/workflows/x.yml`, with `with:` or `secrets:`) or local action
  (`uses: ./.github/actions/x`) that a reached job or step calls is read whole, as the phase
  leaves it, since what it is passed may have changed: a workflow's every job and step, a
  composite action's every step, each as a step a cut reaches, and what they call in turn. One
  whose code is not in the tree, or not composite steps (a JavaScript or Docker action), is
  refused, as is one whose path, `..` resolved, leaves the repository; a path is looked up as
  the tree names it (`a/../b` is `b`), so a phase's deletion holds. An edited local action or
  called workflow (`workflow_call`) is refused: it runs in its callers' jobs, which the guard
  does not read (review 6259305027); the manifest edits none. Of the two choices
  the review gave, this one was taken: it is cheap, since the manifest's reached steps call
  one local action, `platform-deploy.yml`'s `./.github/actions/rclone` (bash, no Python), and
  no reusable workflow.
- **By its shell**, its bare name. bash and sh are parsed (unbash 6.0.5); `python` is compiled
  whole; pwsh, powershell and cmd are not parsed, and one whose text, as `spelled` gives it,
  names Python is refused; any other shell is refused, a template among them
  (`bash -c "python3 {0}"` runs the script as Python), as is a runner that may be Windows or
  not. On main every `shell:` is a bare `bash` (36) or `pwsh` (5). A step that may set
  `PYTHONINSPECT` (its own text or `env`, its job's or its workflow's `env`) is refused: Python
  then reads its stdin after a file's program.
- **The one form.** A heredoc on fd 0 of a command named by a literal Python interpreter
  (`python`, `python3`, `python3.N`, any path), whose first argument is `-` or none, and
  nothing else setting fd 0. A redirection sets the fd its descriptor names, else 0 for an
  input and 1 for an output (`setsFd`), so `0>&3`, `0>f`, `0<>f` and `<&-` set fd 0 as `<`
  does. An assignment before it, arguments after `-` and redirections of other fds are its
  own. Its tag is quoted, a line ends it, and its text compiles.
- **Refused in such a step.** A script bash cannot parse; any other heredoc; a heredoc of the
  form with an empty delimiter, no end line or an unquoted tag; and a word whose text, as bash
  gives it (`textOf`: quotes and escapes taken out, each expansion stood in for, a brace
  expansion followed by its own text), names Python or may begin to before an expansion
  (`NAMES_PYTHON`). A name is an interpreter's or launcher's, as a path's last part or glued
  to options (`python3`, `python3.13t`, `pythonw`, `python3-dbg`, `ipython`, `rustpython`,
  `pypy3`, `pyston`, Windows' `py` and `python.exe`, `uv run`, `pipx run`, `conda run`,
  `-vSpython3`). The list is closed: a name outside it passes (the residue). It is looked for
  in the text as a shell that parses it again may spell it (`spelled`: quotes, escapes,
  backticks and `^` taken out; a backslash read both as an escape and as a path's separator;
  `$`, `%` and a glob's `*`, `?` and `[` an expansion), so `py""thon3`, `p\ython3`,
  `python3.$V`, `py$x`, `py{thon3,}`, `C:\Py\python.exe`, `pyt%X%hon3`, `/usr/bin/pyt*n3` and
  `pytho[n]3` name it, in `bash -c`, `ssh`, `sudo sh -c` or pwsh text alike. It is looked for
  in each command's words, joined as it runs them (the one form's but its name), and in each
  word no command runs (an assignment's value, a redirection's target). A file's runner names
  Python freely: the name, then spaces or tabs, then a path of path characters
  (`[\w./~@+-]`, not starting with `-`, `@` or `+`) ending in `.py`, then a space or the end
  (`python3 x.py`, `sudo python3 /tmp/x.py`, `ssh h "sudo python3 x.py"`, as
  `restart-daemon.yml` runs its fence). Review 6258739234 found the earlier runner, any
  whitespace and then any token ending in `.py`, passed an operator, a redirection, a comment
  or a newline before the token (`bash -c 'python3 >out.py'`, `$'python3\nx.py'`), which
  leaves Python reading stdin. `-m` is not a file's runner: its module may take its program
  from stdin (`python3 -m code`), so `python3 -m x` is refused. On main, 12 steps in workflows
  the cutover keeps run `python -m`; the manifest changes none of them.
- **The residue.** Data that reaches a job other than through `needs` (a cache, an artifact
  or a run another workflow starts), and the code of a remote action or workflow
  (`owner/repo@ref`, `docker://`), whose `with` a cut changes only through an expression,
  since a cut inside it is refused. Python a step a cut reaches runs from no heredoc, where no
  word's text names it: an interpreter an expansion or expression names or makes
  (`"$PYTHON" -c '...'`, `${{ env.PY }}`, `$(echo pyt)hon3`, in another shell's text too, and
  pwsh's `("pyt" + "hon3")`), a program outside the closed list of names that runs Python
  (a wrapper script, `hatch run`, `poetry run`), and Python a read program
  makes from data (`exec(sys.argv[1])`); and a file's program, whatever wrote or links it
  (`printf ... > x.py; python3 x.py`, `ln -s /dev/stdin x.py`), since a file's runner names
  Python freely. A `.py` file the cutover leaves is compiled (`pythonProblems`); a shell
  script a step runs is not read: the one the manifest edits, `scripts/git-hooks/pre-commit`,
  runs only `.py` files, and no workflow runs it.
- **Why words' text.** Review 6257785972 found that searching the raw text missed
  `py""thon3`, `p\ython3` and `python3.$V`. Measured over main's 392 bash run steps, each taken
  as changed: the raw text names Python in 174 and words' text in 66 (4 in workflows the
  cutover keeps). All 66 are among the 174; the 108 others name it only in comments and
  heredoc bodies, and any heredoc but the one form is refused anyway. Refusing every command
  whose name is not a plain literal would refuse 5 kept steps and still let `sudo "$PY"` and
  `bash -c` through, so it was not taken.
- **The probes.** `ci/guards/fixtures/heredoc-forms.ts`: every form the reviews of #5982,
  #5989, #5991, #5994 and #6000 named, each with what the rule reads of it in a step a cut
  reaches, and each allowance's edge below; and, beside the `reached` test, a top-level `env`
  cut (review 6258114263's case), an `on` input cut, an `include` leg cut, a `$GITHUB_ENV`
  line cut, a `${{ env.X }}` step, a job no cut reaches, an alias, a local reusable workflow
  and actions called, a `..` path, an edited action and called workflow, and each shell's and
  runner's reading. Each part of the rule is held by a mutation the tests catch (55, run by
  hand at each head).

## Every allowance (review 6258739234)

Four review rounds each found a hole in the newest allowance, so each place the guard lets a
name of Python or a form pass was listed, its edge probed in text another shell parses
(`bash -c`, `ssh`, `sudo sh -c`, pwsh), and every one that failed tightened.

| # | Allowance | Edge probed | Result |
|---|---|---|---|
| 1 | Job no cut reaches | `env`, `on`, leg, `$GITHUB_ENV`, `needs`, alias | alias: tightened |
| 2 | Local `uses:` | reusable workflow, composite, JS, `..`, edited callee | tightened |
| 3 | Shell's name | template, pwsh `#x.py`, ``p`ython3``, `C:\Py\python.exe`, `py` | tightened |
| 4 | The one form | in another shell's text; a name in its arguments | args: tightened |
| 5 | Name's edges | `-vSpython3`, `python3-dbg`, `pypy3`, `py`, `uv run` | tightened |
| 6 | File's runner | review's six, `-x.py`, `x.py>out`, `./$D.py`, `PYTHONINSPECT` | tightened |
| 7 | `spelled` | `py""thon3`, `py$x`, `C:\Py\python.exe`, `pyt%X%hon3`, `pyt*n3` | tightened |
| 8 | An expansion's value | `"$PYTHON"`, `$(echo pyt)hon3`, pwsh `"pyt" + "hon3"` | residue |
| 9 | A call already being read | an action that calls itself | holds |
| 10 | YAML no runner reads as steps | the manifest's `openspec/config.yaml` | holds |

1. **A job no cut reaches** (`reached`'s skip). Lets pass every line of a job that no cut's
   lines fall in and that needs no job a cut reaches, in a workflow with no alias. It runs as
   it did: its own text is unchanged, a cut to a top-level key reaches every job, and a job
   passes what it writes on only through `needs`, which is followed. A YAML anchor's value
   is in each job that names it, so a cut in one job changed another's steps: a workflow with
   an alias is now read whole.
2. **Local `uses:`.** Lets pass nothing it does not read: the called workflow's or composite
   action's every step, as a reached step, its path looked up with `..` resolved, one that
   leaves the repository refused. An edited action or called workflow runs in callers no cut
   reaches, so it is refused (review 6259305027): before, an edited `action.yml` was read as
   no workflow, and then its steps alone were read.
3. **A shell by its bare name.** Lets pass, in pwsh, powershell and cmd, text in which no
   name of Python is spelled: a shell runs Python only by a command naming it, and none runs
   bash's heredocs. Windows' names (`py`, `python.exe`) and a backslashed path passed: now
   names (5, 7). A template (`bash -c "python3 {0}"`) and every other shell are refused. sh
   is parsed as bash: where dash's syntax differs (`$'..'`, `$".."`, braces), bash's reading
   gives the name and dash's a literal word.
4. **The one form.** Lets pass `python3 - <<'TAG'`'s text, which is compiled: bash's grammar
   gives the body to fd 0, and Python given `-` or no script reads its program from fd 0 to
   its end. Written in text another shell parses, it is no heredoc of the step's, and its
   name is refused. Its arguments were not searched (`python3 - 'python3 -c x' <<'PY'`); now
   all its words but its name are.
5. **A name's edges** (`NAMES_PYTHON`). Lets pass a word in which an interpreter's name is
   preceded by a word character, `.`, `-` or `$` (but an option's glue) or followed by one of
   `\w`, `.` or `-` (but a build's suffix): `setup-python`, `python_names.py`, `numpy`,
   `py.typed`, `py312`, `python3-config`, `--with-python`. None names an interpreter, whose
   name is the whole of a path's last part. Glue after more than one letter, a build's
   suffix, another interpreter, a launcher (`uv run`, `pipx run`, `conda run`) and Windows'
   names passed: now names. The list is closed, so a program outside it that runs Python
   passes: the residue.
6. **A file's runner.** Lets pass a name, then spaces or tabs, then a path of `[\w./~@+-]`
   starting with `[\w./~]` and ending in `.py`, then a space or the end. Python runs that
   file's program, and reads neither stdin nor an argument as code. Any whitespace and any
   token passed an operator, a redirection, a comment or a newline before the `.py`, leaving
   Python on stdin (review 6258739234); and `PYTHONINSPECT`, from a step's text or any `env`
   it runs with, makes Python read stdin after the file: both now refused.
7. **`spelled`.** Lets pass text in which no spelling of a name is left once quotes,
   escapes, backticks and `^` are out and `$`, `%`, `*`, `?` and `[` stand for an expansion:
   the spellings bash, sh, pwsh and cmd give a literal word. A backslash read only as an
   escape joined a Windows path (`C:\Py\python.exe` gave `C:Pypython.exe`), cmd's `%X%` was
   literal, and so was a glob (`/usr/bin/pyt*n3`, review 6259305027): both readings are now
   taken, and `%` and a glob are expansions. Over main's 61 workflows and the manifest's 66
   reached steps, the glob refuses nothing more.
8. **An expansion's value** (`textOf`'s stand-in). Lets pass what bash alone knows: the
   residue, kept since review 6257785972, where refusing every command a literal does not
   name would refuse 5 kept steps and still let `sudo "$PY"` through.
9. **A call already being read** (`calls`' `seen`). Lets pass a workflow or action that a
   call up the chain is reading: its steps are read there.
10. **YAML no runner reads as steps.** An edited YAML file outside `.github/workflows/` that is
    no action is held only to parse: nothing runs it as steps.

Measured over main's 61 workflows, the tightening refuses nothing more: 79 refusals in 26
read whole either way, 55 of 392 bash steps naming Python either way; and on the manifest the
66 steps it reads still refuse none.

## The research that led here

The two sections below are the research this record builds on: the parser's (#5994, which
chose unbash for the walk), and review 6255958900's (#6000's first head, which grew the walk).
The walk they describe is gone; unbash stays as the parser, and the bash semantics they
measured are why the walk was dropped.

## The parser's research (#5994, 2026-12-09)

Read at main 3b197b6ab, whose scanner was #5989's (44732c02f), and #5991's head 7db55a70c.
The experiment ran outside the repo: 43 forms (every form #5982's, #5989's and #5991's
reviews named, and section 6's over-reads and residue) and 22 more no review had named, each
run under real bash with a `python3` that logs its `SyntaxError` and stubs for `ssh`, `npm`,
`git` and the like, then read by main's scanner, 7db55a7's, an unbash prototype, sh-syntax
and tree-sitter-bash; the same over every step of the 61 workflows. The downloaded packages
were installed with `--ignore-scripts`, apart.

### Recommendation

Choose **(a) with unbash**. Replace the hand splitting (`heredocs`, `commandOf`, `past`,
`wordLength`) with unbash's AST. Keep the reader rule as data: `READERS`, and a word-level
`fromInput` in place of the regex `readsInput`.
- **It ends the recurring cost.** It misses none of the 35 forms from the three reviews,
  and none of 22 forms no review has named. It misses 4 of section 6's 5 residue forms,
  which no approach except running the script reaches. Over the same 62 forms the 7db55a7
  scanner misses 10 (5 of them residue), and main misses 22 (5 of them residue).
- **It never reads less where it matters.** On no form does main or 7db55a7 catch real Python
  that unbash misses. On main's workflows it finds the same 46 heredocs and the same 29
  Python ones, with the same verdicts.
- **It is a net deletion.** About 184 code lines of hand scanner go (240 with comments). About
  110 code lines replace them, and section 6's list of shell forms shrinks to the reader rule.
- **Cost:** one new devDependency, pinned exact: unbash 6.0.6, ISC, zero dependencies, 375 KB
  unpacked. It adds about 0.1 s to the test.

Reject (b): running the steps is unsafe in CI, cannot see untaken branches, and reads less
than main. Treat (c) as the fallback only if adding a dependency is refused.

If (c) is chosen, or until (a) lands, Fact 17 still applies to one new silent miss this
research found:
- **`python3 -X <(echo a b) - <<'PY'`.** A process substitution holding a space, as an
  option's value, is skipped silently by 7db55a7.

### The forms so far, by kind

The reviews of #5982, #5989 and #5991 named 35 forms:
- **23 are shell grammar:** how bash splits words, nests, continues lines and wires heredocs
  to commands. Examples: bare `((`, `[[ =~ ((a)|b) ]]`, two heredocs on a line, a separator
  or quotes inside `$(...)`, backticks or `${...}`, an fd heredoc moved by `<&3`, a `<<` shift
  with its operand on a later line, a pipe after `<<` or on a `\` continued line, `$PYFLAGS`,
  `${ARGS[@]}`, `$(cat flags)`, `-X $(echo utf8)`, `--check-hash-based-pycs $(x y)`, `$'...'`
  with `\'`, `${X:-utf8 }`, `$( (echo utf8) )`, `"$(echo "a b")"`, and `${{ }}`.
- **10 are CLI semantics:** what python3 or bash does with its argv. Examples: `-Xutf8`,
  `-W` attached, `-X utf8` apart, `--`, a long option's value, `/dev/stdin`,
  `/proc/self/fd/0`, `bash --norc -s`, `bash +e` over ssh, and `bash +o posix -s`.
- **2 are not bash:** the "quoted `))`" forms are syntax errors to bash itself. Every
  approach is loud on them, so they are moot.

Every round's new finds were grammar forms. The CLI forms are data in `READERS` under every
approach, and they stopped recurring once they became data (#5989's second commit).

### (a) A real shell parser

**The lockfile has none.** `npm ls --all --package-lock-only unbash sh-syntax mvdan-sh
bash-parser tree-sitter-bash web-tree-sitter shell-quote bash-ast` from `platform/` prints
`(empty)`.

**The candidates** (`npm view`; each installed and run here):

| package | version, licence | size, dependencies | verdict |
|---|---|---|---|
| unbash | 6.0.6 (2026-12-06), ISC | 375 KB unpacked, 0; synchronous | the one to use |
| sh-syntax (mvdan/sh, WASM) | 0.8.7, MIT | 4.4 MB; async, 50 ms first parse | fails a review form |
| web-tree-sitter + bash | 0.27.2 + 0.25.1, MIT | 4.6 + 20 MB (native addons) | fails 6 forms |
| mvdan-sh | 0.10.1 | | deprecated; points to mvdan/sh#1145 |
| bash-parser | 0.5.0 | many dependencies | unmaintained |
| bash-ast | 0.1.5 | | 6 versions, new |
| shell-quote | | | a tokenizer: no heredocs, no nesting |

**unbash** targets the bash 5.3 grammar. Its typed AST holds what the guard needs:
- **Pipelines and commands.** `Pipeline{commands}`, and `Command{name, prefix, suffix}`.
- **Words.** `Word{text, value, parts}`. The `value` has quotes removed and `$'...'` decoded.
  The `parts` say which pieces are expansions (`CommandExpansion`, `ParameterExpansion`,
  `ArithmeticExpansion`, `ProcessSubstitution`).
- **Heredocs, joined to their command.** `HereDoc{operator, descriptor, delimiter{value,
  quoted}, body{text}}` sits on its command, or on a `Redirected{command, redirects}` for a
  compound. A `<<-` sets the operator, and a `<&3` is a `Redirect` beside it.
- **Errors.** `errors[]` for what it cannot parse. It parses heredocs inside `$(...)`, nested
  substitutions, continuations, functions, and `if`/`case`/`for`/`while` bodies.
- **Maintenance.** Its one maintainer is webpro, knip's author. It was created on 2026-02-25
  and has had 29 versions and 6 majors (the last, 6.0.0, on 2026-10-16), so pin it exact.

**sh-syntax** rejects `((cd platform && npm ci) || exit 1)`, which bash runs as two
subshells: mvdan/sh reads every `((` as arithmetic. That is #5982's first form, and it would
be a false refusal on a real workflow pattern. It also rejects a raw `${{ }}`.

**tree-sitter-bash** reports errors on:
- the bare `((`;
- two heredocs on one line (`3<<'CFG' <<'PY'`, `python3 - <<'PY'; cat <<B`);
- the fd over-read;
- the "pipe past the tag line" form;
- `<< "P"Y`;
- `${{ }}`.

Its tree is a CST: it gives node text, not word values.

**Prototype.** 129 lines, 110 of them code. It walks the AST:
- **Which heredocs feed a command.** A heredoc feeds its command when its fd is 0, or when a
  `<&fd` on the same command moves it.
- **Who reads it.** Its readers are every command under that command (for a compound, the
  whole subtree: an over-read, which is loud) and every later command of its pipeline.
- **What a reader is.** A reader is any word whose value names python or a shell (after
  `sudo`, `env`, `ssh host`, `time`, `nice` and the like). A word holding whitespace is
  parsed again as a script (`ssh h 'bash -s'`, `env -S "python3 -"`).
- **`fromInput`** walks the words after the name with `READERS` as data: signs, script and
  value letters, `stdin`, long options, `--`, and stdin paths. Any word with an expansion in
  it is read as if it held the `-` (an over-read, loud).
- **What it refuses, loudly:** a parse error, and Python's heredoc with an unquoted tag.
- **Nesting.** A heredoc fed to a shell is scanned again, recursively.
- **GitHub expressions.** `${{ ... }}` is replaced before parsing, as GitHub does before bash
  sees the script.

**On the corpus:**

| missed | review forms (35) | unreviewed forms (22) | section 6 residue (5) | over-reads (3) |
|---|---|---|---|---|
| main 44732c02f | 13 | 4 | 5 | loud |
| 7db55a70c | 4 (`$'...'`, `${X:-utf8 }`, two shifts) | 1 (`<(echo a b)`) | 5 | loud |
| unbash prototype | 0 | 0 | 4 (all but the pipe past the tag) | correct: not Python |

Notes on this table:
- 7db55a7's two shift misses are section 6's documented residue ("a later line that is that
  operand alone closes it").
- unbash closes them by construction: it resolves `((` with bash's own rule, so it needs no
  special case.

**On main's workflows:**
- **The steps.** There are 658 steps; 397 run a script (227 KB), and 35 of them hold a
  heredoc.
- **Heredocs and verdicts.** unbash finds the same 46 heredocs and 29 Python ones as both
  hand scanners, all of which compile.
- **Where they differ:** only 5 steps.
  - **The 4 `shell: pwsh` steps** (in `desktop-chat-app.yml` and `desktop-chat-release.yml`)
    fail to parse, as they do in sh-syntax, tree-sitter and `bash -n`.
  - **One non-Python body** (`deploy-prod.yml`'s receipt) holds the prototype's `GH_EXPR`
    where `${{ }}` was.

**New holes it opens:**
1. **Steps that are not bash.** A parse-based guard must read `shell:` (step, job
   `defaults.run.shell`, workflow `defaults.run.shell`). It should skip `pwsh` and refuse an
   unknown shell loudly. Today there are 392 bash steps and 5 pwsh. The hand scanner reads
   pwsh text as bash and finds nothing.
   - This is a gap in every approach, not new: a `shell: python {0}` step is Python the
     guard never compiles. No workflow has one today. Under (a) it is one more line: compile
     the run.
2. **unbash differing from bash.** A form unbash parses into a different structure than bash
   could hide a reader. Three mitigations:
   - its `errors[]` refuse loudly;
   - every corpus form stays a probe in `cutover.test.ts`;
   - the rule stays over-reading (compound subtrees, expansions).
3. **Its maintenance.** It has a single maintainer and 6 majors in 10 months. Pin it exact; a
   bump is its own PR, and the probes judge it.

**Lines.**
- **Deleted:** `heredocs` and its interface (lines 359-469 at 7db55a7, about 111),
  `commandOf` (about 36), `past` and `wordLength` (about 44), and the regex `readsInput`
  (about 41). That is about 240 lines, 184 of them code.
- **Added:** about 110 lines of code, `READERS` included.
- **Section 6** loses its grammar narrative: the over-read list, the three narrowings, and
  which shell forms are read. What stays is the reader rule and the residue.

**CI time.** Loading unbash takes 34 ms. Scanning all 397 runs takes 126-141 ms, against
28-47 ms for the hand scanner. That is about +0.1 s on `npm test -w ci`.

**"Over main, only read more, never less": obeyed, with one point to rule on.**
- **No real Python read less.** No form, on the corpus or the repo, has main or 7db55a7
  catch real Python where unbash misses it.
- **To rule on: the 3 documented over-reads.** unbash reads these correctly as not Python,
  where main refuses loudly:
  - a heredoc after `python3` on its line;
  - a heredoc before an unrelated `| python3`;
  - an fd heredoc that is not moved.

  Bash confirms none of the three feeds Python, so this is fewer false refusals, not less
  Python read. If the rule is meant literally, the build can keep those three loud by policy
  at a cost of a few lines. I'd let them go.

### (b) Asking bash itself

**`bash -n`.** It only answers whether the syntax is valid; it lists no heredocs. One process
per run costs 2.5-3.1 s for the 397 runs (one batched process would take milliseconds). It
fails on the same 4 pwsh steps. It is useful only as a cross-check.

**`declare -f` (static, safe).** Wrapping a run in `f() { ...; }` and printing `declare -f f`
gives bash's own normalised parse without running anything.
- **What it normalises:**
  - continuations are joined;
  - `((cd ...))` becomes `( ( cd ... ) )`;
  - `$'-X\''` becomes `'-X'\'''`;
  - a pipe after `<<` moves to after the body.
- **What stays raw:** `$( (echo utf8) )` and `${X:-utf8 }`. A word splitter is still needed
  over its output, so this narrows the hand scanner's job but keeps its shape.

**Running the steps with recording stubs.** This means a fake `python3` and fake shells on
PATH that log their stdin and argv. The experiment's truth harness is this approach in
miniature.
- **What it handles by construction:** every grammar form on a path that actually runs, and
  4 of the 5 residue forms: Python by a variable, `exec 3<<` then `<&3`, a `-c
  "$(cat <<PY)"`, and a file written then run (if the stub compiles file arguments).
- **Unsafe in CI.** The runs call 104 distinct commands. They include `curl`, `ssh`, `scp`,
  `docker`, `gh`, `git`, `wrangler`, `rclone`, `rm`, `shred`, `security`, `codesign`,
  `xcodebuild`, `sudo` and `jarsigner`, and each must be stubbed. Builtins (`cd`, `exit`,
  `trap`, `read`, `export`) and redirections run for real. One missed stub runs a real
  network or destructive command with the job's environment, so it needs a jail with no
  network.
- **Wrappers must be emulated.** One Python heredoc runs over `ssh "root@${DRILL_IP}"
  "python3 -"`. Stubs for `ssh`, `sudo`, `env`, `timeout`, `nice` and `docker` must run their
  arguments: the READERS knowledge comes back as stub code.
- **It cannot avoid the CLI forms.** A real `python3` would execute the workflows' Python, so
  the stub must decide from argv whether it reads its program from stdin. That is
  `READERS`/`fromInput` again.
- **It cannot see branches it does not take.**
  - 3 heredocs today sit under an `if` or a `for`: `dr-drill.yml` "Provision drill Droplet"
    and "Wait for drill Droplet IP", and `install-host-services.yml` "Ensure off-host backup
    configuration".
  - Any heredoc after an early `exit` is missed too: a `set -e` failure, or a
    `[ -n "$SECRET" ] || exit 1` with secrets absent. So is a loop over a stub's empty
    output, or a step `if:`.
  - Knowing what was not reached needs a static list of heredocs, which means (a) or (c)
    anyway.
- **CI time:** at least the 2.5-3.1 s of one process per run, plus stubbed `sleep`/`until`
  loops and timeouts for `read`. I estimate 5-15 s, with a risk of hangs.
- **Lines:** it deletes the 240 lines but adds a stub generator, environment faking, a jail
  and a log compiler (about 100-150), and it still needs the static inventory.
- **"Never less": violated.** main reads heredocs in untaken branches statically, and this
  does not.

### (c) Keep the hand scanner and close the four forms

**The work:**
- In `past`, `$'...'` takes backslash escapes (about 3 lines).
- `${...}` becomes balanced, with nesting and quotes (about 8 lines).
- `<(...)` and `>(...)` nest like `$(...)` (1 line). This closes the new miss above.
- `$( (echo utf8) )` and `"$(echo "a b")"` already pass at 7db55a7 and only
  need probes.
- Each comes with fail-first probes and a mutation.

**The numbers:**
- **Size:** about +15 lines.
- **CI time:** unchanged, about 35 ms.
- **"Never less":** obeyed.
- **New holes:** none.

**What stays.** The two shift forms and all 5 residue forms. Above all, the shape: every
round found more grammar forms, and the first 22 unreviewed forms I tried found one more
(`<(echo a b)`). The bash grammar still has more for a hand splitter to meet:
- `case` inside `$(...)`;
- comments in `$(...)`;
- arithmetic;
- extglob;
- `coproc`;
- `|&`;
- here-strings.

7db55a7 passes the ones tried here, but each new form is another probe-and-patch round.

### Summary

| | (a) unbash | (b) run under bash | (c) hand scanner |
|---|---|---|---|
| forms closed by construction | grammar: parser; CLI: `READERS` | taken paths | none |
| misses (of 62) | 4 (residue) | untaken branches, early exits | 10; 7 after the patch |
| new holes | `shell:`; divergence; churn | side effects, 104 stubs | none; same shape |
| lines | about -184 + 110 code | about -184 + 100-150 + a static inventory | about +15 |
| CI time | about +0.1 s | +5-15 s | none |
| never less than main | yes (3 non-Python over-reads become correct) | no | yes |

## Review 6255958900's research (#6000's first head, 2026-12-09)

Read at main 08549533d (#5994). Each case ran under bash 5.2.21 and dash 0.5.12, the versions
on GitHub's ubuntu-24.04 runner, with a `python3 -` that prints what it read. Nothing was
called but local shells. The rules below were built on #6000's first head and dropped by the
decision above; review 6257300499 found (a) and (b) past them. Under the decision, every form
here is refused in a step a cut reaches.

### 1. A stdin reader in a script a shell reads from its stdin

`bash -s <<'SH'` holding `python3 -` with Python after it, and the same over
`ssh h 'bash -s'`, whose remote bash takes the heredoc as its stdin.
- **bash** (`-s`, or no script) reads its script from stdin as it runs it. A `python3 -` with
  no input of its own takes the rest of the script, byte-exact: over a pipe, a regular file,
  and a heredoc over 64K (bash's temp file, which it seeks back on). Bash then runs nothing
  after it. So Python runs, as its program, text the guard reads as shell.
- **dash** (`sh -s`, `sh`) reads its script a block at a time: the reader takes nothing from a
  small script, and a part from the middle of a large one. Not decidable from the text.
- **`source /dev/stdin` and `. /dev/stdin`** read the whole file before they run it: the reader
  takes nothing.
- **Which commands take the shell's stdin** (bash): a plain command, the first element of a
  pipeline, one in `{ }`, `( )`, `if` or a `while` condition, in `$( )` or `<( )`, and a called
  function's body take it. Not: a command run with `&` (bash gives it /dev/null), a later
  pipeline element, one in `>( )`, and one with `< file`, `<<<` or a heredoc on it or on a
  compound around it. A bare `exec 0<...` changes it for every later command (refused already).
- **Real steps.** The steps that feed a heredoc to a shell are in `p0-outage-triage`,
  `install-host-services` and `diagnose-prod-startup` (`bash -s`), and `deploy-prod`,
  `restart-daemon` and `dr-drill` (over ssh). None holds a Python reader with no input of its
  own.

**The rule built, then dropped.** In a heredoc fed to a shell, a command that runs Python on
its input and takes the shell's stdin was refused. It missed stdin reaching Python through
another command (`cat | python3 -`, `python3 - < <(cat)`, `python3 - 3<&0 <&3`): review
6257300499's (a).

### 2. A program the step's text does not define

`. ./lib.sh; run_py <<'PY'` and `./run-py.sh <<'PY'`: what runs is in a file, not in the
step's text. Refusing every literal name the text does not define would refuse every heredoc
fed to a system tool (`jq`, `cat`). Two narrower rules are decidable from the text, as review
6257300499 noted, and neither refuses a step on main: a step that sources a file leaves each
later name it does not define unknown, and a program named by a relative path is no system
tool. The first head left both as residue instead. Under the decision neither is needed: each
form holds a heredoc not of the one form, refused in a step a cut reaches.

### 3. A function defined more than once

Bash runs the body defined last before the call, which a later definition or an `if` branch
decides only when the step runs. The first head refused a call to a name the step defines
more than once; under the decision such a heredoc is not of the one form.

### 4. `/dev/fd/N` and `/proc/self/fd/N`

`python3 /dev/fd/N` opens fd N of its own process. It reads the heredoc when the heredoc is on
fd N (`python3 /dev/fd/3 3<<'PY'`, and in a compound, `{ true <&3; python3 /dev/fd/3; }
3<<'PY'`), or when a dup copies an fd it is on onto N: `4<&0` and `4>&0` are the same dup2
(`>&` onto fd 1 when it names no fd). A dup written before the heredoc copies the fd as it was
(`4<&0 <<'PY'`: the old stdin), and an fd not open fails to open.

**The rule built, then dropped.** The fds a heredoc is on, closed over the dups on its
command or compound, were read as `/dev/fd/N` and `/proc/self/fd/N`, and a reader naming
another fd path was refused. It missed a reader inside a command line a word holds
(`bash -c 'python3 /dev/fd/6 6<&0' <<'PY'`, `ssh h 'python3 /dev/fd/3 3<&0'`): review
6257300499's (b). No step names an fd path or moves an fd.
