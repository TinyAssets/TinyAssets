/**
 * The pager queue's consumer (`src/pager.ts`), through the doors' queue entry: each page the
 * sandbox Worker's line sends reaches the founder's pager with the pager's two keys, in the
 * one form every page takes; a page out of shape is dropped, never guessed at; one with no
 * keys to send it, or one Pushover does not take, fails loudly and is retried by the queue.
 */
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PAGER } from "../../contract/src/canary";
import { QUEUES } from "../../contract/src/queue-names";
import type { DoorsEnv } from "../src/env";
import worker from "../src/index";

const DOORS = env as unknown as DoorsEnv;
const KEYED = { ...DOORS, [PAGER.user]: "user-key", [PAGER.token]: "app-token" } as DoorsEnv;
const PAGE = { title: "TinyAssets: E2B sandboxes at the ceiling", urgent: false,
               message: "10 of the 10 running sandboxes the control record allows are taken." };

function batch(bodies: unknown[]) {
  const acked: number[] = [];
  const retried: number[] = [];
  const messages = bodies.map((body, i) => ({
    id: String(i), timestamp: new Date(), attempts: 1, body,
    ack: () => acked.push(i), retry: () => retried.push(i),
  }));
  return { batch: { queue: QUEUES.PAGES, messages, ackAll: () => undefined,
                    retryAll: () => undefined } as unknown as MessageBatch<unknown>,
           acked, retried };
}

/** Each form sent to Pushover; `status` answers each. */
function pushover(status: number) {
  const forms: URLSearchParams[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    expect(new Request(input).url).toBe(PAGER.url);
    forms.push(new URLSearchParams(String(init!.body)));
    return new Response("{}", { status });
  });
  return forms;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the pager queue's consumer", () => {
  it("sends each page to the founder's pager with its keys, at high priority", async () => {
    const forms = pushover(200);
    const paged = batch([PAGE]);
    await worker.queue(paged.batch, KEYED);
    expect(paged.acked).toEqual([0]);
    expect(forms.map((form) => [form.get("user"), form.get("token"), form.get("priority"),
                                form.get("title"), form.get("message")]))
      .toEqual([["user-key", "app-token", "1", PAGE.title, PAGE.message]]);
  });

  it("drops a page out of shape, acknowledged, sending nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const forms = pushover(200);
    const dropped = batch([null, "page", { ...PAGE, title: "" }, { ...PAGE, extra: 1 },
                           { title: PAGE.title, message: PAGE.message }]);
    await worker.queue(dropped.batch, KEYED);
    expect([dropped.acked, dropped.retried, forms]).toEqual([[0, 1, 2, 3, 4], [], []]);
  });

  it("fails a page no keys can send loudly, for the queue to retry and then keep", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const forms = pushover(200);
    const unkeyed = batch([PAGE]);
    await worker.queue(unkeyed.batch, DOORS);
    expect([unkeyed.acked, unkeyed.retried, forms]).toEqual([[], [0], []]);
    expect(String(logged.mock.calls[0]![0])).toContain(`no ${PAGER.user} or ${PAGER.token}`);
  });

  it("has the queue try again a page Pushover does not take", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    pushover(500);
    const refused = batch([PAGE]);
    await worker.queue(refused.batch, KEYED);
    expect([refused.acked, refused.retried]).toEqual([[], [0]]);
  });
});
