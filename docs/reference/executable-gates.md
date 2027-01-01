# Executable gates

Four checks block a merge. Every other check reports: read it, fix what a user
would feel, and never hold or widen a PR for the rest.

| Required check | What it blocks on |
|---|---|
| `required-tests` | The app's must-work list: `node ci/promises.mjs` in `platform/` (`ci/promises.json`) |
| `Diff scope declared` | Finished work not yet live: `scripts/go_live.py` |
| `review` | `REVIEW.md`: one review, one re-check |
| `invariants` | Nothing; it reports |

Tests protect promises, not code. The request beats the test: one that a
requested change outdates is changed or deleted in the same PR, and a failing
test is never a reason to bring old behaviour back.

An automatic rollback is for a live app that is really broken, never a test.
