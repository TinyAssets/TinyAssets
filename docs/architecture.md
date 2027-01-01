# Architecture

What the system is today, as a map for finding code. Intent lives in
[README § Direction](../README.md#direction); why a choice was made, as history, in
[`docs/decisions/`](decisions/INDEX.md). This file holds no rationale, history or
status. Update it when a module boundary moves.
The old stack's map and registry: [`docs/retiring/architecture.md`](retiring/architecture.md).

## `platform/` (the build)

TypeScript on Cloudflare Workers, one Durable Object per owner, R2 and E2B. An agent is
files plus TinyAssets state, run by an unmodified engine (a provider's CLI, the user's own
main agent over MCP, or pi's CLI); engine differences are data, not code.
Why: [ADR-032](decisions/ADR-032-clean-sheet-platform.md),
[033](decisions/ADR-033-any-source-powers-any-agent.md),
[034](decisions/ADR-034-agents-run-on-unmodified-engines.md),
[035](decisions/ADR-035-large-bodies-live-in-r2.md),
[036](decisions/ADR-036-mail-is-never-let-go.md),
[037](decisions/ADR-037-memory-is-bounded-by-structure.md). Plan and specs:
`openspec/changes/clean-sheet-platform/`. Deploy: `platform/deploy/checklist.md`.

| Path | Owns |
|---|---|
| `platform/doors/` | The edge binder, our OAuth authorization server, the MCP door, `/api` keys, `/hooks/inbound` and the owner app. The only Worker with public routes (after the cutover's `routes` run). |
| `platform/owner/` | `OwnerDO`, one per owner: ledger, collections, files manifest, runs, policy, schedule. |
| `platform/files/` | The R2 bucket's only binder: owner file bytes as encrypted chunks. |
| `platform/gateway/` | Sealed credentials, opened per call; the egress meter. |
| `platform/sandbox/` | The E2B Worker and the in-VM runner; each engine runs there, unmodified. |
| `platform/codemode/` | Code mode's VMs only (ADR-034 decision 12). |
| `platform/sources/`, `platform/starter/` | Engine and source records as data, with their schema, checker and catalog (`sources/src/`, a contract module); the bubble agent's files. |
| `platform/plugins/`, `platform/deploy/` | Directory plugins, the deploy kit. |
| `platform/contract/` | The vocabulary more than one Worker speaks: ids, limits, typed refusals, the control record, the services' RPC contracts. It imports no Worker. |
| `platform/ci/` | The size-class test budgets, the shared test and guard kit, and the CI guards. |
| `platform/import/` | The cutover's one-time import of existing owners, deleted after it. |

## Names

- **TinyAssets** is the platform, site, repository, package and app.
- **Tiny** is the agent persona users talk to.
- **Command center** is a user's own agent harness, project folder and
  workspace.
- The graph layer's nouns are `Node`, `Edge`, `State`, `Scope`, `Run` and
  `Trigger`.
