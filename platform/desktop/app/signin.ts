/**
 * The desktop app's sign-in: the platform's own one (the doors' authorization server, whose
 * upstream is AuthKit), as a native app does it (RFC 8252). The owner signs in in their own
 * browser, never in a window of ours (§8.12), which keeps their password manager and the
 * sign-ins they already hold; the browser returns to a loopback redirect on a port this app
 * listens on for that sign-in alone (§7.3), with PKCE S256 and a state of its own. The
 * client is the desktop app's first-party document on the doors (`DESKTOP_CLIENT`), so the
 * token is for the owner's own surface (`APP_RESOURCE`), the one the owner's web app holds.
 *
 * Every request goes through Chromium's network stack (`net.fetch`), so the owner's system
 * proxy and certificate store apply as their browser's do.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { net, shell } from "electron";

import {
  APP_RESOURCE, DESKTOP_CLIENT, DESKTOP_REDIRECT, ORIGIN,
} from "../../contract/src/identity.ts";

/** What a sign-in, or a renewal, leaves the app holding. */
export interface Tokens {
  readonly access_token: string;
  readonly refresh_token: string;
}

/** A sign-in under way: its end, and the owner's way to stop waiting for it. */
export interface Signing {
  readonly done: Promise<Tokens>;
  cancel(): void;
}

/** A sign-in that did not finish, in words the window shows as they are. */
export class SignInFailed extends Error {
  override readonly name: string = "SignInFailed";
}

/**
 * A sign-in the doors no longer know: its refresh token revoked, expired or spent, which the
 * token endpoint answers `invalid_grant` (RFC 6749 §5.2). Any other refusal (a `5xx`, a `429`,
 * the maintenance gate's `503`) leaves the grant as it was.
 */
export class SignInEnded extends SignInFailed {
  override readonly name = "SignInEnded";
}

const TOKEN_URL = `${ORIGIN}/oauth/token`;
const RETURN_PATH = new URL(DESKTOP_REDIRECT).pathname;

function random(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

/** The page the owner's browser shows at the loopback: plain text, nothing to run. */
function page(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8",
                               "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                               "Content-Security-Policy": "default-src 'none'" });
  response.end(text);
}

/**
 * The doors' answer as JSON, or null when it is not JSON: a page an edge in front of the doors
 * gave in their place (an HTML `502` or `504`), whose words are its status alone.
 */
export async function json(answer: Response): Promise<Record<string, unknown> | null> {
  const type = (answer.headers.get("Content-Type") ?? "").split(";")[0]!.trim().toLowerCase();
  return type === "application/json" ? await answer.json() as Record<string, unknown> : null;
}

/** A token endpoint's answer, or why it refused, in the doors' own words. */
async function tokens(form: Record<string, string>): Promise<Tokens> {
  const answer = await net.fetch(TOKEN_URL, {
    method: "POST", body: new URLSearchParams({ ...form, client_id: DESKTOP_CLIENT }),
    headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const body = await json(answer) ?? {};
  if (!answer.ok || typeof body["access_token"] !== "string"
      || typeof body["refresh_token"] !== "string") {
    const said = typeof body["error_description"] === "string" ? body["error_description"]
      : typeof body["error"] === "string" ? body["error"] : `status ${answer.status}`;
    const Failure = body["error"] === "invalid_grant" ? SignInEnded : SignInFailed;
    throw new Failure(`TinyAssets refused the sign-in: ${said}.`);
  }
  return { access_token: body["access_token"], refresh_token: body["refresh_token"] };
}

/** A renewal of the owner's sign-in with the refresh token it holds. */
export function renew(refreshToken: string): Promise<Tokens> {
  return tokens({ grant_type: "refresh_token", refresh_token: refreshToken });
}

/**
 * Begin a sign-in: listen on a loopback port the system picks, open the owner's browser at
 * the doors' `/authorize`, and take the one answer that carries this sign-in's state. A
 * request without it (another page on this computer guessing the port) is answered and
 * ignored; the sign-in still waits for the owner's own.
 */
export function begin(): Signing {
  const verifier = random(32);
  const state = random(16);
  let settle: { resolve(code: string): void; reject(error: Error): void } | undefined;
  const code = new Promise<string>((resolve, reject) => {
    settle = { resolve, reject };
  });
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method !== "GET" || url.pathname !== RETURN_PATH) {
      page(response, 404, "Not found.");
      return;
    }
    const query = url.searchParams;
    // RFC 9207: an answer naming an issuer must name ours.
    if (query.get("state") !== state
        || (query.get("iss") !== null && query.get("iss") !== ORIGIN)) {
      page(response, 400, "This sign-in was not started by TinyAssets on this computer.");
      return;
    }
    const error = query.get("error");
    const given = query.get("code");
    if (error !== null || given === null) {
      const said = query.get("error_description") ?? error ?? "no code came back";
      page(response, 400, `The sign-in did not finish: ${said}. Go back to TinyAssets to try again.`);
      settle!.reject(new SignInFailed(`The sign-in did not finish: ${said}.`));
      return;
    }
    page(response, 200, "You are signed in to TinyAssets on this computer. You can close this tab.");
    settle!.resolve(given);
  });
  const listening = new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("the loopback listener has no port"));
        return;
      }
      resolve(address.port);
    });
  });
  const done = (async () => {
    try {
      const port = await listening;
      const redirect = new URL(DESKTOP_REDIRECT);
      redirect.port = String(port);
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      const query = new URLSearchParams({
        response_type: "code", client_id: DESKTOP_CLIENT, redirect_uri: redirect.href, state,
        code_challenge: challenge, code_challenge_method: "S256", resource: APP_RESOURCE });
      try {
        await shell.openExternal(`${ORIGIN}/authorize?${query}`);
      } catch {
        throw new SignInFailed("Your browser could not be opened. Check your default browser " +
                               "and try again.");
      }
      return await tokens({ grant_type: "authorization_code", code: await code,
                            redirect_uri: redirect.href, code_verifier: verifier,
                            resource: APP_RESOURCE });
    } finally {
      server.close();
      server.closeAllConnections();
    }
  })();
  return {
    done,
    cancel: () => settle!.reject(new SignInFailed("The sign-in was cancelled.")),
  };
}
