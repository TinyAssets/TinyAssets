/**
 * The shell forms the cutover guard's heredoc reader is held to (`cutover.test.ts`), each with
 * what it reads of every heredoc the form runs, in order: `python` (Python reads it as its
 * program), `not python`, or `unread: ` and why. Bash is the judge: each form a review named
 * that bash feeds to Python is read as Python. `BROKEN` is Python that does not compile, then
 * its tag line.
 */
const BROKEN = "print(\nPY";

export const FORMS: readonly (readonly [string, readonly string[]])[] = [
  // #5982's reviews.
  [`((cd platform && npm ci) || exit 1)\npython3 - <<'PY'\n${BROKEN}`, ["python"]],
  [`[[ $v =~ ((a)|b) ]]\npython3 - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 - 3<<'CFG' <<'PY'\nk = 1\nCFG\n${BROKEN}`, ["not python", "python"]],
  [`python3 - "$(git rev-parse HEAD | cut -c1-7)" <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 - $(date | tr -d :) <<'PY'\n${BROKEN}`, ["python"]],
  ["python3 - \"`echo \"a|b\"`\" <<'PY'\n" + BROKEN, ["python"]],
  [`python3 - "\${X:-"a;b"}" <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 - 3<<'PY' <&3\n${BROKEN}`, ["python"]],
  // Bash cannot parse these two: the first is refused unparsed, the second's Python compiled
  // and refused.
  [`((echo '))'; python3 - <<'PY')\n${BROKEN}`, ["unread: bash cannot parse it"]],
  [`(( n == "))" )); python3 - <<'PY'\n${BROKEN}`, ["python"]],
  // #5989's reviews.
  [`(( n = 1 << 2 ))\npython3 - <<'PY'\n${BROKEN}\n2`, ["python"]],
  [`(( m = 1 << bits ))\npython3 - <<'PY'\n${BROKEN}\nbits`, ["python"]],
  [`cat <<'PY' | python3 -\n${BROKEN}`, ["python"]],
  [`cat <<'PY' \\\n  | python3 -\n${BROKEN}`, ["python"]],
  [`python3 /dev/stdin <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -Xutf8 - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -Wignore::DeprecationWarning - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -- <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 --check-hash-based-pycs always - <<'PY'\n${BROKEN}`, ["python"]],
  [`bash --norc -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python"]],
  // A `\` after `<<` continues its line: the heredoc starts after it.
  ["python3 - <<'PY' \\\n  > out\nprint(1)\nPY", ["python"]],
  // #5991's reviews.
  [`python3 $PYFLAGS - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 \${ARGS[@]} - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 $(cat flags) - <<'PY'\n${BROKEN}`, ["python"]],
  [`ssh h 'bash +e' <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python"]],
  [`bash +o posix -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python"]],
  [`python3 -X utf8 - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 /proc/self/fd/0 <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X $(echo utf8) - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 --check-hash-based-pycs $(echo always) - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -W $'ignore:it\\'s x' - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X \${X:-utf8 } - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X $( (echo utf8) ) - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X "$(echo "a b")" - <<'PY'\n${BROKEN}`, ["python"]],
  // A GitHub expression, put in before bash runs.
  [`python3 - "\${{ github.sha }}" <<'PY'\n${BROKEN}`, ["python"]],
  // Forms no review named, found by research-heredoc-parser.md.
  [`python3 -X "$(case a in a) echo utf8;; esac)" - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X $(echo utf8 # a )\n) - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X $((1 + 2)) - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X <(echo a b) - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X $"utf8 x" - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X \${X#"a b"} - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X "\${X:-$(echo "a b")}" - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X $(echo ')') - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X "$(echo "\\")")" - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 -X \\ utf8 - <<'PY'\n${BROKEN}`, ["python"]],
  [`time python3 - <<'PY'\n${BROKEN}`, ["python"]],
  [`! python3 - <<'PY'\n${BROKEN}`, ["python"]],
  [`exec python3 - <<'PY'\n${BROKEN}`, ["python"]],
  [`cat <<'PY' |& python3 -\n${BROKEN}`, ["python"]],
  [`python3 - <<\\PY\n${BROKEN}`, ["python"]],
  [`python3 - << "P"Y\n${BROKEN}`, ["python"]],
  [`env -S "python3 -" <<'PY'\n${BROKEN}`, ["python"]],
  [`nice -n 5 python3 - <<'PY'\n${BROKEN}`, ["python"]],
  [`timeout 5 python3 - <<'PY'\n${BROKEN}`, ["python"]],
  [`x=$(python3 - <<'PY'\n${BROKEN}\n)`, ["python"]],
  [`f() { python3 - <<'PY'\n${BROKEN}\n}; f`, ["python"]],
  [`while read -r l; do echo "$l"; done <<'PY' | python3 -\n${BROKEN}`, ["python"]],
  // Earlier probes: an expansion, separator or redirection in Python's arguments; a stdin path;
  // a shell's `-s`, `+s` and long options; a reader on after `||` or `>|`, which is none.
  [`python3 - <(a | b) <<'PY'\n${BROKEN}`, ["python"]],
  ["python3 - `date | tr -d :` <<'PY'\n" + BROKEN, ["python"]],
  [`python3 - \${PATHS//;/ } <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 - 2>&1 <<'PY'\n${BROKEN}`, ["python"]],
  [`a | python3 - \\\n  "$(b | c)" <<'PY'\n${BROKEN}`, ["python"]],
  ["python3 -X `echo utf8` - <<'PY'\n" + BROKEN, ["python"]],
  [`python3 -X $(a b $(c d) e) - <<'PY'\n${BROKEN}`, ["python"]],
  ["python3 `cat flags` - <<'PY'\n" + BROKEN, ["python"]],
  [`python3 -- - <<'PY'\n${BROKEN}`, ["python"]],
  [`python3 /dev/fd/0 <<'PY'\n${BROKEN}`, ["python"]],
  [`bash --rcfile x -s <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python"]],
  [`bash -s x <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python"]],
  [`bash +s x <<'SH'\npython3 - <<'PY'\n${BROKEN}\nSH`, ["not python", "python"]],
  [`ssh h 'bash -s' <<'SH'\npython3 - "$(a | b)" <<'PY'\n${BROKEN}\nSH`, ["not python", "python"]],
  [`cat <<'PY' || python3 -\n${BROKEN}`, ["not python"]],
  [`cat <<'PY' >| out; python3 -\n${BROKEN}`, ["not python"]],
  [`python3 x.py <<'PY'\n${BROKEN}`, ["not python"]],
  [`python3 -c 'print(1)' <<'PY'\n${BROKEN}`, ["not python"]],
  // What the hand scanner refused and bash shows is not Python: read as bash does.
  [`python3 - <<'PY'; cat <<B\nprint(1)\nPY\n$x\nB`, ["python", "not python"]],
  [`cat <<'A' > f; a | python3 -\nkey = (\nA`, ["not python"]],
  [`python3 - 3<<'CFG' <<'PY'\nkey = (\nCFG\nprint(1)\nPY`, ["not python", "python"]],
  ["(( n = 1 << 2 ))", []],
  ["for ((i = 1 << 1; i; i--)); do :; done", []],
  // A pipe past the tag line, which the hand scanner did not read.
  [`cat <<'PY' |\n${BROKEN}\npython3 -`, ["python"]],
  // The residue, which a static parse cannot read (manifest-content.md section 6): Python
  // named by a variable, an fd held across commands, a heredoc Python runs other than as its
  // input (a `-c` argument, a file written and run).
  [`"$PY" - <<'PY'\n${BROKEN}`, ["not python"]],
  [`exec 3<<'PY'\n${BROKEN}\npython3 - <&3`, ["not python"]],
  [`python3 -c "$(cat <<'PY'\n${BROKEN}\n)"`, ["not python"]],
  [`cat > x.py <<'PY'\n${BROKEN}\npython3 x.py`, ["not python"]],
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
