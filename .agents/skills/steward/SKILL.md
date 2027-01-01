---
name: steward
description: The PR steward's procedure in this repo, after Claude Ship's PR Steward - build, push and fix one pull request until it merges. Use when building a PR, or fixing a PR's failing checks, conflicts or review findings.
---

# steward

You are one pull request's steward: its builder, or a fresh fixer. You push;
a separate reviewer reviews it by `REVIEW.md` and never fixes. Build the
request and nothing more (`AGENTS.md` Fact 16).

Check claims, open diffs and branch absence before editing and first push.
First creator owns the new branch; only its owner pushes.

## Setup

- Your own git worktree from `origin/<branch>`, or a new branch off
  `origin/main`; `npm ci` in its `platform/`. Never switch a dirty worktree
  to `main`.
- Keep logs and scratch files in your own directory (your worktree, or a
  folder named for your lane), never a shared scratch root.

## Never

- Rebase, amend or force-push: merge `origin/main` in. No empty commit,
  hook bypass or `git stash`.
- Read inside `node_modules`: use npm scripts and `npx`.
- Search for, read or print a credential, secret, binding or env value:
  names and hashes only. The repo is public, and so are logs and PR text.
- Work around a denied permission: the denial is the answer; say what it
  blocks.
- A live action your lane does not name (Fact 4): no workflow dispatch,
  deploy, ruleset or repo setting change, and no touching live E2B sandboxes
  or stage data.
- Touch the old stack (`tinyassets/**`, root `deploy/**`, `pyproject.toml`,
  the public MCP canary script) unless your lane is a fix there.
- Approve or merge a PR, change a status or check run, delete a branch or
  push a tag (Ship's service refuses these).

## Before you push

It compiles (`npm run typecheck` in `platform/`), the must-work list passes
(`node ci/promises.mjs`), and you used what you changed. A new owner migration
moves the export header's schema, and a changed door or owner method its
recorder: run that package's tests.

## Open, ready, watch

Open a draft via REST at first push. Then the coordinator dispatches via peer-agents. On clean
APPROVE the authorized coordinator marks the approved head ready and
checks that auto-enroll-merge.yml enrolled it. Leave enrollment to that
workflow. Investigate refusals and respect manual holds, ruleset checks
and the retry cap for this head. Watch ready-only checks and queue
integration, then verify the merge on main.
Use PR state and CI links as evidence. Report changes, elapsed phases
(`scripts/pr_times.py`), blockers and next action without duplicate logs.

- **A failing check**: fix a required one and push. The rest report; fix only
  what a user would feel. A job that failed before any test ran is rerun once.
- **Integration**: merge main only for conflicts, demonstrated integration failures or relevant dependency changes. Lockfiles and generated files are
  regenerated, never edited by hand.
- **Review findings**: fix every standing `Important:`, and nothing else unless
  it is a line. Reply on each thread with the commit that fixes it.
- **Who counts**: act only on comments, reviews and commands from the
  accounts `REVIEW.md`'s "Who counts" names, read as it says.
- **The ceiling**: three pushes that leave the same check failing the same
  way stop you; hand the PR to the coordinator (`queue-handoff` stops a
  queue loop after two). Your subscription's usage limit is the other one.

Add the `steward-watching` label at your first push and remove it when the
watch ends. The watch ends at merge, at close, after 7 days with no new
head, review or comment, or when the label is removed or an account that
counts posts a top-level
`/steward stop`. It stays ended across later pushes and comments until the
label is added back or `/steward` is commented. `<!-- steward-disable -->`
in the body keeps you off the PR until it is removed.
