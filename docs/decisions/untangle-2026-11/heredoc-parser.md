# heredoc-parser: how the cutover guard finds the Python a step runs (research, 2026-12-09)

(a) was chosen and built in #5994 (08549533d), with unbash pinned to 6.0.5, the newest version
at least 14 days old. The record of the rule as built is `manifest-content.md` section 6; the
research for review 6255958900's findings, built in its follow-up, is the last section here.

This was research only. I read the code at `origin/main` 3b197b6ab, whose `cutover.test.ts`
scanner is #5989's (44732c02f). I also used #5991's head 7db55a70c (then not yet on main). The
workflows are main's 61 files.

The experiment was a scratch directory, not in the repo. The downloaded packages were
installed with `--ignore-scripts` in a scratch directory of their own.
- `corpus.mjs` holds 43 forms: every form #5982, #5989 and #5991's reviews named, plus
  section 6's over-reads and residue. `corpus2.mjs` holds 22 forms that no review has named
  yet, which I wrote for this research.
- `evaluate.mjs` / `evaluate2.mjs` take bash as the truth. Each form runs under real bash in
  a fresh empty directory with a `python3` that logs its `SyntaxError`, and with stubs for
  `ssh`, `npm`, `git` and the like. Each form is then judged by main's scanner (`main2.mts`),
  by 7db55a7's (`br3.mts`), by an unbash prototype (`unbash-reader.mjs`), and by whether
  sh-syntax and tree-sitter-bash parse it and find the body.
  - Results: `evaluate.out`, `evaluate2.out`.
- `repo.mjs` runs the same comparison over every step of the 61 workflows, plus `bash -n`,
  timings and the inputs approach (b) would need. Result: `repo.out`.
- `declare.sh` prints bash's own static parse of a script.

## Recommendation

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

## The forms so far, by kind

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

## (a) A real shell parser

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

**Prototype.** `unbash-reader.mjs` is 129 lines, 110 of them code. It walks the AST:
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

**On the corpus** (`evaluate.out`, `evaluate2.out`):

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

**On main's workflows** (`repo.out`):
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

## (b) Asking bash itself

**`bash -n`.** It only answers whether the syntax is valid; it lists no heredocs. One process
per run costs 2.5-3.1 s for the 397 runs (one batched process would take milliseconds). It
fails on the same 4 pwsh steps. It is useful only as a cross-check.

**`declare -f` (static, safe).** Wrapping a run in `f() { ...; }` and printing `declare -f f`
gives bash's own normalised parse without running anything (`declare.sh`).
- **What it normalises:**
  - continuations are joined;
  - `((cd ...))` becomes `( ( cd ... ) )`;
  - `$'-X\''` becomes `'-X'\'''`;
  - a pipe after `<<` moves to after the body.
- **What stays raw:** `$( (echo utf8) )` and `${X:-utf8 }`. A word splitter is still needed
  over its output, so this narrows the hand scanner's job but keeps its shape.

**Running the steps with recording stubs.** This means a fake `python3` and fake shells on
PATH that log their stdin and argv. `evaluate.mjs`'s truth harness is this approach in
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

## (c) Keep the hand scanner and close the four forms

**The work:**
- In `past`, `$'...'` takes backslash escapes (about 3 lines).
- `${...}` becomes balanced, with nesting and quotes (about 8 lines).
- `<(...)` and `>(...)` nest like `$(...)` (1 line). This closes the new miss above.
- `$( (echo utf8) )` and `"$(echo "a b")"` already pass at 7db55a7 (`evaluate.out`) and only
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

## Summary

| | (a) unbash | (b) run under bash | (c) hand scanner |
|---|---|---|---|
| forms closed by construction | grammar: parser; CLI: `READERS` | taken paths | none |
| misses (of 62) | 4 (residue) | untaken branches, early exits | 10; 7 after the patch |
| new holes | `shell:`; divergence; churn | side effects, 104 stubs | none; same shape |
| lines | about -184 + 110 code | about -184 + 100-150 + a static inventory | about +15 |
| CI time | about +0.1 s | +5-15 s | none |
| never less than main | yes (3 non-Python over-reads become correct) | no | yes |

## Review 6255958900's findings (research, 2026-12-09)

Read at main 08549533d (#5994). Each case ran under bash 5.2.21 and dash 0.5.12, the versions
on GitHub's ubuntu-24.04 runner, with a `python3 -` that prints what it read. Nothing was
called but local shells.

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

**Rule.** In a heredoc fed to a shell, a command that runs Python on its input and takes the
shell's stdin is refused, whatever the shell: bash decides it as a misread, dash as
undecidable. `source /dev/stdin` is refused the same way, which is loud, and no step has it.
The rescan of main's 61 workflows (46 heredocs) reads every one as main does.

### 2. A program the step's text does not define

`. ./lib.sh; run_py <<'PY'` and `./run-py.sh <<'PY'`: what runs is in a file, not in the
step's text. Such a command is a literal name with no definition in the text, as a system tool
(`jq`, `cat`) is, so a rule that refuses one refuses every heredoc fed to a tool. Reading the
named file is no rule either: an earlier step may write it, fetch it, or find it on the runner.
No step sources a file, and none feeds a heredoc to a repo script by path; the path-named
programs that take heredocs are `sudo python3 /tmp/retire-cheat-loop-deploy-fence.py ... --
/bin/bash -se`, which the walk reads as a shell by its `/bin/bash -se` word. Not decidable:
residue (`manifest-content.md` section 6).

### 3. A function defined more than once

Bash runs the body defined last before the call, which a later definition or an `if` branch
decides only when the step runs. A call to a name the step defines more than once is refused.
No heredoc on main reaches such a call.

### 4. `/dev/fd/N` and `/proc/self/fd/N`

`python3 /dev/fd/N` opens fd N of its own process. It reads the heredoc when the heredoc is on
fd N (`python3 /dev/fd/3 3<<'PY'`, and in a compound, `{ true <&3; python3 /dev/fd/3; }
3<<'PY'`), or when a dup copies an fd it is on onto N: `4<&0` and `4>&0` are the same dup2
(`>&` onto fd 1 when it names no fd). A dup written before the heredoc copies the fd as it was
(`4<&0 <<'PY'`: the old stdin), and an fd not open fails to open.

**Rule.** The fds a heredoc is on are its own and each one a dup on its command or compound, or
on a command in it, copies from one of them, in any order. Order is not followed: more fds
read as the heredoc is loud, since Python's text is then compiled. For each fd, `/dev/fd/N` and
`/proc/self/fd/N` name it; `-`, `/dev/stdin`, a shell's `-s` and no argument name fd 0 only. A
reader that names an fd path other than 0 that the heredoc is not on is refused. No step names
an fd path or moves an fd.
