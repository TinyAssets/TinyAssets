/**
 * A stand-in Sigstore, for the release's tests and the root trials: what `actions/attest` gets
 * from Sigstore's public-good instance, made here from `@sigstore/mock`'s Fulcio (with its CT
 * log) and Rekor, whose keys are this stand-in's own. Its trusted root is what a trial's
 * installer is built with (`build-release.mjs --trusted-root`), in place of the public-good
 * one; its attestations are what the release workflow's attesting job writes, a Sigstore bundle
 * over an in-toto statement naming each file, its certificate naming whichever signer a test
 * asks for (the release workflow's, `RELEASE_SIGNER`, unless named).
 *
 *   node desktop/test/sigstore.ts --keys <folder> [--attest <release folder>] [--signer <json>]
 *
 * makes the stand-in's keys and trusted root in `<folder>` (`trusted_root.json`) unless they are
 * there, and with `--attest` writes `release.json.sigstore.json` beside the files in
 * `<release folder>`, attesting each, as the workflow does. It runs as a process of its own:
 * `@sigstore/mock` loads `nock`, which patches Node's `http` where it is loaded.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject,
         sign } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync }
  from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { initializeCA, initializeCTLog, initializeTLog } from "@sigstore/mock";

import { RELEASE_BUNDLE } from "../install/release.ts";
import { RELEASE_SIGNER, type ReleaseSigner, SIGNER_OIDS, signerName } from "../install/verify.ts";

interface KeyPair {
  readonly publicKey: KeyObject;
  readonly privateKey: KeyObject;
}

/** The stand-in's three keys: its certificate authority's, its CT log's, and its Rekor's. */
interface Keys {
  readonly ca: KeyPair;
  readonly ct: KeyPair;
  readonly tlog: KeyPair;
}

const REKOR = "https://rekor.stand-in.example";
const FULCIO_ISSUER_V1 = "1.3.6.1.4.1.57264.1.1";
const FULCIO_ISSUER = "1.3.6.1.4.1.57264.1.8";
const SINCE = "2020-01-01T00:00:00Z";

const b64 = (bytes: ArrayBufferView): string =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
const der = (key: KeyObject): Buffer => key.export({ type: "spki", format: "der" });
const p256 = (): KeyPair => generateKeyPairSync("ec", { namedCurve: "prime256v1" });

/** Each key of a stand-in in `folder`, made there (PKCS8 PEM) unless it is there. */
function keysIn(folder: string): Keys {
  mkdirSync(folder, { recursive: true });
  const kept = (name: string): KeyPair => {
    const path = join(folder, `${name}.pem`);
    if (!existsSync(path)) {
      writeFileSync(path, p256().privateKey.export({ type: "pkcs8", format: "pem" }),
                    { mode: 0o600 });
    }
    const privateKey = createPrivateKey(readFileSync(path));
    return { privateKey, publicKey: createPublicKey(privateKey) };
  };
  return { ca: kept("ca"), ct: kept("ct"), tlog: kept("tlog") };
}

/** An entry as Rekor's API answers it, and the stand-in's Rekor logs it. */
interface Logged {
  readonly body: string;
  readonly integratedTime: number;
  readonly logID: string;
  readonly logIndex: number;
  readonly verification: {
    readonly signedEntryTimestamp: string;
    readonly inclusionProof: { readonly logIndex: number; readonly rootHash: string;
                               readonly treeSize: number; readonly hashes: string[];
                               readonly checkpoint: string };
  };
}

/** A stand-in Sigstore: its trusted root, as JSON, and what attests release files under it. */
export interface StandIn {
  readonly trustedRoot: string;
  /**
   * A Sigstore bundle, as JSON, over an in-toto statement naming each of `files` by its name
   * and SHA-256, its certificate naming `signer`.
   */
  attest(files: Readonly<Record<string, Uint8Array>>, signer?: ReleaseSigner): Promise<string>;
}

/** A stand-in Sigstore with `keys`, fresh ones unless named. */
export async function standIn(keys: Keys = { ca: p256(), ct: p256(), tlog: p256() }):
    Promise<StandIn> {
  // One whole second ahead, for every part: a certificate's start and the log's time are then
  // the same second, as Rekor's time is the second its entry is logged.
  const clock = new Date(Math.ceil(Date.now() / 1000) * 1000 + 1000);
  const ct = await initializeCTLog(keys.ct, clock);
  const ca = await initializeCA(keys.ca, ct, clock);
  const tlog = await initializeTLog(REKOR, keys.tlog, clock);
  const log = (key: KeyPair) => ({
    hashAlgorithm: "SHA2_256",
    publicKey: { rawBytes: b64(der(key.publicKey)), keyDetails: "PKIX_ECDSA_P256_SHA_256",
                 validFor: { start: SINCE } },
    logId: { keyId: b64(createHash("sha256").update(der(key.publicKey)).digest()) },
  });
  const trustedRoot = JSON.stringify({
    mediaType: "application/vnd.dev.sigstore.trustedroot+json;version=0.1",
    tlogs: [{ baseUrl: REKOR, ...log(keys.tlog) }],
    certificateAuthorities: [{
      subject: { organization: "sigstore.mock", commonName: "sigstore" },
      uri: "https://fulcio.stand-in.example",
      certChain: { certificates: [{ rawBytes: b64(ca.rootCertificate) }] },
      validFor: { start: SINCE },
    }],
    ctlogs: [{ baseUrl: "https://ctfe.stand-in.example", ...log(keys.ct) }],
    timestampAuthorities: [],
  });
  return {
    trustedRoot,
    async attest(files, signer = RELEASE_SIGNER) {
      const ephemeral = p256();
      const certificate = Buffer.from(await ca.issueCertificate({
        publicKey: new Uint8Array(der(ephemeral.publicKey)),
        subjectAltName: signerName(signer),
        extensions: [
          { oid: FULCIO_ISSUER_V1, value: signer.issuer, legacy: true },
          { oid: FULCIO_ISSUER, value: signer.issuer },
          ...Object.entries(SIGNER_OIDS).map(([field, oid]) =>
            ({ oid, value: signer[field as keyof typeof SIGNER_OIDS] })),
        ],
      }));
      const payloadType = "application/vnd.in-toto+json";
      const payload = Buffer.from(JSON.stringify({
        _type: "https://in-toto.io/Statement/v1",
        subject: Object.entries(files).map(([name, bytes]) =>
          ({ name, digest: { sha256: createHash("sha256").update(bytes).digest("hex") } })),
        predicateType: "https://slsa.dev/provenance/v1",
        predicate: { buildDefinition: {
          buildType: "https://actions.github.io/buildtypes/workflow/v1" } },
      }));
      // DSSE's pre-authentication encoding, which the signature covers.
      const pae = Buffer.concat([Buffer.from(`DSSEv1 ${payloadType.length} ${payloadType} ${
        payload.length} `), payload]);
      const signature = sign("sha256", pae, ephemeral.privateKey);
      const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
      const envelope = { payload: b64(payload), payloadType,
                         signatures: [{ sig: b64(signature), keyid: "" }] };
      // The entry as Rekor's `dsse` kind keeps it, logged by the stand-in's Rekor.
      const logged = Object.values(await tlog.log({
        apiVersion: "0.0.1", kind: "dsse",
        spec: { envelopeHash: { algorithm: "sha256",
                                value: sha(Buffer.from(JSON.stringify(envelope))) },
                payloadHash: { algorithm: "sha256", value: sha(payload) },
                signatures: [{ signature: b64(signature),
                               verifier: b64(Buffer.from(certificatePem(certificate))) }] },
      }) as Record<string, Logged>)[0]!;
      const proof = logged.verification.inclusionProof;
      return JSON.stringify({
        mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
        verificationMaterial: {
          certificate: { rawBytes: b64(certificate) },
          tlogEntries: [{
            logIndex: String(logged.logIndex),
            logId: { keyId: b64(Buffer.from(logged.logID, "hex")) },
            kindVersion: { kind: "dsse", version: "0.0.1" },
            integratedTime: String(logged.integratedTime),
            inclusionPromise: { signedEntryTimestamp: logged.verification.signedEntryTimestamp },
            inclusionProof: { logIndex: String(proof.logIndex),
                              rootHash: b64(Buffer.from(proof.rootHash, "hex")),
                              treeSize: String(proof.treeSize), hashes: proof.hashes,
                              checkpoint: { envelope: proof.checkpoint } },
            canonicalizedBody: logged.body,
          }],
          timestampVerificationData: { rfc3161Timestamps: [] },
        },
        dsseEnvelope: envelope,
      });
    },
  };
}

function certificatePem(certificate: Uint8Array): string {
  return `-----BEGIN CERTIFICATE-----\n${b64(certificate).replace(/.{64}/g, "$&\n")
  }\n-----END CERTIFICATE-----\n`;
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const folder = flag("--keys")!;
  const made = await standIn(keysIn(folder));
  const root = join(folder, "trusted_root.json");
  if (!existsSync(root)) {
    writeFileSync(root, made.trustedRoot);
  }
  const release = flag("--attest");
  if (release !== undefined) {
    const named = flag("--signer");
    const files = Object.fromEntries(readdirSync(release).filter((name) => name !== RELEASE_BUNDLE)
      .map((name) => [name, readFileSync(join(release, name))]));
    writeFileSync(join(release, RELEASE_BUNDLE), await made.attest(files, {
      ...RELEASE_SIGNER, ...named === undefined ? {} : JSON.parse(named) as object }));
  }
}
