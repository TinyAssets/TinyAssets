/**
 * The capabilities a run's MCP door can hold (ADR-034 decision 6): what an agent's
 * `agent.json` names as its `scopes` (`agent-definition.ts`), and what the owner's app
 * shows the owner of each (`doors/src/app.ts`).
 */

/** What a run's MCP door can hold: every door capability but code mode's. */
export const RUN_CAPABILITIES = Object.freeze(
  ["read_collections", "write_collections", "propose_policy", "read_files", "write_files",
   "converse", "run_agents"] as const);
export type RunCapability = (typeof RUN_CAPABILITIES)[number];
/**
 * The capabilities the old stack named, each by the name it holds now (#5933): the pairs
 * migration 45 rewrote every stored grant by. Never a capability: `agentFile` refuses each,
 * naming its new name. Read only where an owner's `agent.json` from before meets its update,
 * so a renamed scope is the same consent (`definitionWidening`). It goes once no owner's
 * starter is reconciled below 16 (`untangle-2026-11/old-names.md`).
 */
export const RENAMED_CAPABILITIES: Readonly<Record<string, RunCapability>> = Object.freeze({
  read_graph: "read_collections",
  write_graph: "write_collections",
  run_graph: "run_agents",
});
/** Each capability in plain words, for the owner's app: what a holder of it may do. */
export const CAPABILITY_WORDS: Readonly<Record<RunCapability, string>> = Object.freeze({
  read_collections: "Read rooms, the board and mail",
  write_collections: "Post to rooms and the board",
  propose_policy: "Propose changes to your settings",
  read_files: "Read your files",
  write_files: "Write your files",
  converse: "Talk to your agents",
  run_agents: "Start your agents' runs",
});
