/**
 * The shell forms the cutover guard's reader is held to (`cutover.test.ts` `heredocs`), as the
 * script of a step a cut reaches, each with what it reads of the form, in order: for each
 * heredoc, `python` (the one form read, `python3 - <<'TAG'`, whose text compiles), `python,
 * refused` (it does not), or `unread: ` and why; then a word that names Python elsewhere. Every
 * form a review named is here: none that bash feeds to Python is read as anything but Python
 * or a refusal. `BROKEN` is Python that does not compile, then its tag line, so a text taken a
 * line short or empty compiles and fails its form.
 */
const BROKEN = "print(\nPY";

/** The two refusals: a heredoc in any form but the one read, and Python named elsewhere. */
const FORM = "unread: it is not the heredoc of `python3 - <<'TAG'`, the one form the guard reads";
const NAMES = "unread: it names Python where the guard does not read what it runs";

export const FORMS: readonly (readonly [string, readonly string[]])[] = [
  // #5982's reviews.
  [`((cd platform && npm ci) || exit 1)\npython3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`[[ $v =~ ((a)|b) ]]\npython3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - 3<<'CFG' <<'PY'\nk = 1\nCFG\n${BROKEN}`, [FORM, "python, refused"]],
  [`python3 - "$(git rev-parse HEAD | cut -c1-7)" <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - $(date | tr -d :) <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["python3 - \"`echo \"a|b\"`\" <<'PY'\n" + BROKEN, ["python, refused"]],
  [`python3 - "\${X:-"a;b"}" <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - 3<<'PY' <&3\n${BROKEN}`, [FORM, NAMES]],
  // Bash cannot parse these two: the first is refused unparsed, the second's Python compiled
  // and refused.
  [`((echo '))'; python3 - <<'PY')\n${BROKEN}`, ["unread: bash cannot parse it"]],
  [`(( n == "))" )); python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  // #5989's reviews.
  [`(( n = 1 << 2 ))\npython3 - <<'PY'\n${BROKEN}\n2`, ["python, refused"]],
  [`(( m = 1 << bits ))\npython3 - <<'PY'\n${BROKEN}\nbits`, ["python, refused"]],
  [`cat <<'PY' | python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`cat <<'PY' \\\n  | python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`python3 /dev/stdin <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -Xutf8 - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -Wignore::DeprecationWarning - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -- <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 --check-hash-based-pycs always - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`bash --norc -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  // A `\` after `<<` continues its line: the heredoc starts after it.
  ["python3 - <<'PY' \\\n  > out\nprint(1)\nPY", ["python"]],
  // #5991's reviews.
  [`python3 $PYFLAGS - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 \${ARGS[@]} - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 $(cat flags) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`ssh h 'bash +e' <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  [`bash +o posix -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  [`python3 -X utf8 - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 /proc/self/fd/0 <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X $(echo utf8) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 --check-hash-based-pycs $(echo always) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -W $'ignore:it\\'s x' - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X \${X:-utf8 } - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X $( (echo utf8) ) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X "$(echo "a b")" - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  // A GitHub expression, put in before bash runs.
  [`python3 - "\${{ github.sha }}" <<'PY'\n${BROKEN}`, ["python, refused"]],
  // Forms no review named, found by the research (docs/decisions/untangle-2026-11/
  // heredoc-parser.md).
  [`python3 -X "$(case a in a) echo utf8;; esac)" - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X $(echo utf8 # a )\n) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X $((1 + 2)) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X <(echo a b) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X $"utf8 x" - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X \${X#"a b"} - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X "\${X:-$(echo "a b")}" - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X $(echo ')') - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X "$(echo "\\")")" - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 -X \\ utf8 - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`time python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`! python3 - <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`exec python3 - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`cat <<'PY' |& python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`python3 - <<\\PY\n${BROKEN}`, ["python, refused"]],
  [`python3 - << "P"Y\n${BROKEN}`, ["python, refused"]],
  [`env -S "python3 -" <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`nice -n 5 python3 - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`timeout 5 python3 - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`x=$(python3 - <<'PY'\n${BROKEN}\n)`, ["python, refused"]],
  [`f() { python3 - <<'PY'\n${BROKEN}\n}; f`, ["python, refused"]],
  [`while read -r l; do echo "$l"; done <<'PY' | python3 -\n${BROKEN}`, [FORM, NAMES]],
  // Earlier probes: an expansion, separator or redirection in Python's arguments; a stdin path;
  // a shell's `-s`, `+s` and long options; a reader on after `||` or `>|`, which is none.
  [`python3 - <(a | b) <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["python3 - `date | tr -d :` <<'PY'\n" + BROKEN, ["python, refused"]],
  [`python3 - \${PATHS//;/ } <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`python3 - 2>&1 <<'PY'\n${BROKEN}`, ["python, refused"]],
  [`a | python3 - \\\n  "$(b | c)" <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["python3 -X `echo utf8` - <<'PY'\n" + BROKEN, [FORM, NAMES]],
  [`python3 -X $(a b $(c d) e) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  ["python3 `cat flags` - <<'PY'\n" + BROKEN, [FORM, NAMES]],
  [`python3 -- - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 /dev/fd/0 <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`bash --rcfile x -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  [`bash -s x <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  [`bash +s x <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  [`ssh h 'bash -s' <<'SH'\npython3 - "$(a | b)" <<'PY'\n${BROKEN}\nSH`, [FORM]],
  [`cat <<'PY' || python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`cat <<'PY' >| out; python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`python3 x.py <<'PY'\n${BROKEN}`, [FORM]],
  [`python3 -c 'print(1)' <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 --check-hash-based-pycs $(x y) - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  // What the hand scanner refused: a heredoc beside the one read, refused, true or not.
  [`python3 - <<'PY'; cat <<B\nprint(1)\nPY\n$x\nB`, ["python", FORM]],
  ["(python3 -; cat <<B\n$x\nB\n)", [FORM, NAMES]],
  ["cat <<'A'; python3 - <<'PY'; cat <<B\na\nA\nprint(1)\nPY\n$x\nB", [FORM, "python", FORM]],
  [`cat <<'A' > f; a | python3 -\nkey = (\nA`, [FORM, NAMES]],
  [`python3 - 3<<'CFG' <<'PY'\nkey = (\nCFG\nprint(1)\nPY`, [FORM, "python"]],
  ["(( n = 1 << 2 ))", []],
  ["for ((i = 1 << 1; i; i--)); do :; done", []],
  // A pipe past the tag line.
  [`cat <<'PY' |\n${BROKEN}\npython3 -`, [FORM, NAMES]],
  // Review of 7388acfe1. A heredoc in a pipeline element's compound or subshell, in a process
  // substitution (as a file or as input), in a function its caller pipes on, in a `>(...)`:
  // none the one form, so refused.
  [`{ cat <<'PY'; } | python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`(cat <<'PY') | python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`{ echo x; cat <<'PY'; } | python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`python3 - < <(cat <<'PY'\n${BROKEN}\n)`, [FORM, NAMES]],
  [`python3 <(cat <<'PY'\n${BROKEN}\n)`, [FORM, NAMES]],
  [`if a; then { cat <<'PY'; } | b; fi | python3 -\n${BROKEN}`, [FORM, NAMES]],
  [`f() { cat <<'PY'; }\n${BROKEN}\nf | python3 -`, [FORM, NAMES]],
  [`tee >(cat <<'PY'\n${BROKEN}\n) | python3 -`, [FORM, NAMES]],
  // Its body after a `)` on its line, which bash warns is unterminated: refused.
  [`tee >(cat <<'PY') | python3 -\n${BROKEN}`, ["unread: no PY line ends it", NAMES]],
  [`coproc { cat <<'PY'; }\n${BROKEN}`, [FORM]],
  // An fd moved to stdin, or read as a file (`/dev/fd/N`): refused.
  [`{ python3 - <&3; } 3<<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 - 3<<'PY' <&3-\n${BROKEN}`, [FORM, NAMES]],
  [`python3 /dev/fd/3 3<<'PY'\n${BROKEN}`, [FORM, NAMES]],
  // Its exact text compiled: a line more (the tag line) or less does not.
  [`python3 - <<'PY!'\nprint(\n1)\nPY!`, ["python"]],
  // Review of 6da851634. A command substitution's word, in a here-string, an argument passed
  // on, or a variable: refused.
  [`python3 - <<<"$(cat <<'PY'\n${BROKEN}\n)"`, [FORM, NAMES]],
  [`echo "$(cat <<'PY'\n${BROKEN}\n)" | python3 -`, [FORM, NAMES]],
  [`printf '%s' "$(cat <<'PY'\n${BROKEN}\n)" | python3 -`, [FORM, NAMES]],
  [`x=$(cat <<'PY'\n${BROKEN}\n) | python3 -`, [FORM, NAMES]],
  // A function's body, a compound's redirections, `source`: refused.
  [`f() { python3 -; }; f <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`{ python3 -; } < <(cat <<'PY'\n${BROKEN}\n)`, [FORM, NAMES]],
  [`{ cat <<'PY'; } > >(python3 -)\n${BROKEN}`, [FORM, NAMES]],
  [`source /dev/stdin <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  // A command not named by a literal word (a variable, a `${{ }}`), an alias, a bare `exec`:
  // refused.
  [`"$PY" - <<'PY'\n${BROKEN}`, [FORM]],
  [`\${{ inputs.py }} - <<'PY'\n${BROKEN}`, [FORM]],
  [`alias py=python3\npy - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`shopt -s expand_aliases\n. ./aliases\npy - <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`exec <<'PY'\n${BROKEN}\npython3 -`, [FORM, NAMES]],
  [`exec 3<<'PY'\n${BROKEN}\npython3 - <&3`, [FORM, NAMES]],
  [`exec > >(python3 -)\ncat <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  // Text a builtin reads into a variable: refused.
  [`read -rd '' x <<'PY'\n${BROKEN}\necho "$x" | python3 -`, [FORM, NAMES]],
  [`mapfile -t lines <<'PY'\n${BROKEN}`, [FORM]],
  [`readarray -t lines < <(cat <<'PY'\n${BROKEN}\n)`, [FORM]],
  // Review 6255958900. A Python reader in a script a shell reads from its stdin: refused.
  [`bash -s <<'SH'\npython3 -\n${BROKEN}\nSH`, [FORM]],
  [`ssh h 'bash -s' <<'SH'\n{ f() { python3 -; }; f; }\n${BROKEN}\nSH`, [FORM]],
  [`sh -s <<'SH'\nx=$(python3 - < /dev/null)\nwait | python3 -\npython3 - &\nSH`, [FORM]],
  // A call to a function the step defines more than once (again, or in `if` branches).
  [`f() { python3 -; }\nf() { cat; }\nf <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`if a; then f() { python3 -; }; else f() { cat; }; fi\nf <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  // A reader of `/dev/fd/N` or `/proc/self/fd/N`, on the heredoc's fd or a dup of it.
  [`{ true <&3; python3 /dev/fd/3; } 3<<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`python3 /dev/fd/4 <<'PY' 4<&0\n${BROKEN}`, [FORM, NAMES]],
  [`python3 /proc/self/fd/4 <<'PY' 4>&0\n${BROKEN}`, [FORM, NAMES]],
  [`python3 /dev/fd/5 <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  // A reader of stdin (no argument, or a shell's `-s`) and a heredoc on fd 3.
  [`python3 3<<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`bash -s 3<<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, [FORM]],
  // Review 6257300499. A fed script's stdin reaching Python through another command, `<(...)`
  // or a dup; an fd path in a command line a word holds; a shell reading its script from a
  // file; an fd the reader's own; each branch the walk had (`<>`, `/dev/stdin`, `$(...)`,
  // `>(...)`, `>&`). All refused.
  [`bash -s <<'SH'\ncat | python3 -\nprint 1\nSH`, [FORM]],
  ["python3 - < <(cat)", [NAMES]],
  ["python3 - 3<&0 <&3", [NAMES]],
  [`bash -c 'python3 /dev/fd/6 6<&0' <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  [`ssh h 'python3 /dev/fd/3 3<&0' <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  ["bash /dev/fd/3 3<<'SH'\npython3 -\nSH", [FORM]],
  [`python3 /dev/fd/5 5< file <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  ["python3 - < /dev/stdin", [NAMES]],
  ["y=$(python3 -) < f", [NAMES]],
  ["cat > >(python3 -)", [NAMES]],
  [`python3 /dev/fd/1 3<<'PY' >&3\n${BROKEN}`, [FORM, NAMES]],
  ["python3 - <> f", [NAMES]],
  [`source ./lib.sh; run_py <<'PY'\n${BROKEN}`, [FORM]],
  // Review 6257785972. Fd 0 set by an output operator (`0>&3`, dup2(3, 0), after the heredoc),
  // an open, or a close: not the one form, since Python reads what else is on fd 0.
  ["python3 - 3< <(printf '%s\\n' 'print(') <<'PY' 0>&3\nprint(1)\nPY", [FORM, NAMES]],
  ["python3 - 0>f <<'PY'\nprint(1)\nPY", [FORM, NAMES]],
  ["python3 - 0>>f <<'PY'\nprint(1)\nPY", [FORM, NAMES]],
  ["python3 - 0<>f <<'PY'\nprint(1)\nPY", [FORM, NAMES]],
  ["python3 - <&- <<'PY'\nprint(1)\nPY", [FORM, NAMES]],
  // A word whose text, as bash gives it, names Python, or may begin to before an expansion; and
  // `-m`, whose module may take its program from stdin. All refused.
  ["py\"\"thon3 -c 'print('", [NAMES]],
  ["p\\ython3 -c 'print('", [NAMES]],
  ["python3.$V -c 'print('", [NAMES]],
  ["$'\\x70ython3' -c 'print('", [NAMES]],
  ["py$x -c 'print('", [NAMES]],
  ["py{thon3,} -c 'print('", [NAMES]],
  ["\"${P:-python3}\" -c 'print('", [NAMES]],
  ["x=python3; $x -c 'print('", [NAMES]],
  ["printf 'print(\\n' | python3 -m code", [NAMES]],
  ["python3 -m pip list", [NAMES]],
  // Review 6258114263. A name wholly in a brace expansion: refused. A file's runner in any
  // command's words, or in a word another shell runs, names Python freely; any other use, or a
  // file an expansion names, is refused.
  ["{python3,} -c 'print('", [NAMES]],
  ["{python3,-c} 'print('", [NAMES]],
  ["sudo python3 /tmp/x.py --flag\nssh h \"sudo python3 /tmp/x.py arg\"", []],
  ["sudo python3 -c 'print('", [NAMES]],
  ["python3 -u x.py", [NAMES]],
  ["python3 $D/x.py", [NAMES]],
  // Review 6258739234, each allowance's edge in text another shell parses. A file's runner only
  // as the name, spaces or tabs, a path of path characters ending in `.py`, then a space or the
  // end: an operator, a redirection, a comment or a newline before the `.py` token is refused.
  ["printf '%s\\n' 'print(' | bash -c 'python3 >out.py'", [NAMES]],
  ["bash -c 'python3 ;x.py'\nbash -c 'python3 |x.py'", [NAMES]],
  ["bash -c 'python3 #x.py'", [NAMES]],
  ["ssh h 'python3 &&x.py'", [NAMES]],
  ["bash -c $'python3\\nx.py'", [NAMES]],
  ["sudo sh -c 'python3 -x.py'", [NAMES]],
  ["bash -c 'python3 x.py>out'", [NAMES]],
  ["python3 ./$D.py", [NAMES]],
  ["bash -c 'python3 x.py'\nsudo sh -c 'python3 /tmp/x.py arg'", []],
  // A name another shell spells with quotes, escapes or an expansion, or glues to an option; the
  // one form, written in text another shell parses, is no heredoc of this script's: refused.
  ["bash -c 'py\"\"thon3 -c x'", [NAMES]],
  ["ssh h 'p\\ython3 -c x'", [NAMES]],
  ["sudo sh -c 'python3.$V -c x'", [NAMES]],
  ["bash -c 'py$x -c x'", [NAMES]],
  ["env -S'python3 -c x'", [NAMES]],
  ["bash -c \"python3 - <<'PY'\nprint(1)\nPY\"", [NAMES]],
  // Every allowance's edge (heredoc-parser.md, "Every allowance"). A name is any interpreter's
  // or launcher's, a build's suffix or Windows' path, an option glued after others, or one cmd's
  // `%X%` may begin; the one form's arguments are searched, all but its name.
  ["bash -c 'python3-dbg -c x'", [NAMES]],
  ["python3.13t -c x", [NAMES]],
  ["ssh h 'pypy3 -c x'", [NAMES]],
  ["sudo sh -c 'ipython -c x'", [NAMES]],
  ["ssh h 'py -3 -c x'", [NAMES]],
  ["bash -c 'python.exe -c x'", [NAMES]],
  ["bash -c 'C:\\Py\\python.exe -c x'", [NAMES]],
  ["env -vSpython3 -c x", [NAMES]],
  ["cmd //c 'pyt%X%hon3 -c x'", [NAMES]],
  // Review 6259305027: a glob may make a name; the launchers' list, which is closed.
  ["/usr/bin/pyt*n3 -c x", [NAMES]],
  ["pytho[n]3 -c x", [NAMES]],
  ["bash -c 'pyt?on3 -c x'", [NAMES]],
  ["bash -c 'uv run - < f'", [NAMES]],
  ["pipx run x", [NAMES]],
  ["sudo sh -c 'conda run -n e x'", [NAMES]],
  ["rustpython -c x", [NAMES]],
  ["ssh h 'pyston -c x'", [NAMES]],
  ["uv run x.py", []],
  ["python3 - 'python3 -c x' <<'PY'\nprint(1)\nPY", ["python", NAMES]],
  ["echo numpy py.typed py312 python3-config --with-python", []],
  // The one form: a literal interpreter, its path or not, an assignment before it, arguments
  // after `-`, output redirected, fds other than 0 set. Not it: a second input on fd 0, another
  // heredoc, `-c`, a here-string, an interpreter named but not run, a name an expansion holds.
  // A file's runner names Python freely; a word that only holds the name (`setup-python`,
  // `python_names.py`, `$python`, `pyx`) names none.
  [`/usr/bin/python3 - "$a" <<'PY'\n${BROKEN}`, ["python, refused"]],
  ["PROFILE=x python3 - <<'PY' > out\nprint(1)\nPY", ["python"]],
  ["python3 - <<'PY' >&2 2>out &>log {fd}<f\nprint(1)\nPY", ["python"]],
  [`python3 - <<'A' <<'PY'\nprint(1)\nA\n${BROKEN}`, [FORM, FORM, NAMES]],
  [`python3 - < f <<'PY'\n${BROKEN}`, [FORM, NAMES]],
  ["python3 -c 'print(1)'", [NAMES]],
  ["python3 - <<< 'print(1)'", [NAMES]],
  ["echo /usr/bin/python3.12 x", [NAMES]],
  ["\"$VENV/bin/python3\" - <<'PY'\nprint(1)\nPY", [FORM, NAMES]],
  ["python3 scripts/x.py --flag\necho python_names.py setup-python $python pyx p", []],
  // The residue (manifest-content.md section 6): Python run by an interpreter no word's text
  // names, from no heredoc: one an expansion names or makes, in this script or in text another
  // shell parses; and a file's program, whatever wrote it.
  ["\"$PYTHON\" -c 'print(1)'", []],
  ["$(echo pyt)hon3 -c 'print('", []],
  ["bash -c '$(echo pyt)hon3 -c x'", []],
  ["printf '%s\\n' 'print(' > x.py\npython3 x.py", []],
  // What #5994 left as residue: text run as a program from an argument (`-c`, `eval`), a file
  // written and run, a wrapper whose program is a variable, a program the step's text does not
  // define (a file it sources, a script). Each holds a heredoc not of the one form: refused.
  [`python3 -c "$(cat <<'PY'\n${BROKEN}\n)"`, [FORM, NAMES]],
  [`eval "$(cat <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH\n)"`, [FORM]],
  [`cat > x.py <<'PY'\n${BROKEN}\npython3 x.py`, [FORM]],
  [`sudo "$PY" - <<'PY'\n${BROKEN}`, [FORM]],
  [`. ./lib.sh; run_py <<'PY'\n${BROKEN}`, [FORM]],
  [`./run-py.sh <<'PY'\n${BROKEN}`, [FORM]],
  // Not read: no line ends it, an empty delimiter, an unquoted tag Python reads, a script bash
  // cannot parse.
  ["python3 - <<'PY'\nprint(1)", ["unread: no PY line ends it"]],
  ["python3 - <<''\nprint(1)\n", ["unread: its delimiter is empty"]],
  ["python3 - <<PY\nprint(1)\nPY", ["unread: its shell expands it: its tag is not quoted"]],
  ["ssh h 'bash -s' <<SH\npython3 - <<'PY'\n1\nPY\nSH", [FORM]],
  ["}\n} <<'PY'\nprint(1)\nPY", ["unread: bash cannot parse it"]],
  ["python - \"$f\" <<\n  print(1)\n", ["unread: bash cannot parse it"]],
];
