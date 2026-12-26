/**
 * The release's signer (`build/sign-app.mjs`) as the release's signing job runs it, on the app
 * and the protected install's service bundle (`device-install-macos-signed.md`), with
 * Apple's tools (`codesign`, `security`, `xcrun`, `spctl`, `ditto`) stood in for on the PATH by
 * scripts that log each call and answer as the real ones do: the Developer ID kind refuses
 * before any tool runs when one of its secrets is missing, signs only with a certificate in a
 * keychain of its own that is gone afterwards, has the app notarized, and zips the app only
 * once its ticket is stapled; a notary's verdict or a Gatekeeper assessment short of that is
 * refused, and no secret is ever said in a failure. It writes the app's own signed Node as the
 * install's runtime, the service bundle zipped, and the kind with the Team ID the signature names.
 * The Mac's installer package (`build/sign-install.mjs`) is signed the same way, by the
 * certificate's Developer ID Installer identity, or left unsigned ad hoc
 * (`docs/decisions/untangle-2026-11/desktop-release-signed.md`). The real tools run on a Mac:
 * the package check signs ad hoc on every pull request, the release signs Developer ID.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync }
  from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The build's scripts, untyped `.mjs` files, by their paths. */
const BUILD = join(import.meta.dirname, "..", "build");

const { signApp } = await import(join(BUILD, "sign-app.mjs")) as {
  signApp: (o: { kind: string; system: string; packaged: string; out: string;
                 env: Record<string, string | undefined> }) => { zip: string; shown: string };
};
const { macFiles } = await import(join(BUILD, "..", "install", "release.ts")) as {
  macFiles: (system: string) => { runtime: string; service: string };
};
const { POSTINSTALL, signInstall } = await import(join(BUILD, "sign-install.mjs")) as {
  POSTINSTALL: string;
  signInstall: (o: { kind: string; version: string; release: string; out: string;
                     env: Record<string, string | undefined> }) => string;
};
const { PRODUCT, SIGNING } = await import(join(BUILD, "mac.mjs")) as {
  PRODUCT: string;
  SIGNING: Record<string, { environment: string | null;
                            secrets: Record<string, string> | null }>;
};
const { SERVICE } = await import(join(BUILD, "..", "install", "system.ts")) as {
  SERVICE: { bundle: string };
};

const SECRETS = SIGNING["developer-id"]!.secrets!;
const PASSWORD = "p12-password-never-said";
const CERTIFICATE = Buffer.from("the certificate's bytes").toString("base64");
const KEY = Buffer.from("-----BEGIN PRIVATE KEY-----\nthe notary key\n").toString("base64");

/** Every secret the Developer ID kind names, given. */
function given(): Record<string, string> {
  return { [SECRETS.certificate!]: CERTIFICATE, [SECRETS.password!]: PASSWORD,
           [SECRETS.notaryKey!]: KEY, [SECRETS.notaryKeyId!]: "KEYID12345",
           [SECRETS.notaryIssuer!]: "c055ca8c-e5a8-4836-b61d-aa5794eeb3f4" };
}

/**
 * The stand-ins, in a POSIX shell: each logs its argv (one line, tab-separated) and answers as
 * the real tool does for what the signer asks; the certificate imported and the notary's key
 * are copied beside the log, so a test sees what each was given. `STUB_*` variables make one
 * answer otherwise.
 */
const TOOLS: Record<string, string> = {
  codesign: `authority="Authority=Developer ID Application: T (TEAM123456)"
for a in "$@"; do
  [ "$prev" = --launch-constraint-parent ] && cp "$a" "$STUB_DIR/launch-parent"; prev="$a"
done
case " $* " in
  *" --display "*) echo "\${STUB_AUTHORITY:-$authority}" >&2
    echo "\${STUB_TEAM-TeamIdentifier=TEAM123456}" >&2 ;;
esac`,
  security: `case "$1" in
  list-keychains) [ "$3" = "-s" ] \\
    || echo '    "/Users/runner/Library/Keychains/login.keychain-db"' ;;
  find-identity) [ "$STUB_INSTALLER" = none ] \\
    || echo "  1) 0A1B \\"Developer ID Installer: T (\${STUB_INSTALLER:-TEAM123456})\\""
    echo '  2) 2C3D "Developer ID Application: T (TEAM123456)"' ;;
  import) if [ "$STUB_FAIL" = certificate ]; then
      echo "security: SecKeychainItemImport: MAC verification failed" >&2; exit 1
    fi
    cp "$2" "$STUB_DIR/imported" ;;
esac`,
  xcrun: `case "$1 $2" in
  "notarytool submit") key=""
    while [ $# -gt 0 ]; do [ "$1" = --key ] && key="$2"; shift; done
    cp "$key" "$STUB_DIR/notary-key"
    if [ "$STUB_SUBMIT" = refused ]; then
      echo '{"message":"HTTP status code: 401. Unable to authenticate."}'; exit 1
    fi
    printf '{"id":"0b1c","status":"%s","message":"done"}\\n' "\${STUB_NOTARY:-Accepted}"
    [ "$STUB_SUBMIT" != failed ] ;;
  "notarytool log") echo '{"status":"the log","issues":null}' ;;
  "stapler staple") if [ -d "$3" ]; then touch "$3/Contents/stapled"
    else echo stapled >> "$3"; fi ;;
esac`,
  spctl: `printf 'accepted\\n%s\\n' "\${STUB_SPCTL:-source=Notarized Developer ID}" >&2`,
  ditto: `[ "$1" = -c ] && (cd "$(dirname "$4")" && find "$(basename "$4")" | sort) > "$5"; true`,
  // The package as its scripts, listed, and its postinstall.
  pkgbuild: `scripts=""; for a in "$@"; do [ "$prev" = --scripts ] && scripts="$a"; prev="$a"; done
(ls -l "$scripts" | awk 'NR > 1 { print $1, $NF }'; cat "$scripts/postinstall") > "$a"`,
};

let root: string;
let log: string;

/** The stand-in app's `Contents`. */
const contents = () => join(root, "packaged", "TinyAssets.app", "Contents");
let packaged: string;
let out: string;

/** The tools' calls so far, each its argv. */
function calls(): string[][] {
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean)
    .map((line) => line.split("\t")) : [];
}

/** The calls of `tool` (and `sub`, its first argument), in order. */
function callsOf(tool: string, sub?: string): string[][] {
  return calls().filter(([name, first]) => name === tool && (sub === undefined || first === sub));
}

/** `signApp` for `kind` on the stand-in app, with `env`; its failure's message, or null. */
function signed(kind: string, env: Record<string, string>): string | null {
  try {
    signApp({ kind, system: "darwin-arm64", packaged, out, env });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ta-sign-test-"));
  log = join(root, "calls");
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const [name, body] of Object.entries(TOOLS)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n(printf '%s' ${name}; for a in "$@"; do ` +
      `printf '\\t%s' "$a"; done; echo) >> "$STUB_LOG"\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  vi.stubEnv("STUB_LOG", log);
  vi.stubEnv("STUB_DIR", root);
  // The app as packaged: its main executable and the pinned Node, each Mach-O; and the service
  // bundle beside it, its tool Mach-O.
  packaged = join(root, "packaged");
  const service = join(packaged, SERVICE.bundle, "Contents");
  mkdirSync(join(contents(), "MacOS"), { recursive: true });
  mkdirSync(join(contents(), "Helpers"));
  mkdirSync(join(service, "MacOS"), { recursive: true });
  for (const code of [join(contents(), "MacOS", "TinyAssets"),
                      join(contents(), "Helpers", "node"),
                      join(service, "MacOS", "tinyassets-service")]) {
    writeFileSync(code, Buffer.concat([Buffer.from("cffaedfe", "hex"), Buffer.from(code)]));
  }
  out = join(root, "out");
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("the service bundle's name", () => {
  it("is none of Electron's own helper apps' (`<product> Helper`, with or without a kind)", () => {
    expect(SERVICE.bundle.endsWith(".app")).toBe(true);
    expect(SERVICE.bundle.startsWith(`${PRODUCT} Helper`)).toBe(false);
  });
});

describe("the release's signer", () => {
  it("refuses a Developer ID signature missing any secret, naming each, before any tool runs",
     () => {
    const said = signed("developer-id", {});
    expect(said).toContain(`the ${SIGNING["developer-id"]!.environment} environment`);
    for (const name of Object.values(SECRETS)) {
      expect(said).toContain(name);
    }
    const partial = { ...given(), [SECRETS.certificate!]: "not base64!" };
    expect(signed("developer-id", partial)).toContain(SECRETS.certificate);
    expect(calls()).toEqual([]);
  });

  it("signs with the certificate in a keychain of its own, has the app notarized, and zips " +
     "only the stapled app, leaving no keychain or key behind", () => {
    expect(signed("developer-id", given())).toBeNull();
    const [made] = callsOf("security", "create-keychain");
    const keychain = made!.at(-1)!;
    expect(readFileSync(join(root, "imported"), "utf8")).toBe("the certificate's bytes");
    const signing = calls().filter(([tool, first]) => tool === "codesign" && first === "--sign");
    // The app's three pieces, then the service's tool and its bundle, which has no entitlements.
    expect(signing).toHaveLength(5);
    expect(signing.slice(3).map((call) => call.at(-1)!.slice(root.length))).toEqual(
      [`/packaged/${SERVICE.bundle}/Contents/MacOS/tinyassets-service`,
       `/packaged/${SERVICE.bundle}`]);
    expect(signing.slice(3).flat()).not.toContain("--entitlements");
    for (const call of signing) {
      expect(call.slice(1, 5)).toEqual(["--sign", "Developer ID Application", "--keychain",
                                        keychain]);
    }
    const submits = callsOf("xcrun", "notarytool").filter((call) => call[2] === "submit");
    expect(submits).toHaveLength(2);
    const submit = submits[0]!;
    expect(submit).toContain("--wait");
    expect(submit[submit.indexOf("--key-id") + 1]).toBe("KEYID12345");
    expect(readFileSync(join(root, "notary-key"), "utf8")).toContain("the notary key");
    // The release's zip holds the ticket: it is made after the staple.
    const zip = join(out, "TinyAssets-darwin-arm64.zip");
    expect(readFileSync(zip, "utf8")).toContain("TinyAssets.app/Contents/stapled");
    const files = macFiles("darwin-arm64");
    expect(readFileSync(join(out, files.service), "utf8"))
      .toContain(`${SERVICE.bundle}/Contents/stapled`);
    // The install's runtime is the app's own signed Node, its signature in the file.
    expect(readFileSync(join(out, files.runtime)))
      .toEqual(readFileSync(join(contents(), "Helpers", "node")));
    expect(JSON.parse(readFileSync(join(out, "signing-darwin-arm64.json"), "utf8")))
      .toEqual({ kind: "developer-id", team: "TEAM123456" });
    expect(callsOf("security", "delete-keychain")).toEqual([["security", "delete-keychain",
                                                             keychain]]);
    expect(callsOf("security", "list-keychains").at(-1)).toEqual(
      ["security", "list-keychains", "-d", "user", "-s",
       "/Users/runner/Library/Keychains/login.keychain-db"]);
    expect(existsSync(submit[submit.indexOf("--key") + 1]!)).toBe(false);
  });

  it("refuses a notarization Apple did not accept, saying the notary's log, with no zip and " +
     "no keychain left", () => {
    vi.stubEnv("STUB_NOTARY", "Invalid");
    expect(signed("developer-id", given())).toMatch(/notary.*Invalid[\s\S]*the log/);
    expect(existsSync(join(out, "TinyAssets-darwin-arm64.zip"))).toBe(false);
    expect(callsOf("security", "delete-keychain")).toHaveLength(1);
  });

  it("refuses a submission the notary never took, with its own message and no log asked for, " +
     "and one whose submit failed even with a verdict", () => {
    vi.stubEnv("STUB_SUBMIT", "refused");
    const said = signed("developer-id", given());
    expect(said).toBe("xcrun notarytool submit failed (status 1): HTTP status code: 401. " +
                      "Unable to authenticate.");
    expect(callsOf("xcrun", "notarytool").map((call) => call[2])).toEqual(["submit"]);
    expect(callsOf("security", "delete-keychain")).toHaveLength(1);
    vi.stubEnv("STUB_SUBMIT", "failed");
    expect(signed("developer-id", given())).toMatch(/Accepted.*status 1[\s\S]*the log/);
    expect(existsSync(join(out, "TinyAssets-darwin-arm64.zip"))).toBe(false);
  });

  it("refuses an app Gatekeeper does not assess as notarized, even one it accepts with its " +
     "assessments off", () => {
    vi.stubEnv("STUB_SPCTL", "override=security disabled");
    expect(signed("developer-id", given()))
      .toMatch(/not assess [\s\S]*override=security disabled/);
    expect(existsSync(join(out, "TinyAssets-darwin-arm64.zip"))).toBe(false);
  });

  it("never says a secret when a tool fails", () => {
    vi.stubEnv("STUB_FAIL", "certificate");
    const said = signed("developer-id", given());
    expect(said).toMatch(/security import failed: .*MAC verification failed/);
    for (const secret of [PASSWORD, CERTIFICATE, KEY]) {
      expect(said).not.toContain(secret);
    }
    expect(callsOf("security", "delete-keychain")).toHaveLength(1);
  });

  it("signs by each kind a release's manifest names, and no other", async () => {
    const { SIGNING_KINDS } = await import(join(BUILD, "..", "install", "system.ts")) as
      { SIGNING_KINDS: readonly string[] };
    expect(Object.keys(SIGNING).sort()).toEqual([...SIGNING_KINDS].sort());
  });

  it("signs ad hoc with no secret read, no keychain and no notarization", () => {
    vi.stubEnv("STUB_AUTHORITY", "Signature=adhoc");
    expect(signed("ad-hoc", given())).toBeNull();
    expect(callsOf("codesign", "--sign").map((call) => call[2]))
      .toEqual(["-", "-", "-", "-", "-"]);
    expect(calls().filter(([tool]) => ["security", "xcrun", "spctl"].includes(tool!)))
      .toEqual([]);
    expect(JSON.parse(readFileSync(join(out, "signing-darwin-arm64.json"), "utf8")))
      .toEqual({ kind: "ad-hoc", team: null });
  });

  it.each(["ad-hoc", "developer-id"])(
    "signs the app's own binary, as %s, to start with launchd alone as its parent", (kind) => {
      vi.stubEnv("STUB_AUTHORITY", kind === "ad-hoc" ? "Signature=adhoc" : "");
      expect(signed(kind, given())).toBeNull();
      const constrained = callsOf("codesign", "--sign")
        .filter((call) => call.includes("--launch-constraint-parent"))
        .map((call) => call.at(-1)!.slice(root.length));
      expect(constrained).toEqual(["/packaged/TinyAssets.app"]);
      // A plist codesign finds malformed fails the signing, not a signature without it.
      expect(callsOf("codesign", "--sign").filter((call) =>
        call.includes("--enforce-constraint-validity")).length).toBe(1);
      const parent = readFileSync(join(root, "launch-parent"), "utf8");
      expect([...parent.matchAll(/<key>([^<]+)<\/key>\s*<true\/>/g)].map((at) => at[1]))
        .toEqual(["is-init-proc"]);
    });

  it("refuses a Developer ID signature that names no Team ID, and a service bundle with no " +
     "tool, before either is written out", () => {
    vi.stubEnv("STUB_TEAM", "TeamIdentifier=not set");
    expect(signed("developer-id", given())).toMatch(/names no Team ID/);
    expect(existsSync(out)).toBe(false);
    rmSync(join(packaged, SERVICE.bundle, "Contents", "MacOS", "tinyassets-service"));
    expect(signed("ad-hoc", {})).toMatch(/no code is at .*tinyassets-service/);
    expect(existsSync(out)).toBe(false);
  });
});

describe("the Mac's installer package's signer", () => {
  let release: string;
  beforeEach(() => {
    release = join(root, "release");
    mkdirSync(release);
    writeFileSync(join(release, "tinyassets-install"), "#!/bin/sh\necho the installer\n");
    built("TEAM123456");
  });

  /** The built release's manifest beside its installer, its code signed by `team`'s. */
  function built(team: string | null): void {
    writeFileSync(join(release, "release.json"), JSON.stringify({
      format: 1, version: 7,
      files: { "TinyAssets-Runtime-darwin-arm64.zip": {
        size: 1, sha256: "0".repeat(64), signing: team === null ? "ad-hoc" : "developer-id" } },
      ...team === null ? {} : { team },
      node: { version: "v22.0.0", tarballs: {} } }));
  }

  /** `signInstall` for `kind` with `env`: its failure's message, or null. */
  function packaged(kind: string, env: Record<string, string>): string | null {
    try {
      signInstall({ kind, version: "7", release, out, env });
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }

  it("refuses a Developer ID package missing any secret, naming each, before any tool runs",
     () => {
    const said = packaged("developer-id", {});
    expect(said).toContain("so the installer package is not signed");
    for (const name of Object.values(SECRETS)) {
      expect(said).toContain(name);
    }
    expect(calls()).toEqual([]);
    expect(existsSync(join(out, "TinyAssets-Install.pkg"))).toBe(false);
  });

  it("signs with the certificate's Installer identity in a keychain of its own, has the " +
     "package notarized as it is, stapled and assessed as an install", () => {
    expect(packaged("developer-id", given())).toBeNull();
    const pkg = join(out, "TinyAssets-Install.pkg");
    const [made] = callsOf("security", "create-keychain");
    const keychain = made!.at(-1)!;
    expect(callsOf("security", "import")[0]).toContain("/usr/bin/pkgbuild");
    const [built] = callsOf("pkgbuild");
    expect(built!.slice(1, 3)).toEqual(["--nopayload", "--scripts"]);
    expect(built!.slice(3)).toEqual([expect.stringMatching(/scripts$/), "--identifier",
      "io.tinyassets.install", "--version", "7", "--sign", "Developer ID Installer",
      "--keychain", keychain, "--timestamp", pkg]);
    // Uploaded as the package itself, never zipped; stapled, then assessed as an install.
    const submit = callsOf("xcrun", "notarytool").find((call) => call[2] === "submit")!;
    expect(submit[3]).toBe(pkg);
    expect(callsOf("ditto")).toEqual([]);
    expect(callsOf("spctl")).toEqual([["spctl", "--assess", "--type", "install", "--verbose=4",
                                       pkg]]);
    expect(callsOf("security", "delete-keychain")).toEqual([["security", "delete-keychain",
                                                             keychain]]);
    // Its scripts: the release's installer and the postinstall that runs it, each executable.
    const text = readFileSync(pkg, "utf8");
    expect(text).toMatch(/^-rwxr-xr-x postinstall\n-rwxr-xr-x tinyassets-install\n/);
    expect(text).toContain(`${POSTINSTALL}stapled\n`);
    expect(POSTINSTALL).toContain('tinyassets-install" --uid "$uid"');
  });

  it("refuses a certificate holding no Installer identity, and a package Gatekeeper does " +
     "not assess as notarized, leaving no package", () => {
    vi.stubEnv("STUB_INSTALLER", "none");
    expect(packaged("developer-id", given()))
      .toBe(`${SECRETS.certificate} holds no Developer ID Installer identity ` +
            "(docs/host-actions.md), so the installer package is not signed");
    expect(callsOf("pkgbuild")).toEqual([]);
    expect(callsOf("security", "delete-keychain")).toHaveLength(1);
    vi.stubEnv("STUB_INSTALLER", "");
    vi.stubEnv("STUB_SPCTL", "source=Developer ID");
    expect(packaged("developer-id", given())).toMatch(/not assess .*TinyAssets-Install.pkg/);
    expect(existsSync(join(out, "TinyAssets-Install.pkg"))).toBe(false);
  });

  it("refuses a certificate whose Installer identity is another team's than the release's, " +
     "and a release that names no team, naming each", () => {
    vi.stubEnv("STUB_INSTALLER", "OTHER12345");
    expect(packaged("developer-id", given()))
      .toBe(`${SECRETS.certificate}'s Developer ID Installer identity is team OTHER12345's, ` +
            "not the release's (TEAM123456), so the installer package is not signed");
    expect(callsOf("pkgbuild")).toEqual([]);
    vi.stubEnv("STUB_INSTALLER", "");
    built(null);
    const before = calls().length;
    expect(packaged("developer-id", given()))
      .toBe(`${join(release, "release.json")} names no team (its code is not signed ` +
            "developer-id), so the installer package is not signed");
    expect(calls().slice(before)).toEqual([]);
    expect(existsSync(join(out, "TinyAssets-Install.pkg"))).toBe(false);
  });

  it("leaves an ad hoc package unsigned, with no secret read, no keychain and no notarization",
     () => {
    expect(packaged("ad-hoc", given())).toBeNull();
    expect(callsOf("pkgbuild")[0]).not.toContain("--sign");
    expect(calls().filter(([tool]) => ["security", "xcrun", "spctl"].includes(tool!)))
      .toEqual([]);
    expect(packaged("ad-hoc", {})).toBeNull();
  });
});
