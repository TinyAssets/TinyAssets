/**
 * A sandbox's lease: its life and the runner's heartbeat that renews it, read by the owner's
 * object, the sandbox Worker, both runners and the image's install of its engines (the core's
 * process starter's grace, `spawn.ts`). A module of their own, apart from `limits.ts`, so the
 * image takes in these two and no other limit (`image-limits-link.md`).
 */

/** A sandbox lease's life without a renewal; a run's heartbeat lapses as soon. */
export const LEASE_TTL_S = 60;
/**
 * A runner's heartbeat: the lease's renewal cadence, a post at least every 20 s (the runner's
 * `Poster`), well inside the lease's TTL.
 */
export const HEARTBEAT_MS = 20_000;
