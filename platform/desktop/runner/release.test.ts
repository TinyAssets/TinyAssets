/**
 * The attested release the protected install installs from (`install/release.ts`,
 * `install/verify.ts`, `device-root-install.md` §13), attested by a stand-in Sigstore
 * (`test/sigstore.ts`): what verifies, what is refused, and how a release is fetched. The
 * install from a release, as root, is the root trials' (`test/root-trials.ts`).
 */
import { spawnSync } from "node:child_process";
import {
  mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { HELPER_STATES } from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import {
  acceptedSigning, APP_SYSTEMS, appFile, fetchedOn, INSTALL_PKG, macFiles, macSigning, type Release,
  RELEASE_BUNDLE, RELEASE_BUNDLE_MAX, RELEASE_JSON, RELEASE_JSON_MAX, releaseOf,
} from "../install/release.ts";
import { nodeTarballs } from "../install/runtime.ts";
import { SYSTEMS } from "../install/system.ts";
import {
  fetchRelease, RELEASE_SIGNER, RELEASE_WORKFLOW, type ReleaseSigner, verifiedRelease,
} from "../install/verify.ts";
import { standIn, type StandIn } from "../test/sigstore.ts";

const FILES: Readonly<Record<string, string>> = { "helper.mjs": "// the helper\n",
                                                   "notes.txt": "{}\n" };
const BASE = "https://releases.example/desktop-v1";

let sigstore: StandIn;
beforeAll(async () => {
  sigstore = await standIn();
});

/**
 * Release `version`'s manifest naming `files`, as its bytes: each Mac's code (`macFiles`)
 * among them named with the signature's kind `signing` says, and `more` (a `team`) beside.
 */
function manifest(version: number, files: Readonly<Record<string, string>> = FILES,
                  signing: Readonly<Record<string, string>> = {},
                  more: Readonly<Record<string, unknown>> = {}): Uint8Array {
  const release: Release = {
    format: 1, version, ...more,
    node: { version: "v22.0.0", tarballs: nodeTarballs("https://nodes.example") },
    files: Object.fromEntries(Object.entries(files).map(([name, text]) =>
      [name, { size: Buffer.byteLength(text), sha256: sha256Hex(text),
               ...Object.hasOwn(signing, name) ? { signing: signing[name] } : {} }])),
  } as Release;
  return new TextEncoder().encode(`${JSON.stringify(release)}\n`);
}

/** Each Mac's code as a release names it, each its own name's text. */
const MAC_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  APP_SYSTEMS.flatMap((system) => Object.values(macFiles(system)).map((name) =>
    [name, `${name}\n`])));

/** Every Mac code file signed `kind`. */
const signedAs = (kind: string) =>
  Object.fromEntries(Object.keys(MAC_FILES).map((name) => [name, kind]));

/** Release `version`'s manifest, and its attestation by `signer` (the release workflow's). */
async function attested(version: number, signer?: ReleaseSigner):
    Promise<{ readonly json: Uint8Array; readonly bundle: Uint8Array }> {
  const json = manifest(version);
  return { json, bundle: new TextEncoder().encode(
    await sigstore.attest({ [RELEASE_JSON]: json }, signer)) };
}

/** A fetch answering `served` by URL, and 404 to anything else. */
function serving(served: Readonly<Record<string, string | Uint8Array>>): typeof fetch {
  return (url) => Promise.resolve(Object.hasOwn(served, String(url))
    ? new Response(served[String(url)]!) : new Response("missing", { status: 404 }));
}

/** `release` as served at `BASE`, its files as `serve` says. */
function at(release: { json: Uint8Array; bundle: Uint8Array },
            serve: Readonly<Record<string, string>> = FILES): typeof fetch {
  return serving({ [`${BASE}/${RELEASE_JSON}`]: release.json,
                   [`${BASE}/${RELEASE_BUNDLE}`]: release.bundle,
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
  it("verifies over its exact bytes, attested by the release workflow alone", async () => {
    const one = await attested(1);
    expect(verifiedRelease(one.json, one.bundle, sigstore.trustedRoot).version).toBe(1);
    const changed = Uint8Array.from(one.json);
    changed[changed.length - 2] = 0x20;
    const other = await standIn();
    const unnamed = new TextEncoder().encode(
      await sigstore.attest({ "other.json": one.json }));
    for (const [json, bundle, root, why] of [
      [changed, one.bundle, sigstore.trustedRoot, /it names other bytes/],
      [one.json, unnamed, sigstore.trustedRoot, /it names other bytes/],
      [one.json, one.bundle, other.trustedRoot, /Failed to verify certificate chain/],
      [one.json, new Uint8Array(), sigstore.trustedRoot, /Unexpected end of JSON/],
      [one.json, new TextEncoder().encode("{}"), sigstore.trustedRoot, /invalid bundle/],
      [one.json, new Uint8Array(RELEASE_BUNDLE_MAX + 1), sigstore.trustedRoot,
       /more than the 65536 bytes it may be/],
    ] as const) {
      expect(() => verifiedRelease(json, bundle, root)).toThrow(why);
      expect(() => verifiedRelease(json, bundle, root))
        .toThrow(/^release\.json is not attested by \.github\/workflows\/platform-desktop-release/);
    }
  });

  it("is refused when its attestation names any signer but the release workflow on main",
     async () => {
    const at = (workflow: string, ref = "refs/heads/main") =>
      `https://github.com/TinyAssets/TinyAssets/.github/workflows/${workflow}@${ref}`;
    const others: Partial<ReleaseSigner>[] = [
      { san: at("tests.yml"), config: at("tests.yml") },
      { config: at("tests.yml") },
      { ref: "refs/heads/feature" },
      { repositoryId: "1" }, { issuer: "https://issuer.example" }, { runner: "self-hosted" },
      { trigger: "push" }];
    expect(new Set(others.flatMap(Object.keys)))
      .toEqual(new Set(Object.keys(RELEASE_SIGNER)));
    for (const other of others) {
      const by = await attested(1, { ...RELEASE_SIGNER, ...other });
      expect(() => verifiedRelease(by.json, by.bundle, sigstore.trustedRoot), JSON.stringify(other))
        .toThrow(/^release\.json is not attested by/);
    }
  });

  it("names, as its signer, the workflow that attests a release", () => {
    const text = readFileSync(join(import.meta.dirname, "..", "..", "..",
                                   RELEASE_WORKFLOW), "utf8");
    expect(text).toMatch(/^\s+uses: actions\/attest@[0-9a-f]{40}/m);
    // As the top-level workflow too: no other workflow calls it.
    expect(RELEASE_SIGNER.san).toBe(
      `https://github.com/TinyAssets/TinyAssets/${RELEASE_WORKFLOW}@refs/heads/main`);
    expect(RELEASE_SIGNER.config).toBe(RELEASE_SIGNER.san);
  });

  it("is refused when any field is not of its shape", () => {
    for (const [files, what] of [[{ "../escape": "x" }, "file \"../escape\""],
                                 [{ "/abs": "x" }, "file \"/abs\""],
                                 [{ "a/b": "x" }, "file \"a/b\""]] as const) {
      expect(() => releaseOf(manifest(1, files)))
        .toThrow(`release.json's ${what} is not of its shape`);
    }
    expect(() => releaseOf(manifest(0))).toThrow("release.json's version is not of its shape");
    expect(() => releaseOf(new TextEncoder().encode("{"))).toThrow("release.json is not JSON");
  });

  it("names each Mac's code with its signature's kind, and the Team ID of Developer ID's alone",
     () => {
    const files = { ...FILES, ...MAC_FILES };
    const team = { team: "ABCDE12345" };
    const signed = releaseOf(manifest(1, files, signedAs("developer-id"), team));
    for (const system of APP_SYSTEMS) {
      expect(macSigning(signed, system))
        .toEqual({ kind: "developer-id", team: "ABCDE12345", files: macFiles(system) });
    }
    expect(macSigning(releaseOf(manifest(1, files, signedAs("ad-hoc"))), "darwin-arm64"))
      .toEqual({ kind: "ad-hoc", team: null, files: macFiles("darwin-arm64") });
    // A release with no Mac code: the dev path, re-signed ad hoc at the install.
    expect(macSigning(releaseOf(manifest(1)), "darwin-x64"))
      .toEqual({ kind: "ad-hoc", team: null, files: null });
    for (const [signing, more] of [[signedAs("developer-id"), {}],
                                   [signedAs("developer-id"), { team: "abcde12345" }],
                                   [signedAs("ad-hoc"), team],
                                   [{}, team]] as const) {
      expect(() => releaseOf(manifest(1, files, signing, more)))
        .toThrow("release.json's team is not of its shape");
    }
    expect(() => releaseOf(manifest(1, files, signedAs("apple-development"), team)))
      .toThrow(/release.json's file "runtime-darwin-\w+" is not of its shape/);
    // One file without its kind, or the two of different kinds: never guessed.
    const { service } = macFiles("darwin-arm64");
    const mixed = releaseOf(manifest(1, files, { ...signedAs("developer-id"),
                                                 [service]: "ad-hoc" }, team));
    expect(() => macSigning(mixed, "darwin-arm64")).toThrow(/is not one kind of signature/);
    const { [service]: _, ...one } = signedAs("developer-id");
    expect(() => macSigning(releaseOf(manifest(1, files, one, team)), "darwin-arm64"))
      .toThrow(`${service} none`);
  });

  it("is installed on a Mac only where its kind is one the installer accepts: a release's " +
     "installer Developer ID's alone, a dev build's ad hoc's too", () => {
    const files = { ...FILES, ...MAC_FILES };
    const signed = releaseOf(manifest(1, files, signedAs("developer-id"), { team: "ABCDE12345" }));
    const adHoc = releaseOf(manifest(1, files, signedAs("ad-hoc")));
    const unsigned = releaseOf(manifest(1));
    expect(acceptedSigning(signed, "darwin-arm64", ["developer-id"]).kind).toBe("developer-id");
    for (const release of [adHoc, unsigned]) {
      expect(() => acceptedSigning(release, "darwin-x64", ["developer-id"]))
        .toThrow("is signed ad-hoc, and this installer accepts developer-id alone");
      expect(acceptedSigning(release, "darwin-x64", ["developer-id", "ad-hoc"]).kind)
        .toBe("ad-hoc");
    }
    expect(() => acceptedSigning(signed, "darwin-ppc", ["developer-id"]))
      .toThrow("release 1 has no Mac code for darwin-ppc");
  });
});

describe("a release fetched", () => {
  it("stages each file it names, checked, and nothing else", async () => {
    const one = await attested(1);
    const staged = await fetchRelease({ base: BASE, version: 1, trustedRoot: sigstore.trustedRoot,
                                        installed: null, staging: dir, get: at(one),
                                        system: "linux-x64" });
    expect([staged.release.version, staged.json, staged.bundle])
      .toEqual([1, one.json, one.bundle]);
    expect(readFileSync(join(dir, "notes.txt"), "utf8")).toBe("{}\n");
    expect(readdirSync(dir).sort()).toEqual(["helper.mjs", "notes.txt"]);
  });

  it("fetches a Mac's code on that Mac alone", async () => {
    const files = { ...FILES, ...MAC_FILES };
    const json = manifest(1, files, signedAs("developer-id"), { team: "ABCDE12345" });
    const bundle = new TextEncoder().encode(await sigstore.attest({ [RELEASE_JSON]: json }));
    for (const system of [...APP_SYSTEMS, "linux-x64"]) {
      const staging = mkdtempSync(join(dir, "s-"));
      await fetchRelease({ base: BASE, version: 1, trustedRoot: sigstore.trustedRoot,
                           installed: null, staging, system, get: at({ json, bundle }, files) });
      const mine = APP_SYSTEMS.includes(system as (typeof APP_SYSTEMS)[number])
        ? Object.values(macFiles(system as (typeof APP_SYSTEMS)[number])) : [];
      expect(readdirSync(staging).sort(), system)
        .toEqual([...Object.keys(FILES), ...mine].sort());
      expect(Object.keys(files).filter((name) => fetchedOn(name, system)).sort())
        .toEqual([...Object.keys(FILES), ...mine].sort());
    }
  });

  it("is refused when a file differs, its attestation is missing, it is older than the one " +
     "installed, or it is not the release it was fetched as", async () => {
    const one = await attested(1);
    const tries: [typeof fetch, number, number | null, string][] = [
      [at(one, { ...FILES, "helper.mjs": "// THE HELPER\n" }), 1, null,
       "helper.mjs is not the file release 1 names"],
      [serving({ [`${BASE}/${RELEASE_JSON}`]: one.json }), 1, null,
       `${BASE}/${RELEASE_BUNDLE} answered 404`],
      [at(one), 1, 2, "release 1 is older than release 2, which is installed"],
      // Rightly attested, but served under another release's tag.
      [at(await attested(2)), 1, null,
       "release.json says release 2, but was fetched as desktop-v1"],
    ];
    for (const [get, version, installed, why] of tries) {
      const staging = mkdtempSync(join(dir, "s-"));
      await expect(fetchRelease({ base: BASE, version, trustedRoot: sigstore.trustedRoot,
                                  installed, staging, get, system: "linux-x64" }))
        .rejects.toThrow(why);
    }
  });

  it("reads no more than a file may be, nor waits past its deadline", async () => {
    const one = await attested(1);
    const fetching = (get: typeof fetch, deadline?: () => AbortSignal) => fetchRelease({
      base: BASE, version: 1, trustedRoot: sigstore.trustedRoot, installed: null,
      system: "linux-x64", staging: mkdtempSync(join(dir, "s-")), get,
      ...deadline === undefined ? {} : { deadline } });
    // A file longer than the size its attested manifest gives it: cut off there.
    await expect(fetching(at(one, { ...FILES, "helper.mjs": `${FILES["helper.mjs"]}more` })))
      .rejects.toThrow(`${BASE}/helper.mjs sent more than the ${
        Buffer.byteLength(FILES["helper.mjs"]!)} bytes it may`);
    // A manifest, or an attestation, past its fixed most: never parsed.
    await expect(fetching(serving({ [`${BASE}/${RELEASE_JSON}`]:
                                      new Uint8Array(RELEASE_JSON_MAX + 1) })))
      .rejects.toThrow(`${BASE}/${RELEASE_JSON} sent more than the ${RELEASE_JSON_MAX} bytes`);
    await expect(fetching(at({ json: one.json, bundle: new Uint8Array(RELEASE_BUNDLE_MAX + 1) })))
      .rejects.toThrow(`${BASE}/${RELEASE_BUNDLE} sent more than the ${RELEASE_BUNDLE_MAX} bytes`);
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
    await expect(fetching(stalls, () => {
      const deadline = new AbortController();
      deadlines.push(deadline);
      return deadline.signal;
    })).rejects.toThrow(`${BASE}/helper.mjs did not come whole in time`);
  });
});

describe("the builder and the checker (`build-release.mjs`, `check-release.mjs`), as they " +
         "stop a release", () => {
  const install = join(import.meta.dirname, "..", "install");
  /** `script` run on `args` with no environment but PATH: its exit and its words. */
  const running = (script: string, args: string[]) => {
    const done = spawnSync(process.execPath, [join(install, script), "--out", dir, ...args],
                           { env: { PATH: process.env["PATH"] ?? "" }, encoding: "utf8" });
    return { status: done.status, said: done.stderr.trim() };
  };

  it("builds nothing for a version as the release's tag would not spell it", () => {
    for (const version of ["010", "1e1", " 10", "0", ""]) {
      expect(running("build-release.mjs", ["--version", version, "--dev"]).said, version)
        .toMatch(/a release's version is a whole number from 1, in digits alone/);
      expect(readdirSync(dir), version).toEqual([]);
    }
  });

  it("builds no release without each Mac's code signed Developer ID; a dev build alone takes " +
     "none, or ad hoc's", () => {
    expect(running("build-release.mjs", ["--version", "1"]).said)
      .toMatch(/a release carries each Mac's signed code \(--signed/);
    const signed = mkdtempSync(join(dir, "signed-"));
    const signedWith = (records: readonly unknown[]) => {
      APP_SYSTEMS.forEach((system, at) => {
        writeFileSync(join(signed, `signing-${system}.json`), JSON.stringify(records[at]));
      });
      return running("build-release.mjs", ["--version", "1", "--signed", signed]).said;
    };
    expect(running("build-release.mjs", ["--version", "1", "--signed", signed]).said)
      .toMatch(/signing-darwin-\w+\.json is not there/);
    expect(signedWith(APP_SYSTEMS.map(() => ({ kind: "ad-hoc", team: null }))))
      .toMatch(/signed ad-hoc, which only a dev build carries/);
    expect(signedWith([{ kind: "developer-id", team: "ABCDE12345" },
                       { kind: "developer-id", team: "ZZZZZ12345" }]))
      .toMatch(/not signed as one kind by one team/);
    expect(signedWith(APP_SYSTEMS.map(() => ({ kind: "developer-id", team: null }))))
      .toMatch(/not signed as one kind by one team/);
  });

  it("checks a manifest of the version given, each file the one it names, then lists them",
     () => {
    writeFileSync(join(dir, RELEASE_JSON), manifest(1));
    for (const [name, text] of Object.entries(FILES)) {
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, "tinyassets-install"), "#!/bin/sh\n");
    const apps = APP_SYSTEMS.map(appFile);
    for (const name of apps) {
      writeFileSync(join(dir, name), `${name}\n`);
    }
    expect(running("check-release.mjs", ["--version", "2"]).said)
      .toMatch(/release.json is release 1, not "2", so this release is not published/);
    writeFileSync(join(dir, "helper.mjs"), "// THE HELPER\n");
    expect(running("check-release.mjs", ["--version", "1"]).said)
      .toMatch(/helper.mjs is not the file release.json names/);
    writeFileSync(join(dir, "helper.mjs"), FILES["helper.mjs"]!);
    for (const name of apps) {
      renameSync(join(dir, name), join(dir, `${name}.away`));
      expect(running("check-release.mjs", ["--version", "1"]).said, name)
        .toBe(`${name}, the desktop app's zip, is not there, so this release is not published`);
      renameSync(join(dir, `${name}.away`), join(dir, name));
    }
    expect(readdirSync(dir)).not.toContain("SHA256SUMS");
    expect(running("check-release.mjs", ["--version", "1"]).status).toBe(0);
    expect(readFileSync(join(dir, "SHA256SUMS"), "utf8").split("\n").map((line) =>
      line.split("  ")[1]).filter(Boolean))
      .toEqual(["tinyassets-install", RELEASE_JSON, ...Object.keys(FILES), ...apps]);
    // Each Mac's code signed Developer ID: the Mac's installer package is the release's too.
    const files = { ...FILES, ...MAC_FILES };
    for (const [name, text] of Object.entries(MAC_FILES)) {
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, RELEASE_JSON),
                  manifest(1, files, signedAs("developer-id"), { team: "ABCDE12345" }));
    expect(running("check-release.mjs", ["--version", "1"]).said)
      .toBe(`${INSTALL_PKG}, the Mac's installer package, is not there, so this release is ` +
            "not published");
    writeFileSync(join(dir, INSTALL_PKG), "xar!\n");
    expect(running("check-release.mjs", ["--version", "1"]).status).toBe(0);
    expect(readFileSync(join(dir, "SHA256SUMS"), "utf8")).toContain(`  ${INSTALL_PKG}\n`);
    const { service } = macFiles("darwin-x64");
    writeFileSync(join(dir, RELEASE_JSON), manifest(1, files, { ...signedAs("developer-id"),
                                                                [service]: "ad-hoc" },
                                                    { team: "ABCDE12345" }));
    expect(running("check-release.mjs", ["--version", "1"]).said)
      .toMatch(/darwin-x64 is not one kind of signature.*so this release is not published/);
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
