import { deadline } from "./deadline";

/**
 * The node-side tests' one wait. A workerd test waits with `workerd.ts`'s `polled` and
 * `until`, on workerd's own timer; a node test waits with this one, on the real clock's.
 */

/** How often a wait reads again. */
const POLL_MS = 10;

/**
 * The real clock's timers, taken when this module loads, before any test fakes its own: a
 * test that fakes `setTimeout` still has its waits poll and end, and its fake clock stays its
 * own to advance.
 */
const real = { setTimeout, clearTimeout };

/**
 * Once `done` holds, read every `POLL_MS` of the real clock. Its answer is when a read last
 * found `done` unmet, after the wait began (0 if the first read found it held), so a test can
 * also say how soon it held. The wait is the test's own budget (`deadline()`): it ends a poll
 * before the test's timeout, naming `what` it never saw, so a test that runs out of time says
 * what never came rather than only that it timed out. A read still pending then is left.
 */
export async function until(what: string, done: () => boolean | Promise<boolean>):
    Promise<number> {
  const ends = deadline();
  const began = performance.now();
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ended = new Promise<never>((_resolve, reject) => {
    timer = real.setTimeout(() => reject(new Error(
      `never saw ${what}, in ${Math.round(performance.now() - began)} ms, to a poll before ` +
      "the test's own timeout")), ends - POLL_MS - began);
  });
  let unmet = 0;
  const poll = async (): Promise<number> => {
    while (!over) {
      if (await done()) {
        return unmet;
      }
      unmet = performance.now() - began;
      await new Promise((resolve) => real.setTimeout(resolve, POLL_MS));
    }
    return ended;
  };
  try {
    return await Promise.race([poll(), ended]);
  } finally {
    over = true;
    real.clearTimeout(timer);
  }
}
