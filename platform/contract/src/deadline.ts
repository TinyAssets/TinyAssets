/**
 * The most a timer takes, 2^31 - 1 ms (about 24.8 days): Node's and workerd's `setTimeout`
 * fire a longer one at once (https://nodejs.org/api/timers.html#settimeoutcallback-delay-args,
 * read 2026-12-19). Code mode's deadline, so it never ends a script (`owner/src/codemode.ts`),
 * and a hook's timers' most (`agent-definition.ts` `CUT_MOST_S`).
 */
export const TIMER_MOST_MS = 2 ** 31 - 1;

/**
 * A Worker's one way to time out (the gateway's, and the sandbox Worker's E2B calls): a signal
 * aborted `ms` from now with a `TimeoutError`, as `AbortSignal.timeout`'s, but from
 * `setTimeout`: Vitest's fake timers drive `setTimeout` in workerd, not `AbortSignal.timeout`,
 * so every deadline here can be held by a test.
 */
export function timeout(ms: number): AbortSignal {
  const timed = new AbortController();
  setTimeout(() => timed.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);
  return timed.signal;
}
