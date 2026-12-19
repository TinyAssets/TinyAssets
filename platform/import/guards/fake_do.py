#!/usr/bin/env python3
"""host.py against a fake DigitalOcean, for host.test.ts.

  fake_do.py <state.json> <host.py arguments...>

The state file is the fake account: `droplets`, `reserved_ips` (address -> region and
droplet id), `keys`, `images`, `now` (ISO: the fake's clock, moved by each sleep and by
`latency`, the seconds each request takes), `fail` (a list of "METHOD path" calls
that answer 500), `refuse` ("METHOD path" -> the message of its 422), and `calls`, every
request made ("METHOD path" and its JSON body). A Droplet's own event is three counts of
reads left, each read of it counting all three down: `new` (it reads `new`), `locked` (it
reads `locked`) and `pending` (its actions list a `create` in progress). While any is left,
an assign to it or its delete answers 422. A made Droplet reads `new` once, and takes
`make_pending`'s counts. `more_actions` gives its actions list a next page. Nothing here
reaches a network; ssh, ssh-keyscan
and ssh-keygen are the fake host's (`fake-host.sh`), by PATH. `node_version`, when given, is
the file host.py reads in place of the checkout's `.node-version`.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("host", HERE.parent / "host.py")
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)

state_file = Path(sys.argv[1])
state = json.loads(state_file.read_text(encoding="utf-8"))
state.setdefault("calls", [])


PENDING = "Droplet already has a pending event."
EVENT = ("new", "locked", "pending")


def answer(status: int, body: object | None, message: str = "") -> bytes:
    if status == 422:
        raise host.DigitalOceanRequestError(
            status=status, diagnostic=f"id=unprocessable_entity; message={message}")
    if status >= 400:
        raise host.DigitalOceanRequestError(status=status, diagnostic=f"id=fake; message={status}")
    return b"" if body is None else json.dumps(body).encode()


def shown(droplet: dict) -> dict:
    """The Droplet as DigitalOcean shows it: `new`, then its status; `locked` while locked."""
    return {**{name: value for name, value in droplet.items()
               if name not in (*EVENT, "more_actions")},
            "status": "new" if droplet.get("new", 0) > 0 else droplet["status"],
            "locked": droplet.get("locked", 0) > 0}


def busy(droplet_id: object) -> bool:
    return any(d["id"] == droplet_id and any(d.get(each, 0) > 0 for each in EVENT)
               for d in state.get("droplets", []))


def clock() -> datetime:
    return datetime.fromisoformat(state["now"].replace("Z", "+00:00"))


def advance(seconds: float) -> None:
    state["now"] = (clock() + timedelta(seconds=seconds)).isoformat().replace("+00:00", "Z")


def fake(method: str, url: str, data: bytes | None) -> bytes:
    advance(state.get("latency", 0))
    parts = urlsplit(url)
    assert parts.scheme == "https" and parts.netloc == "api.digitalocean.com", url
    path = parts.path.removeprefix("/v2")
    query = {name: values[0] for name, values in parse_qs(parts.query).items()}
    body = None if data is None else json.loads(data)
    state["calls"].append({"call": f"{method} {path}", "query": query, "body": body})
    if f"{method} {path}" in state.get("fail", []):
        return answer(500, None)
    if f"{method} {path}" in state.get("refuse", {}):
        return answer(422, None, state["refuse"][f"{method} {path}"])
    droplets = state.setdefault("droplets", [])
    if method == "GET" and path == "/droplets":
        tag = query.get("tag_name")
        return answer(200, {"droplets": [shown(d) for d in droplets if tag in d["tags"]],
                            "links": {}, "meta": {"total": 0}})
    if path.startswith("/droplets/"):
        found = [d for d in droplets if str(d["id"]) == path.split("/")[2]]
        if not found:
            return answer(404, None)
        droplet = found[0]
        if method == "GET" and path.endswith("/actions"):
            status = "in-progress" if droplet.get("pending", 0) > 0 else "completed"
            pages = {"next": f"{host.API}{path}?page=2"} if droplet.get("more_actions") else {}
            return answer(200, {"actions": [{"type": "create", "status": status,
                                             "resource_id": droplet["id"]}],
                                "links": {"pages": pages}, "meta": {"total": 1}})
        if method == "GET":
            seen = shown(droplet)
            for each in EVENT:
                droplet[each] = max(droplet.get(each, 0) - 1, 0)
            return answer(200, {"droplet": seen})
        if method == "DELETE":
            if busy(found[0]["id"]):
                return answer(422, None, PENDING)
            droplets.remove(found[0])
            for held in state.get("reserved_ips", {}).values():
                if held.get("droplet") == found[0]["id"]:
                    held["droplet"] = None
            return answer(204, None)
    if method == "POST" and path == "/droplets":
        state["next_id"] = state.get("next_id", 9000) + 1
        droplet = {"id": state["next_id"], "name": body["name"], "tags": body["tags"],
                   "status": "active", "new": 1, "created_at": state["now"],
                   "region": {"slug": body["region"]}, **state.get("make_pending", {})}
        droplets.append(droplet)
        state.setdefault("made", []).append(body)
        return answer(202, {"droplet": shown(droplet)})
    if method == "GET" and path == "/account/keys":
        return answer(200, {"ssh_keys": state.get("keys", [])})
    if method == "GET" and path == "/images":
        return answer(200, {"images": state.get("images", []), "links": {}})
    if path.startswith("/reserved_ips/"):
        address = path.split("/")[2]
        held = state.get("reserved_ips", {}).get(address)
        if held is None:
            return answer(404, None)
        if method == "GET":
            droplet = None if held.get("droplet") is None else {"id": held["droplet"]}
            return answer(200, {"reserved_ip": {"ip": address, "region": {"slug": held["region"]},
                                                "droplet": droplet}})
        if method == "POST" and path.endswith("/actions") and body["type"] == "assign":
            if busy(body["droplet_id"]):
                return answer(422, None, PENDING)
            held["droplet"] = body["droplet_id"]
            return answer(201, {"action": {"status": "in-progress"}})
    return answer(404, None)


host.transport = fake
host.sleep = advance
host.now = clock
if "node_version" in state:
    host.NODE_VERSION = Path(state["node_version"])
try:
    status = host.main(sys.argv[2:])
finally:
    state_file.write_text(json.dumps(state, indent=1), encoding="utf-8")
sys.exit(status)
