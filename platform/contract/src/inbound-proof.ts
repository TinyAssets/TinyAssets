/**
 * Inbound proof (`/hooks/inbound`): a verification profile, as data, and the check of a
 * request's raw bytes against it. The binder checks a shared app's (the platform's own
 * signing secret, `doors/src/inbound.ts`); the owner's object checks an owner's own
 * capability hook's, against the secret the owner holds there (`inbound.ts`).
 *
 * - `hmac-sha256`: the signature in `signature_header`, after `prefix`, in `encoding`, over
 *   `version:timestamp:body` (each part present only when the profile names it), the
 *   timestamp in `timestamp_header` within `max_skew_seconds` of now, so a replay past the
 *   skew is refused: Slack's `v0` scheme, GitHub's `sha256=` one and their kin as data.
 * - `token`: a header whose value's SHA-256 is the profile's digest.
 *
 * Every comparison is constant-time; a profile is checked whole before it is used.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { keyed, object, whole } from "./checks.ts";
import { sha256 } from "./digest.ts";
import { Refusal } from "./refusal.ts";
import { HEX64 } from "./ids.ts";
import { INBOUND_SECRET_MAX } from "./limits.ts";

/**
 * A profile's widths, in characters: a header's name, its signature's prefix and its version.
 * The profile is kept as JSON in its binding's row, whose column the owner's schema holds to
 * 1,024 characters; two names, a prefix escaped and a version fit it at these widths.
 */
export const PROOF_HEADER_MAX = 128;
export const PREFIX_MAX = 32;
export const VERSION_MAX = 16;
const HEADER = new RegExp(`^(?=.{1,${PROOF_HEADER_MAX}}$)[a-z0-9][a-z0-9-]*$`);
const VERSION = new RegExp(`^[A-Za-z0-9]{1,${VERSION_MAX}}$`);
/** A timestamp header's digits: the profile's skew of now is its bound. */
const STAMP = /^[0-9]+$/;
/** The longest skew a profile may allow: Slack's own five minutes. */
export const MAX_SKEW_S = 300;

export interface HmacProfile {
  readonly method: "hmac-sha256";
  readonly signature_header: string;
  readonly encoding: "hex" | "base64";
  readonly prefix: string;
  readonly version?: string;
  readonly timestamp_header?: string;
  readonly max_skew_seconds?: number;
}

export interface TokenProfile {
  readonly method: "token";
  readonly header: string;
  readonly digest: string;
}

export type Profile = HmacProfile | TokenProfile;

function header(value: unknown): string {
  if (typeof value !== "string" || !HEADER.test(value)) {
    throw new Refusal("invalid", "a proof header is a lowercase header name of 1 to " +
                      `${PROOF_HEADER_MAX} characters`);
  }
  return value;
}

/** A profile checked whole, or `invalid`. */
export function profile(value: unknown): Profile {
  if (!object(value)) {
    throw new Refusal("invalid", "a proof profile is an object");
  }
  const fields = value;
  if (fields["method"] === "token") {
    if (!keyed(fields, ["method", "header", "digest"]) || typeof fields["digest"] !== "string"
        || !HEX64.test(fields["digest"])) {
      throw new Refusal("invalid", "a token profile is its header and its value's SHA-256");
    }
    return Object.freeze({ method: "token", header: header(fields["header"]),
                           digest: fields["digest"] });
  }
  if (fields["method"] !== "hmac-sha256") {
    throw new Refusal("invalid", "a proof profile's method is hmac-sha256 or token");
  }
  if (!keyed(fields, ["method", "signature_header", "encoding", "prefix"],
             ["version", "timestamp_header", "max_skew_seconds"])) {
    throw new Refusal("invalid", "an HMAC profile names its signature header, encoding and prefix");
  }
  const { encoding, prefix, version } = fields;
  if (encoding !== "hex" && encoding !== "base64") {
    throw new Refusal("invalid", "an HMAC profile's encoding is hex or base64");
  }
  if (typeof prefix !== "string" || prefix.length > PREFIX_MAX
      || !/^[\x21-\x7e]*$/.test(prefix)) {
    throw new Refusal("invalid", `an HMAC profile's prefix is at most ${PREFIX_MAX} visible ` +
                      "ASCII characters");
  }
  if (version !== undefined && (typeof version !== "string" || !VERSION.test(version))) {
    throw new Refusal("invalid", `an HMAC profile's version is 1 to ${VERSION_MAX} letters or ` +
                      "digits");
  }
  const timed = fields["timestamp_header"] !== undefined;
  if (timed !== (fields["max_skew_seconds"] !== undefined)) {
    throw new Refusal("invalid",
                      "an HMAC profile's timestamp has a finite skew, and only with one");
  }
  const skew = fields["max_skew_seconds"];
  if (timed && !whole(skew, 1, MAX_SKEW_S)) {
    throw new Refusal("invalid", `an HMAC profile's skew is 1 to ${MAX_SKEW_S} seconds`);
  }
  return Object.freeze({
    method: "hmac-sha256", signature_header: header(fields["signature_header"]), encoding,
    prefix, ...(version === undefined ? {} : { version: version as string }),
    ...(timed ? { timestamp_header: header(fields["timestamp_header"]),
                  max_skew_seconds: skew as number } : {}),
  });
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && timingSafeEqual(a, b);
}

/** The request's headers by lowercase name. */
export type Headers = Readonly<Record<string, string>>;

/**
 * Whether `body`, with `headers`, proves `checked` under `secret` (an HMAC's key), at `now`
 * (whole seconds). False for anything short of proof; never a throw for a caller's bytes.
 */
export function proves(checked: Profile, headers: Headers, body: Uint8Array,
                       secret: string | null, now: number): boolean {
  if (checked.method === "token") {
    const value = headers[checked.header];
    // The token is the owner's proof secret, as wide as an HMAC's key may be.
    if (typeof value !== "string" || value.length > INBOUND_SECRET_MAX) {
      return false;
    }
    return equal(sha256(value), Buffer.from(checked.digest, "hex"));
  }
  const signature = headers[checked.signature_header];
  if (typeof signature !== "string" || !signature.startsWith(checked.prefix) || secret === null
      || secret === "") {
    return false;
  }
  let stamp: string | null = null;
  if (checked.timestamp_header !== undefined) {
    stamp = headers[checked.timestamp_header] ?? null;
    if (stamp === null || !STAMP.test(stamp)
        || Math.abs(now - Number(stamp)) > checked.max_skew_seconds!) {
      return false;
    }
  }
  const encoded = signature.slice(checked.prefix.length);
  const valid = checked.encoding === "hex" ? /^(?:[0-9a-f]{2})+$/i.test(encoded)
    : /^[A-Za-z0-9+/]+(?:==?)?$/.test(encoded);
  if (!valid) {
    return false;
  }
  const supplied = Buffer.from(encoded, checked.encoding);
  const mac = createHmac("sha256", secret);
  if (checked.version !== undefined) {
    mac.update(`${checked.version}:`, "utf8");
  }
  if (stamp !== null) {
    mac.update(`${stamp}:`, "utf8");
  }
  mac.update(body);
  return equal(supplied, mac.digest());
}
