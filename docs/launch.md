# Launch

What must be true before `tinyassets.io` serves the new app. Nothing else holds the launch, and
the list is frozen: items are ticked, never added (`scripts/go_live.py`). Deleting old code,
cleanup, the signed Mac app and the Copilot test come after.

`python scripts/go_live.py` prints what is live and what is left.

- [ ] `accounts`: every account is moved, its files with it, and checked
- [ ] `sign-in`: a person signs in and their agent answers
- [x] `sandbox`: an agent runs in its cloud sandbox
- [ ] `ai-app`: an agent runs in the person's own AI app
- [ ] `computer`: an agent runs on the person's own computer
- [ ] `backup`: a fresh backup restores
- [ ] `way-back`: the address can be handed back to the old app
- [x] `rules`: the short must-work list and the two process rules replace the old gates
