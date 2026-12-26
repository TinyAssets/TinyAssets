// The packaged Mac app (`package.mjs`) and the protected install's service bundle
// (`service.mjs`) signed and zipped, as a release ships them
// (`docs/decisions/untangle-2026-11/desktop-release.md`, `desktop-release-signed.md`,
// `device-install-macos-signed.md`): every piece of their code signed from the inside out by
// Apple's `codesign`, with the hardened runtime and the entitlements of the signature's kind
// (`mac.mjs` `SIGNING`) in the app, but the code that has its own (`OWN_ENTITLEMENTS`: the
// pinned Node, `device-node.md`), and none in the service bundle, which runs no JavaScript; the
// app's own binary with its launch constraint, launchd alone as its parent (`LAUNCH_PARENT`); each
// bundle then verified strictly and its kind read back from the signature. A kind with secrets
// (Developer ID) signs with the certificate they hold, from a keychain made for the run and
// deleted after it, then has each bundle notarized by Apple (`notarytool`), its ticket stapled
// and Gatekeeper's assessment read. Only once all of that holds is each written out: the app
// zipped by `ditto`, which keeps the frameworks' links and so their seals, under the name the
// release gives it (`release.ts` `appFile`); the app's own signed Node copied out as the
// protected install's runtime, and the service bundle zipped (`macFiles`); and the record of
// the kind and the Team ID the signature names (`signedRecord`), which the release's build
// writes into its manifest.
//
// It loads only `node:` modules and the repository's own code, so the job that signs installs
// nothing (`ci/guards/release-signing.test.ts`): once a certificate is in its keychain, no
// dependency's code runs beside it. A kind is never chosen for it, and one missing a secret
// fails before any tool runs, naming each, never falling back to another kind. No secret is
// ever said: a failing tool is named by its command alone, with what it said.
//
//   node desktop/build/sign-app.mjs --kind developer-id --system darwin-arm64 \
//     --packaged <dir> --out <dir>
//
// signs `<packaged>/TinyAssets.app` and `<packaged>/<SERVICE.bundle>` in place and writes
// what the release takes of them into `<out>`, reading the kind's secrets from the environment
// by the names `SIGNING` gives them.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync, closeSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync,
  readSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { APP_NODE } from "../app/runner-bundle.ts";
import { APP_SYSTEMS, appFile, macFiles, signedRecord } from "../install/release.ts";
import { SERVICE, SERVICE_TOOL, TEAM_ID, truePlist } from "../install/system.ts";
import { LAUNCH_PARENT, OWN_ENTITLEMENTS, PRODUCT, SIGNING } from "./mac.mjs";

/** The first four bytes of a Mach-O file, thin or fat, either byte order. */
const MACH_O = new Set(["feedface", "cefaedfe", "feedfacf", "cffaedfe", "cafebabe", "bebafeca"]);

/** Standard base64, padded, its whitespace taken out. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** The secrets held as files, base64 in the environment: the certificate and the notary's key. */
const FILES = Object.freeze(["certificate", "notaryKey"]);

/** Whether the file at `path` is Mach-O code. */
function machO(path) {
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(4);
    return readSync(fd, head, 0, 4, 0) === 4 && MACH_O.has(head.toString("hex"));
  } finally {
    closeSync(fd);
  }
}

/**
 * Every piece of code in the bundle at `dir` that is signed on its own: each Mach-O file and each
 * nested bundle (`.app`, `.framework`), never through a link (a framework's `Versions/Current`).
 */
function code(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      return [...code(path), ...[".app", ".framework"].includes(extname(path)) ? [path] : []];
    }
    return stat.isFile() && machO(path) ? [path] : [];
  });
}

/**
 * The order `codesign` needs: deeper first, since sealing a bundle needs its nested code signed;
 * at one depth, a bundle's main executable (`X.app/Contents/MacOS/X`) last, since signing it
 * seals the bundle (`@electron/osx-sign` `signingRank`, the same order).
 */
function rank(path) {
  const main = /\.app\/Contents\/MacOS\/[^/]+$/.test(path);
  return path.split(sep).length * 2 + (main ? 0 : 1);
}

/**
 * `argv` run, its output; a failure throws, naming the command by its first two words and saying
 * what it said, never its arguments, which may hold a password.
 */
export function ran(argv) {
  const done = spawnSync(argv[0], argv.slice(1), { encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`${argv.slice(0, 2).join(" ")} failed: ${(done.stderr ?? "").trim()
      || done.error?.message || `status ${done.status}`}`);
  }
  return done;
}

/**
 * The secrets `kind` names, by their role, read from `env`; a refusal naming each one that is
 * not set or, held as a file, is not base64, saying what then is not done (`what`).
 */
export function secretsOf(kind, signing, env, what = "the app is not signed") {
  const value = (name) => (env[name] ?? "").replace(/\s+/g, "");
  const unfit = Object.entries(signing.secrets).flatMap(([role, name]) =>
    value(name) === "" ? [`${name} is not set`]
      : FILES.includes(role) && !BASE64.test(value(name)) ? [`${name} is not base64`] : []);
  if (unfit.length > 0) {
    throw new Error(`a ${kind} signature reads its secrets from the ${signing.environment} ` +
                    `environment (docs/host-actions.md), so ${what}: ${unfit.join("; ")}`);
  }
  return Object.fromEntries(Object.entries(signing.secrets).map(([role, name]) =>
    [role, FILES.includes(role) ? value(name) : env[name].trim()]));
}

/**
 * `sign(keychain)` run with a keychain made in `work` for it alone, holding the certificate
 * (for `tool` alone) under a password nobody keeps, and on the user's search list, where the
 * tool builds the certificate's chain; afterwards the list is as it was and the keychain
 * deleted, whatever happened.
 */
export function withKeychain(work, secrets, sign, tool = "/usr/bin/codesign") {
  const keychain = join(work, "signing.keychain-db");
  const password = randomBytes(32).toString("hex");
  const p12 = join(work, "certificate.p12");
  writeFileSync(p12, Buffer.from(secrets.certificate, "base64"), { mode: 0o600 });
  const listed = [...ran(["security", "list-keychains", "-d", "user"]).stdout
    .matchAll(/"([^"]+)"/g)].map(([, path]) => path);
  ran(["security", "create-keychain", "-p", password, keychain]);
  try {
    ran(["security", "set-keychain-settings", "-lut", "21600", keychain]);
    ran(["security", "unlock-keychain", "-p", password, keychain]);
    ran(["security", "import", p12, "-k", keychain, "-P", secrets.password, "-f", "pkcs12",
         "-T", tool]);
    ran(["security", "set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s",
         "-k", password, keychain]);
    ran(["security", "list-keychains", "-d", "user", "-s", keychain, ...listed]);
    return sign(keychain);
  } finally {
    try {
      ran(["security", "list-keychains", "-d", "user", "-s", ...listed]);
    } finally {
      ran(["security", "delete-keychain", keychain]);
    }
  }
}

/**
 * `path` (a bundle, or a flat installer package) notarized by Apple with the App Store Connect
 * key in `secrets` (its `.p8` written in `work`), the notary's log always said, a verdict other
 * than `Accepted` refused, and the ticket stapled to it and validated. `notarytool` documents no
 * exit status for a verdict, so the verdict is read from its JSON. A bundle goes up zipped; a
 * package as it is, which the notary takes as it is.
 */
export function notarize(path, work, secrets) {
  const key = join(work, `AuthKey_${secrets.notaryKeyId}.p8`);
  writeFileSync(key, Buffer.from(secrets.notaryKey, "base64"), { mode: 0o600 });
  const auth = ["--key", key, "--key-id", secrets.notaryKeyId, "--issuer", secrets.notaryIssuer];
  let upload = path;
  if (extname(path) !== ".pkg") {
    upload = join(work, "notarize.zip");
    rmSync(upload, { force: true });
    ran(["ditto", "-c", "-k", "--keepParent", path, upload]);
  }
  const submitted = spawnSync("xcrun", ["notarytool", "submit", upload, ...auth, "--wait",
                                        "--output-format", "json"], { encoding: "utf8" });
  /** What the submit said of its failure: its JSON's message, its stderr, or its status. */
  const failed = (verdict) => `xcrun notarytool submit failed (status ${submitted.status}): ` +
    (verdict?.message || submitted.stderr?.trim() || submitted.error?.message || "no message");
  let verdict;
  try {
    verdict = JSON.parse(submitted.stdout);
  } catch {
    throw new Error(failed(null));
  }
  // No submission id: nothing reached the notary, so there is no log to read.
  if (typeof verdict?.id !== "string") throw new Error(failed(verdict));
  // A submission is logged whatever its exit status, as `@electron/notarize` does: a rejected
  // one's log is its only cause.
  const log = ran(["xcrun", "notarytool", "log", verdict.id, ...auth]).stdout.trim();
  console.log(`the notary's log of ${verdict.id}:\n${log}`);
  if (submitted.status !== 0 || verdict.status !== "Accepted") {
    throw new Error(`the notary's verdict is ${verdict.status} (${verdict.message}), status ` +
                    `${submitted.status}, so it is not released: ${log}`);
  }
  ran(["xcrun", "stapler", "staple", path]);
  ran(["xcrun", "stapler", "validate", path]);
}

/**
 * Gatekeeper's assessment of `path` as `type` (`execute`, or `install` for a package), refused
 * unless it says what `pattern` matches: so an assessment turned off, which accepts anything,
 * is refused too.
 */
export function assessedAs(path, type, pattern, kind) {
  const said = ran(["spctl", "--assess", "--type", type, "--verbose=4", path]).stderr;
  if (!pattern.test(said)) {
    throw new Error(`Gatekeeper does not assess ${path} as ${kind}: spctl says ${said.trim()}`);
  }
}

/**
 * The Team ID `codesign --display` says of the app (`TeamIdentifier=`), which a Developer ID
 * signature must name; ad hoc's, null.
 */
function teamOf(kind, shown) {
  if (kind !== "developer-id") {
    return null;
  }
  const team = /^TeamIdentifier=(.*)$/m.exec(shown)?.[1]?.trim() ?? "";
  if (!TEAM_ID.test(team)) {
    throw new Error(`the app's Developer ID signature names no Team ID: codesign says ${
      shown.trim()}`);
  }
  return team;
}

/**
 * The app and the service bundle in `packaged` signed as `kind` says, with its secrets from
 * `env`, and what the release takes of them written into `out`.
 */
export function signApp({ kind, system, packaged, out, env }) {
  const signing = Object.hasOwn(SIGNING, kind) ? SIGNING[kind] : undefined;
  if (signing === undefined) {
    throw new Error(`no signature is of the kind ${JSON.stringify(kind)}`);
  }
  if (!APP_SYSTEMS.includes(system)) {
    throw new Error(`a release has no app for ${JSON.stringify(system)}`);
  }
  const secrets = signing.secrets === null ? null : secretsOf(kind, signing, env);
  const app = join(packaged, `${PRODUCT}.app`);
  const service = join(packaged, SERVICE.bundle);
  const work = mkdtempSync(join(tmpdir(), "ta-sign-"));
  let shown;
  try {
    /** A property list in `work` holding each of `keys` true, by its name there. */
    const plist = (name, keys) => {
      const file = join(work, `${name}.plist`);
      writeFileSync(file, truePlist(keys));
      return file;
    };
    const kinds = plist("kind", signing.entitlements);
    const own = Object.fromEntries(Object.entries(OWN_ENTITLEMENTS).map(([path, keys], at) =>
      [path, plist(`own-${at}`, keys)]));
    const parent = plist("launch-parent", LAUNCH_PARENT);
    // Each bundle's code in signing order, with each piece's entitlements, or none; the app's
    // binary, signed as the bundle is (its main executable holds the bundle's signature), with
    // its launch constraint.
    const bundles = [
      { bundle: app, entitled: (path) => own[relative(app, path)] ?? kinds,
        constrained: (path) => path === app
          ? ["--launch-constraint-parent", parent, "--enforce-constraint-validity"] : [],
        needed: Object.keys(own) },
      { bundle: service, entitled: () => null, constrained: () => [], needed: [SERVICE_TOOL] },
    ].map((one) => ({ ...one, found: code(one.bundle).sort((a, b) => rank(b) - rank(a)) }));
    const missing = bundles.flatMap(({ bundle, needed, found }) =>
      needed.filter((path) => !found.includes(join(bundle, path)))
        .map((path) => join(bundle, path)));
    if (missing.length > 0) {
      throw new Error(`no code is at ${missing.join(", ")}, which mac.mjs signs`);
    }
    /** Every piece signed, its identity looked for in `keychain` alone if one is given. */
    const sign = (keychain) => {
      for (const { bundle, entitled, constrained, found } of bundles) {
        for (const path of [...found, bundle]) {
          const entitlements = entitled(path);
          ran(["codesign", "--sign", signing.identity,
               ...keychain === null ? [] : ["--keychain", keychain], "--force",
               "--options", "runtime", signing.timestamp ? "--timestamp" : "--timestamp=none",
               ...entitlements === null ? [] : ["--entitlements", entitlements],
               ...constrained(path), path]);
        }
        ran(["codesign", "--verify", "--deep", "--strict", "--verbose=2", bundle]);
        const said = ran(["codesign", "--display", "--verbose=2", bundle]).stderr;
        if (!signing.says.test(said)) {
          throw new Error(`${bundle}'s signature is not ${kind}: codesign says ${said.trim()}`);
        }
        shown ??= said;
      }
    };
    if (secrets === null) {
      sign(null);
    } else {
      withKeychain(work, secrets, sign);
      for (const { bundle } of bundles) {
        notarize(bundle, work, secrets);
      }
    }
    if (signing.assessed !== null) {
      for (const { bundle } of bundles) {
        assessedAs(bundle, "execute", signing.assessed, kind);
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const team = teamOf(kind, shown);
  mkdirSync(out, { recursive: true });
  const zip = join(out, appFile(system));
  ran(["ditto", "-c", "-k", "--keepParent", app, zip]);
  // The protected install's runtime is the app's own Node, signed and notarized with it: a
  // Mach-O's signature is in the file, so the copy holds it (`device-install-macos-signed.md`).
  const files = macFiles(system);
  copyFileSync(join(app, "Contents", APP_NODE), join(out, files.runtime));
  chmodSync(join(out, files.runtime), 0o755);
  ran(["ditto", "-c", "-k", "--keepParent", service, join(out, files.service)]);
  writeFileSync(join(out, signedRecord(system)), `${JSON.stringify({ kind, team })}\n`);
  return { zip, shown, team };
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const { zip, shown } = signApp({ kind: flag("--kind"), system: flag("--system"),
                                   packaged: resolve(flag("--packaged")),
                                   out: resolve(flag("--out")), env: process.env });
  console.log(`${shown.trim()}\nsigned and zipped: ${zip}`);
}
