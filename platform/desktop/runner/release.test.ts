/**
 * The signed release the protected install installs from (`install/release.ts`,
 * `device-root-install.md` §13), with throwaway keys: what verifies, what is refused, which key
 * an install trusts, and how it moves to the next one. The install from a release, as root, is
 * the root trials' (`test/root-trials.ts`).
 */
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import {
  closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync,
  symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HELPER_STATES } from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import {
  fetchRelease, installedVersion, type Release, RELEASE_JSON, RELEASE_JSON_MAX, RELEASE_KEY,
  RELEASE_SIG,
  installedKey, installerKey, keyFingerprint, releaseSignature, verifiedRelease, releaseKey,
} from "../install/release.ts";
import { certificatesOf } from "../install/install.ts";
import { nodeTarballs } from "../install/runtime.ts";
import { installSystem, SYSTEMS } from "../install/system.ts";

/** A throwaway release key: its private half (PKCS8 PEM) and public half (SPKI PEM). */
function keyPair(): { readonly priv: string; readonly pub: string } {
  const made = generateKeyPairSync("ed25519");
  return { priv: made.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
           pub: made.publicKey.export({ type: "spki", format: "pem" }).toString() };
}

const [K1, K2] = [keyPair(), keyPair()];
const FILES: Readonly<Record<string, string>> = { "helper.mjs": "// the helper\n",
                                                   "lock-pi.package-lock.json": "{}\n" };
const BASE = "https://releases.example/desktop-v1";

/** A release `version`'s manifest, signed by `by`, naming `next` as the next key. */
function signed(version: number, by: string, next: string | null = null,
                files = FILES): { readonly json: Uint8Array; readonly sig: string } {
  const release: Release = {
    format: 1, version, next_key: next,
    node: { version: "v22.0.0", tarballs: nodeTarballs("https://nodes.example") },
    files: Object.fromEntries(Object.entries(files).map(([name, text]) =>
      [name, { size: Buffer.byteLength(text), sha256: sha256Hex(text) }])),
  };
  const json = new TextEncoder().encode(`${JSON.stringify(release)}\n`);
  return { json, sig: releaseSignature(json, by) };
}

/** A fetch answering `served` by URL, and 404 to anything else. */
function serving(served: Readonly<Record<string, string | Uint8Array>>): typeof fetch {
  return (url) => Promise.resolve(Object.hasOwn(served, String(url))
    ? new Response(served[String(url)]!) : new Response("missing", { status: 404 }));
}

/** The release `version` as served at `BASE`, its files as `files` say, unless `serve` differs. */
function at(release: { json: Uint8Array; sig: string },
            serve: Readonly<Record<string, string>> = FILES): typeof fetch {
  return serving({ [`${BASE}/${RELEASE_JSON}`]: release.json,
                   [`${BASE}/${RELEASE_SIG}`]: release.sig,
                   ...Object.fromEntries(Object.entries(serve).map(([name, text]) =>
                     [`${BASE}/${name}`, text])) });
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-release-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("a release's manifest", () => {
  it("verifies over its exact bytes, by its key alone", () => {
    const one = signed(1, K1.priv);
    expect(verifiedRelease(one.json, one.sig, releaseKey(K1.pub)).version).toBe(1);
    const changed = Uint8Array.from(one.json);
    changed[changed.length - 2] = 0x20;
    for (const [json, sig, key] of [[changed, one.sig, K1.pub], [one.json, one.sig, K2.pub],
                                    [one.json, "", K1.pub], [one.json, "AAAA", K1.pub]] as const) {
      expect(() => verifiedRelease(json, sig, releaseKey(key)))
        .toThrow("release.json is not signed by the release key this install trusts");
    }
  });

  it("is refused when any field is not of its shape, signed or not", () => {
    for (const [files, what] of [[{ "../escape": "x" }, "file \"../escape\""],
                                 [{ "/abs": "x" }, "file \"/abs\""],
                                 [{ "a/b": "x" }, "file \"a/b\""]] as const) {
      const bad = signed(1, K1.priv, null, files);
      expect(() => verifiedRelease(bad.json, bad.sig, releaseKey(K1.pub)))
        .toThrow(`release.json's ${what} is not of its shape`);
    }
    const zero = signed(0, K1.priv);
    expect(() => verifiedRelease(zero.json, zero.sig, releaseKey(K1.pub)))
      .toThrow("release.json's version is not of its shape");
    const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey
      .export({ type: "spki", format: "pem" }).toString();
    const notEd = signed(1, K1.priv, rsa);
    expect(() => verifiedRelease(notEd.json, notEd.sig, releaseKey(K1.pub)))
      .toThrow("the release key is not an Ed25519 key");
  });
});

describe("a release fetched", () => {
  it("stages each file it names, checked, and nothing else", async () => {
    const staged = await fetchRelease({ base: BASE, version: 1, key: K1.pub, installed: null,
                                        staging: dir, get: at(signed(1, K1.priv)) });
    expect([staged.release.version, staged.key]).toEqual([1, K1.pub]);
    expect(readFileSync(join(dir, "lock-pi.package-lock.json"), "utf8")).toBe("{}\n");
    expect(readdirSync(dir).sort()).toEqual(["helper.mjs", "lock-pi.package-lock.json"]);
  });

  it("is refused when a file differs, its signature is missing, it is older than the one " +
     "installed, or it is not the release it was fetched as", async () => {
    const one = signed(1, K1.priv);
    const tries: [typeof fetch, number, number | null, string][] = [
      [at(one, { ...FILES, "helper.mjs": "// THE HELPER\n" }), 1, null,
       "helper.mjs is not the file release 1 names"],
      [serving({ [`${BASE}/${RELEASE_JSON}`]: one.json }), 1, null,
       `${BASE}/${RELEASE_SIG} answered 404`],
      [at(one), 1, 2, "release 1 is older than release 2, which is installed"],
      // Rightly signed, but served under another release's tag.
      [at(signed(2, K1.priv)), 1, null,
       "release.json says release 2, but was fetched as desktop-v1"],
    ];
    for (const [get, version, installed, why] of tries) {
      const staging = mkdtempSync(join(dir, "s-"));
      await expect(fetchRelease({ base: BASE, version, key: K1.pub, installed, staging, get }))
        .rejects.toThrow(why);
    }
  });

  it("reads no more than a file may be, nor waits past its deadline", async () => {
    const one = signed(1, K1.priv);
    // A file longer than the size its signed manifest gives it: cut off there.
    await expect(fetchRelease({ base: BASE, version: 1, key: K1.pub, installed: null,
                                staging: mkdtempSync(join(dir, "s-")),
                                get: at(one, { ...FILES,
                                               "helper.mjs": `${FILES["helper.mjs"]}more` }) }))
      .rejects.toThrow(`${BASE}/helper.mjs sent more than the ${
        Buffer.byteLength(FILES["helper.mjs"]!)} bytes it may`);
    // A manifest past its fixed most.
    await expect(fetchRelease({ base: BASE, version: 1, key: K1.pub, installed: null,
                                staging: mkdtempSync(join(dir, "s-")),
                                get: serving({ [`${BASE}/${RELEASE_JSON}`]:
                                  new Uint8Array(RELEASE_JSON_MAX + 1) }) }))
      .rejects.toThrow(`${BASE}/${RELEASE_JSON} sent more than the ${RELEASE_JSON_MAX} bytes`);
    // A file whose body stops coming: given up at its deadline.
    const deadlines: AbortController[] = [];
    const served = at(one);
    const stalls: typeof fetch = (url, init) => {
      if (String(url) !== `${BASE}/helper.mjs`) {
        return served(url, init);
      }
      queueMicrotask(() => deadlines.at(-1)!.abort());
      return Promise.resolve(new Response(new ReadableStream({ start: (sent) => {
        sent.enqueue(new Uint8Array([0x2f]));
      } })));
    };
    await expect(fetchRelease({ base: BASE, version: 1, key: K1.pub, installed: null,
                                staging: mkdtempSync(join(dir, "s-")), get: stalls,
                                deadline: () => {
                                  const deadline = new AbortController();
                                  deadlines.push(deadline);
                                  return deadline.signal;
                                } }))
      .rejects.toThrow(`${BASE}/helper.mjs did not come whole in time`);
  });
});

describe("the key a release is checked by", () => {
  it("is, for a fresh download, the key built into its installer, whatever the install holds",
     () => {
    // An installer built with no key installs nothing.
    expect(() => installerKey(dir, null)).toThrow(/built without the release key/);
    // A first install: the installer's key, replacing none.
    expect(installedKey(dir)).toBeNull();
    expect(installerKey(dir, K1.pub)).toEqual({ key: K1.pub, replacing: null });
    // An install that holds K2: the installer's own key still, and K2 named as the one it
    // replaces, unless it is the same.
    mkdirSync(join(dir, "keys"));
    writeFileSync(join(dir, RELEASE_KEY), K2.pub);
    expect(installedKey(dir)).toBe(K2.pub);
    expect(installerKey(dir, K1.pub)).toEqual({ key: K1.pub, replacing: K2.pub });
    expect(installerKey(dir, K2.pub)).toEqual({ key: K2.pub, replacing: null });
    expect(keyFingerprint(K1.pub)).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/);
    expect(keyFingerprint(K1.pub)).not.toBe(keyFingerprint(K2.pub));
    expect(installedVersion(dir)).toBeNull();
    writeFileSync(join(dir, RELEASE_JSON), JSON.stringify({ version: 4 }));
    expect(installedVersion(dir)).toBe(4);
  });

  it("moves the install to the next key with the release that names it; then, for the " +
     "install's own key, the old key's are refused",
     async () => {
    // Release 1, signed by K1, names K2: once installed, the install holds K2 alone.
    const staged = await fetchRelease({ base: BASE, version: 1, key: K1.pub, installed: null,
                                        staging: mkdtempSync(join(dir, "s-")),
                                        get: at(signed(1, K1.priv, K2.pub)) });
    expect(staged.key).toBe(K2.pub);
    const root = join(dir, "install");
    mkdirSync(join(root, "keys"), { recursive: true });
    writeFileSync(join(root, RELEASE_KEY), staged.key);
    // The helper's own updates trust the install's key alone (§13's next PR).
    const key = installedKey(root)!;
    // Release 2 signed by the old key is refused; by the new one, taken.
    await expect(fetchRelease({ base: BASE, version: 2, key, installed: 1,
                                staging: mkdtempSync(join(dir, "s-")),
                                get: at(signed(2, K1.priv)) }))
      .rejects.toThrow("release.json is not signed by the release key this install trusts");
    expect((await fetchRelease({ base: BASE, version: 2, key, installed: 1,
                                 staging: mkdtempSync(join(dir, "s-")),
                                 get: at(signed(2, K2.priv)) })).release.version).toBe(2);
  });
});

describe("the builder and the signer (`build-release.mjs`, `sign-release.mjs`), as the " +
         "founder's ask says they fail", () => {
  const signer = join(import.meta.dirname, "..", "install", "sign-release.mjs");
  /** The signer run for release 1 into `dir`, on `env` and `args`: its exit and its words. */
  const signing = (env: Record<string, string>, args: string[] = []) => {
    const done = spawnSync(process.execPath, [signer, "--out", dir, ...args],
                           { env: { PATH: process.env["PATH"] ?? "", ...env }, encoding: "utf8" });
    return { status: done.status, said: done.stderr.trim(), wrote: readdirSync(dir) };
  };
  const pub = () => {
    writeFileSync(join(dir, "..", "k1.pub.pem"), K1.pub);
    return join(dir, "..", "k1.pub.pem");
  };

  it("signs nothing with no key, or a key whose public half is not the one named", () => {
    for (const env of [{}, { TA_RELEASE_SIGNING_KEY: "" }]) {
      expect(signing(env, ["--public-key", pub()])).toEqual({ status: 1, wrote: [],
        said: "the release-signing key is not in the production environment, so this " +
          "release is not signed and is not published" });
    }
    // A version as the workflow's tag would spell it otherwise (`desktop-v010`): refused by
    // the builder, the step that takes it, before it writes anything.
    const builder = join(import.meta.dirname, "..", "install", "build-release.mjs");
    for (const version of ["010", "1e1", " 10", "0", ""]) {
      const done = spawnSync(process.execPath, [builder, "--version", version, "--out", dir,
                                                "--public-key", pub()],
                             { env: { PATH: process.env["PATH"] ?? "" }, encoding: "utf8" });
      expect([done.status, readdirSync(dir)], version).toEqual([1, []]);
      expect(done.stderr).toMatch(/a release's version is a whole number from 1, in digits alone/);
    }
    // A built release whose manifest is of another version, or one of whose files is not the
    // one it names: nothing signed.
    const built = signed(1, K1.priv);
    writeFileSync(join(dir, RELEASE_JSON), built.json);
    for (const [name, text] of Object.entries(FILES)) {
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, "tinyassets-install"), "#!/bin/sh\n");
    const ours = { TA_RELEASE_SIGNING_KEY: K1.priv };
    expect(signing(ours, ["--public-key", pub(), "--version", "2"]).said)
      .toMatch(/release.json is release 1, not "2"/);
    writeFileSync(join(dir, "helper.mjs"), "// THE HELPER\n");
    expect(signing(ours, ["--public-key", pub(), "--version", "1"]).said)
      .toMatch(/helper.mjs is not the file release.json names/);
    expect(readdirSync(dir)).not.toContain(RELEASE_SIG);
    writeFileSync(join(dir, "helper.mjs"), FILES["helper.mjs"]!);
    expect(signing(ours, ["--public-key", pub(), "--version", "1"]).status).toBe(0);
    expect(readdirSync(dir)).toEqual(expect.arrayContaining([RELEASE_SIG, "SHA256SUMS"]));
    for (const name of readdirSync(dir)) {
      rmSync(join(dir, name));
    }
    expect(signing({ TA_RELEASE_SIGNING_KEY: K2.priv }, ["--public-key", pub()])).toEqual({
      status: 1, wrote: [], said: "the release-signing key's public half differs from " +
        "platform/desktop/install/release-signing.pub.pem, so this release is not signed " +
        "and is not published" });
  });
});

describe("the network's certificates, as the build account is given them", () => {
  const cert = (body: string) => `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;

  it("are the file's certificate blocks alone, never the rest of it", () => {
    const file = join(dir, "bundle.pem");
    writeFileSync(file, `junk before\n${cert("QUJD")}\n-----BEGIN PRIVATE KEY-----\nU0VD\n${
      ""}-----END PRIVATE KEY-----\n${cert("REVG")}\ntrailing\n`);
    expect(certificatesOf(file, join(dir, "state"))).toBe(`${cert("QUJD")}\n${cert("REVG")}\n`);
  });

  it("are refused from the helper's state, from what is not a regular file, and when none is " +
     "there", () => {
    const state = join(dir, "state");
    mkdirSync(state);
    writeFileSync(join(state, "identity.pem"), cert("QUJD"));
    writeFileSync(join(dir, "none.pem"), "no certificate here\n");
    // A link outside the state into it, and a pipe nothing writes to (refused at once).
    symlinkSync(join(state, "identity.pem"), join(dir, "looks-outside.pem"));
    spawnSync("mkfifo", [join(dir, "pipe.pem")]);
    for (const [path, why] of [[join(state, "identity.pem"), /is in the helper's state/],
                               [join(dir, "looks-outside.pem"), /is in the helper's state/],
                               [dir, /is not a regular file/],
                               [join(dir, "pipe.pem"), /is not a regular file/],
                               [join(dir, "missing.pem"), /is not there/],
                               [join(dir, "none.pem"), /holds no certificate/]] as const) {
      expect(() => certificatesOf(path, state), path).toThrow(why);
    }
  });

  it("are where the file they were read from was opened, whatever its path names after", () => {
    // A descriptor's path is where its open led: a folder above it swapped for a link into the
    // state, after the open, changes neither that path nor what is read.
    const state = join(dir, "state");
    const folder = join(dir, "certs");
    mkdirSync(state);
    mkdirSync(folder);
    writeFileSync(join(folder, "bundle.pem"), cert("QUJD"));
    writeFileSync(join(state, "bundle.pem"), "-----BEGIN PRIVATE KEY-----\n");
    const fd = openSync(join(folder, "bundle.pem"), "r");
    try {
      renameSync(folder, join(dir, "moved"));
      symlinkSync(state, folder);
      expect(installSystem().openedPath(fd)).toBe(join(dir, "moved", "bundle.pem"));
    } finally {
      closeSync(fd);
    }
    // Opened now, through the link: it leads into the state, and is refused.
    expect(() => certificatesOf(join(folder, "bundle.pem"), state))
      .toThrow(/is in the helper's state/);
  });
});

describe("the fresh-download installer's fetches (`tinyassets-install.sh`)", () => {
  const script = readFileSync(join(import.meta.dirname, "..", "install",
                                   "tinyassets-install.sh"), "utf8");

  it("go by curl alone, over HTTPS alone, bounded by size, on every curl, and time", () => {
    const fetched = script.slice(script.indexOf("fetched() {"),
                                 script.indexOf("\n}\n", script.indexOf("fetched() {")));
    for (const flag of ["--proto =https", "--proto-redir =https", "--max-time 600",
                        "--max-filesize \"$3\"", "ulimit -f \"$(($3 / 512 + 1))\""]) {
      expect(fetched, flag).toContain(flag);
    }
    expect(script).not.toMatch(/\bwget\b(?! can)/);
  });

  it("check each file's size before its SHA-256, and carry both", () => {
    const checked = script.slice(script.indexOf("checked() {"));
    expect(checked.indexOf("wc -c")).toBeGreaterThan(-1);
    expect(checked.indexOf("wc -c")).toBeLessThan(checked.indexOf("$digest"));
    expect(script).toContain("@INSTALLER_SIZE@");
  });

  it("carry each system's Node and helper state as the release and the contract name them", () => {
    // Each mark `build-release.mjs` fills, from each tarball a release names and each state.
    const marks = [
      ...Object.keys(nodeTarballs()).flatMap((system) => {
        const mark = system.toUpperCase().replace("-", "_");
        return [`@NODE_URL_${mark}@`, `@NODE_SIZE_${mark}@`, `@NODE_SHA256_${mark}@`];
      }),
      ...Object.keys(HELPER_STATES).map((os) => `@STATE_${os.toUpperCase()}@`),
      ...Object.values(SYSTEMS).map(({ os }) => `@LOCALE_${os.toUpperCase()}@`),
    ];
    for (const mark of marks) {
      expect(script, mark).toContain(mark);
    }
    expect([...new Set(script.match(/@(?:NODE|STATE|LOCALE)_[A-Z0-9_]+@/g))].sort())
      .toEqual(marks.sort());
  });
});
