/**
 * The vendor's own sign-in, by its record's `cli.login` (`LoginSpec`): the hosts it may send
 * the owner to, the states and refusals a sign-in's frames carry, the shape its URL and code
 * must have, and whether it is switched on. Checked in the sandbox's VM before a prompt
 * leaves it, and again on the trusted side.
 */
import type { Control } from "../../contract/src/control.ts";
import { SIGNIN_CODE_MAX, SIGNIN_URL_MAX } from "../../contract/src/limits.ts";
import type { EnginePlace } from "../../contract/src/sandbox.ts";

import type { LoginSpec, SourceRecord, Sources } from "./schema.ts";

/**
 * A sign-in's states, the only ones a frame from the VM (or a report from a device's runner)
 * may carry: no text the VM chose leaves it but the record's own URL and code.
 */
export const SIGNIN_STATES = Object.freeze(["starting", "open", "code_sent", "signed_in",
                                            "signed_out", "failed", "cancelled", "refused",
                                            "expired"] as const);
export type SigninState = (typeof SIGNIN_STATES)[number];

/**
 * The login a runner at `place` runs: the device's own prompt where its record has one
 * (`LoginSpec.device`), each of its fields the device's; else the record's one login.
 */
export function loginAt(login: LoginSpec, place: EnginePlace): LoginSpec {
  const own = place === "device" ? login.device : undefined;
  if (own === undefined) {
    return login;
  }
  const { code_pattern: _code, accepts_code: _accepts, ...shared } = login;
  return { ...shared, ...own };
}

/**
 * Why a sign-in was refused, each in plain words: the reason a refusal carries, one of these
 * keys, never a text the VM chose.
 */
export const SIGNIN_REFUSALS = Object.freeze({
  url: "it showed a link that is not the vendor's own sign-in page",
  code: "it showed a code that is not the vendor's kind of code",
  credential: "it showed something that looked like a credential",
  state: "it reported something a sign-in never reports",
} as const);
export type SigninRefusal = keyof typeof SIGNIN_REFUSALS;

/**
 * A URL parameter or fragment key named like a credential, anywhere in its name (so a
 * suffixed or prefixed one too: `refresh_token_x`, `x_api_key`).
 */
const CREDENTIAL_PARAM = /token|secret|passw|api_?key|credential|session/i;
/**
 * The least characters past which a base64url part reads as a JSON Web Token's: a threshold,
 * so a short dotted word is never taken for a credential.
 */
const JWT_PART_LEAST = 8;
/** A JSON Web Token: three base64url segments, the first a JSON object's (`eyJ`). */
const JWT_PART = `[A-Za-z0-9_-]{${JWT_PART_LEAST},}`;
const JWT = new RegExp(`eyJ${JWT_PART}\\.${JWT_PART}\\.${JWT_PART}`);

/**
 * Whether `value` looks like a credential: a JSON Web Token, or, as a URL, a parameter or
 * fragment key named like one. Checked in the VM (beside the engines' own secrets' atoms)
 * and again on the trusted side.
 */
export function credentialLike(value: string): boolean {
  if (JWT.test(value)) {
    return true;
  }
  let url: URL | null = null;
  try {
    url = /^https?:\/\//.test(value) ? new URL(value) : null;
  } catch {
    url = null;
  }
  return url !== null && [...url.searchParams.keys(),
                          ...new URLSearchParams(url.hash.replace(/^#/, "")).keys()]
    .some((key) => CREDENTIAL_PARAM.test(key));
}

/**
 * A free parameter's value: RFC 3986 section 2.3's unreserved characters, so never a URL; as
 * many as the URL's own width (`SIGNIN_URL_MAX`) holds, so a vendor's signed state is one.
 */
const UNRESERVED = /^[A-Za-z0-9._~-]+$/;

/**
 * Why a sign-in's prompt is not the record's own shape (a `SigninRefusal`), or null. The URL:
 * visible ASCII at most `SIGNIN_URL_MAX`, matching the record's `url_pattern` whole,
 * `https` on one of the record's `url.hosts` that is among its login hosts, no user,
 * password, port or fragment, its path the record's `url.path` exactly, each of the
 * record's `url.params` present with exactly its value (or one of its values), the record's
 * `url.free` parameters each at most once with an unreserved value (a state, a PKCE
 * challenge, a user code: never a URL, so no redirect chain), and no other parameter (so no
 * other OAuth client's page). The code: a device code's characters, at most
 * `SIGNIN_CODE_MAX`. Neither credential-shaped (`credentialLike`). Each by the login a runner
 * at `place` runs (`loginAt`). Checked where the prompt is read (the sandbox's VM, a device's
 * runner) before it leaves, and again before the owner sees it (the owner's object; the
 * desktop app, before it opens the page).
 */
export function signinShape(rec: SourceRecord, place: EnginePlace, url: string | null,
                            code: string | null): SigninRefusal | null {
  const cli = rec.cli;
  if (cli === undefined || cli.login === undefined) {
    return "state";
  }
  const login = loginAt(cli.login, place);
  if (url !== null) {
    if (url.length > SIGNIN_URL_MAX || !/^[\x21-\x7e]+$/.test(url)) {
      return "url";
    }
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return "url";
    }
    const whole = new RegExp(login.url_pattern).exec(url);
    if (whole === null || whole[1] !== url || parsed.protocol !== "https:"
        || parsed.username !== "" || parsed.password !== "" || parsed.port !== ""
        || parsed.hash !== "" || url.includes("#")
        || !cli.hosts.login.includes(parsed.hostname)
        || !login.url.hosts.includes(parsed.hostname) || parsed.pathname !== login.url.path) {
      return "url";
    }
    const seen = new Set<string>();
    for (const [key, value] of parsed.searchParams) {
      if (seen.has(key)) {
        return "url";
      }
      seen.add(key);
      const pinned = login.url.params[key];
      if (pinned !== undefined ? ![pinned].flat().includes(value)
          : !login.url.free.includes(key) || !UNRESERVED.test(value)) {
        return "url";
      }
    }
    if (Object.keys(login.url.params).some((key) => !seen.has(key))) {
      return "url";
    }
    // A pinned parameter holds the record's own value, so only the rest could carry a
    // credential (Codex's browser page pins `id_token_add_organizations=true`).
    const unpinned = new URL(parsed);
    for (const key of Object.keys(login.url.params)) {
      unpinned.searchParams.delete(key);
    }
    if (credentialLike(unpinned.href)) {
      return "credential";
    }
  }
  // A device code: letters, digits and hyphens (RFC 8628 section 6.1), from a record that
  // shows one at all; the runner took it from the record's `code_pattern` group.
  if (code !== null) {
    if (login.code_pattern === undefined || code.length > SIGNIN_CODE_MAX
        || !/^[A-Za-z0-9-]+$/.test(code)) {
      return "code";
    }
    if (credentialLike(code)) {
      return "credential";
    }
  }
  return null;
}

/**
 * The served records whose vendor sign-in `control` switches on, sorted: each its switch
 * (`signins`), else its record's verdict on the vendor's terms for the sandbox (on only when
 * `allowed`); none with every switch off (`false`, as a `signins` that does not read serves),
 * or without a record, since a switch is never taken as on unless a record says so (the
 * owner's object with no copy kept, `owner/src/signins.ts` `switchedOn`; the doors' list on
 * any read but a fresh one, `doors/src/app.ts`).
 */
export function signinsOn(sources: Sources, control: Control | null): string[] {
  const switches = control === null ? false : control.signins;
  return switches === false ? [] : sources.ids().filter((id) => {
    const login = sources.get(id)!.cli?.login;
    return login !== undefined
      && (switches?.[id] ?? login.use.sandbox.verdict === "allowed");
  }).sort();
}
