/**
 * The authorization endpoint and the upstream callback (research §1.5, §8; checklist 4,
 * 5, 17). All on the doors' host:
 *
 * 1. `GET /authorize` must be a top-level navigation, or it is refused `403`. The
 *    provider validates the request (client, exact redirect URI, resource, S256 PKCE).
 * 2. An outside client gets the consent page. Consent is never remembered: no approval
 *    cookie is written or read, so every authorization shows it, the first one after a
 *    revoke included, and only the owner's own consent brings a revoked client back.
 *    The owner's own apps (`firstPartyClient`) are ours, so they go straight on.
 * 3. On approval, the upstream sign-in, with our own PKCE verifier kept in the
 *    provider's browser-bound, single-use upstream record and `max_age=0`, which forces a
 *    fresh sign-in, so the sign-in's time is always fresh, and after any revoke the owner
 *    made before.
 * 4. At the callback: the provider recovers the request in the same browser only, the
 *    upstream verifies the sign-in, and the doors take it only when at most 600 s old. A
 *    failed verification is a `502` naming the check, logged the same.
 * 5. The owner directory's record of the owner (`o:`): an erased owner is refused (and its
 *    identity's deletion tried again), whatever the issuer still says.
 * 6. The platform gates: an outside client's authorization is outside work (the kill
 *    switch and the maintenance gate); the owner's own sign-in, the maintenance gate.
 * 7. Sign-up: an owner the directory has no record of is admitted by the platform, its
 *    explicit admit (`bindPlatformFor`, `admissionSet`), and then recorded; a fresh object
 *    is pending until then and refuses every door (`owner/src/admission.ts`).
 * 8. An outside client: the grant, its props holding the sign-in's time. A first-party
 *    app: the grant, and when its redirect is on the one public origin (the owner's web
 *    app, `sessionLandsAt`), `sessionOpen` at the sign-in's time and the session cookie set
 *    on the redirect.
 *
 * No number of ours bounds a sign-in. A metadata document the provider
 * fetches for a `client_id` is bounded by the provider itself: public https URLs only,
 * 5 KiB, 10 s, one fetch out for one request in.
 *
 * A resource and its clients never cross: a token for `/app` goes only to a first-party
 * client, and a first-party client never gets one for `/mcp`. An outside client may not
 * name a redirect on our own origin, however it registered. The consent POST is a form
 * of at most 4 KiB.
 */
import {
  AuthorizationError, type AuthRequest, authorizationErrorRedirect, CimdFetchError,
  type ConsentDescription, type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";

import {
  type AppProps, bindPlatformFor, bindSignIn, type McpProps, mcpOrigin, ownerOf,
} from "./binder";
import { type Vendor, vendorOf } from "../../contract/src/apps";
import { sha256 } from "../../contract/src/digest";
import { hand } from "../../contract/src/handed";
import { AUTHORIZE_BODY_MAX } from "../../contract/src/limits";
import {
  CLOCK_MARGIN_S, firstPartyClient, now, SCOPES,
} from "./config";
import type { DoorsEnv } from "./env";
import {
  APP_RESOURCE, MCP_RESOURCE, UPSTREAM_CALLBACK, ZONE,
} from "../../contract/src/identity";
import { navigation } from "../../contract/src/navigation";
import { SIGN_IN_MAX_AGE_S, STALE_SIGN_IN } from "../../contract/src/signin";
import { outsideRead, ownerRead } from "./control";
import { requireFresh } from "../../contract/src/control";
import { putOwner, readOwner } from "../../contract/src/owner-record";
import { Refusal } from "../../contract/src/refusal";
import { authorizationServer } from "./oauth";
import { answered, asRedirect } from "./refused";
import { replaceInstallation } from "./revoke";
import { boundedText, mediaType, plain, randomToken, redirect, TOO_LARGE } from "./kit";
import { sessionCookie, sessionLandsAt } from "./session";
import { type SignIn, type Upstream, upstreamOf } from "./upstream";

interface Verifier {
  readonly verifier: string;
}

const escape = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function granted(scope: readonly string[]): string[] {
  return scope.filter((s) => SCOPES.includes(s));
}

/** The most characters of the upstream's own words a refusal carries. */
const UPSTREAM_SAID_MAX = 300;

/**
 * The upstream's refusal of a sign-in in its own words, `error` and then its
 * `error_description`: control characters made spaces, cut to `UPSTREAM_SAID_MAX`.
 */
function upstreamSaid(error: string, description: string | null): string {
  const text = description === null || description === "" ? error : `${error}: ${description}`;
  return text.replace(/\p{C}/gu, " ").slice(0, UPSTREAM_SAID_MAX);
}

/**
 * Whether a redirect URI is on one of our hosts: the apex or any subdomain, as DNS names
 * them, so a fully qualified spelling with its trailing dot (`tinyassets.io.`) is ours
 * too. The URL parser has already lowercased the host, dropped the port, decoded `%2e`
 * and turned a homoglyph into punycode, so only the dot is left to strip.
 */
export function ours(redirectUri: string): boolean {
  const host = new URL(redirectUri).hostname.replace(/\.$/, "");
  return host === ZONE || host.endsWith(`.${ZONE}`);
}

function firstParty(request: AuthRequest): boolean {
  return firstPartyClient(request.clientId);
}

/** The consent page: every client-supplied string escaped, framing refused by its headers. */
function consentPage(details: ConsentDescription, handle: string): string {
  const name = escape(details.clientName);
  const origin = details.clientDomain !== undefined
    ? `Published by <strong>${escape(details.clientDomain)}</strong>.`
    : "This app registered itself; its name is not verified.";
  const loopback = details.redirectIsLoopback
    ? "<p><strong>This sends access to an app on your computer.</strong> Continue only if " +
      "you just started signing in from it.</p>"
    : "";
  return `<!doctype html>
<meta charset="utf-8">
<title>Connect ${name} to TinyAssets</title>
<h1>Allow ${name} to use your TinyAssets account?</h1>
<p>${origin} Access will be sent to <strong>${escape(details.redirectHost)}</strong>.</p>
${loopback}
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <p><button name="decision" value="approve">Allow</button>
     <button name="decision" value="deny">Deny</button></p>
</form>`;
}

/** Start the configured upstream sign-in for an approved request. */
async function signIn(oauth: OAuthHelpers, env: DoorsEnv, request: AuthRequest,
                      headers?: Headers): Promise<Response> {
  const verifier = randomToken(32);
  const challenge = sha256(verifier).toString("base64url");
  const data: Verifier = { verifier };
  const started = await oauth.beginUpstream(request, headers === undefined ? { data }
                                                                           : { data, headers });
  const location = upstreamOf(env).authorizeUrl({
    state: started.state, code_challenge: challenge, redirect_uri: UPSTREAM_CALLBACK });
  return redirect(location, started.headers);
}

/** A failure the provider types: redirect when the client is validated, else render it. */
function failed(error: unknown): Response {
  if (error instanceof AuthorizationError && error.redirectTo !== undefined) {
    return redirect(error.redirectTo);
  }
  if (error instanceof AuthorizationError) {
    return plain(400, error.description);
  }
  if (error instanceof CimdFetchError) {
    return plain(400, "This app could not be verified.");
  }
  throw error;
}

/** `GET` and `POST /authorize`. */
export async function authorize(request: Request, env: DoorsEnv): Promise<Response> {
  const oauth = authorizationServer(env).getOAuthApi(env);
  try {
    if (request.method === "GET") {
      if (!navigation(request)) {
        return plain(403, "Open this page in your browser to sign in.");
      }
      const parsed = await oauth.parseAuthRequest(request);
      const forApp = parsed.resource === APP_RESOURCE;
      if (forApp !== firstParty(parsed)
          || (parsed.resource !== APP_RESOURCE && parsed.resource !== MCP_RESOURCE)) {
        return redirect(authorizationErrorRedirect(parsed, "access_denied"));
      }
      // Only our own app is sent access on our own hosts (`tinyassets.io` and every
      // subdomain, `mcp.` among them): an outside client naming a redirect there (a CIMD
      // document or a registration may) would have the consent page say the access goes
      // to TinyAssets.
      if (!forApp && ours(parsed.redirectUri)) {
        return plain(400, "This app may not send access to TinyAssets itself.");
      }
      if (forApp) {
        return await signIn(oauth, env, parsed);
      }
      const details = await oauth.describeConsent(parsed);
      const consent = await oauth.beginConsent(parsed);
      consent.headers.set("Content-Type", "text/html; charset=utf-8");
      return new Response(consentPage(details, consent.handle), { headers: consent.headers });
    }
    if (request.method === "POST") {
      // The consent form, and nothing larger: the provider reads only the binding
      // cookie from the request, so its body is ours to read once.
      if (mediaType(request) !== "application/x-www-form-urlencoded") {
        return plain(415, "The consent form is posted as a form.");
      }
      const body = await boundedText(request, AUTHORIZE_BODY_MAX);
      if (body === null) {
        return plain(413, TOO_LARGE);
      }
      const form = new URLSearchParams(body);
      const handle = form.get("handle") ?? "";
      if (form.get("decision") !== "approve") {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      // No `remember`: the approval is this authorization's alone. The grant's scopes
      // are cut to the catalogue when it is made.
      const approved = await oauth.approveConsent(request, handle);
      return await signIn(oauth, env, approved.request, approved.headers);
    }
    return plain(405, "method not allowed");
  } catch (error) {
    return failed(error);
  }
}

/**
 * The platform's explicit admit of an owner, at sign-up and by the operator (`operator.ts`):
 * the owner's object first (a fresh one is pending), then the directory's record, so a
 * failure between them admits it again at the next sign-in (the admit is idempotent) and a
 * record never names an owner its object did not admit; the object's admission. An owner
 * marked erasing, or erased, is refused by its object, and never admitted again. An owner the
 * directory records whose object is pending lost its object's state (or is wiped for a
 * restore): it is refused, since admitted afresh it would take a new namespace while its old
 * one, never adopted, outlived its erasure (`r8-erased-orphans.md`); a restore admits it.
 */
export async function admit(env: DoorsEnv, owner: string): Promise<{ readonly state: string }> {
  const platform = bindPlatformFor(env, owner);
  if (await readOwner(env, owner) !== null
      && (await platform.stub.ownerState(platform.binding)).state === "pending") {
    throw new Refusal("refused", "the platform admitted this owner before and its object is " +
                                 "pending: its state was lost, so it is restored (mode " +
                                 "restore), never admitted afresh");
  }
  const admission = await platform.stub.admissionSet(platform.binding,
                                                      hand("admission_admit", { admit: true }));
  if (admission.state === "pending") {
    throw new Error("the platform's admit left the owner pending");
  }
  await putOwner(env, owner, { s: "admitted", t: now() });
  return admission;
}

/**
 * An erased owner's sign-in: refused, and its identity's deletion at the issuer tried again
 * (the erasure tried it first; a failure there leaves the identity, which this finishes).
 */
async function erasedSignIn(upstream: Upstream, env: DoorsEnv, signedIn: SignIn):
    Promise<void> {
  if (signedIn.issuer !== env.OWNER_ISSUER) {
    return;  // no deletion is wired for a foreign issuer (none is listed)
  }
  try {
    await upstream.forget(signedIn.subject);
  } catch {
    console.error("an erased owner's identity deletion failed again");  // no ids
  }
}

/**
 * Which vendor a signing-in client is (`apps.ts`): a CIMD client by its document's host,
 * which the provider fetched, verified only when every redirect it registered is that app's;
 * any other by the name it registered, which only it vouches for. Recorded in the grant's
 * props, and by the owner's object at the client's first call, so every agent can tell
 * which of the owner's apps are connected.
 */
async function signedInVendor(oauth: OAuthHelpers, clientId: string, redirectUri: string):
    Promise<Vendor | null> {
  let client: Awaited<ReturnType<OAuthHelpers["lookupClient"]>>;
  try {
    client = await oauth.lookupClient(clientId);
  } catch (error) {
    if (!(error instanceof CimdFetchError)) {
      throw error;
    }
    // The document fetched at /authorize is gone now: only this sign-in's redirect is known,
    // which the provider checked against it then.
    client = null;
  }
  // Every redirect the client registered, the one this sign-in sends access to among them.
  const redirects = [...new Set([...(client?.redirectUris ?? []), redirectUri])];
  return vendorOf(clientId, clientId.startsWith("https://") ? null : client?.clientName ?? null,
                  redirects);
}

/** `GET /oauth/upstream/callback`: the verified sign-in becomes the grant. */
export async function callback(request: Request, env: DoorsEnv): Promise<Response> {
  const oauth = authorizationServer(env).getOAuthApi(env);
  let resumed: Awaited<ReturnType<typeof oauth.finishUpstream<Verifier>>>;
  try {
    resumed = await oauth.finishUpstream<Verifier>(request);
  } catch (error) {
    return failed(error);
  }
  const upstream = upstreamOf(env);
  const { request: original, data, headers } = resumed;
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  const upstreamError = params.get("error");
  if (upstreamError !== null || code === null) {
    // The upstream's own words (OAuth's `error` and `error_description`, which name what it
    // refused, never a token), to the client's page and the Worker's log alike.
    const said = upstreamError === null ? "it returned no code"
      : upstreamSaid(upstreamError, params.get("error_description"));
    console.error(`the upstream sign-in failed: ${said}`);
    return redirect(authorizationErrorRedirect(original, "access_denied",
                                               `the sign-in was refused: ${said}`), headers);
  }
  let signedIn: SignIn;
  try {
    signedIn = await upstream.finish({ code, code_verifier: data.verifier,
                                       redirect_uri: UPSTREAM_CALLBACK });
  } catch (error) {
    // The check that failed, by name, on the page and in the Worker's log: an upstream's
    // message names a check or a status, never a token or a secret (`upstream.ts`).
    const reason = error instanceof Error ? error.message : "the upstream sign-in failed";
    console.error(`the upstream sign-in failed: ${reason}`);
    return plain(502, `The sign-in could not be completed: ${reason}.`, headers);
  }
  const at = now();
  if (signedIn.authenticated_at < at - SIGN_IN_MAX_AGE_S
      || signedIn.authenticated_at > at + CLOCK_MARGIN_S) {
    return redirect(authorizationErrorRedirect(original, "access_denied", STALE_SIGN_IN),
                    headers);
  }
  return answered(asRedirect(original, headers), () => granting(env, oauth, upstream,
                                                                 original, headers, signedIn));
}

/**
 * A verified sign-in's grant: the erased owner refused, the platform gate its client needs,
 * a new owner admitted, then the grant (and, for the owner's web app, its session). A
 * refusal on the way is the client's redirect (`asRedirect`).
 */
async function granting(env: DoorsEnv, oauth: OAuthHelpers, upstream: Upstream,
                        original: AuthRequest, headers: Headers, signedIn: SignIn):
    Promise<Response> {
  const owner = await ownerOf(env, signedIn.issuer, signedIn.subject);
  const record = await readOwner(env, owner);
  if (record?.s === "erased") {
    await erasedSignIn(upstream, env, signedIn);
    throw new Refusal("owner_erased");
  }
  const scope = granted(original.scope);
  if (original.resource === MCP_RESOURCE && !firstParty(original)) {
    requireFresh(await outsideRead(env, owner), "authorization");
    if (record === null) {
      await admit(env, owner);
    }
    const props: McpProps = {
      kind: "mcp", owner, ...mcpOrigin(original.clientId, original.redirectUri),
      source_ref: original.clientId, authenticated_at: signedIn.authenticated_at,
      vendor: await signedInVendor(oauth, original.clientId, original.redirectUri),
    };
    // A re-authorization replaces the client's earlier grant from the same installation,
    // so one installation's sign-in never revokes another's and stale grants never pile
    // up. The provider's default does it per exact redirect URI for a CIMD client; a
    // loopback client's port changes per sign-in, so its earlier grants from any port of
    // the same installation go first.
    await replaceInstallation(env, owner, original.clientId, original.redirectUri);
    const { redirectTo } = await oauth.completeAuthorization({
      request: original, userId: owner, metadata: {}, scope, props });
    return redirect(redirectTo, headers);
  }
  if (original.resource === APP_RESOURCE && firstParty(original)) {
    const gate = await ownerRead(env, owner);
    if (record === null) {
      requireFresh(gate, "admit");
      await admit(env, owner);
    }
    let session: string | null = null;
    if (sessionLandsAt(original.redirectUri)) {
      const { binding, stub } = await bindSignIn(env, signedIn);
      ({ session } = await stub.sessionOpen(binding));
    }
    const props: AppProps = { kind: "app", owner };
    // Each device keeps its own grant: the app on a phone and in a browser stay signed in
    // together, and sign-out revokes the presented token's grant alone (`app.ts`).
    const { redirectTo } = await oauth.completeAuthorization({
      request: original, userId: owner, metadata: {}, scope, props,
      revokeExistingGrants: false });
    if (session !== null) {
      headers.append("Set-Cookie", sessionCookie(session));
    }
    return redirect(redirectTo, headers);
  }
  throw new Error("an authorization's resource and client crossed after consent");
}
