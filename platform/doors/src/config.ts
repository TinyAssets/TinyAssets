/**
 * The doors Worker's fixed facts: the public identity's paths, the OAuth issuer and resources,
 * the first-party clients and token lifetimes, and the readers of its vars (`env.ts` types
 * its bindings).
 *
 * The public identity is the contract's `identity.json`, its one copy, which the deploy kit
 * (`deploy/facts.ts`) and the plugins (`plugins/build.mjs`) read too: `zone`, ours and the
 * site's; `host`, the public origin's, the zone or one name under it; `routes`, the route
 * patterns the doors take on the host, each from the origin; the MCP door (`mcp`); where a
 * sign-in starts and where the upstream returns it (`signin`); the doors' own apps' client
 * documents and redirects, the owner's web app's and the desktop app's, and their resource
 * (`first_party`); where a model source's OAuth flow returns
 * (`connect_callback`) and the app's page that finishes it (`connected`); the public page
 * that says how to add TinyAssets to each AI app (`apps_page`); E2B's lifecycle
 * webhook (`hook`). The URLs the deploy kit reads too are the contract's
 * (`contract/src/identity.ts`), `ZONE` and `HOST` among them. The egress host, the sandbox's
 * door and a custom domain of this Worker, is `contract/egress.json`'s, read as
 * `contract/src/egress.ts` `EGRESS_HOST`, which the sandbox template's runner is built from.
 */
import identity from "../../contract/identity.json" with { type: "json" };
import {
  DESKTOP_CLIENT, DESKTOP_REDIRECT, ORIGIN, WEB_CLIENT, WEB_REDIRECT,
} from "../../contract/src/identity";

import type { DoorsEnv } from "./env";

// Each fact of the identity is read as text (a template), so this module holds strings
// alone, never the shared file object (`ci/kit/module-state.ts`).
/** The authorization server's RFC 8414 issuer: our own, not the identity vendor's. */
export const ISSUER = ORIGIN;
/** The MCP door's path. */
export const MCP_PATH = `${identity.mcp}`;
/** Where a sign-in starts. */
export const AUTHORIZE_PATH = `${identity.signin.authorize}`;
/** Where the upstream sign-in returns the browser. */
export const UPSTREAM_CALLBACK_PATH = `${identity.signin.callback}`;
/** E2B's sandbox lifecycle webhook's path (`e2b-hooks.ts`). */
export const E2B_HOOK_PATH = `${identity.hook}`;
/**
 * Where a model source's OAuth flow returns the browser (`connect.ts`). A key-exchange
 * source, which sends no `state`, returns to it with the flow's state as one more path
 * segment.
 */
export const CONNECT_CALLBACK_PATH = `${identity.connect_callback}`;
export const CONNECT_CALLBACK = `${ORIGIN}${CONNECT_CALLBACK_PATH}`;
/** The owner app's pages (`pages.ts`): the app, the sign-in's return and a connect's end. */
export const APP_PATH = `${identity.first_party.resource}`;
export const SIGNED_IN_PATH = `${identity.first_party.clients.web.redirect}`;
export const CONNECTED_PATH = `${identity.connected}`;
/** The public page that says how to add TinyAssets to each AI app (`pages.ts` `appsPage`). */
export const APPS_PAGE_PATH = `${identity.apps_page}`;
/**
 * The owner app's page that finishes a connect: the callback hands it the code and
 * state in the URL fragment, which no server sees, and the page posts them back with the
 * owner's token and session (the callback's navigation carries neither).
 */
export const CONNECTED_PAGE = `${ORIGIN}${CONNECTED_PATH}`;
/**
 * The first-party clients, each its CIMD URL on our own origin and its one redirect: the
 * owner's web app and the desktop app. They are the only clients a token for `APP_RESOURCE` is
 * issued to or accepted from, so the list needs no registry row and no config value.
 */
export const FIRST_PARTY_REDIRECTS: Readonly<Record<string, string>> = Object.freeze({
  [WEB_CLIENT]: WEB_REDIRECT, [DESKTOP_CLIENT]: DESKTOP_REDIRECT });

/** Whether `clientId` is a first-party client (`FIRST_PARTY_REDIRECTS`). */
export function firstPartyClient(clientId: string): boolean {
  return Object.hasOwn(FIRST_PARTY_REDIRECTS, clientId);
}
/** Scopes the authorization server grants. Authority is the owner object's grant rows. */
export const SCOPES: readonly string[] = Object.freeze(["offline_access"]);

/** Token lifetimes (research §1.4): the grant slides while used; the fence never moves. */
export const ACCESS_TOKEN_TTL_S = 3_600;
export const REFRESH_TOKEN_TTL_S = 30 * 86_400;

/** How far a token's times may run from the clock. */
export const CLOCK_MARGIN_S = 5;

/**
 * `OWNER_ISSUER` and `UPSTREAM` until the deploy writes them: AuthKit's production issuer,
 * and its endpoints from AuthKit's live discovery (`deploy/`).
 */
export const NOT_CONFIGURED = "not-configured";

/** The inbound door's path: `/hooks/inbound/<token>`, one segment (`inbound.ts`). */
export const INBOUND_PATH = "/hooks/inbound/";
/**
 * A secret a data record names (a shared app's signing secret, `shared-apps.json`), or
 * null when the Worker holds none: its door then refuses loudly, never a guess.
 */
export function namedSecret(env: DoorsEnv, name: string): string | null {
  const value = (env as unknown as Record<string, unknown>)[name];
  return typeof value === "string" && value !== "" ? value : null;
}

const ISSUER_URL = /^https:\/\/[^\s]+$/;

/** The owner issuer, an https URL; unset, every sign-in fails loudly. */
export function ownerIssuer(env: DoorsEnv): string {
  const issuer = env.OWNER_ISSUER;
  if (issuer === NOT_CONFIGURED) {
    throw new Error("OWNER_ISSUER is not configured");
  }
  if (typeof issuer !== "string" || !ISSUER_URL.test(issuer)) {
    throw new Error("OWNER_ISSUER is an https issuer URL");
  }
  return issuer;
}

/** The listed foreign issuers: distinct https URLs, none of them the owner issuer. */
export function foreignIssuers(env: DoorsEnv): readonly string[] {
  let listed: unknown;
  try {
    listed = JSON.parse(env.FOREIGN_ISSUERS);
  } catch {
    listed = null;
  }
  if (!Array.isArray(listed) || listed.some((i) => typeof i !== "string" || !ISSUER_URL.test(i))
      || new Set(listed).size !== listed.length || listed.includes(env.OWNER_ISSUER)) {
    throw new Error("FOREIGN_ISSUERS is a JSON array of distinct https issuers, " +
                    "never the owner issuer");
  }
  return listed as string[];
}

/** Whether the deprecated DCR fallback is on. Anything but the two spellings is a config bug. */
export function dcrEnabled(env: DoorsEnv): boolean {
  if (env.DCR_ENABLED === "true") {
    return true;
  }
  if (env.DCR_ENABLED === "false") {
    return false;
  }
  throw new Error("DCR_ENABLED is \"true\" or \"false\"");
}

/** Whole seconds, as the owner object counts them. */
export function now(): number {
  return Math.floor(Date.now() / 1000);
}
