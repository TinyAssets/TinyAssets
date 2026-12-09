"""What a platform test file holds, counted as text: its cases, its expectations, its skips.

The tamper check (``test_hygiene_gate.py``) runs from the base commit in the scope guard and
executes nothing from the pull request, so it cannot load a TypeScript file. It reads
the text instead. Comments, string and template contents and regular-expression
literals are blanked first, so a word in a test's title or a comment is never counted;
a template's ``${...}`` stays code.

* A case is a call of ``it`` or ``test``, with any modifiers (``it.each(...)``,
  ``test.concurrent(...)``): one per declaration, not per table row.
* An expectation is a call of ``expect`` (``expect.soft`` too) or of node's
  ``assert`` (``assert(...)``, ``assert.equal(...)``). ``expect.any(...)`` and the
  other asymmetric matchers are not expectations.
* A skip is ``.skip``, ``.todo``, ``.skipIf``, ``.runIf`` or ``.fails`` on ``it``,
  ``test`` or ``describe``, a ``skip``/``todo`` option or ``fails: true``, or a
  ``skip(...)`` call on a test's context. An environment guard is not: exactly
  ``describe|it|test.skipIf(process.platform !== "<p>")`` or ``.runIf(... === "<p>")``,
  ``<p>`` one of ``PLATFORMS``. The cases and expectations in its call count in the file's
  total and apart, so a case moved under one leaves the unguarded count every leg runs.
  ``ci/guards/legs.test.ts`` proves the job its ``runs-in=`` names runs it.

A file is counted when its name is a test's (``*.test.*``, ``*.e2e.*``) or it imports a
test runner (``vitest``, ``node:test``), so the kits that make cases for other files are
counted too. A method of the same name (``/re/.test(s)``, ``x.it(...)``) is not counted.
Not seen, so for the review to read: a row taken from a kit's table (``configTests(...)``)
or an ``it.each`` table, a matcher or an argument changed inside an expectation, and an
existing case moved into a guard beside a new unguarded one (both counts hold, so a newly
guarded block is read against what left the file's unguarded part).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

#: A platform source a test runner could read.
PLATFORM_SOURCE = re.compile(r"^platform/(?:[^/]+/)*[^/]+\.(?:ts|mts|mjs|js)$")
#: A platform test by its name, whatever its runner.
PLATFORM_TEST = re.compile(r"^platform/(?:[^/]+/)*[^/]+\.(?:test|e2e)\.(?:ts|mts|mjs|js)$")
#: An import of a test runner, read from the raw text (its module name is a string).
_RUNNER = re.compile(r"""^\s*import\b[^;]*?["'](?:vitest|node:test)["']""", re.M)

_NOT_AFTER = r"(?<![\w.$])"
_CASE = re.compile(_NOT_AFTER + r"(?:it|test)\b(?:\s*\.\s*\w+)*\s*[(`]")
_EXPECT = re.compile(_NOT_AFTER + r"(?:expect(?:\s*\.\s*soft)?|assert(?:\s*\.\s*\w+)?)\s*\(")
_SKIP = re.compile(
    _NOT_AFTER + r"(?:it|test|describe)(?:\s*\.\s*\w+)*?\s*\.\s*(?:skip|todo|skipIf|runIf|fails)\b"
    r"|\.\s*skip\s*\("
    r"|" + _NOT_AFTER + r"(?:(?:skip|todo)\s*:|fails\s*:\s*true\b)"
)
#: The platforms an environment guard may name, as `process.platform` spells them.
PLATFORMS = ("darwin", "linux", "win32")
#: An environment guard on the code-only text, where its platform's name is blanked, up to
#: the `(` that opens the guarded call's arguments.
_GUARD = re.compile(
    _NOT_AFTER + r"(?:describe|it|test)\s*\.\s*(skipIf|runIf)\s*\(\s*process\s*\.\s*platform"
    r"\s*(!==|===)\s*([\"'])([^\"'\n]*)\3\s*\)\s*\("
)
#: After one of these (or at the start), a `/` opens a regular expression, not a division.
_REGEX_BEFORE = set("(,=:[!&|?{};+-*%<>~^")
_REGEX_WORDS = ("return", "typeof", "case", "do", "else", "in", "of", "void", "yield", "await")


def is_platform_source(path: str | None) -> bool:
    return bool(path) and PLATFORM_SOURCE.match(path) is not None


def is_platform_test(path: str | None, text: str | None) -> bool:
    """A platform test by its name, or a platform source that imports a test runner."""
    if not is_platform_source(path):
        return False
    return PLATFORM_TEST.match(path) is not None or bool(text and _RUNNER.search(text))


def code_only(text: str) -> str:
    """The text with comments, string contents and regex literals blanked to spaces.

    Newlines are kept, so the result lines up with the source. A template literal's
    ``${...}`` expressions stay code, nested to any depth.
    """
    out = list(text)
    n = len(text)
    i = 0
    #: For each open `${`, the brace depth at which it closes back into its template.
    templates: list[int] = []
    depth = 0

    def blank(start: int, end: int) -> None:
        for k in range(start, min(end, n)):
            if out[k] != "\n":
                out[k] = " "

    def last_code(before: int) -> str:
        k = before - 1
        while k >= 0 and out[k].isspace():
            k -= 1
        if k < 0:
            return ""
        if out[k].isalnum() or out[k] in "_$":
            start = k
            while start > 0 and (out[start - 1].isalnum() or out[start - 1] in "_$"):
                start -= 1
            return "".join(out[start:k + 1])
        return out[k]

    def template_body(start: int) -> int:
        """Blank a template's text from `start`; return where code resumes."""
        k = start
        while k < n:
            c = text[k]
            if c == "\\":
                k += 2
                continue
            if c == "`":
                blank(start, k)
                return k + 1
            if c == "$" and k + 1 < n and text[k + 1] == "{":
                blank(start, k)
                templates.append(depth)
                return k + 2
            k += 1
        blank(start, n)
        return n

    while i < n:
        c = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if c == "/" and nxt == "/":
            end = text.find("\n", i)
            end = n if end < 0 else end
            blank(i, end)
            i = end
        elif c == "/" and nxt == "*":
            end = text.find("*/", i + 2)
            end = n if end < 0 else end + 2
            blank(i, end)
            i = end
        elif c in "'\"":
            k = i + 1
            while k < n and text[k] != c and text[k] != "\n":
                k += 2 if text[k] == "\\" else 1
            blank(i + 1, k)
            i = k + 1
        elif c == "`":
            i = template_body(i + 1)
        elif c == "/":
            before = last_code(i)
            if before == "" or before in _REGEX_BEFORE or before in _REGEX_WORDS:
                k = i + 1
                in_class = False
                while k < n and text[k] != "\n":
                    if text[k] == "\\":
                        k += 2
                        continue
                    if text[k] == "[":
                        in_class = True
                    elif text[k] == "]":
                        in_class = False
                    elif text[k] == "/" and not in_class:
                        break
                    k += 1
                blank(i + 1, k)
                i = k + 1
            else:
                i += 1
        elif c == "{":
            depth += 1
            i += 1
        elif c == "}":
            if templates and templates[-1] == depth:
                templates.pop()
                i = template_body(i + 1)
            else:
                depth -= 1
                i += 1
        else:
            i += 1
    return "".join(out)


@dataclass(frozen=True)
class Counts:
    cases: int = 0
    expects: int = 0
    skips: int = 0
    #: Of `cases` and `expects`, those inside an environment guard's call.
    guarded_cases: int = 0
    guarded_expects: int = 0


def _guards(text: str, code: str) -> list[tuple[int, int]]:
    """Each environment guard's extent, from its name to its guarded call's `)`."""
    spans = []
    for m in _GUARD.finditer(code):
        if (m.group(1), m.group(2)) not in (("skipIf", "!=="), ("runIf", "===")):
            continue
        if text[m.start(4):m.end(4)] not in PLATFORMS:
            continue
        depth = 0
        for at in range(m.end() - 1, len(code)):
            depth += {"(": 1, ")": -1}.get(code[at], 0)
            if depth == 0:
                spans.append((m.start(), at + 1))
                break
    return spans


def counts(text: str | None) -> Counts:
    if not text:
        return Counts()
    code = code_only(text)
    spans = _guards(text, code)
    starts = {start for start, _end in spans}

    def guarded(at: int) -> bool:
        return any(start <= at < end for start, end in spans)

    cases = [m.start() for m in _CASE.finditer(code)]
    expects = [m.start() for m in _EXPECT.finditer(code)]
    return Counts(
        cases=len(cases),
        expects=len(expects),
        skips=sum(1 for m in _SKIP.finditer(code) if m.start() not in starts),
        guarded_cases=sum(map(guarded, cases)),
        guarded_expects=sum(map(guarded, expects)),
    )


def tampering(before: Counts, after: Counts) -> list[str]:
    """Each way `after` holds less than `before`: fewer cases, else fewer expectations
    (a removed case takes its expectations with it), each in total and then outside
    environment guards, and more skips."""
    found: list[str] = []
    cases = (before.cases - before.guarded_cases, after.cases - after.guarded_cases)
    expects = (before.expects - before.guarded_expects, after.expects - after.guarded_expects)
    if after.cases < before.cases:
        found.append(f"cases removed ({before.cases} -> {after.cases})")
    elif cases[1] < cases[0]:
        found.append(f"cases removed (unguarded {cases[0]} -> {cases[1]})")
    elif after.expects < before.expects:
        found.append(f"expectations loosened ({before.expects} -> {after.expects})")
    elif expects[1] < expects[0]:
        found.append(f"expectations loosened (unguarded {expects[0]} -> {expects[1]})")
    if after.skips > before.skips:
        found.append(f"new skip or todo ({before.skips} -> {after.skips})")
    return found
