/**
 * A device run kept to its own paths (`confine.ts`), read in Node on any host: the Seatbelt
 * profile's rules (deny by default; IP open; no Unix socket but DNS's; four Mach services and
 * no other), the argv that starts a command under it, each run's reach, the start's self-test
 * refusing a wrapper that does not hold, and Linux's `launcher_missing`. That the profile holds
 * on a Mac is proved here on CI's macOS runner (`platform-desktop-macos.yml` `confine`), and
 * for the packaged Node and each engine by the macOS package check (`test/engines.mjs`).
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  confinement, DNS_SOCKET, homeReach, MACH_SERVICES, runReach, SANDBOX_EXEC, seatbelt,
  seatbeltProfile, selfTest,
} from "./confine.ts";
import { deviceLayout, type DeviceLayout } from "./layout.ts";

let dir = "";
let layout: DeviceLayout;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-confine-test-"));
  layout = deviceLayout(join(dir, "data"), join(dir, "cache"), process.execPath);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** The profile's rules, one a line, its comments dropped. */
function rules(profile: string): string[] {
  return profile.split("\n").filter((line) => line !== "" && !line.startsWith(";"));
}

describe("the run profile", () => {
  const profile = seatbeltProfile(2, 3);

  it("denies by default, and names each path by its parameter", () => {
    expect(rules(profile).slice(0, 2)).toEqual(["(version 1)", "(deny default)"]);
    for (const param of ["READ_0", "READ_1", "WRITE_0", "WRITE_1", "WRITE_2"]) {
      expect(profile).toContain(`(subpath (param "${param}"))`);
    }
    expect(profile).not.toContain("READ_2");
    expect(profile).not.toContain("WRITE_3");
    // Only a written path is written: the read ones are read and run.
    const written = rules(profile).filter((rule) => /file-write\*/.test(rule)
      && rule.includes("(param "));
    expect(written).toEqual(['(allow file-read* file-write* (subpath (param "WRITE_0")) ' +
      '(subpath (param "WRITE_1")) (subpath (param "WRITE_2")))']);
  });

  it("opens IP as the user's own machine's, and reaches no Unix socket but the system's DNS",
     () => {
    const network = rules(profile).filter((rule) => /network|unix-socket|system-socket/.test(rule));
    expect(network).toEqual([
      '(allow network-outbound (remote ip "*:*"))',
      '(allow network-inbound (local ip "*:*"))',
      '(allow network-bind (local ip "*:*"))',
      "(allow system-socket (socket-domain AF_UNIX))",
      "(allow system-socket (require-all (socket-domain AF_SYSTEM) (socket-protocol 2)))",
      `(allow network-outbound (literal "${DNS_SOCKET}"))`,
    ]);
  });

  it("looks up four Mach services and no other: no Keychain, LaunchServices or Apple Events",
     () => {
    const mach = rules(profile).filter((rule) => rule.includes("mach-"));
    expect(mach).toEqual([
      `(allow mach-lookup ${MACH_SERVICES.map((name) => `(global-name "${name}")`).join(" ")})`,
      '(deny mach-lookup (xpc-service-name-prefix ""))']);
    expect(MACH_SERVICES).not.toContain("com.apple.SecurityServer");
    for (const kind of ["appleevent-send", "lsopen", "user-preference", "mach-register",
                        "(allow default", "file-read* (subpath \"/Users", "/private/var/folders",
                        "(subpath \"/Applications", "(subpath \"/Volumes"]) {
      expect(profile, kind).not.toContain(kind);
    }
  });

  it("reads the root's own listing, which dyld needs, and nothing under the root by it", () => {
    const root = rules(profile).filter((rule) => rule.includes('"/"'));
    expect(root).toEqual([
      '(allow file-read-metadata (literal "/") (literal "/etc") (literal "/var") ' +
        '(literal "/tmp") (literal "/private") (literal "/private/var"))',
      '(allow file-read-data (literal "/"))']);
    expect(profile).not.toContain('(subpath "/")');
    expect(profile).not.toContain("kern.bootargs");
    expect(profile).not.toContain("lockdown_mode_state");
  });

  it("reads the system's own folders, never /usr/local, and writes none of them", () => {
    expect(profile).toContain('(deny file-read* file-map-executable (subpath "/usr/local"))');
    const allowsUsr = rules(profile).findIndex((rule) => rule.includes('(subpath "/usr")'));
    const deniesLocal = rules(profile).findIndex((rule) => rule.includes("/usr/local"));
    expect(allowsUsr).toBeGreaterThanOrEqual(0);
    expect(deniesLocal).toBeGreaterThan(allowsUsr);
    for (const rule of rules(profile).filter((each) => each.includes("file-write*"))) {
      expect(rule, rule).toMatch(/param "WRITE_|\/dev\/ptmx|\/dev\/ttys/);
    }
  });
});

describe("a command kept to its reach", () => {
  it("starts by sandbox-exec's absolute path, each path a real-path parameter, then its argv",
     () => {
    mkdirSync(join(dir, "real"));
    symlinkSync(join(dir, "real"), join(dir, "link"));
    // macOS's temporary folder is itself under a link (`/var`): the real path is past both.
    const real = realpathSync.native(join(dir, "real"));
    const argv = seatbelt({ read: [join(dir, "link"), "/not/there"], write: [real],
                            granted: [] }, ["/bin/echo", "hi"]);
    expect(argv[0]).toBe(SANDBOX_EXEC);
    expect(SANDBOX_EXEC).toBe("/usr/bin/sandbox-exec");
    expect(argv.slice(1, 2)).toEqual(["-p"]);
    expect(argv[2]).toBe(seatbeltProfile(2, 1));
    expect(argv.slice(3)).toEqual([`-DREAD_0=${real}`, "-DREAD_1=/not/there",
                                   `-DWRITE_0=${real}`, "--", "/bin/echo", "hi"]);
  });

  it("reaches, for a run, the owner's files, its home, its agent's scratch and the folders " +
     "granted it written; the engines, the pinned Node, its system folder and the hook " +
     "program read", () => {
    const home = `${layout.homes}/engine-x`;
    const scratch = `${layout.scratch}/main`;
    const system = `${layout.systems}/run_1`;
    expect(runReach(layout, home, scratch, system, "/p/hooks.cjs", [])).toEqual({
      read: [layout.engines, dirname(process.execPath), system, "/p/hooks.cjs"],
      write: [layout.workspace, home, scratch], granted: [] });
    expect(runReach(layout, home, scratch, system, null,
                    ["/Users/me/project", "/Volumes/Disk/x"]))
      .toEqual({ read: [layout.engines, dirname(process.execPath), system],
                 write: [layout.workspace, home, scratch],
                 granted: ["/Users/me/project", "/Volumes/Disk/x"] });
    expect(runReach(layout, home, scratch, system, null, []).read).toEqual(
      [layout.engines, dirname(process.execPath), system]);
    // An engine's own command (its sign-in, sign-out, status) writes its home alone.
    expect(homeReach(layout, home)).toEqual(
      { read: [layout.engines, dirname(process.execPath)], write: [home], granted: [] });
  });

  it("writes each granted folder exactly as its run checked it, never resolved again: one " +
     "swapped since for a link leads nowhere", () => {
    mkdirSync(join(dir, "data"), { recursive: true });
    const data = realpathSync.native(join(dir, "data"));
    const granted = join(realpathSync.native(dir), "granted");
    // Checked as the run started, then swapped by another run for a link to TinyAssets' data.
    symlinkSync(data, granted);
    const argv = seatbelt({ read: [], write: [], granted: [granted] }, ["/bin/echo"]);
    expect(argv).toContain(`-DWRITE_0=${granted}`);
    expect(argv.some((arg) => arg.includes(data))).toBe(false);
  });
});

describe("the start's self-test", () => {
  it("refuses a wrapper that does not hold: the confined Node read a file outside its reach",
     async () => {
    const failed = await selfTest((_reach, argv) => [...argv], process.execPath);
    expect(failed).toMatch(/"read":"ok"/);
    expect(failed).toMatch(/"socket":"ok"/);
  });

  it("refuses a wrapper whose command never starts, said", async () => {
    const failed = await selfTest(() => ["/no/such/launcher"], process.execPath);
    expect(failed).not.toBeNull();
  });

  it("names the signal that ended the confined Node, never SIGTERM's exit for every one",
     async () => {
    const failed = await selfTest(() => ["/bin/sh", "-c", "kill -ABRT $$"], process.execPath);
    expect(failed).toMatch(/exited by SIGABRT and said nothing/);
  });

  // A Mac's own proof: the profile holds this Node.
  // runs-in=platform-desktop-macos.yml:confine
  it.runIf(process.platform === "darwin")("holds on this Mac: its Node writes inside its " +
     "reach and is refused a file and a Unix socket outside it", async () => {
    expect(await selfTest(seatbelt, process.execPath)).toBeNull();
  });

  it("takes no run on Linux until its launcher lands", async () => {
    expect(await confinement("linux", layout)).toEqual({ state: "launcher_missing" });
  });
});
