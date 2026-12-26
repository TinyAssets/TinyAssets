/**
 * The packaged app's own binary (`build/app-main.c`), compiled here by the system's C compiler
 * with the definitions the Mac build gives it (`appMainDefines`) and a stand-in for Electron's
 * framework entry, `ElectronMain`, which says it was reached. Given any argument, the binary
 * says `ARGUMENTS_REFUSED` and exits 1 without reaching Electron, so a caller's switch, and a
 * start as one of Chromium's children (`--type=…`), never run; given none, it hands off. The
 * hosted Macs run the real one against Electron's framework (`test/packaged.mjs` `launch`).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
});
