/**
 * The owner app's pages: `/app` and its two return pages, served by the doors Worker from
 * its own files (`app/`, the `ASSETS` binding), on the same origin as the owner surface
 * `/app/api/*` they call. The doors, not the website's static export, serve `/app`, because
 * - the session cookie is `__Host-`, Strict, and rides only same-origin JSON posts to
 *   `/app/api` (`session.ts`), and the sign-in and connect return pages are the doors' own
 *   public paths (`identity.json`'s `first_party.redirect` and `connected`);
 * - every page here needs response headers a static host cannot set: `Referrer-Policy:
 *   no-referrer` and a strict CSP with no inline script (the export's runtime injects inline
 *   scripts), `frame-ancestors 'none'` among them;
 * - the pages and the doors they call ship in one deploy, so they never disagree.
 *
 * One more page is built here for each request rather than read from a file: the connect
 * page (`identity.json`'s `apps_page`, `appsPage`), which says how to add TinyAssets to each
 * AI app, from `apps.json` and this host's MCP door. So the stage's page names the stage's
 * door and production's names production's, and no website deploy carries a copy. Each
 * app's section is its id, the anchor its `connect_url` names (`apps.ts` `connectUrl`). It
 * is public, reads nothing of any owner and holds no script.
 *
 * Only the names below are served, each a `GET` or `HEAD`; any other path under `/app` is
 * `404`, and the assets binding is reached for nothing else (`run_worker_first`). Each
 * answer carries `HEADERS`. The pages load only this origin's own files: no third-party
 * script, style, font or image (`CSP`), and no inline script, so the return pages' own first
 * script is the first to run (it clears the code from the address bar before anything else).
 */
import { type App, appList } from "../../contract/src/apps";
import { HOST, MCP_RESOURCE } from "../../contract/src/identity";
import { APP_PATH, APPS_PAGE_PATH, CONNECTED_PATH, SIGNED_IN_PATH } from "./config";
import type { DoorsEnv } from "./env";

/** The pages, by path: each is its file. */
const PAGES: Readonly<Record<string, string>> = Object.freeze({
  [APP_PATH]: "index.html",
  [SIGNED_IN_PATH]: "signed-in.html",
  [CONNECTED_PATH]: "connected.html",
});

/** The pages' own scripts and style, under `/app/static/` (`STATIC_PREFIX`), by name. */
export const STATIC: Readonly<Record<string, string>> = Object.freeze({
  "app.js": "text/javascript; charset=utf-8",
  "api.js": "text/javascript; charset=utf-8",
  "view.js": "text/javascript; charset=utf-8",
  "signed-in.js": "text/javascript; charset=utf-8",
  "connected.js": "text/javascript; charset=utf-8",
  "app.css": "text/css; charset=utf-8",
});

export const STATIC_PREFIX = `${APP_PATH}/static/`;

/**
 * The strict CSP: this origin's own scripts, style and socket, nothing inline, nothing
 * framed, no form posts, and the DOM's script sinks closed (Trusted Types with no policy).
 */
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
  `connect-src 'self' wss://${HOST}; base-uri 'none'; form-action 'none'; ` +
  "frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";

const HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Content-Security-Policy": CSP,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cache-Control": "no-cache",
});

const HTML = "text/html; charset=utf-8";

function answer(status: number, body: BodyInit | null, type: string, extra: HeadersInit = {}):
    Response {
  return new Response(body, { status, headers: { ...HEADERS, "Content-Type": type, ...extra } });
}

/** Whether `path` is the app's: `/app` or under it, but never the owner surface. */
export function appPath(path: string): boolean {
  return path === APP_PATH || path.startsWith(`${APP_PATH}/`);
}

const ESCAPES: Readonly<Record<string, string>> = Object.freeze({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" });

/** `text` as HTML text or an attribute's value. */
function escaped(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);
}

/** "a, b and c". */
function listed(items: readonly string[]): string {
  return items.length < 2 ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]!}`;
}

/** An app's section of the connect page: its link, its steps, then the text they say is below. */
function appSection(app: App): string {
  const { link, say, steps, code } = app.connect;
  const copy = (what: string, text: string): string =>
    `<p>${what}</p>\n<pre class="copy">${escaped(text)}</pre>`;
  return [
    `<section id="${escaped(app.id)}">`,
    `<h2>${escaped(app.name)}</h2>`,
    `<p class="muted">For ${escaped(listed(app.surfaces))}.</p>`,
    ...link === undefined ? [] : [`<p><a href="${escaped(link)}" target="_blank" ` +
                                  `rel="noopener noreferrer">Open ${escaped(app.name)}</a></p>`],
    `<ol>\n${steps.map((step) => `<li>${escaped(step)}</li>`).join("\n")}\n</ol>`,
    ...say === undefined ? [] : [copy("The sentence to send:", say)],
    ...code === undefined ? [] : [copy("The text to copy:", code)],
    "</section>",
  ].join("\n");
}

/** The connect page: this host's MCP door, each app's section, then any other app's. */
function appsPage(): string {
  const apps = appList();
  const nav = [...apps.map((app) => `<a href="#${escaped(app.id)}">${escaped(app.name)}</a>`),
               `<a href="#other">Another app</a>`];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Add TinyAssets to your AI apps · TinyAssets</title>
<link rel="stylesheet" href="${STATIC_PREFIX}app.css">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
</head>
<body>
<header class="bar">
<a class="brand" href="${APP_PATH}">TinyAssets</a>
<nav aria-label="Apps">
${nav.join("\n")}
</nav>
</header>
<main>
<h1>Add TinyAssets to your AI apps</h1>
<p>Add TinyAssets once in each AI app you use, and sign in to TinyAssets when the app asks.
Then those apps share one memory, the same files and the same agents: what you tell one, the
others can find.</p>
<section id="address">
<h2>Your TinyAssets address</h2>
<p>Some apps ask for it. They may call it a server address, a server URL or a connector URL.</p>
<pre class="copy">${escaped(MCP_RESOURCE)}</pre>
</section>
${apps.map(appSection).join("\n")}
<section id="other">
<h2>Another app</h2>
<ol>
<li>If the app can add a remote MCP server (it may call it a connector, an integration or a
custom app), add one named TinyAssets with the address above.</li>
<li>Sign in to TinyAssets when the app asks.</li>
</ol>
</section>
<p class="muted"><a href="${APP_PATH}">Open the TinyAssets app</a> to see your files, agents
and connected apps.</p>
</main>
</body>
</html>
`;
}

/** The page or file for `request`, from `ASSETS` or built (`appsPage`), with the headers. */
export async function servePage(request: Request, env: DoorsEnv): Promise<Response> {
  const url = new URL(request.url);
  const built = url.pathname === APPS_PAGE_PATH;
  const page = Object.hasOwn(PAGES, url.pathname) ? PAGES[url.pathname]! : null;
  const name = url.pathname.startsWith(STATIC_PREFIX)
    ? url.pathname.slice(STATIC_PREFIX.length) : null;
  const type = name !== null && Object.hasOwn(STATIC, name) ? STATIC[name]! : null;
  const file = page ?? (type === null ? null : name);
  if (file === null && !built) {
    return answer(404, "not found", "text/plain; charset=utf-8");
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return answer(405, "method not allowed", "text/plain; charset=utf-8", { Allow: "GET, HEAD" });
  }
  if (file === null) {
    return answer(200, request.method === "HEAD" ? null : appsPage(), HTML);
  }
  const served = await env.ASSETS.fetch(new Request(new URL(`/${file}`, url.origin)));
  if (served.status !== 200) {
    // Every named file ships in `app/`: a missing one is a broken deploy, said loudly.
    throw new Error(`the app file ${file} is not in the deployed assets (${served.status})`);
  }
  return answer(200, request.method === "HEAD" ? null : served.body,
                page !== null ? HTML : type!);
}
