/**
 * The packaged app's own binary (`build/app-main.c`), compiled here by the system's C compiler
 * with the definitions the Mac build gives it (`appMainDefines`) and a stand-in for Electron's
 * framework entry, `ElectronMain`, which says it was reached. Given any argument, the binary
 * says `ARGUMENTS_REFUSED` and exits 1 without reaching Electron, so a caller's switch, and a
 * start as one of Chromium's children (`--type=…`), never run; given none, it hands off. The
 * hosted Macs run the real one against Electron's framework (`test/packaged.mjs` `launch`).
 * And it is held to Electron's own `main` at the pinned version, which the decision log quotes
 * whole (`device-install-macos-signed.md` research §5): each call the quote makes in the app's
 * binary (its helper apps' blocks compiled out) is made by `app-main.c` in the same order or
 * named there as not made, and the quote is of the Electron `package.json` pins, so a new
 * Electron fails here until its `main` is quoted and compared again.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const BUILD = join(import.meta.dirname, "..", "build");
const { APP_MAIN, appMainDefines } = await import(join(BUILD, "app-main.mjs")) as {
  APP_MAIN: string; appMainDefines: () => string[];
};
const { ARGUMENTS_REFUSED } = await import(join(BUILD, "mac.mjs")) as {
  ARGUMENTS_REFUSED: string;
};

const LOG = join(import.meta.dirname, "..", "..", "..", "docs", "decisions", "untangle-2026-11",
                 "device-install-macos-signed.md");

/** The calls `code` makes, each named once, in the order first made; `main` and keywords not. */
function calls(code: string): string[] {
  return [...new Set([...code.matchAll(/([A-Za-z_]\w*)\s*\(/g)].map((at) => at[1]!)
    .filter((name) => !["main", "if", "for", "while", "return", "sizeof"].includes(name)))];
}

/** Electron's own `main` as the log quotes it: its version and the calls the app's binary makes. */
function upstream(): { version: string; made: string[] } {
  const at = /Electron's own `main` at v(\S+), quoted whole[\s\S]*?```cpp\n([\s\S]*?)\n\s*```/
    .exec(readFileSync(LOG, "utf8"));
  expect(at, "the log quotes no `main` of Electron's").not.toBeNull();
  // The helper apps' steps, compiled out of the app's binary.
  const app = at![2]!.replace(/^\s*#if defined\(HELPER_EXECUTABLE\)[\s\S]*?^\s*#endif.*$/gm, "");
  return { version: at![1]!, made: calls(app) };
}

/** `app-main.c`'s account of Electron's `main`: each call, made (by its own name) or not. */
function accounted(): Map<string, string | null> {
  const source = readFileSync(APP_MAIN, "utf8");
  return new Map([...source.matchAll(/^\/\/ {3}([\w, ]+): (made as `(\w+)`|made|not made)/gm)]
    .flatMap((at) => at[1]!.split(", ").map((name) => [name, at[2] === "not made" ? null
      : at[3] ?? name] as [string, string | null])));
}

/** Electron's entry, stood in for: it says it was reached, with how many arguments. */
const STAND_IN = [
  "#include <stdio.h>",
  "int ElectronMain(int argc, char *argv[]) {",
  '  printf("ElectronMain reached, argc %d", argc);',
  "  return 7;",
  "}",
  "",
].join("\n");

let work: string;
let binary: string;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "ta-app-main-"));
  binary = join(work, "app");
  writeFileSync(join(work, "stand-in.c"), STAND_IN);
  const built = spawnSync("cc", ["-x", "c", "-O2", "-Wall", "-Werror", ...appMainDefines(),
                                 "-o", binary, APP_MAIN, join(work, "stand-in.c")],
                          { encoding: "utf8" });
  expect(built.error, "no C compiler (cc) to build the app's binary with").toBeUndefined();
  expect(built.status, built.stderr).toBe(0);
});

afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

describe("the packaged app's own binary", () => {
  it.each([["--type=utility", "--utility-sub-type=node.mojom.NodeService"],
           ["--renderer-cmd-prefix=/usr/bin/env"], ["--remote-debugging-port=0"], ["-e", "1"],
           ["--"], ["notes.txt"], ["-psn_0_1234"]])(
    "refuses %j, any argument, before Electron reads it", (...args) => {
      const ran = spawnSync(binary, args, { encoding: "utf8" });
      expect([ran.status, ran.stdout, ran.stderr]).toEqual([1, "", `${ARGUMENTS_REFUSED}\n`]);
    });

  it("hands off to Electron given none", () => {
    const ran = spawnSync(binary, [], { encoding: "utf8" });
    expect([ran.status, ran.stdout, ran.stderr]).toEqual([7, "ElectronMain reached, argc 1", ""]);
  });

  it("is compared with Electron's own `main` at the version pinned", () => {
    const pinned = (JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"),
                                            "utf8")) as { dependencies?: Record<string, string>;
                     devDependencies?: Record<string, string> });
    const electron = pinned.devDependencies?.electron ?? pinned.dependencies?.electron;
    expect(upstream().version).toBe(electron);
  });

  it("makes each call of Electron's `main` in its order, or names it not made", () => {
    const { made } = upstream();
    const account = accounted();
    expect([...account.keys()].sort()).toEqual([...made].sort());
    const source = readFileSync(APP_MAIN, "utf8");
    const ours = calls(source.slice(source.indexOf("int main(")));
    const kept = made.map((name) => account.get(name)).filter((name) => name != null);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.map((name) => ours.indexOf(name!)).every((at, index, all) =>
      at >= 0 && (index === 0 || at > all[index - 1]!)), `${kept} in ${ours}`).toBe(true);
  });
});
