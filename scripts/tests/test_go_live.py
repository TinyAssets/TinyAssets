"""The go-live lock: what merges while finished work waits."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import go_live  # noqa: E402

LIST = go_live.items("- [ ] `accounts`: moved\n- [x] `backup`: restores\n")


def _refused(body: str, *, waited: float = 9, switched: bool = False, listed=None) -> bool:
    return go_live.refusal(body=body, waited=waited, switched=switched,
                           listed=listed or LIST, base=LIST) is not None


def test_new_work_waits_while_finished_work_is_not_live() -> None:
    assert not _refused("", waited=1)
    assert _refused("a feature")
    assert _refused("Launch: a feature")
    assert not _refused("words\r\nLaunch: accounts\r\n")
    assert _refused("", switched=True)
    assert not _refused("Launch: fixes the failed deploy", switched=True)
    # A ticked item opens nothing; the pull request that ticks one still names it.
    assert _refused("Launch: backup")
    assert not _refused("Launch: accounts", listed={**LIST, "accounts": (True, "moved")})
    # All ticked and the switch not made: what fixes the switch still merges.
    done = {name: (True, words) for name, (_, words) in LIST.items()}
    assert go_live.refusal(body="Launch: fixes the failed switch", waited=9, switched=False,
                           listed=done, base=done) is None
    assert go_live.refusal(body="", waited=9, switched=False, listed=done, base=done)


def test_the_launch_list_is_frozen_until_the_switch() -> None:
    more = {**LIST, "polish": (False, "one more thing")}
    less = {"backup": LIST["backup"]}
    for listed in (more, less):
        assert _refused("Launch: accounts", listed=listed)
        assert _refused("", waited=0, listed=listed)
        assert not _refused("", waited=0, listed=listed, switched=True)


def test_live_is_the_newest_deploy_once_the_address_is_handed_over() -> None:
    hosts = {"new": go_live.HOST, "flip": go_live.HOST, "old": "stage.tinyassets.io"}

    def live(*runs: tuple[str, str]) -> str | None:
        return go_live.live_sha([{"display_title": f"Platform deploy: {mode}", "head_sha": sha}
                                 for mode, sha in runs], hosts.__getitem__)

    assert live() is None
    # The host has changed and nothing has handed the address over: still not live.
    assert live(("dark", "flip"), ("routes", "old")) is None
    assert live(("dark", "new"), ("routes", "flip"), ("handback", "old"),
                ("routes", "old")) == "new"
    assert live(("dark", "new"), ("handback", "new"), ("routes", "flip")) is None
