/**
 * The platform's account as a probe reaches it (`probe-keys.ts`), for the probe keys' guards:
 * the zone, the control record in KV, the operator queue, and the doors' answers in the
 * operator bucket, each answer `answer`'s for its message. Any other URL fails as an
 * unreachable host does.
 */
import { keyring } from "../../ci/fixtures";
import { CONTROL_KEY } from "../../contract/src/control";
import { ZONE } from "../../contract/src/identity";
import {
  answerKey, answerOf, type OperatorMessage, operatorMessage, type Refused,
} from "../../contract/src/operator-message";
import { QUEUES } from "../../contract/src/queue-names";
import { NAMESPACES, OPERATOR_NAMES } from "../facts";
import type { ProbeWorld } from "../probe-keys";

const CF_API = "https://api.cloudflare.com/client/v4";
const ACCOUNT = "a".repeat(32);
const CONTROL_NS = "ns-control";

/** The kit's token and ring, as the probes' job holds them. */
export const PROBE_ENV: Readonly<Record<string, string>> = Object.freeze({
  CLOUDFLARE_API_TOKEN: "cf-token", OPERATOR_KEYRING: keyring("k1", ["k1"]) });

/** The doors' answer to one operator message. */
export type Answering = (message: OperatorMessage) => { result: unknown } | { refused: Refused };

/**
 * The fake account holding the control record `control` (none when null): each message asked,
 * in order, and a probe's world over it with `env`, whose sleep passes no time.
 */
export function probeAccount(answer: Answering, control: string | null = null,
                             env: Readonly<Record<string, string>> = PROBE_ENV):
    { asked: OperatorMessage[]; world: ProbeWorld } {
  const asked: OperatorMessage[] = [];
  const ok = (result: unknown) => Response.json({ success: true, errors: [], result });
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (!url.startsWith(CF_API)) {
      throw new TypeError("fetch failed", { cause: new Error(`getaddrinfo ENOTFOUND ${url}`) });
    }
    const path = url.slice(CF_API.length);
    if (path === `/zones?name=${ZONE}`) {
      return ok([{ id: "z1", account: { id: ACCOUNT } }]);
    }
    if (path === `/accounts/${ACCOUNT}/storage/kv/namespaces?per_page=100`) {
      return ok([{ title: NAMESPACES["CONTROL"], id: CONTROL_NS }]);
    }
    if (path === `/accounts/${ACCOUNT}/storage/kv/namespaces/${CONTROL_NS}/values/${
      encodeURIComponent(CONTROL_KEY)}`) {
      return control === null
        ? Response.json({ success: false, errors: [{ code: 10009 }] }, { status: 404 })
        : new Response(control);
    }
    if (path === `/accounts/${ACCOUNT}/queues`) {
      return ok([{ queue_id: "q-operator", queue_name: QUEUES.OPERATOR }]);
    }
    if (path === `/accounts/${ACCOUNT}/queues/q-operator/messages`) {
      asked.push(operatorMessage((JSON.parse(String(init!.body)) as { body: unknown }).body));
      return ok(null);
    }
    const message = asked.find((each) => path ===
      `/accounts/${ACCOUNT}/r2/buckets/${OPERATOR_NAMES.bucket}/objects/${answerKey(each.ask)}`);
    if (message !== undefined) {
      return Response.json(answerOf(message, 1, answer(message)));
    }
    throw new Error(`the fake account has no ${path}`);
  };
  return { asked, world: { env, fetch, now: () => new Date(), sleep: async () => undefined } };
}
