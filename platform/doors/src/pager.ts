/**
 * The founder's pager as the doors send to it (`contract/canary.json` `pager`, d3 §J2): with
 * the pager's two keys, the optional secrets the canary's clock holds, and the one form every
 * page takes (`pageForm`). Three senders: the clock's own pages, when its canary dispatch
 * fails (`canary-clock.ts`) and while the control record is not read whole (`control.ts`
 * `controlWatch`), each by `failTick`; and the pager queue's consumer, whose one producer is
 * the sandbox Worker (its line's pages of the platform's room against the control record's
 * ceiling, `sandbox/src/slots.ts`), which reaches E2B alone and holds no pager key.
 *
 * A page out of shape is dropped loudly, never guessed at. A page with no keys to send it
 * (the founder gives them at a deploy), or one Pushover refuses or never answers, fails
 * loudly: logged, and retried by the queue, which puts one it gives up on in its dead-letter
 * queue (the consumer's, `wrangler.jsonc`), kept there to be seen. The line tells a
 * page again the next day the room still calls for it (`sandbox/src/slots.ts`), so a lost
 * page is never the last.
 */
import { PAGER, type Page, pageForm, pageOf } from "../../contract/src/canary";

import { namedSecret } from "./config";
import type { DoorsEnv } from "./env";

/** How a page ended: Pushover took it, no keys are set, or Pushover's answer or its failure. */
export type Paged = "sent" | "unkeyed" | { readonly failed: string };

export async function pageFounder(env: DoorsEnv, page: Page): Promise<Paged> {
  const user = namedSecret(env, PAGER.user);
  const token = namedSecret(env, PAGER.token);
  if (user === null || token === null) {
    return "unkeyed";
  }
  const answered = await fetch(PAGER.url, pageForm({ user, token }, page))
    .then((answer) => String(answer.status), (error: Error) => error.message);
  return answered === "200" ? "sent" : { failed: answered };
}

/**
 * Whether the clock's tick at `scheduledTime` pages what it found failing: the ticks of each
 * hour's first ten minutes and of its second half's (`:00` and `:30` at the ten-minute
 * schedule, `wrangler.jsonc` `triggers`), so a fault that lasts wakes the founder twice an
 * hour, not six times.
 */
function pagingTick(scheduledTime: number): boolean {
  return new Date(scheduledTime).getUTCMinutes() % 30 < 10;
}

/**
 * A failing tick of the clock: `page` sent to the founder on a paging tick (`pagingTick`),
 * then `failed` thrown, so the Worker's logs hold it, naming a page that failed too.
 */
export async function failTick(env: DoorsEnv, scheduledTime: number, failed: string,
                               page: Page): Promise<never> {
  if (pagingTick(scheduledTime)) {
    const paged = await pageFounder(env, page);
    if (typeof paged === "object") {
      throw new Error(`${failed}; the page failed too (${paged.failed})`);
    }
  }
  throw new Error(failed);
}

export async function pagerQueue(batch: MessageBatch<unknown>, env: DoorsEnv): Promise<void> {
  for (const message of batch.messages) {
    let page: Page;
    try {
      page = pageOf(message.body);
    } catch {
      console.error("a page is out of shape; dropped");
      message.ack();
      continue;
    }
    const paged = await pageFounder(env, page);
    if (paged === "sent") {
      message.ack();
      continue;
    }
    console.error(`a page reached no one (${paged === "unkeyed"
      ? `no ${PAGER.user} or ${PAGER.token} is set` : `Pushover answered ${paged.failed}`}); ` +
                  `the queue tries again, then keeps it in its dead-letter queue: ${page.title}`);
    message.retry();
  }
}
