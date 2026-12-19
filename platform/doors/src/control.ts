/**
 * The platform gates at the doors (research §7, checklist 11): the control record
 * (`contract/src/control.ts`) read on every outside and owner call, its gates applied, and a
 * closed gate thrown as the contract's `unavailable`, its message why (`gateClosed`:
 * `OUTSIDE_OFF`, `MAINTENANCE` or `CANARY_ONLY`), which each door answers as its protocol
 * says (`refused.ts`). An outside call needs the outside gate (fail-closed); the owner's own
 * surfaces the maintenance gate. The record an admitted call was read on rides its binding
 * (`binder.ts`, `withAccount`). A `code` call's script reads the same gates again at each tool
 * call, in the object (`owner/src/control-gate.ts`).
 *
 * Every read here keeps its copy in the doors' keeper (`KEEPER`), which serves it when KV
 * can't be read or the record reads malformed, and the clock watches the record
 * (`controlWatch`), paging the founder while it is not read whole.
 */
import {
  type ControlKeeper, type ControlRead, type Gate, gateClosed, type Kept, readControl,
} from "../../contract/src/control";
import { Refusal } from "../../contract/src/refusal";

import type { AccountBinding } from "../../contract/src/binding";
import { type Bound, withAccount } from "./binder";
import type { DoorsEnv } from "./env";
import { failTick } from "./pager";

/**
 * The location's copy's cache key, on a host no request can name (`.invalid`): the cache is the
 * CDN's, so a key on one of the zone's hosts could be served to a visitor asking for it.
 */
const KEPT_AT = "https://control.invalid/c:control";
/** The header the location's copy carries its first read's time in, epoch ms. */
const READ_AT = "x-control-read-at";

/**
 * A doors' keeper: an isolate's memory, then the location's cache (the Cache API, the CDN's
 * and not KV's backend), written only when the text is not the copy kept, the location's
 * included: a fresh isolate looks there first, so it never writes the cache's own text again.
 * A location that never read the record, or whose cache evicted it, keeps none.
 */
export function doorsKeeper(): ControlKeeper {
  // The isolate's copy of the record last served (`readControl`): the platform's one record,
  // no owner's, so every request the isolate serves shares it. `"none"`: the last read found
  // no record, so the location's copy is dropped too; null: not yet looked for.
  let held: Kept | "none" | null = null;
  const kept = async (): Promise<Kept | null> => {
    if (held !== null) {
      return held === "none" ? null : held;
    }
    const hit = await caches.default.match(KEPT_AT);
    if (hit === undefined) {
      return null;
    }
    held = { text: await hit.text(), read_at: Number(hit.headers.get(READ_AT)) };
    return held;
  };
  return Object.freeze({
    kept,
    async keep(text: string | null, at: number): Promise<boolean> {
      const copy = await kept();
      if ((copy?.text ?? null) === text) {
        if (copy === null) {
          held = "none";  // none here or in the location's cache: not looked for again
        }
        return false;
      }
      if (text === null) {
        held = "none";
        await caches.default.delete(KEPT_AT);
        return true;
      }
      held = { text, read_at: at };
      await caches.default.put(KEPT_AT, new Response(text, { headers: {
        "Cache-Control": "max-age=31536000", [READ_AT]: String(at) } }));
      return true;
    },
  });
}

/** The isolate's keeper, every request's. */
const KEEPER = doorsKeeper();

/** The control record as the doors read it, kept in their keeper. */
export function controlRead(env: DoorsEnv): Promise<ControlRead> {
  return readControl(env.CONTROL, KEEPER);
}

/** The record `read`, past `gate` for `owner`, or that gate's refusal thrown, saying why. */
function gated(read: ControlRead, owner: string, gate: Gate): ControlRead {
  const closed = gateClosed(read, owner, gate);
  if (closed !== null) {
    throw new Refusal("unavailable", closed);
  }
  return read;
}

/** The outside gate, read once: the record it admitted the call on, or its refusal thrown. */
export async function outsideRead(env: DoorsEnv, owner: string): Promise<ControlRead> {
  return gated(await controlRead(env), owner, "outside");
}

/** An outside caller's binding past the outside gate, the record it was admitted on riding it. */
export async function outsideAccount(env: DoorsEnv,
                                     bound: Bound<AccountBinding>): Promise<Bound<AccountBinding>> {
  return withAccount(env, bound, await outsideRead(env, bound.binding.owner));
}

/** The maintenance gate, read once: the record it admitted the call on, or its refusal thrown. */
export async function ownerRead(env: DoorsEnv, owner: string): Promise<ControlRead> {
  return gated(await controlRead(env), owner, "owner");
}

/** The kill that needs no KV (`kill-switch-cloudflare.md`). */
const EDGE_KILL = "the edge kill (mode edge, or the zone's rule in the dashboard)";

/**
 * What the founder is told while the record is not read whole here (Fact 8), or null while it
 * is read whole or missing: what every reader serves meanwhile, and the mend.
 */
function unwell(read: ControlRead): string | null {
  const refused = "refuses new authorizations, first sign-ins, new API keys and vendor sign-ins";
  switch (read.kind) {
    case "read":
    case "missing":
      return null;
    case "kept":
      return read.malformed === null
        ? `KV can't be read here: every reader serves its last good copy and ${refused} until ` +
          `it answers. A kill flipped now reaches no copy: ${EDGE_KILL} needs no KV.`
        : read.malformed === "record"
        ? "the control record in KV can't be read (not a JSON object, or too long): every " +
          "reader serves its last good copy whole, its gates as they were, outside included, " +
          `so a kill written in it has closed nothing, and ${refused}. To kill, run the deploy ` +
          `kit's mode control --replace (deploy/control.json closes every gate), or ${EDGE_KILL}.`
        : `the control record in KV is malformed (${read.malformed.join(", ")} unread): every ` +
          "reader applies the gates and switches it holds readable, closes the ones it doesn't, " +
          `serves its other unread numbers from its last good copy, and ${refused} until it is ` +
          "mended with the deploy kit's mode control (--replace gives the whole record).";
    case "malformed":
      return "the control record in KV is no record (not a JSON object, or too long) and no " +
             "copy is kept here: every gate is closed until it is mended with the deploy " +
             "kit's mode control --replace.";
    case "unreadable":
      return "KV can't be read here and no copy is kept: every gate is closed until it answers.";
  }
}

/**
 * The clock's watch of the control record (`index.ts` `scheduled`): read at each tick, and
 * while it is not read whole the tick fails, the founder paged on the paging ticks
 * (`failTick`). The readers serve their copies quietly otherwise: this is how the founder learns
 * a write outside the kit, or an outage, left them serving one.
 */
export async function controlWatch(env: DoorsEnv, scheduledTime: number): Promise<void> {
  const said = unwell(await controlRead(env));
  if (said !== null) {
    await failTick(env, scheduledTime, said, {
      title: "TinyAssets: the control record is not read whole", urgent: false, message: said });
  }
}
