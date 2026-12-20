/**
 * The protected install's ways by system (`install/system.ts`), read in Node on any host: what
 * each system's entry names, the macOS launch daemon's file, the signed path's requirements
 * and its `SMAppService` daemon's file, and how the macOS checks read
 * what `ls -le`, `csrutil` and `codesign` say. What runs only on a Mac is the macOS root trial's
 * (`test/root-macos.ts`, CI's macOS runner) and the founder's first install's.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DEVICE_OSES, helperFingerprintFile } from "../../contract/src/device.ts";
import { carried, runnerPath } from "../install/env.ts";
import {
  accountOf, aclWrite, APP_BUNDLE_ID, clientRequirement, DAEMON_LABEL, DEVICE_OS,
  entitlementsPlist, helperDaemon, helperUnit, rootEnv, RUNTIME_ENTITLEMENTS, runtimeOpen,
  SERVICE, SERVICE_TOOL, serviceDaemon, serviceTool, signedPieces, sipHeld, SYSTEMS,
  teamRequirement,
} from "../install/system.ts";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-system-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A plist's `<key>`s, in order, every dictionary's. */
function plistKeys(text: string): string[] {
  return [...text.matchAll(/<key>([^<]+)<\/key>/g)].map((key) => key[1]!);
}

describe("each system's protected install", () => {
  it("is named by a device's system, its helper's fingerprint file in its own state", () => {
    for (const system of Object.values(SYSTEMS)) {
      expect(DEVICE_OSES).toContain(system.os);
      expect(helperFingerprintFile(system.os)).toBe(`${system.state}/helper.fingerprint`);
    }
    expect(Object.fromEntries(Object.entries(SYSTEMS).map(([name, s]) =>
      [name, [s.os, s.root, s.state, s.run]]))).toEqual({
      linux: ["linux", "/opt/tinyassets", "/var/lib/tinyassets", "/run/tinyassets"],
      darwin: ["macos", "/Library/Application Support/TinyAssets", "/var/db/tinyassets",
               "/var/run/tinyassets"],
    });
    // Windows has none yet, so its helper's pairing stays refused.
    expect(helperFingerprintFile("windows")).toBeNull();
  });

  it("starts its helper by the command it is given, as root, again when it fails", () => {
    const argv = ["/Library/Application Support/TinyAssets/runtime/node",
                  "/Library/Application Support/TinyAssets/lib/helper.mjs"];
    const daemon = helperDaemon(argv);
    expect(plistKeys(daemon)).toEqual(["Label", "ProgramArguments", "KeepAlive",
                                       "SuccessfulExit"]);
    expect(daemon).toContain(`<key>Label</key>\n\t<string>${DAEMON_LABEL}</string>`);
    expect([...daemon.matchAll(/<string>([^<]+)<\/string>/g)].map((s) => s[1]))
      .toEqual([DAEMON_LABEL, ...argv]);
    // Restarted only when it fails, as the systemd unit's `Restart=on-failure`.
    expect(daemon).toMatch(/<key>SuccessfulExit<\/key>\n\t\t<false\/>/);
    expect(daemon).not.toMatch(/UserName|GroupName/);
    // Loaded from the file the installer writes, by the label it names.
    const { file, start, stop } = SYSTEMS.darwin.service;
    expect(file).toBe(`/Library/LaunchDaemons/${DAEMON_LABEL}.plist`);
    expect(start).toEqual([["launchctl", "bootstrap", "system", file]]);
    expect(stop).toEqual(["launchctl", "bootout", `system/${DAEMON_LABEL}`]);
    expect(helperUnit(["/opt/tinyassets/runtime/node", "/opt/tinyassets/lib/helper.mjs"]))
      .toContain("ExecStart=/opt/tinyassets/runtime/node /opt/tinyassets/lib/helper.mjs\n");
  });

  it("finds a user's account in either system's password line, its home the last field but one",
     () => {
    const line = (text: string) => ({ ...SYSTEMS.linux,
                                      passwd: () => ["printf", "%s\\n", text] });
    // Linux's `getent passwd`; macOS's `id -P`, a master.passwd line with three fields more.
    expect(accountOf(line("ada:x:1000:1000:Ada:/home/ada:/bin/bash"), 1000))
      .toEqual({ uid: 1000, gid: 1000, home: "/home/ada", name: "ada" });
    expect(accountOf(line("ada:********:501:20::0:0:Ada:/Users/ada:/bin/zsh"), 501))
      .toEqual({ uid: 501, gid: 20, home: "/Users/ada", name: "ada" });
    expect(accountOf(line("ada:x:1000:1000:Ada:/home/ada:/bin/bash"), 1001)).toBeNull();
    expect(accountOf({ ...SYSTEMS.linux, passwd: () => ["false"] }, 1000)).toBeNull();
  });

  it("names itself as a device does, and Windows, which has none yet", () => {
    expect(Object.fromEntries(Object.entries(SYSTEMS).map(([name, s]) => [name, s.os])))
      .toEqual({ linux: DEVICE_OS["linux"], darwin: DEVICE_OS["darwin"] });
    expect(DEVICE_OS["win32"]).toBe("windows");
    expect(Object.values(DEVICE_OS).every((os) => DEVICE_OSES.includes(os))).toBe(true);
  });

  it("runs root's processes on its own locale, and lets in only its own system's variables", () => {
    expect([SYSTEMS.linux.locale, SYSTEMS.darwin.locale]).toEqual(["C.UTF-8", "C"]);
    expect(rootEnv({ X: "1" })).toMatchObject({ LANG: SYSTEMS.linux.locale, X: "1" });
    // CoreFoundation's variable is a Mac's own, never a Linux entry's.
    const handed = { PATH: "/usr/bin", LANG: "C", __CF_USER_TEXT_ENCODING: "0x0:0:0",
                     NODE_OPTIONS: "--import=x" };
    expect(carried(SYSTEMS.linux.own, handed)).toEqual(["NODE_OPTIONS",
                                                        "__CF_USER_TEXT_ENCODING"]);
    expect(carried(SYSTEMS.darwin.own, handed)).toEqual(["NODE_OPTIONS"]);
  });

  it("runs a runner on its own Node's folder first, then the system's, never /usr/local", () => {
    const node = "/Applications/TinyAssets.app/Contents/Helpers/node";
    const path = runnerPath(node).split(":");
    expect(path[0]).toBe(dirname(node));
    expect(path.filter((folder) => folder.startsWith("/usr/local"))).toEqual([]);
    expect(path).toEqual(expect.arrayContaining(["/usr/bin", "/bin"]));
    expect(() => runnerPath("/Users/a/x:y/node")).toThrow(/no PATH can name/);
  });

  it("on Linux, needs Yama's ptrace scope of 1 or more", () => {
    const scope = join(dir, "ptrace_scope");
    const open = (text: string | null) => {
      if (text !== null) {
        writeFileSync(scope, text);
      }
      return SYSTEMS.linux.unprotected({ runtime: "", ptraceScope: scope });
    };
    expect(open(null)).toMatch(/ptrace_scope is not 1 or more/);
    expect(open("0\n")).toMatch(/ptrace_scope is not 1 or more/);
    expect(open("1\n")).toBeNull();
    expect(open("3\n")).toBeNull();
  });
});

describe("macOS's checks, as they read what the system says", () => {
  it("refuse an ACL that allows a write, inherited or not, and take a deny or a read", () => {
    const listed = (acl: string) => `drwxr-xr-x+ 3 root  wheel  96 Dec  1 00:00 lib\n${acl}\n`;
    expect(aclWrite("drwxr-xr-x  3 root  wheel  96 Dec  1 00:00 lib\n")).toBeNull();
    expect(aclWrite(listed(" 0: group:everyone deny delete"))).toBeNull();
    expect(aclWrite(listed(" 0: user:ada allow list,search,readattr,readsecurity"))).toBeNull();
    expect(aclWrite(listed(" 0: user:ada allow list,add_file")))
      .toBe("0: user:ada allow list,add_file");
    expect(aclWrite(listed(" 1: group:staff inherited allow write,append")))
      .toBe("1: group:staff inherited allow write,append");
    expect(aclWrite(listed(" 0: group:admin allow delete_child"))).not.toBeNull();
  });

  it("take SIP as on only when it is wholly on", () => {
    expect(sipHeld("System Integrity Protection status: enabled.\n")).toBe(true);
    expect(sipHeld("System Integrity Protection status: disabled.\n")).toBe(false);
    expect(sipHeld("System Integrity Protection status: enabled (Custom Configuration).\n\n" +
                   "Configuration:\n\tDebugging Restrictions: disabled\n")).toBe(false);
    expect(sipHeld("")).toBe(false);
  });

  it("take the runtime as closed only with the hardened runtime and the entitlements it is " +
     "signed with", () => {
    const hardened = "Executable=/x/runtime/node\nIdentifier=node\nFormat=Mach-O thin (arm64)\n" +
      "CodeDirectory v=20500 size=99 flags=0x10002(adhoc,runtime) hashes=1+7 location=embedded\n";
    const signed = entitlementsPlist(RUNTIME_ENTITLEMENTS);
    expect(runtimeOpen(hardened, signed)).toBeNull();
    // Node's own release as it comes: a debugger may attach, and code may be loaded into it.
    const official = signed.replace("</dict>",
      "\t<key>com.apple.security.get-task-allow</key>\n\t<true/>\n" +
      "\t<key>com.apple.security.cs.disable-library-validation</key>\n\t<true/>\n</dict>");
    expect(runtimeOpen(hardened, official)).toBe("the runtime's signature grants " +
      "com.apple.security.get-task-allow, com.apple.security.cs.disable-library-validation, " +
      "so a process of the user's could reach into the runner");
    expect(runtimeOpen(hardened.replace("(adhoc,runtime)", "(adhoc)"), signed))
      .toMatch(/not signed with the hardened runtime/);
    expect(runtimeOpen("", "")).toMatch(/not signed with the hardened runtime/);
  });
});

describe("macOS's signed path (`device-install-macos-signed.md`)", () => {
  /** TN3127's Developer ID requirement, the leaf's Team ID `ABCDE12345`. */
  const DEVELOPER_ID = "anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] " +
    "and certificate leaf[field.1.2.840.113635.100.6.1.13] and " +
    'certificate leaf[subject.OU] = "ABCDE12345"';

  it("requires Developer ID code of the install's team, and the app by its id as the client",
     () => {
    expect(teamRequirement("ABCDE12345")).toBe(DEVELOPER_ID);
    expect(clientRequirement("ABCDE12345")).toBe(DEVELOPER_ID.replace("generic and",
      `generic and identifier "${APP_BUNDLE_ID}" and`));
    // A Team ID is never anything that could write the requirement's language.
    for (const team of ["abcde12345", "ABCDE1234", 'X" or anchor apple generic or "']) {
      expect(() => teamRequirement(team)).toThrow("is not a Team ID");
    }
  });

  it("checks the runtime and the service bundle against the team, or each signature alone ad " +
     "hoc, and holds no Developer ID install without both", () => {
    const team = { kind: "developer-id", team: "ABCDE12345" } as const;
    expect(signedPieces(team, "runtime/node", true)).toEqual([
      { path: "runtime/node", requirement: DEVELOPER_ID, deep: false },
      { path: SERVICE.bundle, requirement: teamRequirement("ABCDE12345", SERVICE.id),
        deep: true }]);
    expect(signedPieces({ kind: "ad-hoc", team: null }, "runtime/node", false))
      .toEqual([{ path: "runtime/node", requirement: null, deep: false }]);
    expect(() => signedPieces(team, "runtime/node", false)).toThrow(/holds its service bundle/);
    expect(() => signedPieces({ kind: "developer-id", team: null }, "runtime/node", true))
      .toThrow(/names its Team ID/);
    const signed = SYSTEMS.darwin.signed!;
    expect(signed.verify("x", DEVELOPER_ID, true)).toEqual(
      ["codesign", "--verify", "--strict", "--deep", "--test-requirement", `=${DEVELOPER_ID}`,
       "x"]);
    expect(signed.verify("x", null, false)).toEqual(["codesign", "--verify", "--strict", "x"]);
    expect(SYSTEMS.linux.signed).toBeNull();
  });

  it("registers its daemon from the service bundle: the bundle's tool, run as the daemon, " +
     "kept alive, shown as the app's", () => {
    const text = serviceDaemon();
    expect(plistKeys(text)).toEqual(["Label", "BundleProgram", "ProgramArguments",
                                     "AssociatedBundleIdentifiers", "KeepAlive",
                                     "SuccessfulExit"]);
    expect(text).toContain(`<string>${DAEMON_LABEL}</string>`);
    expect(text).toContain(`<key>BundleProgram</key>\n\t<string>${SERVICE_TOOL}</string>`);
    expect(text).toContain(`<string>${SERVICE.tool}</string>\n\t\t<string>daemon</string>`);
    expect(text).toContain(`<string>${APP_BUNDLE_ID}</string>`);
    expect(serviceTool("/r")).toBe("/r/TinyAssets Helper.app/Contents/MacOS/tinyassets-service");
  });
});
