/**
 * The gateway's one bounded reader: the only answer bodies it reads whole, an OAuth
 * endpoint's (`oauth.ts`), a doorbell's verification echo (`doorbell.ts`), a key's limits,
 * a vendor's model listing and a refusal of a model call (`forward.ts` `credit`, `listing`,
 * `answeredReset`, which also says why it found none), each read to a bound of its own. A
 * provider's model answer is never read whole: it streams through (`forward.ts`), and a
 * refusal is read from a branch of it.
 */
import { utf8Decoder } from "../../contract/src/text";

/** Why a bounded read found no JSON: no body or an empty one, one past its bound, or not JSON. */
export type Unread = "no body" | "past bound" | "not JSON";

/** What a bounded read found, its JSON or why none, and the bytes it read. */
export type Bounded = { readonly bytes: number }
  & ({ readonly json: unknown } | { readonly unread: Unread });

/**
 * `answer`'s body as JSON, read to at most `max` bytes and its stream released either way, or
 * why none (`Unread`; strict UTF-8 JSON alone is JSON). A body whose read fails rejects.
 */
export async function boundedRead(answer: Response, max: number): Promise<Bounded> {
  const reader = answer.body?.getReader();
  if (reader === undefined) {
    return { bytes: 0, unread: "no body" };
  }
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      bytes += value.byteLength;
      if (bytes > max) {
        return { bytes, unread: "past bound" };
      }
      parts.push(value);
    }
  } finally {
    // A stream read to its end, or errored, has nothing left to release.
    await reader.cancel().catch(() => undefined);
  }
  if (bytes === 0) {
    return { bytes, unread: "no body" };
  }
  const decoder = utf8Decoder("strip");
  try {
    return { bytes, json: JSON.parse(parts.map((part) => decoder.decode(part, { stream: true }))
                                       .join("") + decoder.decode()) };
  } catch {
    return { bytes, unread: "not JSON" };
  }
}

/** `boundedRead`'s JSON alone, `undefined` where it found none, for a reader of the value. */
export async function boundedJson(answer: Response, max: number): Promise<unknown> {
  const read = await boundedRead(answer, max);
  return "json" in read ? read.json : undefined;
}
