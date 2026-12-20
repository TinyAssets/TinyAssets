/**
 * The helper's daemon on macOS's Developer ID path (`install/install.ts` `signedService`,
 * `docs/decisions/untangle-2026-11/device-install-macos-signed.md`), with the system's commands
 * stood in for by scripts that log each call and answer as a test sets them: awaiting an
 * administrator's approval is the one outcome that does not fail the install; any other
 * register outcome, a failed `launchctl asuser` or `sudo`, a failed stop of a loaded legacy
 * daemon and a failed restart of an enabled one each fail it, naming what failed. What the real
 * commands do is the package check's (`test/packaged.mjs` `service`) and the first signed
 * install's.
 */
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { signedService } from "../install/install.ts";
import { serviceTool, type SignedInstall } from "../install/system.ts";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-signed-service-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * A stand-in command `name` that logs its argv and runs `body` (sh), its path. Each runs on
 * root's environment, so what it answers is written into it, never read from a variable.
 */
function standIn(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\necho "${name} $*" >> "${dir}/calls"\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

/** The commands' calls so far, each one line. */
function calls(): string[] {
  const log = join(dir, "calls");
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
}

/**
 * The system's commands stood in for: `asuser` runs the tool's verb as the user and answers
 * `register` as `register` says (its output and exit status), every other verb 0; `restart`,
 * `loaded` and the legacy `stop` exit as given.
 */
function commands(o: { register: string; asuser?: string; restart?: number; loaded?: number;
                       stop?: number }): { signed: SignedInstall; stop: readonly string[] } {
  const asuser = standIn("asuser", o.asuser ?? `case "$3" in register) ${o.register} ;; esac`);
  return {
    signed: {
      verify: () => [], unzip: () => [],
      asUser: (uid, argv) => [asuser, String(uid), ...argv],
      restart: [standIn("kickstart", `exit ${o.restart ?? 0}`)],
      loaded: [standIn("print", `exit ${o.loaded ?? 1}`)],
    },
    stop: [standIn("bootout", `echo "bootout: Boot-out failed: 5: Input/output error" >&2
exit ${o.stop ?? 0}`)],
  };
}

/** `signedService` with `o`'s commands and a legacy file where `legacy` says: its failure. */
function served(o: Parameters<typeof commands>[0], legacy = false): string | null {
  const { signed, stop } = commands(o);
  const file = join(dir, "io.tinyassets.helper.plist");
  if (legacy) {
    writeFileSync(file, "<plist/>\n");
  }
  try {
    return `ok: ${signedService("/root", 501, signed, { file, stop })}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("the helper's daemon on Developer ID's path", () => {
  it("is registered as the user and, enabled, restarted on the new install", () => {
    expect(served({ register: "echo enabled" })).toBe("ok: enabled");
    expect(calls()).toEqual([`asuser 501 ${serviceTool("/root")} register`, "kickstart"]);
  });

  it("awaiting approval, opens Login Items and does not fail the install", () => {
    expect(served({ register: "echo requires-approval; exit 2" })).toBe("ok: requires-approval");
    expect(calls().map((call) => call.split(" ").at(-1))).toEqual(["register", "approve"]);
  });

  it("fails the install on any other register outcome, naming it", () => {
    for (const [register, said] of [
      ["echo not-registered; echo 'Operation not permitted' >&2; exit 1",
       /not registered .*register: not-registered, Operation not permitted/],
      ["echo not-found; exit 1", /register: not-found, status 1/],
      ["echo requires-approval; exit 1", /register: requires-approval, status 1/],
      ["echo enabled; exit 2", /register: enabled, status 2/],
    ] as const) {
      expect(served({ register }), register).toMatch(said);
    }
    expect(calls().filter((call) => call.startsWith("kickstart"))).toEqual([]);
  });

  it("fails the install when the user's session or sudo refuses the tool", () => {
    expect(served({ register: "", asuser: 'echo "sudo: unknown uid 501" >&2; exit 1' }))
      .toMatch(/not registered .*register: no state, sudo: unknown uid 501/);
    expect(served({ register: "", asuser: "exit 113" }))
      .toMatch(/not registered .*register: no state, status 113/);
  });

  it("fails the install when an enabled daemon is not restarted on the new files", () => {
    expect(served({ register: "echo enabled", restart: 1 }))
      .toMatch(/could not be restarted on the new install \(.*kickstart: status 1\)/);
  });

  it("stops a loaded legacy daemon before it registers, failing the install if it can't, " +
     "and stops none that is not loaded", () => {
    expect(served({ register: "echo enabled", loaded: 0, stop: 5 }, true))
      .toMatch(/legacy helper daemon .* could not be stopped .*Input\/output error/);
    expect(calls().map((call) => call.split(" ")[0])).toEqual(["print", "bootout"]);
    rmSync(join(dir, "calls"));
    expect(served({ register: "echo enabled", loaded: 0, stop: 0 }, true)).toBe("ok: enabled");
    expect(existsSync(join(dir, "io.tinyassets.helper.plist"))).toBe(false);
    rmSync(join(dir, "calls"));
    expect(served({ register: "echo enabled", loaded: 1 }, true)).toBe("ok: enabled");
    expect(calls().map((call) => call.split(" ")[0])).toEqual(["print", "asuser", "kickstart"]);
  });
});
