/**
 * The AI apps an owner may connect (`apps.json`, data):
 * which vendor a signed-in client is, how each vendor's client registers with our sign-in,
 * and each app's connect step. No code here names a vendor.
 *
 * - **Who a client is** (`vendorOf`), at sign-in: a Client ID Metadata Document's client id
 *   is its URL, which the authorization server fetched; it names the vendor **verified** only
 *   when that host is the app's and every redirect the document registered is one of the
 *   app's own (`match.redirects`), so a document a stranger publishes on a vendor's host
 *   that sends access elsewhere is not the vendor's. Any other client
 *   (registered, dynamically or by us) is known only by its self-declared name, a word of
 *   which names the vendor **unverified**. A client matching no app is no vendor (null).
 * - **Dynamic registration** (`registrationRefusal`): the founder's ruling (2026-11-04)
 *   allows it for the vendors that offer no CIMD, as data (`registration: "dcr"`), the one
 *   pre-login exception to no anonymous traffic. With `DCR_ENABLED` on, a registration is
 *   taken only when its `client_name` names a `dcr` app and every one of its `redirect_uris`
 *   is that app's: an approval under a vendor's name sends codes only to that
 *   vendor. A `dcr` app with no redirects recorded has dynamic registration off.
 * - **Key** (`registration: "key"`): an app whose client never signs in and reaches the door
 *   by an API key the owner makes for it; the mint names the app (`keyMint`'s `app`), which
 *   files the key's grant under it (`owner/src/grants.ts` `apps`). Nothing of it is matched at
 *   a sign-in, so its `match` is empty.
 * - **Connect** (`connectUrl`): the app's anchor on the connect page (`identity.ts`
 *   `APPS_PAGE`), which the doors build from this file and serve on their own host
 *   (`doors/src/pages.ts` `appsPage`), so it shows that host's MCP door and the current steps;
 *   agents hand the link, never copied steps.
 * - **Cuts** (`cutsPassed`): where a vendor documents that one of its surfaces cuts a
 *   server's MCP instructions, how many characters it keeps, from the vendor's page
 *   (`record-instructions.md`).
 *
 * `checkedApps` holds the file to its shape, loudly, wherever it is read.
 */
import raw from "../apps.json" with { type: "json" };

import { keyed } from "./checks.ts";
import { APPS_PAGE, MCP_RESOURCE } from "./identity.ts";

export interface AppConnect {
  /** A deep link where the vendor has one. */
  readonly link?: string;
  /** The sentence the user sends where connecting is a chat act. */
  readonly say?: string;
  /** Short UI steps, in plain words. */
  readonly steps: readonly string[];
  /** Text to copy (a config file, terminal commands). */
  readonly code?: string;
}

/**
 * A vendor's documented cut of a server's MCP instructions on one of its surfaces: it keeps
 * the first `characters` (a JavaScript string's length, as the client's own code counts) and
 * drops the rest, read from `cite` on `read`.
 */
export interface InstructionsCut {
  readonly surface: string;
  readonly characters: number;
  readonly cite: string;
  readonly read: string;
}

export interface App {
  readonly id: string;
  readonly name: string;
  readonly surfaces: readonly string[];
  readonly registration: Registration;
  readonly match: { readonly hosts: readonly string[]; readonly names: readonly string[];
                     readonly redirects: readonly string[] };
  readonly connect: AppConnect;
  readonly source: string;
  readonly checked: string;
  /** Its surfaces' documented cuts of a server's instructions; none where none is. */
  readonly cuts: readonly InstructionsCut[];
}

/** How an app's client reaches the door: a sign-in by CIMD or by DCR, or a key. */
export type Registration = "cimd" | "dcr" | "key";

const REGISTRATIONS: readonly Registration[] = Object.freeze(["cimd", "dcr", "key"]);

export interface Apps {
  readonly apps: readonly App[];
}

/** A vendor as a sign-in knew it: an app's id, and whether its CIMD host verified it. */
export interface Vendor {
  readonly id: string;
  readonly verified: boolean;
}

/** An app's id, and a name a client's own matches it by: the platform's own file's. */
const APP_ID_CHARS = 32;
const MATCH_NAME_CHARS = 32;
const ID = new RegExp(`^(?=.{1,${APP_ID_CHARS}}$)[a-z][a-z0-9-]*$`);
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NAME = new RegExp(`^(?=.{1,${MATCH_NAME_CHARS}}$)[A-Za-z0-9][A-Za-z0-9 .-]*$`);

/** The text of a connect step, in UTF-16 units: the platform's own file's (`operator`). */
const APP_TEXT_MAX = 1024;
/** A vendor's page or link, in characters. */
const APP_URL_MAX = 2048;
/** An app's name, and a surface's. */
const APP_NAME_MAX = 80;

function text(value: unknown, what: string, max = APP_TEXT_MAX): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > max) {
    throw new Error(`apps.json: ${what} is text of at most ${max} characters`);
  }
  return value;
}

function texts(value: unknown, what: string, pattern?: RegExp): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string"
      || item.trim() === "" || (pattern !== undefined && !pattern.test(item)))) {
    throw new Error(`apps.json: ${what} is a list of ${pattern === undefined ? "texts" : pattern}`);
  }
  return Object.freeze([...value] as string[]);
}

/**
 * Where a connect step names the MCP door, the file writes `{mcp}`, never its URL, which is the
 * identity's (`MCP_RESOURCE`); in a link it stands for the URL as a query value encodes it.
 */
function withDoor(value: string, inLink: boolean): string {
  return value.replaceAll("{mcp}", inLink ? encodeURIComponent(MCP_RESOURCE) : MCP_RESOURCE);
}

function https(value: unknown, what: string): string {
  const url = new URL(text(value, what, APP_URL_MAX));
  if (url.protocol !== "https:") {
    throw new Error(`apps.json: ${what} is an https URL`);
  }
  return value as string;
}

/** A URI as a redirect compares it: a loopback redirect on no port, else as it is. */
function comparable(uri: string): URL | null {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return null;
  }
  if (loopbackRedirect(url)) {
    url.port = "";
  }
  return url;
}

const LOOPBACK: readonly string[] = Object.freeze(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether an app's redirect is a native app's loopback one, matched on any port (RFC 8252
 * §7.3). Not the binder's rule (`localOrigin`, `doors/src/binder.ts`), which names a local
 * client's installation as the OAuth provider counts loopback.
 */
function loopbackRedirect(url: URL): boolean {
  return url.protocol === "http:" && LOOPBACK.includes(url.hostname);
}

/**
 * An app's redirect patterns: each an https URI, a loopback http one (matched on any port,
 * RFC 8252 §7.3), or a custom scheme's (a native app's), with no query or fragment; one that
 * ends with `/` is a path prefix, any other is matched whole.
 */
function redirectPatterns(value: unknown, id: string): readonly string[] {
  const patterns = texts(value, `${id}.match.redirects`);
  for (const pattern of patterns) {
    const url = comparable(pattern);
    if (url === null || url.search !== "" || url.hash !== "" || url.host === ""
        || (url.protocol === "http:" && !loopbackRedirect(url)) || url.pathname === "") {
      throw new Error(`apps.json: ${id}.match.redirects holds https, loopback or custom ` +
                      `scheme URIs with a host and no query: ${pattern}`);
    }
  }
  return patterns;
}

/** Whether `uri` is one of `app`'s redirects. */
export function ownRedirect(app: App, uri: string): boolean {
  const url = comparable(uri);
  return url !== null && url.search === "" && url.hash === ""
    && app.match.redirects.some((pattern) => {
      const own = comparable(pattern)!;
      return own.protocol === url.protocol && own.host === url.host
        && (own.pathname.endsWith("/") ? url.pathname.startsWith(own.pathname)
                                       : url.pathname === own.pathname);
    });
}

/** An app's cuts, each on one of its surfaces, once a surface, with its page and date. */
function cutsOf(value: unknown, id: string, surfaces: readonly string[]):
    readonly InstructionsCut[] {
  if (value === undefined) {
    return Object.freeze([]);
  }
  const what = `${id}.cuts`;
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`apps.json: ${what} is a list of at least one cut, or absent`);
  }
  const cuts = value.map((cut: unknown, at): InstructionsCut => {
    if (!keyed(cut, ["surface", "characters", "cite", "read"])) {
      throw new Error(`apps.json: ${what}[${at}] has exactly surface, characters, cite and read`);
    }
    const surface = text(cut["surface"], `${what}[${at}].surface`, APP_NAME_MAX);
    if (!surfaces.includes(surface)) {
      throw new Error(`apps.json: ${what}[${at}].surface is one of ${id}'s surfaces`);
    }
    const characters = cut["characters"];
    if (typeof characters !== "number" || !Number.isSafeInteger(characters) || characters < 1) {
      throw new Error(`apps.json: ${what}[${at}].characters is a whole number from 1`);
    }
    if (!DATE.test(text(cut["read"], `${what}[${at}].read`))) {
      throw new Error(`apps.json: ${what}[${at}].read is a YYYY-MM-DD date`);
    }
    return Object.freeze({ surface, characters, cite: https(cut["cite"], `${what}[${at}].cite`),
                           read: cut["read"] as string });
  });
  if (new Set(cuts.map((cut) => cut.surface)).size !== cuts.length) {
    throw new Error(`apps.json: ${what} names each surface once`);
  }
  return Object.freeze(cuts);
}

/** The file, held to its shape: each app's every field, ids, hosts and names distinct. */
export function checkedApps(value: unknown = raw): Apps {
  if (!keyed(value, ["about", "apps"]) || !Array.isArray(value["apps"])) {
    throw new Error("apps.json: an object with exactly about and apps");
  }
  const apps = (value["apps"] as unknown[]).map((app, at): App => {
    const where = `apps[${at}]`;
    if (!keyed(app, ["id", "name", "surfaces", "registration", "match", "connect", "source",
                     "checked"], ["cuts"])) {
      throw new Error(`apps.json: ${where} has exactly id, name, surfaces, registration, ` +
                      "match, connect, source and checked, and may have cuts");
    }
    const id = text(app["id"], `${where}.id`);
    if (!ID.test(id)) {
      throw new Error(`apps.json: ${where}.id is lower-case letters, digits and -`);
    }
    const registration = app["registration"] as Registration;
    if (!REGISTRATIONS.includes(registration)) {
      throw new Error(`apps.json: ${id}.registration is ${REGISTRATIONS.join(", ")}`);
    }
    const match = app["match"];
    if (!keyed(match, ["hosts", "names", "redirects"])) {
      throw new Error(`apps.json: ${id}.match has exactly hosts, names and redirects`);
    }
    const connect = app["connect"];
    if (!keyed(connect, [], ["link", "say", "steps", "code"])) {
      throw new Error(`apps.json: ${id}.connect has link, say, steps and code only`);
    }
    if (!DATE.test(text(app["checked"], `${id}.checked`))) {
      throw new Error(`apps.json: ${id}.checked is a YYYY-MM-DD date`);
    }
    const sources = text(app["source"], `${id}.source`, APP_URL_MAX);
    if (!/^https:\/\//.test(sources)) {
      throw new Error(`apps.json: ${id}.source names the vendor page its steps were read from`);
    }
    const steps = Object.freeze(texts(connect["steps"], `${id}.connect.steps`)
      .map((step) => withDoor(step, false)));
    if (steps.length === 0) {
      throw new Error(`apps.json: ${id}.connect.steps names at least one step`);
    }
    const surfaces = texts(app["surfaces"], `${id}.surfaces`);
    const matched = Object.freeze({ hosts: texts(match["hosts"], `${id}.match.hosts`, HOST),
                                    names: texts(match["names"], `${id}.match.names`, NAME),
                                    redirects: redirectPatterns(match["redirects"], id) });
    if (registration === "key" && Object.values(matched).some((list) => list.length > 0)) {
      throw new Error(`apps.json: ${id}.match is empty: a key app never signs in`);
    }
    return Object.freeze({
      id, name: text(app["name"], `${id}.name`, APP_NAME_MAX),
      surfaces,
      registration,
      match: matched,
      connect: Object.freeze({
        ...(connect["link"] === undefined ? {}
          : { link: withDoor(https(connect["link"], `${id}.link`), true) }),
        ...(connect["say"] === undefined ? {}
          : { say: withDoor(text(connect["say"], `${id}.say`), false) }),
        steps,
        ...(connect["code"] === undefined ? {}
          : { code: withDoor(text(connect["code"], `${id}.code`), false) }),
      }),
      source: sources, checked: app["checked"] as string,
      cuts: cutsOf(app["cuts"], id, surfaces),
    });
  });
  const seen = (what: string, all: readonly string[]) => {
    if (new Set(all).size !== all.length) {
      throw new Error(`apps.json: every ${what} is one app's`);
    }
  };
  seen("id", apps.map((app) => app.id));
  seen("host", apps.flatMap((app) => app.match.hosts));
  seen("name", apps.flatMap((app) => app.match.names.map((name) => name.toLowerCase())));
  return Object.freeze({ apps: Object.freeze(apps) });
}

/** The apps, as `apps.json` holds them, checked. */
export function appList(): readonly App[] {
  return checkedApps().apps;
}

/**
 * The cuts of `apps` that `text`, told as a server's instructions, passes: each with its app,
 * and how many characters past the cut the text runs.
 */
export function cutsPassed(text: string, apps: readonly App[]):
    readonly { readonly app: App; readonly cut: InstructionsCut; readonly past: number }[] {
  return apps.flatMap((app) => app.cuts.filter((cut) => text.length > cut.characters)
    .map((cut) => ({ app, cut, past: text.length - cut.characters })));
}

/** The connect page's place for an app: its current steps. */
export function connectUrl(id: string): string {
  return `${APPS_PAGE}#${id}`;
}

/** The app a host is, or is under (`chat.example.com` is `example.com`'s). */
function byHost(host: string, apps: readonly App[]): App | null {
  const at = host.toLowerCase().replace(/\.$/, "");
  return apps.find((app) => app.match.hosts.some((h) => at === h || at.endsWith(`.${h}`)))
    ?? null;
}

/** The app a self-declared name names: one of its words, case aside. */
function byName(name: string, apps: readonly App[]): App | null {
  const words = new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w !== ""));
  return apps.find((app) => app.match.names.some((n) => {
    const parts = n.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w !== "");
    return parts.length > 0 && parts.every((part) => words.has(part));
  })) ?? null;
}

/**
 * Which vendor a signed-in client is. A Client ID Metadata Document's client (its id an https
 * URL): the app its host is under, verified only when every redirect it registered is that
 * app's (`redirects`), else that app unverified, or null under no app's host. Any
 * other client: the app a word of its self-declared name names, unverified, or null.
 */
export function vendorOf(clientId: string, clientName: string | null,
                         redirects: readonly string[] = [],
                         apps: readonly App[] = appList()): Vendor | null {
  let url: URL | null = null;
  try {
    url = new URL(clientId);
  } catch {
    url = null;
  }
  if (url !== null && url.protocol === "https:") {
    const app = byHost(url.hostname, apps);
    return app === null ? null
      : { id: app.id, verified: redirects.length > 0
                                && redirects.every((uri) => ownRedirect(app, uri)) };
  }
  const named = clientName === null ? null : byName(clientName, apps);
  return named === null ? null : { id: named.id, verified: false };
}

/** At most this many redirects, and this many characters of each text, go in the line. */
const LOGGED_REDIRECTS = 8;
const LOGGED_CHARS = 256;

/**
 * The one log line of a refused registration whose `client_name` names a `dcr` app, or null
 * for any other: its app's id, `client_name` and `redirect_uris`, the
 * client's own public metadata, cut to `LOGGED_REDIRECTS` URIs of `LOGGED_CHARS` characters
 * and escaped as JSON, no header and nothing else of the request. It is what the founder
 * reads (`wrangler tail` or the doors' Workers logs) at a vendor's first connect attempt, to
 * record its redirects. Only a name a `dcr` app's names match is logged, so anonymous
 * registrations cannot fill the logs.
 */
export function refusedRegistrationLine(metadata: Record<string, unknown>,
                                        apps: readonly App[] = appList()): string | null {
  const name = metadata["client_name"];
  const app = typeof name === "string" ? byName(name, apps) : null;
  if (app === null || app.registration !== "dcr" || typeof name !== "string") {
    return null;
  }
  const uris = Array.isArray(metadata["redirect_uris"]) ? metadata["redirect_uris"] : [];
  return `dcr_refused ${JSON.stringify({
    app: app.id, client_name: name.slice(0, LOGGED_CHARS),
    redirect_uris: uris.slice(0, LOGGED_REDIRECTS).map((uri: unknown) =>
      typeof uri === "string" ? uri.slice(0, LOGGED_CHARS) : `(${typeof uri})`),
    ...(uris.length > LOGGED_REDIRECTS ? { more: uris.length - LOGGED_REDIRECTS } : {}),
  })}`;
}

/**
 * Why a dynamic registration is refused, or null to take it: its `client_name` must name an
 * app whose client registers dynamically (`registration: "dcr"`), and every one of its
 * `redirect_uris` must be that app's; an app with none recorded takes none.
 */
export function registrationRefusal(metadata: Record<string, unknown>,
                                    apps: readonly App[] = appList()): string | null {
  const name = metadata["client_name"];
  const app = typeof name === "string" ? byName(name, apps) : null;
  if (app === null || app.registration !== "dcr") {
    return "Dynamic registration is only for the apps that offer no Client ID Metadata " +
      "Document; name the app in client_name.";
  }
  const uris = metadata["redirect_uris"];
  if (app.match.redirects.length === 0) {
    return `Dynamic registration for ${app.name} is off until its redirect URIs are recorded.`;
  }
  if (!Array.isArray(uris) || uris.length === 0
      || !uris.every((uri) => typeof uri === "string" && ownRedirect(app, uri))) {
    return `A registration named for ${app.name} sends access only to ${app.name}'s own ` +
      "redirect URIs.";
  }
  return null;
}
