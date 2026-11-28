/**
 * The founder's pager as the doors send to it (`contract/canary.json` `pager`, d3 §J2): with
 * the pager's two keys, the optional secrets the canary's clock holds, and the one form every
 * page takes (`pageForm`). Two senders: the clock's own page when its dispatch fails
 * (`canary-clock.ts`), and the pager queue's consumer, whose one producer is the sandbox
 * Worker (its line's pages of the platform's room against the control record's ceiling,
 * `sandbox/src/slots.ts`), which reaches E2B alone and holds no pager key.
 *
 * A page out of shape is dropped loudly, never guessed at. With no keys set (before the
 * founder gives them at a deploy) a page reaches no one: logged, and acknowledged, since no
 * retry sets them. One Pushover refuses or never answers is retried by the queue, and one the
 * queue gives up on is in the Worker's logs alone.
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
    } else if (paged === "unkeyed") {
      console.error(`a page reached no one: no ${PAGER.user} or ${PAGER.token} is set: ${
        page.title}`);
      message.ack();
    } else {
      console.error(`Pushover did not take a page (${paged.failed}); the queue tries again: ${
        page.title}`);
      message.retry();
    }
  }
}
