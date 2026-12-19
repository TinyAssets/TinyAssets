/**
 * The states of a live run: placed and not settled, a lease held, which the runs table's
 * CHECK requires of each (`schema.ts`). `Runs` reads its live runs by them, and a restore
 * makes a lease held by no one for a run it loads in one (`restore.ts` `Load.live`), so it is
 * settled: a sandbox's lost by the runs lane, a computer's or a vendor's own agent's by the
 * fence (`Runs.fenced`).
 */
export const LIVE_STATES: readonly string[] = Object.freeze(["queued", "running", "away"]);
