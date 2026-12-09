/**
 * The shell forms the cutover guard's heredoc reader is held to (`cutover.test.ts`), each with
 * what it reads of every heredoc the form runs, in order: `python` (Python reads it as its
 * program, and the text the guard takes compiles), `python, refused` (it does not), `not
 * python`, or `unread: ` and why. Bash is the judge: each form a review named that bash feeds
 * to Python is read as Python. `BROKEN` is Python that does not compile, then its tag line,
 * so a text taken a line short or empty compiles and fails its form.
 */
const BROKEN = "print(\nPY";

export const FORMS: readonly (readonly [string, readonly string[]])[] = [
  // #5982's reviews.
  [`((cd platform && npm ci) || exit 1)\npython3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`[[ $v =~ ((a)|b) ]]\npython3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - 3<<'CFG' <<'PY'\nk = 1\nCFG\n${BROKEN}`,
   ["unread: its fd 3 is not moved to stdin", "python, refused"]],
  [`python3 - "$(git rev-parse HEAD | cut -c1-7)" <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - $(date | tr -d :) <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["python3 - \"`echo \"a|b\"`\" <<'PY'\n" + BROKEN, ["python, refused"]],
  [`python3 - "\${X:-"a;b"}" <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - 3<<'PY' <&3\n${BROKEN}`, ["python, refused"]],
  // Bash cannot parse these two: the first is refused unparsed, the second's Python compiled
  // and refused.
  [`((echo '))'; python3 - <<'PY')\n${BROKEN}`, ["unread: bash cannot parse it"]],
  [`(( n == "))" )); python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  // #5989's reviews.
  [`(( n = 1 << 2 ))\npython3 - <<'PY'\n${BROKEN}\n2`, ["python, refused"]],
  [`(( m = 1 << bits ))\npython3 - <<'PY'\n${BROKEN}\nbits`, ["python, refused"]],
  [`cat <<'PY' | python3 -\n${BROKEN}`, ["python, refused"]],
  [`cat <<'PY' \\\n  | python3 -\n${BROKEN}`, ["python, refused"]],
  [`python3 /dev/stdin <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -Xutf8 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -Wignore::DeprecationWarning - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -- <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 --check-hash-based-pycs always - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`bash --norc -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python, refused"]],
  // A `\` after `<<` continues its line: the heredoc starts after it.
  ["python3 - <<'PY' \\\n  > out\nprint(1)\nPY", ["python"]],
  // #5991's reviews.
  [`python3 $PYFLAGS - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 \${ARGS[@]} - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 $(cat flags) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`ssh h 'bash +e' <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python, refused"]],
  [`bash +o posix -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python, refused"]],
  [`python3 -X utf8 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 /proc/self/fd/0 <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X $(echo utf8) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 --check-hash-based-pycs $(echo always) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -W $'ignore:it\\'s x' - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X \${X:-utf8 } - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X $( (echo utf8) ) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X "$(echo "a b")" - <<'PY'\n${BROKEN}`, ["python, refused"]],
  // A GitHub expression, put in before bash runs.
  [`python3 - "\${{ github.sha }}" <<'PY'\n${BROKEN}`, ["python, refused"]],
  // Forms no review named, found by the research (docs/decisions/untangle-2026-11/
  // heredoc-parser.md).
  [`python3 -X "$(case a in a) echo utf8;; esac)" - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X $(echo utf8 # a )\n) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X $((1 + 2)) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X <(echo a b) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X $"utf8 x" - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X \${X#"a b"} - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X "\${X:-$(echo "a b")}" - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X $(echo ')') - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X "$(echo "\\")")" - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 -X \\ utf8 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`time python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`! python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`exec python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`cat <<'PY' |& python3 -\n${BROKEN}`, ["python, refused"]],
  [`python3 - <<\\PY\n${BROKEN}`, ["python, refused"]],
  [`python3 - << "P"Y\n${BROKEN}`, ["python, refused"]],
  [`env -S "python3 -" <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`nice -n 5 python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`timeout 5 python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`x=$(python3 - <<'PY'\n${BROKEN}\n)`, ["python, refused"]],
  [`f() { python3 - <<'PY'\n${BROKEN}\n}; f`, ["python, refused"]],
  [`while read -r l; do echo "$l"; done <<'PY' | python3 -\n${BROKEN}`, ["python, refused"]],
  // Earlier probes: an expansion, separator or redirection in Python's arguments; a stdin path;
  // a shell's `-s`, `+s` and long options; a reader on after `||` or `>|`, which is none.
  [`python3 - <(a | b) <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["python3 - `date | tr -d :` <<'PY'\n" + BROKEN, ["python, refused"]],
  [`python3 - \${PATHS//;/ } <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - 2>&1 <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`a | python3 - \\\n  "$(b | c)" <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["python3 -X `echo utf8` - <<'PY'\n" + BROKEN, ["python, refused"]],
  [`python3 -X $(a b $(c d) e) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["python3 `cat flags` - <<'PY'\n" + BROKEN, ["python, refused"]],
  [`python3 -- - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 /dev/fd/0 <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`bash --rcfile x -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python, refused"]],
  [`bash -s x <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python, refused"]],
  [`bash +s x <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python, refused"]],
  [`ssh h 'bash -s' <<'SH'\npython3 - "$(a | b)" <<'PY'\n${BROKEN}\nSH`,
   ["not python", "python, refused"]],
  [`cat <<'PY' || python3 -\n${BROKEN}`, ["not python"]],
  [`cat <<'PY' >| out; python3 -\n${BROKEN}`, ["not python"]],
  [`python3 x.py <<'PY'\n${BROKEN}`, ["not python"]],
  [`python3 -c 'print(1)' <<'PY'\n${BROKEN}`, ["not python"]],
  [`python3 --check-hash-based-pycs $(x y) - <<'PY'\n${BROKEN}`, ["python, refused"]],
  // What the hand scanner refused and bash shows is not Python: read as bash does; but a
  // heredoc on another fd that nothing moves to stdin may reach Python unseen: refused.
  [`python3 - <<'PY'; cat <<B\nprint(1)\nPY\n$x\nB`, ["python", "not python"]],
  ["(python3 -; cat <<B\n$x\nB\n)", ["not python"]],
  ["cat <<'A'; python3 - <<'PY'; cat <<B\na\nA\nprint(1)\nPY\n$x\nB",
   ["not python", "python", "not python"]],
  [`cat <<'A' > f; a | python3 -\nkey = (\nA`, ["not python"]],
  [`python3 - 3<<'CFG' <<'PY'\nkey = (\nCFG\nprint(1)\nPY`,
   ["unread: its fd 3 is not moved to stdin", "python"]],
  ["(( n = 1 << 2 ))", []],
  ["for ((i = 1 << 1; i; i--)); do :; done", []],
  // A pipe past the tag line, which the hand scanner did not read.
  [`cat <<'PY' |\n${BROKEN}\npython3 -`, ["python, refused"]],
  // Review of 7388acfe1. A heredoc in a pipeline element's compound or subshell, in a process
  // substitution (as a file or as input), in a function its caller pipes on, in a `>(...)`.
  [`{ cat <<'PY'; } | python3 -\n${BROKEN}`, ["python, refused"]],
  [`(cat <<'PY') | python3 -\n${BROKEN}`, ["python, refused"]],
  [`{ echo x; cat <<'PY'; } | python3 -\n${BROKEN}`, ["python, refused"]],
  [`python3 - < <(cat <<'PY'\n${BROKEN}\n)`, ["python, refused"]],
  [`python3 <(cat <<'PY'\n${BROKEN}\n)`, ["python, refused"]],
  [`if a; then { cat <<'PY'; } | b; fi | python3 -\n${BROKEN}`, ["python, refused"]],
  [`f() { cat <<'PY'; }\n${BROKEN}\nf | python3 -`, ["python, refused"]],
  [`tee >(cat <<'PY'\n${BROKEN}\n) | python3 -`, ["python, refused"]],
  // Its body after a `)` on its line, which bash warns is unterminated: refused.
  [`tee >(cat <<'PY') | python3 -\n${BROKEN}`, ["unread: no PY line ends it"]],
  [`coproc { cat <<'PY'; }\n${BROKEN}`,
   ["unread: the guard cannot follow its text through the Coproc it is in"]],
  // An fd moved to stdin on a command in the compound it is on, or by bash's `<&N-`; an fd
  // read as a file, as `/dev/fd/N`.
  [`{ python3 - <&3; } 3<<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - 3<<'PY' <&3-\n${BROKEN}`, ["python, refused"]],
  [`python3 /dev/fd/3 3<<'PY'\n${BROKEN}`, ["python, refused"]],
  // Its exact text compiled: a line more (the tag line) or less does not.
  [`python3 - <<'PY!'\nprint(\n1)\nPY!`, ["python"]],
  // Review of 6da851634: the walk proves where the text ends, or refuses. A command
  // substitution's word, in a here-string or an argument passed on; in a variable, refused.
  [`python3 - <<<"$(cat <<'PY'\n${BROKEN}\n)"`, ["python, refused"]],
  [`echo "$(cat <<'PY'\n${BROKEN}\n)" | python3 -`, ["python, refused"]],
  [`printf '%s' "$(cat <<'PY'\n${BROKEN}\n)" | python3 -`, ["python, refused"]],
  [`x=$(cat <<'PY'\n${BROKEN}\n) | python3 -`,
   ["unread: the guard cannot follow its text through the Assignment it is in"]],
  // A call to a function the step defines runs its body; a compound's redirections take its
  // output or give its input; `source` runs a shell's file.
  [`f() { python3 -; }; f <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`{ python3 -; } < <(cat <<'PY'\n${BROKEN}\n)`, ["python, refused"]],
  [`{ cat <<'PY'; } > >(python3 -)\n${BROKEN}`, ["python, refused"]],
  [`source /dev/stdin <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`,
   ["not python", "python, refused"]],
  // A command not named by a literal word (a variable, a `${{ }}`), and a step that changes its
  // own commands or fds (an alias, alias expansion, a bare `exec`), refused.
  [`"$PY" - <<'PY'\n${BROKEN}`, ["unread: a command it reaches is not named by a literal word"]],
  [`\${{ inputs.py }} - <<'PY'\n${BROKEN}`,
   ["unread: a command it reaches is not named by a literal word"]],
  [`alias py=python3\npy - <<'PY'\n${BROKEN}`, ["unread: it defines an alias"]],
  [`shopt -s expand_aliases\n. ./aliases\npy - <<'PY'\n${BROKEN}`,
   ["unread: it turns alias expansion on"]],
  [`exec <<'PY'\n${BROKEN}\npython3 -`, ["unread: its bare `exec` moves the shell's own fds, " +
    "which the guard does not follow"]],
  [`exec 3<<'PY'\n${BROKEN}\npython3 - <&3`, ["unread: its bare `exec` moves the shell's own " +
    "fds, which the guard does not follow"]],
  [`exec > >(python3 -)\ncat <<'PY'\n${BROKEN}`, ["unread: its bare `exec` moves the shell's " +
    "own fds, which the guard does not follow"]],
  // Text a builtin reads into a variable, where the walk cannot follow it: refused.
  [`read -rd '' x <<'PY'\n${BROKEN}\necho "$x" | python3 -`,
   ["unread: a command it reaches reads it into a variable"]],
  [`mapfile -t lines <<'PY'\n${BROKEN}`, ["unread: a command it reaches reads it into a variable"]],
  [`readarray -t lines < <(cat <<'PY'\n${BROKEN}\n)`,
   ["unread: a command it reaches reads it into a variable"]],
  // Review 6255958900. A Python reader with no input of its own, in a script a shell reads from
  // its stdin, reads the rest of that script (bash; dash, a part): refused. Not when its input
  // is its own (a heredoc, a later pipeline element, `&`).
  [`bash -s <<'SH'\npython3 -\n${BROKEN}\nSH`,
   ["not python", "unread: it reads the rest of the script its shell reads from stdin"]],
  [`ssh h 'bash -s' <<'SH'\n{ f() { python3 -; }; f; }\n${BROKEN}\nSH`,
   ["not python", "unread: it reads the rest of the script its shell reads from stdin"]],
  [`sh -s <<'SH'\nx=$(python3 - < /dev/null)\nwait | python3 -\npython3 - &\nSH`, ["not python"]],
  // A call to a function the step defines more than once (again, or in `if` branches), refused.
  [`f() { python3 -; }\nf() { cat; }\nf <<'PY'\n${BROKEN}`,
   ["unread: a command it reaches calls a function the step defines more than once"]],
  [`if a; then f() { python3 -; }; else f() { cat; }; fi\nf <<'PY'\n${BROKEN}`,
   ["unread: a command it reaches calls a function the step defines more than once"]],
  // A reader of `/dev/fd/N` or `/proc/self/fd/N`: read when the heredoc is on fd N, or an fd it
  // is on is dupped onto N; refused when not 0 and not proven.
  [`{ true <&3; python3 /dev/fd/3; } 3<<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 /dev/fd/4 <<'PY' 4<&0\n${BROKEN}`, ["python, refused"]],
  [`python3 /proc/self/fd/4 <<'PY' 4>&0\n${BROKEN}`, ["python, refused"]],
  [`python3 /dev/fd/5 <<'PY'\n${BROKEN}`,
   ["unread: a reader names `/dev/fd/5`, which the guard cannot tie to its text"]],
  // A reader of stdin (no argument, or a shell's `-s`) does not read a heredoc on fd 3.
  [`python3 3<<'PY'\n${BROKEN}`, ["unread: its fd 3 is not moved to stdin"]],
  [`bash -s 3<<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["unread: its fd 3 is not moved to stdin"]],
  // The residue, which a static parse cannot read (manifest-content.md section 6): text run as
  // a program from an argument (`-c`, `eval`), a file written and run, a wrapper whose program
  // is a variable, a program the step's text does not define (a file it sources, a script).
  [`python3 -c "$(cat <<'PY'\n${BROKEN}\n)"`, ["not python"]],
  [`eval "$(cat <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH\n)"`, ["not python"]],
  [`cat > x.py <<'PY'\n${BROKEN}\npython3 x.py`, ["not python"]],
  [`sudo "$PY" - <<'PY'\n${BROKEN}`, ["not python"]],
  [`. ./lib.sh; run_py <<'PY'\n${BROKEN}`, ["not python"]],
  [`./run-py.sh <<'PY'\n${BROKEN}`, ["not python"]],
  // Not read: no line ends it, an empty delimiter, an unquoted tag Python reads (here, or in a
  // heredoc a shell runs), a script bash cannot parse.
  ["python3 - <<'PY'\nprint(1)", ["unread: no PY line ends it"]],
  ["python3 - <<''\nprint(1)\n", ["unread: its delimiter is empty"]],
  ["python3 - <<PY\nprint(1)\nPY", ["unread: its shell expands it: its tag is not quoted"]],
  ["ssh h 'bash -s' <<SH\npython3 - <<'PY'\n1\nPY\nSH",
   ["not python", "unread: its shell expands it: its tag is not quoted"]],
  ["}\n} <<'PY'\nprint(1)\nPY", ["unread: bash cannot parse it"]],
  ["python - \"$f\" <<\n  print(1)\n", ["unread: bash cannot parse it"]],
];
