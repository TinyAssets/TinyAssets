/**
 * The founder's pager as the doors send to it (`contract/canary.json` `pager`, d3 §J2): with
 * the pager's two keys, the optional secrets the canary's clock holds, and the one form every
 * page takes (`pageForm`). Two senders: the clock's own page when its dispatch fails
 * (`canary-clock.ts`), and the pager queue's consumer, whose one producer is the sandbox
 * Worker (its line's pages of the platform's room against the control record's ceiling,
 * `sandbox/src/slots.ts`), which reaches E2B alone and holds no pager key.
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
