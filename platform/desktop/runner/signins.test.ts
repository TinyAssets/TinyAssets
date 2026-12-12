/**
 * An engine home's keychain view (`homeKeychain`, `device-signin-macos-store.md`), on any host:
 * the system table's data, and the preferences a home's making writes. What `security` and
 * each CLI then do with them is the keychain probe's (`test/keychain-probe-macos.ts`, CI's
 * macOS runners).
 */
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { served } from "../../sources/src/served.ts";
import { keychainPlist, SYSTEMS } from "../install/system.ts";

/** The system the runner takes itself to be on. */
const stand = vi.hoisted(() => ({ system: "darwin" as "darwin" | "linux" }));

vi.mock("./layout.ts", async (real) => ({
  ...await real<typeof import("./layout.ts")>(),
  deviceSystem: () => stand.system,
}));

const { deviceLayout } = await import("./layout.ts");
const { engineHome } = await import("./signins.ts");

const CLAUDE = served().get("claude-code")!;
const VIEW = SYSTEMS.darwin.homeKeychain!;
/** The file every home is given: made from the entry, its one source. */
const FILE = keychainPlist(VIEW.entry);

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-signins-"));
  stand.system = "darwin";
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
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    const file = join(home, VIEW.path);
    expect(readFileSync(file, "utf8")).toBe(FILE);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const written = statSync(file).ino;
    expect(engineHome(layout, CLAUDE)).toBe(home);
    expect(statSync(file).ino).toBe(written);
  });

  it("is written again where the home's preferences say anything else", () => {
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    const file = join(engineHome(layout, CLAUDE), VIEW.path);
    writeFileSync(file, FILE.replace(VIEW.entry.DbName, "/Users/a/login.keychain-db"));
    engineHome(layout, CLAUDE);
    expect(readFileSync(file, "utf8")).toBe(FILE);
  });

  it("fails the home loudly where a link stands on its path", () => {
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    rmSync(join(home, "Library"), { recursive: true });
    mkdirSync(join(dir, "elsewhere"));
    symlinkSync(join(dir, "elsewhere"), join(home, "Library"));
    expect(() => engineHome(layout, CLAUDE)).toThrow();
  });

  it("is none on Linux: no preferences written", () => {
    stand.system = "linux";
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    expect(statSync(join(home, "Library"), { throwIfNoEntry: false })).toBeUndefined();
  });
});
