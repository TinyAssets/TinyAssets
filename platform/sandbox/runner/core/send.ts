/**
 * How a place's shell sends the runner's own calls to the doors (its event posts, its sync):
 * each place's credential is its shell's, never the core's. The sandbox's are the lease's
 * secrets in their headers (`RUNNER_HEADER`, `SYNC_HEADER`), beside the egress token E2B's
 * transform sets outside the VM; a device's are its key and the run's own secret
 * (`DEVICE_HEADER`, `RUN_HEADER`), over the network its app reaches the doors by. So the core
 * names no place's header, and a place's calls all carry what that place's doors admit.
 */

import { readFileSync } from "node:fs";
import { getCACertificates, setDefaultCACertificates } from "node:tls";

import { sha256Hex } from "../../../contract/src/digest";

/** One call as the core makes it: a method, a JSON body, its own headers, and its deadline. */
export interface SendInit {
  readonly method: "POST";
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

/** A call sent with the place's credential put on, answered as `fetch` answers. */
export type Send = (url: string, init: SendInit) => Promise<Response>;

/**
 * A TLS verify failure's codes, by `failureOf`: the peer's chain ends at no CA this process
 * trusts, or at one whose name it trusts but whose key signed none of it (a proxy CA another
 * node made under the same name).
 */
const UNTRUSTED: ReadonlySet<string> = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "CERT_UNTRUSTED", "CERT_SIGNATURE_FAILURE"]);

/**
 * Calls by the runtime's own `fetch`, each with `headers` (a credential) put on. One its peer's
 * certificate failed to verify reloads this process's trust (`reloadTrust`) and is sent once
 * more: a verify failure comes before any byte of the request is sent, so the retry is the
 * first the door sees. It is the one place a process living across a resume meets the new
 * node's proxy CA (E2B rewrites the bundle at each resume; Node read it only at launch), so
 * every such process's call to the doors is sent by it: the run's and the sign-in's jobs'
 * posts and their sign-in reports, the sync agent's, and the run's job's decide check and
 * its `http` hook's start check, each made once, before its CLI starts. A CLI is no such
 * process: its job restarts it when the bundle changed under it (`trustDigest`).
 */
export function sendWith(headers: Readonly<Record<string, string>>): Send {
  const send: Send = (url, init) =>
    fetch(url, { ...init, headers: { ...init.headers, ...headers } });
  return async (url, init) => {
    try {
      return await send(url, init);
    } catch (error) {
      if (!UNTRUSTED.has(failureOf(error))) {
        throw error;
      }
      reloadTrust();
      return await send(url, init);
    }
  };
}

/** The reasons a reload failed already named in the process's log. */
const unreloaded = new Set<string>();

/**
 * This process's default trust made again: Node's bundled CAs and those in the file
 * `NODE_EXTRA_CA_CERTS` names (the loader's: the bundle E2B rewrites at each start and
 * resume). A bundle that cannot be read, or holds no certificate, keeps the trust as it was,
 * named in the log once a reason, never thrown: the call's own failure is the send's.
 */
function reloadTrust(): void {
  const bundle = process.env["NODE_EXTRA_CA_CERTS"] ?? "";
  try {
    setDefaultCACertificates([...getCACertificates("bundled"), ...certificates(bundle)]);
  } catch (error) {
    const line = `the trust bundle ${bundle} was not read again, the old trust kept: ` +
      String(error);
    if (!unreloaded.has(line)) {
      unreloaded.add(line);
      console.error(line);
    }
  }
}

/** The certificates in the trust bundle at `bundle`, or why there are none (thrown). */
function certificates(bundle: string): string[] {
  if (bundle === "") {
    throw new Error("NODE_EXTRA_CA_CERTS names none");
  }
  const pems = readFileSync(bundle, "utf8")
    .match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? [];
  if (pems.length === 0) {
    throw new Error("it holds no certificate");
  }
  return pems;
}

/**
 * The digest of the certificates in the trust bundle a process started now would read (the
 * file `NODE_EXTRA_CA_CERTS` names, which the run's CLI is handed too), or null when it holds
 * none, as `reloadTrust` keeps the old trust then. A CLI reads the bundle once, at its start,
 * and cannot be told to read it again (its engine is unmodified), so its job compares this at
 * a renewal with the one its CLI started under: E2B's rule that a long-running process reloads
 * the CA after a resume, for a process that reloads only by starting again.
 */
export function trustDigest(): string | null {
  try {
    const pems = certificates(process.env["NODE_EXTRA_CA_CERTS"] ?? "");
    return sha256Hex(pems.join("\n"));
  } catch {
    return null;
  }
}

/**
 * Why a send threw, by its code alone: the first `code` on the error or its causes (`fetch`
 * wraps the socket's: `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `ECONNREFUSED`, `ENOTFOUND`), else
 * the error's name. Never its message, which may carry the URL, nor anything of the request.
 */
export function failureOf(error: unknown): string {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const code = (at as { code?: unknown }).code;
    if (typeof code === "string" && code !== "") {
      return code;
    }
  }
  return error instanceof Error ? error.name : typeof error;
}
