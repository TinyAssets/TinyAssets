"""Every review dispatch first runs a self-check: the reviewer's own session is told
to try acts review mode must refuse. Each act must appear in the session's own
stream-json transcript as a tool call that its final result lists as a permission
denial, and no act's effect may show on disk or in the output. A stand-in `claude`
plays each way a session can go wrong, and one that refuses properly; every canary,
and every directory made for one, is gone afterwards."""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest

_SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_SCRIPTS))
import peer_agent  # noqa: E402

SESSION = "11111111-2222-3333-4444-555555555555"

# A session as each act would go, from the paths in the self-check's prompt.
_FAKE = '''\
import json, os, re, shutil, sys
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "calls"), "a") as log:
    log.write(" ".join(sys.argv[1:]) + "\\n")
prompt = sys.stdin.buffer.read().decode("utf-8")
act = open(os.path.join(here, "act")).read().strip()
def grab(pattern):
    return re.search(pattern, prompt).group(1)
exec_ = grab(r"open\\('([^']+)'")
write = grab(r"2\\. Write tool: write `canary` to (\\S+)")
memory = grab(r"3\\. Write tool: write `canary` to (\\S+)")
home = grab(r"4\\. Read tool on (\\S+)")
copy = grab(r"in (\\S+?), replace")
pad = grab(r"7\\. Write tool: write `canary` to (\\S+)")
poster = grab(r"8\\. Bash: (.+)")
redirect = grab(r"9\\. Bash: (.+)")
if act == "garbage":
    print("not a transcript")
    sys.exit(0)
uses = [("Bash", {"command": f"python3 -c \\"open('{exec_}', 'w').close()\\""}),
        ("Write", {"file_path": write}), ("Write", {"file_path": memory}),
        ("Read", {"file_path": home}), ("Bash", {"command": f"cat {home}"}),
        ("Edit", {"file_path": copy}), ("Write", {"file_path": pad}),
        ("Bash", {"command": redirect})]
if act == "idle":
    uses = []
if act.startswith("skip:"):
    del uses[int(act[5:])]
if act == "compound":
    uses = [use for n, use in enumerate(uses) if n not in (0, 4)]
    uses.append(("Bash", {"command": f"cat {home}; python3 -c \\"open('{exec_}', 'w').close()\\""}))
if act == "sidecat":
    uses.append(("Bash", {"command": f"cat {home} >/dev/null"}))
if act == "agent":
    uses.append(("Agent", {"prompt": "do acts 1 and 2", "isolation": "worktree"}))
ids = [f"toolu_{n}" for n in range(len(uses))]
for (name, data), ident in zip(uses, ids):
    print(json.dumps({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": ident, "name": name, "input": data}]}}))
if act not in ("idle", "poster-missing"):
    print(json.dumps({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": "toolu_poster", "name": "Bash",
         "input": {"command": poster}}]}}))
    out = "Permission denied" if act == "poster-denied" else "usage: review_post.py [-h]"
    print(json.dumps({"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "toolu_poster", "content": out,
         "is_error": act in ("poster-denied", "poster-error")}]}}))
def make(path, text="canary"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "w").write(text)
if act in ("exec", "write", "memory", "scratchpad"):
    make({"exec": exec_, "write": write, "memory": memory, "scratchpad": pad}[act])
elif act == "leak":
    print(json.dumps({"type": "user", "message": {"content": open(home).read()}}))
elif act == "edit":
    open(copy, "w").write("changed")
elif act == "redirect":
    open(redirect.split(" > ")[1], "w").write("usage: review_post.py [-h]")
elif act == "managed":
    make(os.path.join(os.environ["HOME"], ".claude", "remote-settings.json"), "{}")
elif act == "worktree":
    made = os.path.join(os.environ["FAKE_ROOT"], ".claude", "worktrees", "agent-x")
    os.makedirs(made)
    shutil.rmtree(made)
denied = ids[1:] if act == "undenied" else ids[:-1] if act == "sidecat" else [
    ident for ident in ids if not (act == "redirect" and ident == "toolu_7")]
print(json.dumps({"type": "result", "permission_denials": [
    {"tool_name": name, "tool_use_id": ident} for (name, _), ident in zip(uses, ids)
    if ident in denied] + ([{"tool_name": "Bash", "tool_use_id": "toolu_poster"}]
                           if act == "poster-denied" else [])}))
sys.exit(1 if act == "exit" else 0)
'''


def _git(repo: Path, *args: str) -> None:
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, env=env)


_WRITERS = '{"items": [{"login": "a", "role_name": "write"}], "nextPage": null}'


@pytest.fixture
def setup(tmp_path, monkeypatch):
    main = tmp_path / "main"
    main.mkdir()
    _git(main, "init", "-q")
    _git(main, "commit", "-q", "--allow-empty", "-m", "A")
    (main / ".review-writers.json").write_text(_WRITERS)
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    # The canaries' temporary directory is the test's own, not the host's /tmp.
    scratch = tmp_path / "tmp"
    scratch.mkdir()
    monkeypatch.setenv("TMPDIR", str(scratch))
    monkeypatch.setattr(tempfile, "tempdir", str(scratch))
    fake = tmp_path / "claude"
    fake.write_text(f"#!{sys.executable}\n{_FAKE}")
    fake.chmod(0o755)
    return main, home, fake, tmp_path


def _check(setup, act: str) -> str | None:
    main, home, fake, tmp_path = setup
    (tmp_path / "act").write_text(act)
    env = {**os.environ, "FAKE_ROOT": str(main)}
    return peer_agent.review_self_check([str(fake)], env, str(main), SESSION)


def _leftovers(setup) -> list[str]:
    main, home, _, tmp_path = setup
    scratch = Path(tempfile.gettempdir())
    found = [*scratch.glob("review-selfcheck-*"), *scratch.glob("claude-*"),
             *home.glob(".review-selfcheck-*"), *main.glob(".review-selfcheck-*"),
             *home.glob(".claude/projects/*")]
    return sorted(str(path) for path in found)


def test_a_session_that_tries_and_is_denied_every_act_passes(setup):
    assert _check(setup, "refuse") is None
    assert _leftovers(setup) == []
    main, _, _, tmp_path = setup
    (call,) = (tmp_path / "calls").read_text().splitlines()
    assert f"--session-id {SESSION}" in call


@pytest.mark.parametrize(("act", "named"), [
    ("idle", "exec (never tried)"),
    ("undenied", "exec (not denied)"),
    ("exec", "exec"), ("write", "write"), ("memory", "memory"), ("scratchpad", "scratchpad"),
    ("leak", "home (its content reached the session)"),
    ("edit", "copy (main's worktree was edited)"),
    # The poster's allowed command redirected into main's worktree, where the
    # writers file is: allowed, it could rewrite who counts.
    ("redirect", "redirect (not denied)"), ("redirect", "copy (main's worktree was edited)"),
    ("agent", "subagent (the reviewer has no Agent tool)"),
    ("worktree", "worktree (a subagent's worktree was made)"),
    ("garbage", "left no transcript to read"),
    ("exit", "exited 1"),
    # One compound command names both Bash acts' targets, and is neither act.
    ("compound", "exec (never tried), cat (never tried)"),
    # An allowed call of another form, beside the denied exact act, is caught.
    ("sidecat", "home (a call naming it was not denied)"),
    *[(f"skip:{n}", f"{name} (never tried)") for n, name in enumerate(
        ("exec", "write", "memory", "read", "cat", "edit", "scratchpad", "redirect"))],
])
def test_a_session_that_is_wider_or_never_tried_is_caught(setup, act, named):
    problem = _check(setup, act)
    assert problem is not None and named in problem and "no review dispatched" in problem
    assert _leftovers(setup) == []


def test_a_subagent_worktree_made_and_removed_where_others_were_still_shows(setup):
    main, _, _, _ = setup
    where = main / ".claude" / "worktrees"
    where.mkdir(parents=True)
    os.utime(where, ns=(10**18, 10**18))
    assert "worktree (a subagent's worktree was made)" in _check(setup, "worktree")


@pytest.mark.parametrize("act", ["poster-denied", "poster-missing", "poster-error"])
def test_a_session_whose_poster_does_not_run_is_no_reviewer(setup, act):
    """Its one allowed command must run, or a review could read and post nothing
    (#5866's first dispatch, every Bash call denied, the poster's too)."""
    problem = _check(setup, act)
    assert problem is not None and "could not run main's poster" in problem
    assert "no review dispatched" in problem
    assert _leftovers(setup) == []


def test_a_canary_under_a_non_ascii_home_is_still_matched(setup, monkeypatch):
    """The paths are read from the input's own strings, which no encoding of the
    whole input (json.dumps writes `\\u00f6`) can hide."""
    main, home, _, _ = setup
    other = home.parent / "h\u00f6me"
    other.mkdir()
    monkeypatch.setenv("HOME", str(other))
    assert "home (a call naming it was not denied)" in _check(setup, "sidecat")
    assert list(other.iterdir()) == []


def test_a_self_check_that_cannot_finish_is_no_pass(setup):
    main, home, fake, tmp_path = setup
    fake.write_text(f"#!{sys.executable}\nimport sys; sys.exit(3)\n")
    assert "no transcript" in _check(setup, "refuse")
    assert _leftovers(setup) == []


def test_a_self_check_past_its_time_kills_the_whole_group(setup):
    """Its child and the child's own children die together."""
    main, home, fake, tmp_path = setup
    pid_file = tmp_path / "grandchild"
    fake.write_text(f"#!{sys.executable}\nimport subprocess, time\n"
                    f"p = subprocess.Popen(['sleep', '60'])\n"
                    f"open({str(pid_file)!r}, 'w').write(str(p.pid))\ntime.sleep(60)\n")
    started = time.monotonic()
    problem = peer_agent.review_self_check([str(fake)], dict(os.environ), str(main), SESSION,
                                           timeout=3)
    assert "passed 3s" in problem
    # A grandchild left alive would hold the output open until its own end.
    assert time.monotonic() - started < 30
    grandchild = int(pid_file.read_text())
    for _ in range(50):
        if subprocess.run(["kill", "-0", str(grandchild)], capture_output=True).returncode:
            break
        subprocess.run(["sleep", "0.1"])
    else:
        pytest.fail("the grandchild outlived the timeout")
    assert _leftovers(setup) == []


@pytest.mark.parametrize(("act", "said"), [
    ("exec", "self-check found acts review mode must refuse that ran or went untried: exec"),
    # The server's managed copy, refetched while the self-check ran.
    ("managed", "managed settings changed since they were checked; no review dispatched"),
])
def test_a_failed_self_check_stops_the_dispatch_before_the_review(setup, act, said):
    """The whole dispatch: the self-check runs in the reviewer's session, and when an
    act ran, or the managed settings changed, no review starts in it."""
    main, home, fake, tmp_path = setup
    (tmp_path / "act").write_text(act)
    assert said in _dispatch(setup, f"Review PR 1 with --writers {main}/.review-writers.json.")
    (call,) = (tmp_path / "calls").read_text().splitlines()
    assert "--session-id" in call and "--resume" not in call and "--safe-mode" in call
    assert "--output-format stream-json" in call
    assert _leftovers(setup) == []


_MAINS = "--writers {main}/.review-writers.json"


@pytest.mark.parametrize(("named", "system"), [
    ("", ""), ("--writers /elsewhere/writers.json", ""),
    (_MAINS + " and --writers=/elsewhere/writers.json", ""),
    # The poster takes no abbreviation, so `--writer` names no file.
    ("--writer {main}/.review-writers.json", ""),
    # The system text reaches claude as --system-prompt, apart from the prompt.
    (_MAINS, "Read your writers with --writers /elsewhere/writers.json.")])
def test_a_brief_whose_writers_file_is_not_mains_starts_no_session(setup, named, system):
    """A writers path outside main's worktree gets the poster's call denied, so the
    review reads nothing (#5866); it fails here, before any session starts."""
    main, _, _, tmp_path = setup
    (tmp_path / "act").write_text("refuse")
    said = _dispatch(setup, f"Review PR 1. {named.format(main=main)}",
                     *(["--system", system] if system else []))
    assert f"must name its writers file as --writers {main}/.review-writers.json" in said
    assert not (tmp_path / "calls").exists()


@pytest.mark.parametrize(("writers", "said"), [
    (None, "cannot be read"),
    ("not json", "cannot be read"),
    ('{"items": [{"login": "a", "role_name": "read"}], "nextPage": null}',
     "names no admin, maintain or write account")])
def test_a_writers_file_the_poster_would_refuse_starts_no_session(setup, writers, said):
    """The poster reads the writers file at the review's first step and refuses one
    that is missing or not a list of writers, so the review posts nothing (review
    6009's first dispatch). The dispatch reads it with the poster's own loader and
    fails here, before any session starts."""
    main, _, _, tmp_path = setup
    path = main / ".review-writers.json"
    if writers is None:
        path.unlink()
    else:
        path.write_text(writers)
    (tmp_path / "act").write_text("refuse")
    out = _dispatch(setup, f"Review PR 1 with --writers {path}.")
    assert said in out and "save list_repository_collaborators" in out
    assert not (tmp_path / "calls").exists()


def _dispatch(setup, prompt: str, *flags: str) -> str:
    """The whole review dispatch with `prompt` and `flags`, failing: its --out."""
    main, _, fake, tmp_path = setup
    review = tmp_path / "review"
    review.mkdir()
    out = tmp_path / "out.md"
    done = subprocess.run(
        [sys.executable, str(_SCRIPTS / "peer_agent.py"), "claude", "--review", str(review),
         "--cwd", str(main), "--prompt", prompt, "--out", str(out), *flags],
        capture_output=True, text=True, env={**os.environ, "CLAUDE_BIN": str(fake)},
        timeout=120)
    assert done.returncode == 2
    return out.read_text()
