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


def test_the_launch_list_is_frozen() -> None:
    more = {**LIST, "polish": (False, "one more thing")}
    assert _refused("Launch: polish", listed=more)
    assert _refused("", waited=0, listed=more)
