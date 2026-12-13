/**
 * An engine home's keychain view (`homeKeychain`, `device-signin-macos-store.md`), on any host:
 * the system table's data, and the preferences a home's making writes. What `security` and
 * each CLI then do with them is the keychain probe's (`test/keychain-probe-macos.ts`, CI's
 * macOS runners). And the policy tier (`policyTier`), read from real files at the record's
 * own admin sources, which the records served here root under each test's folder
 * (`device-managed-settings.md` §10).
 */
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Served, served } from "../../sources/src/served.ts";
import { keychainPlist, SYSTEMS } from "../install/system.ts";

/** The system the runner takes itself to be on, and the folder the machine's paths are under. */
const stand = vi.hoisted(() => ({ system: "darwin" as "darwin" | "linux", machine: "" }));

vi.mock("./layout.ts", async (real) => ({
  ...await real<typeof import("./layout.ts")>(),
  deviceSystem: () => stand.system,
}));

// Every served record as it is, its tier's admin sources under `stand.machine`.
vi.mock("../../sources/src/served.ts", async (real) => {
  const actual = await real<typeof import("../../sources/src/served.ts")>();
  const rooted = (rec: Served): Served => {
    const decide = rec.cli.decide;
    const device = "unsupported" in decide ? undefined : decide.device;
    if (device?.policy === undefined) {
      return rec;
    }
    const under = (paths: readonly string[]) => paths.map((path) => `${stand.machine}${path}`);
    const { darwin, linux } = device.policy.admin_sources;
    return { ...rec, cli: { ...rec.cli, decide: { ...decide, device: { ...device, policy: {
      ...device.policy, admin_sources: { darwin: under(darwin), linux: under(linux) } } } } } };
  };
  return { ...actual,
           served: () => new Map([...actual.served()].map(([id, rec]) => [id, rooted(rec)])) };
});

const { deviceLayout } = await import("./layout.ts");
const { engineHome, policyTier } = await import("./signins.ts");

const CLAUDE = served().get("claude-code")!;
const VIEW = SYSTEMS.darwin.homeKeychain!;
/** The file every home is given: made from the entry, its one source. */
const FILE = keychainPlist(VIEW.entry);

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-signins-"));
  stand.system = "darwin";
  stand.machine = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Each `<key>` of a property list, and each value of its entries, in order. */
const keys = (plist: string) => [...plist.matchAll(/<key>([^<]+)<\/key>/g)].map((key) => key[1]);
const values = (plist: string) => [...plist.matchAll(
  /<(?:string|integer)>([^<]+)<\/(?:string|integer)>/g)].map((each) => each[1]);

describe("an engine home's keychain view", () => {
  it("is macOS's System keychain, the default and whole search list of the home's preferences",
     () => {
    expect(VIEW.path).toBe("Library/Preferences/com.apple.security.plist");
    expect(VIEW.entry).toEqual({ DbName: "/Library/Keychains/System.keychain",
                                 GUID: "{87191ca3-0fc9-11d4-849a-000502b52122}",
                                 SubserviceType: 6 });
    const entry = ["DbName", "GUID", "SubserviceType"];
    expect(keys(FILE)).toEqual(["DLDBSearchList", ...entry, "DefaultKeychain", ...entry]);
    const each = [VIEW.entry.DbName, VIEW.entry.GUID, String(VIEW.entry.SubserviceType)];
    expect(values(FILE)).toEqual([...each, ...each]);
    expect(SYSTEMS.linux.homeKeychain).toBeNull();
  });

  it("is written in the home where none is, the user's alone, and kept as it is after", () => {
    const layout = deviceLayout(join(dir, "data"), join(dir, "cache"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    const file = join(home, VIEW.path);
    expect(readFileSync(file, "utf8")).toBe(FILE);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const written = statSync(file).ino;
    expect(engineHome(layout, CLAUDE)).toBe(home);
    expect(statSync(file).ino).toBe(written);
  });

  it("is written again where the home's preferences say anything else", () => {
    const layout = deviceLayout(join(dir, "data"), join(dir, "cache"), process.execPath);
    const file = join(engineHome(layout, CLAUDE), VIEW.path);
    writeFileSync(file, FILE.replace(VIEW.entry.DbName, "/Users/a/login.keychain-db"));
    engineHome(layout, CLAUDE);
    expect(readFileSync(file, "utf8")).toBe(FILE);
  });

  it("fails the home loudly where a link stands on its path", () => {
    const layout = deviceLayout(join(dir, "data"), join(dir, "cache"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    rmSync(join(home, "Library"), { recursive: true });
    mkdirSync(join(dir, "elsewhere"));
    symlinkSync(join(dir, "elsewhere"), join(home, "Library"));
    expect(() => engineHome(layout, CLAUDE)).toThrow();
  });

  it("is none on Linux: no preferences written", () => {
    stand.system = "linux";
    const layout = deviceLayout(join(dir, "data"), join(dir, "cache"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    expect(statSync(join(home, "Library"), { throwIfNoEntry: false })).toBeUndefined();
  });
});

describe("the policy tier", () => {
  // The status check's answer, as `claude auth status` gives it for a claude.ai login.
  const PRO = { loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro" };
  const tier = (status: Record<string, unknown> | null = PRO) =>
    policyTier(stand.system, () => Promise.resolve(status));
  /** The record's admin sources on the runner's system, each under the test's folder. */
  const sources = () => {
    const decide = served().get("claude-code")!.cli.decide;
    const paths = "unsupported" in decide ? [] : decide.device?.policy?.admin_sources[stand.system];
    expect(paths?.length).toBeGreaterThan(0);
    expect(paths!.every((path) => path.startsWith(`${dir}/`))).toBe(true);
    return paths!;
  };
  /** A file of `text`, a folder, or a link to itself that no read gets through, at `path`. */
  const put = (path: string, what: string | { folder: true } | { loop: true }) => {
    mkdirSync(dirname(path), { recursive: true });
    if (typeof what === "string") {
      writeFileSync(path, what);
    } else if ("folder" in what) {
      mkdirSync(path);
    } else {
      symlinkSync(path, path);
    }
  };

  it("holds where no policy source of the machine's own stands", async () => {
    for (const system of ["linux", "darwin"] as const) {
      stand.system = system;
      expect(await tier(), system).toEqual(["claude-code"]);
    }
  });

  it("holds beside a source that says it merges, and nowhere else: fail safe", async () => {
    const MERGES = JSON.stringify({ parentSettingsBehavior: "merge" });
    for (const system of ["linux", "darwin"] as const) {
      stand.system = system;
      for (const path of sources()) {
        for (const [what, held] of [[MERGES, ["claude-code"]], ["{}", []], ["", []],
                                    ["not json", []], [{ folder: true }, []],
                                    [{ loop: true }, []]] as const) {
          put(path, what);
          expect(await tier(), `${path}: ${JSON.stringify(what)}`).toEqual(held);
          rmSync(path, { recursive: true });
        }
      }
    }
  });

  it("holds only for a sign-in no server-managed policy reaches: fail safe", async () => {
    stand.system = "linux";
    expect(await tier({ ...PRO, subscriptionType: "max" })).toEqual(["claude-code"]);
    for (const status of [{ ...PRO, subscriptionType: "team" },
                          { ...PRO, subscriptionType: "enterprise" },
                          { ...PRO, subscriptionType: null }, { loggedIn: true },
                          { ...PRO, subscriptionType: ["pro"] },
                          { ...PRO, apiKeySource: "ANTHROPIC_API_KEY" },
                          { ...PRO, authMethod: "console" }, { ...PRO, loggedIn: false }, null]) {
      expect(await tier(status), JSON.stringify(status)).toEqual([]);
    }
    // A status check that throws is not held, and fails no report.
    expect(await policyTier("linux", () => Promise.reject(new Error("no spawn")))).toEqual([]);
  });
});
