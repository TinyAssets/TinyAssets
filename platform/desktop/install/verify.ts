/**
 * A release verified (`docs/decisions/untangle-2026-11/device-root-install.md` §13, "§13, as
 * built"): its manifest attested by the release workflow alone, with no key anybody holds, and
 * then each of its files fetched and checked against the manifest. The installer runs this as
 * root, and so will the helper's own updates.
 *
 * **Who vouches for a release.** The release workflow attests `release.json` with a GitHub
 * artifact attestation: a Sigstore bundle, signed by a key that lives for one job, whose
 * certificate Sigstore's public-good Fulcio issued to that job's GitHub Actions identity, and
 * whose signature Sigstore's public Rekor log recorded. `verifiedRelease` accepts a bundle only
 * when, offline, against the trusted root it is handed (`sigstore-trusted-root.json`, built
 * into the installer and the helper by `build-release.mjs`):
 * - its certificate chains to Fulcio, carries a CT log's timestamp, and was valid when Rekor
 *   logged it, and its signature verifies (`@sigstore/verify`);
 * - its certificate names this repository's release workflow on `main` (`RELEASE_SIGNER`): the
 *   workflow's path and ref (its SAN), the same workflow as the run's top-level one (so no other
 *   workflow calling it passes), `main` as the ref built, GitHub's token issuer, the
 *   repository's numeric id (so no renamed or reused name passes), a GitHub-hosted runner, and
 *   a `workflow_dispatch` run;
 * - the in-toto statement it signs names `release.json` with these exact bytes' SHA-256.
 * Nothing is fetched to verify it: no Rekor, no TUF, no GitHub API. What is trusted beyond
 * GitHub is Sigstore's Fulcio, to issue certificates only to the identity a token proves, and
 * Rekor and the CT log, whose public records make a wrongly issued one seen.
 *
 * The bundle is read only once it is within `RELEASE_BUNDLE_MAX`, and `release.json` is read
 * only once the bundle vouches for its bytes.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Bundle, bundleFromJSON } from "@sigstore/bundle";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import { toSignedEntity, toTrustMaterial, Verifier } from "@sigstore/verify";

import { sha256Hex } from "../../contract/src/digest.ts";

import {
  fetchedOn, type Release, RELEASE_BUNDLE, RELEASE_BUNDLE_MAX, RELEASE_JSON, RELEASE_JSON_MAX,
  releaseOf, releaseTag, REPOSITORY,
} from "./release.ts";
import { nodeSystem } from "./runtime.ts";

/** The workflow that builds and attests every release, by its path in the repository. */
export const RELEASE_WORKFLOW = ".github/workflows/platform-desktop-release.yml";

/**
 * Who a release's attestation must name, field by field as a GitHub Actions job's certificate
 * carries it: each held on its own, so none stands in for another.
 */
export interface ReleaseSigner {
  /**
   * The certificate's one SAN: the job's own workflow at its ref (`job_workflow_ref`), which
   * another workflow calling this one would not change.
   */
  readonly san: string;
  /** Its Build Config URI: the run's top-level workflow at its ref (`workflow_ref`). */
  readonly config: string;
  /** The OIDC issuer whose token Fulcio checked. */
  readonly issuer: string;
  /** The ref the run built (`ref`). */
  readonly ref: string;
  /** The repository's numeric id, which no rename or reuse of its name carries. */
  readonly repositoryId: string;
  readonly runner: string;
  /** The event that started the run. */
  readonly trigger: string;
}

/** The branch every release is built from. */
const MAIN = "refs/heads/main";

/** The release workflow's URL on `main`, as Fulcio writes a workflow at a ref. */
const RELEASE_URL = `${REPOSITORY}/${RELEASE_WORKFLOW}@${MAIN}`;

/**
 * The release workflow, dispatched on `main` as the top-level workflow, building `main`, on a
 * GitHub-hosted runner.
 */
export const RELEASE_SIGNER: ReleaseSigner = Object.freeze({
  san: RELEASE_URL,
  config: RELEASE_URL,
  issuer: "https://token.actions.githubusercontent.com",
  ref: MAIN,
  repositoryId: "1208233481",
  runner: "github-hosted",
  trigger: "workflow_dispatch",
});

/**
 * Fulcio's certificate extensions a signer is held to, by the signer's field: each OID
 * (Fulcio's `docs/oid-info.md`), whose value is a DER UTF8String.
 */
export const SIGNER_OIDS = Object.freeze({
  runner: "1.3.6.1.4.1.57264.1.11",
  ref: "1.3.6.1.4.1.57264.1.14",
  repositoryId: "1.3.6.1.4.1.57264.1.15",
  config: "1.3.6.1.4.1.57264.1.18",
  trigger: "1.3.6.1.4.1.57264.1.20",
} satisfies Partial<Record<keyof ReleaseSigner, string>>);

/** `value` as DER encodes a short UTF8String: its tag, its length, its bytes. */
function utf8String(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > 127) {
    throw new Error(`${JSON.stringify(value)} is too long for a short DER length`);
  }
  return Buffer.concat([Buffer.from([0x0c, bytes.length]), bytes]);
}

/** The in-toto statement GitHub's attestation signs, and the SLSA provenance it carries. */
const STATEMENT = Object.freeze({ payloadType: "application/vnd.in-toto+json",
                                  type: "https://in-toto.io/Statement/v1",
                                  predicateType: "https://slsa.dev/provenance/v1" });

/** A regular expression matching `text` alone, as `@sigstore/verify` matches a SAN. */
function exactly(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`);
}

/**
 * The manifest in `json`, once `bundle` (`release.json.sigstore.json`'s bytes) is the release
 * workflow's attestation over its exact bytes, verified against `trustedRoot` (a Sigstore
 * trusted root, as JSON), and its every field is of its shape. Anything else throws, saying
 * which.
 */
export function verifiedRelease(json: Uint8Array, bundle: Uint8Array,
                                trustedRoot: string): Release {
  if (bundle.length > RELEASE_BUNDLE_MAX) {
    unattested(`its attestation is more than the ${RELEASE_BUNDLE_MAX} bytes it may be`);
  }
  let parsed: Bundle;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bundle);
    parsed = bundleFromJSON(JSON.parse(text));
    const verifier = new Verifier(
      toTrustMaterial(TrustedRoot.fromJSON(JSON.parse(trustedRoot))),
      { tlogThreshold: 1, ctlogThreshold: 1, timestampThreshold: 1 });
    verifier.verify(toSignedEntity(parsed), {
      subjectAlternativeName: exactly(RELEASE_SIGNER.san),
      extensions: { issuer: RELEASE_SIGNER.issuer },
      oids: Object.entries(SIGNER_OIDS).map(([field, oid]) => ({
        oid: { id: oid.split(".").map(Number) },
        value: utf8String(RELEASE_SIGNER[field as keyof typeof SIGNER_OIDS]),
      })),
    });
  } catch (error) {
    unattested(error instanceof Error ? error.message : String(error));
  }
  if (parsed.content.$case !== "dsseEnvelope"
      || parsed.content.dsseEnvelope.payloadType !== STATEMENT.payloadType) {
    unattested("it is not an in-toto statement");
  }
  let statement: { _type?: unknown; predicateType?: unknown; subject?: unknown };
  try {
    statement = JSON.parse(parsed.content.dsseEnvelope.payload.toString("utf8")) ?? {};
  } catch {
    unattested("its statement is not JSON");
  }
  if (statement._type !== STATEMENT.type || statement.predicateType !== STATEMENT.predicateType
      || !Array.isArray(statement.subject)) {
    unattested("it is not a SLSA provenance statement");
  }
  const named = (statement.subject as { name?: unknown; digest?: { sha256?: unknown } }[])
    .filter((each) => each?.name === RELEASE_JSON);
  if (named.length !== 1 || named[0]!.digest?.sha256 !== sha256Hex(json)) {
    unattested("it names other bytes");
  }
  return releaseOf(json);
}

/** A release refused for its attestation, saying why. */
function unattested(why: string): never {
  throw new Error(`release.json is not attested by ${RELEASE_WORKFLOW} on main: ${why}`);
}

/** A release fetched and checked: its manifest's bytes and attestation, and its files' folder. */
export interface Staged {
  readonly release: Release;
  readonly json: Uint8Array;
  readonly bundle: Uint8Array;
  /** Each of the release's own files fetched on this system, by its name under this folder. */
  readonly dir: string;
}

/** How long any one of a release's files may take to come, whole. */
export const RELEASE_FETCH_MS = 300_000;

/** What `fetchRelease` fetches from, and into. */
export interface FetchOptions {
  /** Where the release's files are (`releaseBase`). */
  readonly base: string;
  /**
   * The release it is fetched as (its tag's number, `desktop-v<version>`), which its manifest
   * must say it is, so an attested manifest served under another tag is refused.
   */
  readonly version: number;
  /** The Sigstore trusted root, as JSON, the release's attestation is verified against. */
  readonly trustedRoot: string;
  /** The version installed, which this release may not be older than; null for none. */
  readonly installed: number | null;
  /** A folder of root's alone, empty, which the release's files are written into. */
  readonly staging: string;
  readonly get?: typeof fetch;
  /** The system it is fetched for (`nodeSystem`): another Mac's code is not fetched. */
  readonly system?: string;
  /** Each fetch's deadline: `RELEASE_FETCH_MS` from its start, unless a test names its own. */
  readonly deadline?: () => AbortSignal;
}

/**
 * `url`'s bytes, at most `most` of them, within `deadline`: a body past `most` is cut off
 * there, and one that has not come whole by the deadline is given up; either throws, loudly.
 */
async function fetched(get: typeof fetch, url: string, most: number,
                       deadline: AbortSignal): Promise<Uint8Array> {
  const late = new Promise<never>((_, reject) => {
    const give = () => reject(new Error(`${url} did not come whole in time`));
    if (deadline.aborted) {
      give();
    }
    deadline.addEventListener("abort", give, { once: true });
  });
  late.catch(() => undefined);
  const answer = await Promise.race([get(url, { signal: deadline }), late]);
  if (!answer.ok) {
    throw new Error(`${url} answered ${answer.status}`);
  }
  const reader = answer.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader!.read(), late]);
      if (done) {
        break;
      }
      size += value.length;
      if (size > most) {
        throw new Error(`${url} sent more than the ${most} bytes it may`);
      }
      parts.push(value);
    }
  } catch (error) {
    await reader?.cancel().catch(() => undefined);
    throw error;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

/**
 * The release at `base`, fetched as release `version`: its manifest's attestation verified
 * against `trustedRoot`, the release it names the one it was fetched as, never older than the
 * one installed, and each of its own files for this system (`fetchedOn`) fetched into `staging`
 * and checked against its size and SHA-256. Every fetch is bounded: the manifest and its
 * attestation by small fixed sizes, each file by the size the attested manifest gives it, and
 * each by a deadline. Anything else
 * throws, and nothing is installed.
 */
export async function fetchRelease(o: FetchOptions): Promise<Staged> {
  const get = o.get ?? fetch;
  const deadline = o.deadline ?? (() => AbortSignal.timeout(RELEASE_FETCH_MS));
  const json = await fetched(get, `${o.base}/${RELEASE_JSON}`, RELEASE_JSON_MAX, deadline());
  const bundle = await fetched(get, `${o.base}/${RELEASE_BUNDLE}`, RELEASE_BUNDLE_MAX,
                               deadline());
  const release = verifiedRelease(json, bundle, o.trustedRoot);
  if (release.version !== o.version) {
    throw new Error(`release.json says release ${release.version}, but was fetched as ${
      releaseTag(o.version)}`);
  }
  if (o.installed !== null && release.version < o.installed) {
    throw new Error(`release ${release.version} is older than release ${o.installed}, ` +
      "which is installed");
  }
  for (const [name, asset] of Object.entries(release.files)) {
    if (!fetchedOn(name, o.system ?? nodeSystem())) {
      continue;
    }
    const bytes = await fetched(get, `${o.base}/${name}`, asset.size, deadline());
    if (bytes.length !== asset.size || sha256Hex(bytes) !== asset.sha256) {
      throw new Error(`${name} is not the file release ${release.version} names`);
    }
    writeFileSync(join(o.staging, name), bytes, { mode: 0o600 });
  }
  return { release, json, bundle, dir: o.staging };
}
