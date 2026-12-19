"""droplet-resize.yml's power-on step never leaves the droplet off without saying so.

The step (`bash scripts/droplet_power_on.sh`) runs as the runner runs it, against a fake
DigitalOcean, on a fake clock: its own 30-minute deadline and 30 s requests, unshrunk.

`curl` and `sleep` are bash functions handed to the step in its environment (as bash exports
them), so the script's own words call them. Each asks this file's server, over bash's
`/dev/tcp`, as its case:
- `curl` answers from the case's droplet and actions, and records how long the request took:
  its delay, or, past the `--max-time` its own arguments give, that limit, then no answer (000).
- `sleep N` moves the case's clock by N and by the requests' time since the last pause, and
  sets the script's own `SECONDS` to that clock. `pause` and the loop read `SECONDS` in the
  script's main shell, so the bounds are measured on the clock.
No assertion reads wall time: a refusal after 30 minutes takes well under a second.
"""

from __future__ import annotations

import copy
import json
import os
import socketserver
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
import yaml

pytestmark = pytest.mark.verifies(
    "uptime-and-alarms:A Resize Never Leaves The Production Droplet Off Silently"
)

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github/workflows/droplet-resize.yml"
SCRIPT = ROOT / "scripts/droplet_power_on.sh"
BOUND, LIMIT = 1800, 30
FOREVER = 10**6
SLOW = 20

# A call: its case, its kind, its count of arguments and the arguments, each NUL-ended.
# The answer: the exit status, a newline, what it prints, then a NUL.
CURL = r"""() {
  local reply
  exec 3<>"/dev/tcp/127.0.0.1/$FAKE_PORT" || return 7
  printf '%s\0' "$FAKE_CASE" curl "$#" "$@" >&3
  IFS= read -r -d '' reply <&3
  exec 3<&-
  printf '%s' "${reply#*$'\n'}"
  return "${reply%%$'\n'*}"
}"""
SLEEP = r"""() {
  local reply
  exec 3<>"/dev/tcp/127.0.0.1/$FAKE_PORT" || return 1
  printf '%s\0' "$FAKE_CASE" sleep 1 "$1" >&3
  IFS= read -r -d '' reply <&3
  exec 3<&-
  SECONDS="${reply#*$'\n'}"
}"""


class World:
    """One case's DigitalOcean and clock.

    State:
      reads    the droplet's successive {status, locked}; the last repeats.
      glitch   {"droplet"|"action": [codes]}: the next reads of that kind answer these first,
               one each (0: no answer at all).
      stuck    {"droplet"|"action": code}: every read of that kind answers it (0: none).
      junk     every droplet read answers 200 with a body that is not JSON.
      slow     {"droplet": [seconds]}: the next droplet reads take these, one each;
               `slow_always` every one. Past curl's --max-time, curl gives up then: 000.
      resize   {id, left}: GET /v2/actions/<id> reads in-progress `left` more times.
      power    the HTTP statuses successive power_on answer (default 201).
      ends     how successive accepted power_on end: completed (the droplet reads active
               after) or errored (it stays as it was). Each reads in-progress once first.
      listed   set when the droplet's action history is read: it has a next page.
      asked    how many power_on were asked; `droplet_reads`, how many droplet reads.
    power_on answers 422 while the last read was locked, the resize or another power_on runs.
    """

    def __init__(self, state: dict) -> None:
        self.state = copy.deepcopy(state)
        self.clock = 0
        self.pending = 0
        self.longest = 0
        self.lock = threading.Lock()
        # `hold_at`: the action read that never answers, as if the job were cancelled there.
        self.action_reads = 0
        self.held = threading.Event()
        self.release = threading.Event()

    def sleep(self, seconds: int) -> int:
        self.clock += seconds + self.pending
        self.pending = 0
        return self.clock

    def take(self, args: list[str], seconds: float) -> bool:
        """The request takes `seconds`, or, past its --max-time, that limit: True if cut."""
        limit = int(args[args.index("--max-time") + 1]) if "--max-time" in args else None
        cut = limit is not None and seconds > limit
        took = limit if cut else seconds
        self.pending += took
        self.longest = max(self.longest, took)
        return cut

    def failure(self, kind: str):
        state = self.state
        if kind in state.get("stuck", {}):
            return state["stuck"][kind]
        queue = state.get("glitch", {}).get(kind) or []
        if queue:
            state["glitch"][kind] = queue[1:]
            return queue[0]
        return None

    def curl(self, args: list[str]) -> tuple[int, str]:
        state = self.state
        url = args[-1]

        def out(body, code: int) -> tuple[int, str]:
            if code == 0:
                return 7, "\n000"
            text = body if isinstance(body, str) else json.dumps(body)
            return 0, text + ("\n" + str(code) if "-w" in args else "")

        resize = state.get("resize") or {}
        actions = state.setdefault("actions", {})
        posted = json.loads(args[args.index("-d") + 1]) if "-d" in args else {}
        if posted.get("type") == "resize":
            # The resize step's request: its action runs `left` reads, from the state's own.
            state["resize"] = {"id": 7, "left": state.get("resize_left", 0)}
            return out({"action": {"id": 7, "status": "in-progress", "type": "resize"}}, 201)
        if "-X" in args and args[args.index("-X") + 1] == "POST":
            state["asked"] = state.get("asked", 0) + 1
            if (state.get("last", {}).get("locked") or resize.get("left", 0) > 0
                    or any(each["left"] > 0 for each in actions.values())):
                return out({"id": "unprocessable_entity", "message": "pending event"}, 422)
            powers = state.get("power") or [201]
            code = powers[0]
            state["power"] = powers[1:] or powers
            if code != 201:
                return out({"id": "unprocessable_entity", "message": "x"}, code)
            ends = state.get("ends") or ["completed"]
            end = ends[0]
            state["ends"] = ends[1:] or ends
            action = 100 + state["asked"]
            actions[str(action)] = {"left": 1, "end": end}
            if end == "completed":
                state["reads"] = [{"status": "active", "locked": False}]
            return out({"action": {"id": action, "status": "in-progress",
                                   "type": "power_on"}}, 201)
        if "/droplets/" in url and url.split("?")[0].rstrip("/").endswith("/actions"):
            state["listed"] = True
            return out({"actions": [{"status": "completed"}] * 200,
                        "links": {"pages": {"next": url + "&page=2"}}}, 200)
        if "/v2/actions/" in url:
            self.action_reads += 1
            if self.action_reads == state.get("hold_at"):
                self.held.set()
                self.release.wait()
                return 7, "\n000"
            bad = self.failure("action")
            if bad is not None:
                return out({"id": "x", "message": "x"}, bad)
            action = url.rsplit("/", 1)[1]
            if resize and str(resize["id"]) == action:
                status = "in-progress" if resize["left"] > 0 else "completed"
                resize["left"] = max(resize["left"] - 1, 0)
                return out({"action": {"id": int(action), "status": status}}, 200)
            if action in actions:
                mine = actions[action]
                status = "in-progress" if mine["left"] > 0 else mine["end"]
                mine["left"] = max(mine["left"] - 1, 0)
                return out({"action": {"id": int(action), "status": status}}, 200)
            return out({"id": "not_found", "message": "x"}, 404)
        state["droplet_reads"] = state.get("droplet_reads", 0) + 1
        slow = state.get("slow", {}).get("droplet") or []
        delay = 0
        if slow:
            state["slow"]["droplet"] = slow[1:]
            delay = slow[0]
        elif "slow_always" in state:
            delay = state["slow_always"]
        if self.take(args, delay):
            return 28, "\n000"
        bad = self.failure("droplet")
        if bad is not None:
            return out({"id": "x", "message": "x"}, bad)
        if state.get("junk"):
            return out("<html>upstream error</html>", 200)
        read = state["reads"][0]
        state["last"] = read
        if len(state["reads"]) > 1:
            state["reads"] = state["reads"][1:]
        return out({"droplet": read}, 200)


WORLDS: dict[str, World] = {}


class Handler(socketserver.BaseRequestHandler):
    def handle(self) -> None:
        data = b""
        while True:
            chunk = self.request.recv(65536)
            if not chunk:
                return
            data += chunk
            fields = data.split(b"\0")[:-1]
            if len(fields) >= 3 and len(fields) >= 3 + int(fields[2]):
                break
        case, kind, count, *rest = (field.decode() for field in fields)
        args = rest[: int(count)]
        world = WORLDS[case]
        with world.lock:
            if kind == "sleep":
                status, printed = 0, str(world.sleep(int(args[0])))
            else:
                status, printed = world.curl(args)
        try:
            self.request.sendall(f"{status}\n{printed}\0".encode())
        except OSError:
            pass  # A caller killed while it waited (the cancelled resize).


class Server(socketserver.ThreadingTCPServer):
    daemon_threads = True


OFF_LOCKED = {"status": "off", "locked": True}
OFF = {"status": "off", "locked": False}
ACTIVE = {"status": "active", "locked": False}
DONE = {"id": 7, "left": 0}
BOUNDED = "not active after 30 minutes"
# name: (state, RESIZE_ACTION or None, exit status, power_on asked, the last line holds,
#        droplet reads at most)
CASES = {
    "no resize id; locked, then idle: one power_on, then active":
        ({"reads": [OFF_LOCKED, OFF_LOCKED, OFF]}, None, 0, 1, "", None),
    "resize in progress, then completed (the droplet reads off, unlocked meanwhile)":
        ({"reads": [OFF], "resize": {"id": 7, "left": 3}}, "7", 0, 1, "", None),
    "a history longer than one page: never read, powered on":
        ({"reads": [OFF], "resize": DONE}, "7", 0, 1, "", None),
    "a power_on that ends errored, droplet still off: asked again":
        ({"reads": [OFF], "ends": ["errored", "completed"]}, None, 0, 2, "", None),
    "already active: nothing asked": ({"reads": [ACTIVE]}, None, 0, 0, "", None),
    "power_on answers 422: refused at once":
        ({"reads": [OFF], "power": [422]}, None, 1, 1, "power_on answered HTTP 422", None),
    "the droplet read 503 once, then answers: recovers":
        ({"reads": [OFF], "glitch": {"droplet": [503]}}, None, 0, 1, "", None),
    "the resize's action read 429 once, then answers: recovers":
        ({"reads": [OFF], "resize": {"id": 7, "left": 2}, "glitch": {"action": [429]}},
         "7", 0, 1, "", None),
    "no answer (000) once, then answers: recovers":
        ({"reads": [OFF], "glitch": {"droplet": [0]}}, None, 0, 1, "", None),
    "the droplet read 503 until the bound: refused then, naming it":
        ({"reads": [OFF], "stuck": {"droplet": 503}}, None, 1, 0,
         f"{BOUNDED} (last: reading the droplet answered HTTP 503)", None),
    "the resize's action read 500 until the bound: refused then, naming it":
        ({"reads": [OFF], "resize": DONE, "stuck": {"action": 500}}, "7", 1, 0,
         f"{BOUNDED} (last: reading action 7 answered HTTP 500)", None),
    "no answer at all until the bound: refused then, naming it":
        ({"reads": [OFF], "stuck": {"droplet": 0}}, None, 1, 0,
         f"{BOUNDED} (last: reading the droplet answered HTTP 000)", None),
    "the droplet read 404: refused at once":
        ({"reads": [OFF], "stuck": {"droplet": 404}}, None, 1, 0,
         "reading the droplet answered HTTP 404 —", 1),
    "the resize's action read 404: refused at once":
        ({"reads": [OFF], "resize": DONE}, "8", 1, 0, "reading action 8 answered HTTP 404 —", 0),
    "locked for good: refused after the bound":
        ({"reads": [OFF_LOCKED]}, None, 1, 0, BOUNDED, None),
    "resize never ends: refused after the bound":
        ({"reads": [OFF], "resize": {"id": 7, "left": FOREVER}}, "7", 1, 0, BOUNDED, None),
    "a 200 that is not JSON every read: refused after the bound, naming the recovery":
        ({"reads": [OFF], "junk": True}, None, 1, 0, BOUNDED, None),
    "a slow failure (20 s, then 504) every read: refused by the clock, naming it":
        ({"reads": [OFF], "slow_always": SLOW, "stuck": {"droplet": 504}}, None, 1, 0,
         f"{BOUNDED} (last: reading the droplet answered HTTP 504)", None),
    "a read that hangs every time: cut at --max-time (000), refused by the clock":
        ({"reads": [OFF], "slow_always": FOREVER}, None, 1, 0,
         f"{BOUNDED} (last: reading the droplet answered HTTP 000)", None),
    "a slow failure once (20 s, then 504), then answers: recovers":
        ({"reads": [OFF], "slow": {"droplet": [SLOW]}, "glitch": {"droplet": [504]}},
         None, 0, 1, "", None),
    "a hang once, then answers: recovers":
        ({"reads": [OFF], "slow": {"droplet": [FOREVER]}}, None, 0, 1, "", None),
}


def _step(prefix: str = "Power on, ALWAYS") -> dict:
    steps = yaml.safe_load(WORKFLOW.read_text())["jobs"]["resize"]["steps"]
    return next(s for s in steps if s.get("name", "").startswith(prefix))


def _run(port: int, case: str, resize: str | None, step: str = "Power on, ALWAYS",
         **extra: str) -> dict:
    env = {"PATH": os.environ["PATH"], "FAKE_PORT": str(port), "FAKE_CASE": case,
           "BASH_FUNC_curl%%": CURL, "BASH_FUNC_sleep%%": SLEEP,
           "DO_TOKEN": "fake", "DROPLET_ID": "1", **extra}
    if resize:
        env["RESIZE_ACTION"] = resize
    # As the runner runs a step: bash -e, its default shell, from the checkout. The timeout
    # only keeps a broken script from hanging the suite; no assertion reads wall time.
    try:
        run = subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c",
                              _step(step)["run"]], cwd=ROOT, capture_output=True, text=True,
                             env=env, timeout=120)
        status, stdout = run.returncode, run.stdout
    except subprocess.TimeoutExpired as exc:
        status, stdout = "killed", (exc.stdout or b"").decode()
    world = WORLDS[case]
    return {"status": status, "last": (stdout.strip().splitlines() or [""])[-1],
            "after": world.state, "clock": world.clock + world.pending,
            "longest": world.longest}


@pytest.fixture(scope="module")
def port():
    server = Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()


@pytest.fixture(scope="module")
def runs(port: int) -> dict:
    for i, (state, *_) in enumerate(CASES.values()):
        WORLDS[str(i)] = World(state)
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {name: pool.submit(_run, port, str(i), resize)
                   for i, (name, (_, resize, *_)) in enumerate(CASES.items())}
        return {name: future.result() for name, future in futures.items()}


@pytest.mark.parametrize("name", CASES)
def test_power_on_case(runs: dict, name: str) -> None:
    state, _, want_status, want_asked, want_line, most_reads = CASES[name]
    run = runs[name]
    after = run["after"]
    assert run["status"] == want_status, run
    assert after.get("asked", 0) == want_asked, run
    assert not after.get("listed"), "the droplet's action history is never read"
    assert want_line in run["last"], run
    if want_status:
        assert "MANUAL RECOVERY NEEDED" in run["last"], run
    if most_reads is not None:
        assert after.get("droplet_reads", 0) <= most_reads, run
    # On the clock: no request runs past 30 s, and every run, refused or not, ends within
    # the 30 minutes and a pause; only a case whose reads take time may add its last
    # round's three requests.
    assert run["longest"] <= LIMIT, run
    slow = "slow" in state or "slow_always" in state
    assert run["clock"] <= BOUND + (3 * LIMIT if slow else 0) + 10, run
    if BOUNDED in want_line:
        # It waited the whole bound (a few seconds of a round's own real time aside).
        assert run["clock"] >= BOUND - 10, run


def test_workflow_powers_on_always_from_the_checkout() -> None:
    steps = yaml.safe_load(WORKFLOW.read_text())["jobs"]["resize"]["steps"]
    step = _step()
    assert step["if"] == "always()"
    assert step["run"].strip() == "bash scripts/droplet_power_on.sh"
    assert "env" not in step and SCRIPT.exists()
    # The checkout comes before the shutdown, so the script is there whenever the droplet
    # can be off.
    assert steps[0]["uses"].startswith("actions/checkout@")
    shutdown = next(i for i, s in enumerate(steps) if s.get("name", "").startswith("Shut down"))
    assert shutdown > 0


def test_the_resize_hands_its_action_on_before_it_polls(port: int, tmp_path: Path) -> None:
    # The resize step, run as the runner runs it, with a resize that outlasts its 30 minutes:
    # it fails, and the power-on step still gets the action's id to wait out.
    WORLDS["resize"] = World({"reads": [OFF], "resize_left": FOREVER})
    github_env = tmp_path / "timed-out"
    github_env.touch()
    run = _run(port, "resize", None, "Resize CPU and RAM only", TARGET="s-4vcpu-8gb",
               GITHUB_ENV=str(github_env))
    assert run["status"] == 1 and "resize timed out" in run["last"], run
    assert BOUND - 10 <= run["clock"] <= BOUND + 10, run
    assert github_env.read_text().splitlines() == ["RESIZE_ACTION=7"]

    # The job cancelled while the step polls (its third read never answers, and the step is
    # killed there): nothing after its loop runs, yet the power-on step gets the id.
    world = WORLDS["cancelled"] = World({"reads": [OFF], "resize_left": FOREVER, "hold_at": 3})
    github_env = tmp_path / "cancelled"
    github_env.touch()
    env = {"PATH": os.environ["PATH"], "FAKE_PORT": str(port), "FAKE_CASE": "cancelled",
           "BASH_FUNC_curl%%": CURL, "BASH_FUNC_sleep%%": SLEEP, "DO_TOKEN": "fake",
           "DROPLET_ID": "1", "TARGET": "s-4vcpu-8gb", "GITHUB_ENV": str(github_env)}
    step = subprocess.Popen(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c",
                             _step("Resize CPU and RAM only")["run"]], cwd=ROOT, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            start_new_session=True)
    try:
        assert world.held.wait(timeout=60), "the step never reached its third read"
    finally:
        os.killpg(step.pid, 9)
        step.wait()
        world.release.set()
    assert github_env.read_text().splitlines() == ["RESIZE_ACTION=7"]
