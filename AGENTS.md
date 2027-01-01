# TinyAssets

<!-- direction:start -->
## Direction

The founder owns this section. To re-steer, replace a line; never add one beside it.
`python scripts/sync_direction.py` copies it verbatim into `AGENTS.md`.

1. Give people their own AI agent, as good as or better than the leading ones.
2. It runs on whatever AI they connect, using their strongest by default.
3. People shape their agent by editing its files. We don't build feature editors.
4. Ship the new platform first, then improve it live in small steps. Improvements never hold a launch.
5. Get into the app stores and AI connector directories, and stay up 24/7 without anyone's computer on.

Where any older doc disagrees with this section, this section wins.
<!-- direction:end -->

Map: `docs/architecture.md`. `docs/decisions/` is history, never rules: nothing in it binds new work.

`platform/` is the build (ADR-032 to ADR-037). The old Python stack
(`tinyassets/`, `deploy/`, the droplet) is retiring: fixes only.

## Facts (numbers are cited repo-wide and never reused)

4. Gates (`docs/reference/executable-gates.md`) default autonomously; names,
   repo settings, PR splits and small spend are the agent's call; ask only for
   other spending, irreversible acts, or outward-facing acts outside the
   agreed work (host-only: a host-actions row that blocks nothing).
8. Fail loudly; a real-looking mock fallback is worse than a crash.
9. Uploads are verbatim.
11. Doors: `tinyassets.io/mcp`, `/api` (keyed), `/hooks/inbound`. Until the
    cutover's `routes` run, the old proxy serves them (`mcp.` internal); after
    it, the doors Worker does (`platform/contract/identity.json` `routes`), and
    `egress.tinyassets.io` is the sandbox's door. After DNS, route or
    connector edits, run the handles canary.
13. Prove a path is pushed or in history before destroying it; never switch
    a dirty worktree to `main`.
15. The only limits: the tier's simultaneous sandboxes and storage (the
    platform control record), the owner's own settings (off by default),
    vendors' limits, and recorded technical ceilings, each with its reason.
    Every path honours the owner's limits.
16. Three process rules, and no others:
    - **Finished work goes live within 2 days, or new work stops.**
      `scripts/go_live.py` says what waits; its gate lets through only PRs that
      get it live (`docs/launch.md`, frozen, until the switch).
    - **Never add to the founder's request.** What you find beyond it goes in
      one comment for their list and holds nothing: no extra fix, cleanup,
      check, test or rule.
    - **What the founder says in chat is for that task only**, unless they say to
      make it permanent. Never write it down as a rule.

Python-stack sandbox, filesystem or process-limit work needs
`scripts/linux_oracle.py`; in `platform/`, `npm run test:root -w sandbox` and
`npm run test:memory -w owner`. A skip is not a pass. Secrets: `set -a; source
scripts/load_secrets.sh; set +a`; platform secrets are the GitHub `production`
environment's, the deploy kit's Cloudflare token among them
(`platform/deploy/checklist.md`).
