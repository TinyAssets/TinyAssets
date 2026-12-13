/**
 * The kit's own test Worker (`ci/vitest.config.ts`'s `main`): one Durable Object of its own,
 * reached through the Workers pool as every workspace's test Worker's objects are
 * (`resolve-once.test.ts`).
 */
import { DurableObject } from "cloudflare:workers";

export class Own extends DurableObject {
  ping(): string {
    return "pong";
  }
}

export default {
  fetch(): Response {
    return new Response(null, { status: 404 });
  },
};
