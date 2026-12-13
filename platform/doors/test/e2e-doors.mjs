// The doors in workerd for an end-to-end test of an app that signs in at them, the owner's web
// app (`app.e2e.mjs`) and the desktop app (`desktop/test/app.e2e.mjs`): the doors' harness
// Worker (`e2e-entry.ts`: the live sign-in against the fake AuthKit of `fake-providers.ts`, the
// test OAuth source beside the bundled records) with the real owner, gateway, codemode and
// files Workers and the fake providers, each bundled by wrangler from its own config as
// `vitest.config.ts` does (`ci/workers.ts`), and the owner's sandbox the owner suite's fake
// sandbox Worker. Each Worker is bound as production binds it: the doors' OWNER the owner
// Worker's objects, the doors' FILES the files Worker's upload entrypoint and the owner's its
// whole service, so a new owner's starter seed really writes its files.
//
// Two other hosts answer, each a top-level navigation by design (`HAND_OFF_HOSTS`): the
// identity provider (`upstream.test`, which signs the owner in at once) and the test OAuth
// source's authorization server (`auth.test`, which approves). A test's client reaches the
// doors' hosts and these over the network, at the port `mf.ready` names.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import { keyring as newKeyring, OPEN, writeControl } from "../../ci/fixtures.ts";
import { PLATFORM } from "../../ci/paths.ts";
import { tempFolder } from "../../ci/temp.ts";
import { auxiliary, fake, pool, workerConfig } from "../../ci/workers.ts";
import { DESKTOP_CLIENT, ORIGIN, WEB_CLIENT } from "../../contract/src/identity.ts";
import { AUTHKIT } from "./fake-providers.ts";

const DOORS = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The hosts the doors' sign-in reaches, the fake AuthKit's: its record's token and JWKS. */
const { token_endpoint: TOKEN_AT, jwks_uri: JWKS_AT } = JSON.parse(AUTHKIT.UPSTREAM);
const AUTHKIT_HOSTS = [TOKEN_AT, JWKS_AT].map((at) => new URL(at).hostname);
/** The first-party clients' documents, which the provider fetches from the doors themselves. */
const FIRST_PARTY = [WEB_CLIENT, DESKTOP_CLIENT];

/** The hosts a sign-in or a connect hands the browser to, each answering at once. */
export const HAND_OFF_HOSTS = Object.freeze(["upstream.test", "auth.test"]);

/**
 * The hand-off hosts' Worker: the identity provider signs `WHO` in at once, or the owner its
 * own session cookie `who` names, as a real provider signs in whoever is signed in to it (a
 * test's second owner on one computer), its code the fake AuthKit's (`fake-providers.ts`'s
 * `signInCode`), and the test source's authorization server approves (`fake-providers.ts`
 * takes `good-code`); each sends the browser back.
 */
const HAND_OFF = `
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    const back = new URL(url.searchParams.get("redirect_uri") ?? "${ORIGIN}/");
    const state = url.searchParams.get("state") ?? "";
    if (url.hostname === "upstream.test" && url.pathname === "/authorize") {
      const named = /(?:^|; )who=([^;]+)/.exec(request.headers.get("Cookie") ?? "");
      const signIn = JSON.stringify({ subject: named === null ? env.WHO : named[1],
        authenticated_at: Math.floor(Date.now() / 1000) - 5,
        challenge: url.searchParams.get("code_challenge") });
      const code = btoa(signIn).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
      back.search = new URLSearchParams({ code, state }).toString();
    } else if (url.hostname === "auth.test" && url.pathname === "/authorize") {
      back.search = new URLSearchParams({ code: "good-code", state,
                                          iss: "https://auth.test" }).toString();
    } else {
      return new Response("not found", { status: 404 });
    }
    return Response.redirect(back.href, 302);
  },
};
`;

/**
 * The doors in workerd, every door open, with `who` the owner the identity provider signs in.
 * Their storage, Miniflare's under `os.tmpdir()`, and their bundles are in the run's temp
 * folder, chosen first (`ci/temp.ts` `tempFolder`): in memory on Linux unless the test's caller
 * named one, so no door's write waits on the runner's disk
 * (`docs/decisions/untangle-2026-11/legs-storage-memory.md`).
 */
export async function startDoors(who) {
  tempFolder();
  const gateway = workerConfig(join(PLATFORM, "gateway"));
  const providers = fake(join(DOORS, "test", "fake-providers.ts"));
  const sandbox = fake(join(PLATFORM, "ci", "fake-sandbox.ts"));
  const keyring = newKeyring();
  const routing = newKeyring();
  const mf = new Miniflare(convertV4MiniflareOptions(pool({
    host: "127.0.0.1", port: 0, https: true,
    workers: [
      // The doors' harness Worker, with everything the doors' config gives it (`auxiliary`):
      // its secrets are the test's, none read from the host.
      await auxiliary(DOORS, {
        bindings: { ...AUTHKIT,
                    ROUTING_KEYRING: routing, WORKOS_API_KEY: "test-client-secret",
                    E2B_WEBHOOK_SECRET: "test-e2b-webhook-signature-secret",
                    OPERATOR_KEYRING: newKeyring() },
        // SANDBOX_LOG reads back the owner's fake sandbox Worker.
        serviceBindings: { PROVIDERS: providers.name,
                           SANDBOX_LOG: { name: sandbox.name, entrypoint: "Log" } },
        // The provider fetches a first-party client's metadata document, as production does
        // over the public internet, and the sign-in reaches the fake AuthKit; nothing else
        // leaves the doors.
        outboundService: async (request) => FIRST_PARTY.includes(request.url)
          ? mf.dispatchFetch(request.url)
          : AUTHKIT_HOSTS.includes(new URL(request.url).hostname)
            ? (await mf.getWorker(providers.name)).fetch(request)
            : new Response(`the doors reach no ${request.url} here`, { status: 502 }),
      }, "test/e2e-entry.ts"),
      // The owner Worker, its SANDBOX the owner suite's fake sandbox Worker.
      await auxiliary(join(PLATFORM, "owner"), { bindings: { ROUTING_KEYRING: routing },
                                                 serviceBindings: { SANDBOX: sandbox.name } }),
      await auxiliary(join(PLATFORM, "gateway"), { bindings: { GATEWAY_KEYRING: keyring },
                                                   outboundService: providers.name }),
      // The files Worker: its config's bucket and cipher, and a test keyring.
      await auxiliary(join(PLATFORM, "files"), { bindings: { FILES_KEYRING: keyring } }),
      await auxiliary(join(PLATFORM, "codemode"), {}),
      providers,
      sandbox,
      {
        // The two hand-off hosts, each answering the browser's top-level navigation at once.
        name: "hand-off", routes: HAND_OFF_HOSTS.map((host) => `${host}/*`),
        bindings: { WHO: who }, compatibilityDate: gateway.compatibility_date,
        modules: true, script: HAND_OFF,
      },
    ],
  })));
  await mf.ready;
  const control = await mf.getKVNamespace("CONTROL", workerConfig(DOORS).name);
  await writeControl(control, JSON.stringify(OPEN));
  return mf;
}
