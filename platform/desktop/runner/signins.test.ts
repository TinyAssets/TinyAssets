/**
 * An engine home's keychain view (`homeKeychain`, `device-signin-macos-store.md`), on any host:
 * the system table's data, and the calls a home's making runs, each to a stand-in `security`
 * that keeps a home's default keychain in that home, as macOS keeps it in the preferences
 * `HOME` names. What the real `security` and each CLI then do is the keychain probe's
 * (`test/keychain-probe-macos.ts`, CI's macOS runners).
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { served } from "../../sources/src/served.ts";

/** The system the runner takes itself to be on, and the stand-in `security`'s path. */
const stand = vi.hoisted(() => ({ system: "darwin" as "darwin" | "linux", security: "" }));

vi.mock("./layout.ts", async (real) => ({
  ...await real<typeof import("./layout.ts")>(),
  deviceSystem: () => stand.system,
}));
vi.mock("../install/system.ts", async (real) => {
  const actual = await real<typeof import("../install/system.ts")>();
  const view = actual.SYSTEMS.darwin.homeKeychain!;
  const at = (argv: readonly string[]) => [stand.security, ...argv.slice(1)];
  return { ...actual, SYSTEMS: { ...actual.SYSTEMS, darwin: { ...actual.SYSTEMS.darwin,
    get homeKeychain() {
      return { keychain: view.keychain, read: at(view.read), set: at(view.set) };
    } } } };
});

const { SYSTEMS } = await vi.importActual<typeof import("../install/system.ts")>(
  "../install/system.ts");
const { deviceLayout } = await import("./layout.ts");
const { engineHome } = await import("./signins.ts");

const CLAUDE = served().get("claude-code")!;
const SYSTEM_KEYCHAIN = "/Library/Keychains/System.keychain";

let dir = "";
let calls = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-signins-"));
  calls = join(dir, "calls");
  stand.system = "darwin";
  stand.security = join(dir, "security");
  // Each call's `HOME` and arguments, one a line; a home's default kept in it, as
  // `security` prints it (quoted, indented); a set refused while `refuse` is there.
  writeFileSync(stand.security, `#!/bin/sh
echo "\${HOME-none}|$*" >> '${calls}'
case "$*" in
  "default-keychain -d user")
    [ -f "$HOME/default" ] || { echo "no default keychain" >&2; exit 1; }
    printf '    "%s"\\n' "$(cat "$HOME/default")";;
  "default-keychain -d user -s "*)
    [ -f '${dir}/refuse' ] && { echo "refused here" >&2; exit 50; }
    printf '%s' "$5" > "$HOME/default";;
  *) exit 2;;
esac
`, { mode: 0o755 });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const called = () => existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [];

describe("an engine home's keychain view", () => {
  it("is macOS's System keychain, read and set in the home's own preference domain", () => {
    const read = ["/usr/bin/security", "default-keychain", "-d", "user"];
    expect(SYSTEMS.darwin.homeKeychain).toEqual({ keychain: SYSTEM_KEYCHAIN, read,
                                                  set: [...read, "-s", SYSTEM_KEYCHAIN] });
    expect(SYSTEMS.linux.homeKeychain).toBeNull();
  });

  it("is set where the home names no default, HOME its whole env, and only read after", () => {
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    expect(called()).toEqual([`${home}|default-keychain -d user`,
                              `${home}|default-keychain -d user -s ${
                                SYSTEM_KEYCHAIN}`]);
    expect(readFileSync(join(home, "default"), "utf8")).toBe(SYSTEM_KEYCHAIN);
    expect(engineHome(layout, CLAUDE)).toBe(home);
    expect(called().slice(2)).toEqual([`${home}|default-keychain -d user`]);
  });

  it("is set again where the home names another default", () => {
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    const home = engineHome(layout, CLAUDE);
    writeFileSync(join(home, "default"), `${home}/Library/Keychains/login.keychain-db`);
    engineHome(layout, CLAUDE);
    expect(called().slice(2).map((call) => call.split("|")[1]))
      .toEqual(["default-keychain -d user", `default-keychain -d user -s ${SYSTEM_KEYCHAIN}`]);
    expect(readFileSync(join(home, "default"), "utf8")).toBe(SYSTEM_KEYCHAIN);
  });

  it("refused, fails the home loudly, saying why", () => {
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    writeFileSync(join(dir, "refuse"), "");
    expect(() => engineHome(layout, CLAUDE))
      .toThrow(/keychain view of .*engine-claude-code failed: .*-s \/Library\/Keychains\/System\.keychain exited 50: refused here/);
  });

  it("whose command cannot start, fails the home loudly", () => {
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    rmSync(stand.security);
    expect(() => engineHome(layout, CLAUDE)).toThrow(/keychain view of .* failed: .*ENOENT/);
  });

  it("is none on Linux: no call", () => {
    stand.system = "linux";
    const layout = deviceLayout(join(dir, "data"), process.execPath);
    expect(existsSync(engineHome(layout, CLAUDE))).toBe(true);
    expect(called()).toEqual([]);
  });
});
