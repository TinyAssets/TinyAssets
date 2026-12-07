/**
 * The runner's own send (`send.ts` `sendWith`), against a stubbed `fetch`: a call whose peer's
 * certificate did not verify reloads the process's trust from its bundle and is sent once
 * more; a call that failed otherwise is the caller's at once; a bundle with no certificate,
 * or none at all, keeps the old trust, named in the log once, and the call's failure stands.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates } from "node:tls";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failureOf, sendWith } from "./send";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-send-"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** A failure as `fetch` throws one: its cause the socket's, with `code`. */
const failed = (code: string) => new TypeError("fetch failed", {
  cause: Object.assign(new Error(`${code} at the peer`), { code }) });

/** `fetch` answering by `answers` in turn, a thrown one for each error. */
function fetching(...answers: (Response | Error)[]) {
  const stub = vi.fn(async () => {
    const next = answers.shift()!;
    if (next instanceof Error) {
      throw next;
    }
    return next;
  });
  vi.stubGlobal("fetch", stub);
  return stub;
}

/** One call, as the run's job posts. */
const post = () => sendWith({ "x-ta-runner": "token" })("https://egress.test/events",
  { method: "POST", body: "{}", headers: { "content-type": "application/json" } });

/** A proxy CA of a node, as E2B writes it to the bundle: PEM, its key thrown away. */
function nodeCa(): string {
  const at = (file: string) => join(dir, file);
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt",
                                     "ec_paramgen_curve:prime256v1", "-nodes", "-keyout",
                                     at("ca.key"), "-out", at("ca.pem"), "-days", "1", "-subj",
                                     "/CN=next node proxy CA"], { encoding: "utf8" });
  expect(made.status, made.stderr).toBe(0);
  return readFileSync(at("ca.pem"), "utf8");
}

const trusted = () => getCACertificates("default").map((pem) => pem.trim());

describe("the runner's send", () => {
  it("sends a call its peer's certificate failed once more, trusting the bundle read again",
     async () => {
    const ca = nodeCa();
    const bundle = join(dir, "ca-certificates.crt");
    writeFileSync(bundle, ca);
    vi.stubEnv("NODE_EXTRA_CA_CERTS", bundle);
    const stub = fetching(failed("UNABLE_TO_VERIFY_LEAF_SIGNATURE"), new Response("{}"));
    expect(trusted()).not.toContain(ca.trim());
    expect((await post()).status).toBe(200);
    expect(trusted()).toContain(ca.trim());
    expect(stub).toHaveBeenCalledTimes(2);
    for (const [, init] of stub.mock.calls as unknown as [string, RequestInit][]) {
      expect(init.headers).toEqual({ "content-type": "application/json",
                                     "x-ta-runner": "token" });
    }
    expect(console.error).not.toHaveBeenCalled();
  });

  it("never sends again a call that failed otherwise", async () => {
    const stub = fetching(failed("ECONNREFUSED"), new Response("{}"));
    expect(failureOf(await post().catch((error: unknown) => error))).toBe("ECONNREFUSED");
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["holds no certificate", (bundle: string) => { writeFileSync(bundle, ""); }],
    ["is gone", () => undefined],
  ])("keeps the old trust when the bundle %s, names why once, and the call's failure stands",
     async (_, spoil) => {
    const bundle = join(dir, "ca-certificates.crt");
    spoil(bundle);
    vi.stubEnv("NODE_EXTRA_CA_CERTS", bundle);
    const before = trusted();
    const untrusted = () => failed("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    const stub = fetching(untrusted(), untrusted(), untrusted(), untrusted());
    for (let call = 1; call <= 2; call += 1) {
      expect(failureOf(await post().catch((error: unknown) => error)))
        .toBe("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    }
    expect(stub).toHaveBeenCalledTimes(4);
    expect(trusted()).toEqual(before);
    const logged = vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(`the trust bundle ${bundle} was not read again`);
  });
});
