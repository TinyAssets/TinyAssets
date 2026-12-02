/**
 * What a place can do, and what an agent's work needs of one (ADR-040 decision 4): it reaches
 * TinyAssets' door over MCP, runs a shell, works in a repository, browses, runs long, and
 * reaches the owner's own files and apps. One vocabulary for every kind of place: the places
 * TinyAssets runs itself (`place-kinds.json`, `placement.ts`), each vendor's own agent (its
 * wake record's `can`, `wake-records.ts`), and an agent's `needs` (`agent-definition.ts`).
 * Its own module, importing nothing, so the gateway's closure of the wake records holds it.
 */
export const CAN = Object.freeze(["tinyassets", "shell", "repo", "browse", "long_runs",
                                  "local"] as const);
export type Can = (typeof CAN)[number];

/** Whether `value` is a list of distinct kinds of `CAN`. */
export function canList(value: unknown): value is readonly Can[] {
  return Array.isArray(value) && new Set(value).size === value.length
    && value.every((can) => (CAN as readonly unknown[]).includes(can));
}
