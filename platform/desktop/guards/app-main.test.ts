/**
 * The packaged app's own binary (`build/app-main.c`), compiled here by the system's C compiler
 * with the definitions the Mac build gives it (`appMainDefines`) and a stand-in for Electron's
 * framework entry, `ElectronMain`, which says it was reached. Given any argument, the binary
 * says `ARGUMENTS_REFUSED` and exits 1 without reaching Electron, so a caller's switch, and a
 * start as one of Chromium's children (`--type=…`), never run; given none, it hands off. The
 * hosted Macs run the real one against Electron's framework (`test/packaged.mjs` `launch`).
 * And it is held to Electron's own `main` at the pinned version, which the decision log quotes
 * whole (`device-install-macos-signed.md` research §5): each call the quote makes in the app's
 * binary (its helper apps' blocks compiled out), a name before `(` with any template arguments
 * between, is made by `app-main.c` in the same order or named there as not made. A `>(` not
 * read so (nested template arguments), and a helper block that might hold a step of the app's
 * binary (another branch, a nested conditional, any other condition), fail, for a person to
 * read. The quote's label and its source URL must both name the Electron `package.json` pins,
 * so bumping Electron fails until the quote names the new version. The guard reads only the
 * repository: it cannot fetch the file, so the SHA-256 the log records beside the URL is for a
 * person to check against it.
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

/**
 * The calls `code` makes, each named once, in the order first made; `main` and keywords not.
 * A call is a name before `(`, template arguments (`<…>`) allowed between them. Any other `>(`
 * may be a call not read (nested template arguments), so it fails, for a person to read.
 */
function calls(code: string): string[] {
  const call = /([A-Za-z_]\w*)\s*(?:<[^<>()]*>\s*)?\(/g;
  expect(code.replace(call, "").match(/>\s*\(.*/g), "a `>(` not read as a call").toBeNull();
  return [...new Set([...code.matchAll(call)].map((at) => at[1]!)
    .filter((name) => !["main", "if", "for", "while", "return", "sizeof"].includes(name)))];
}

/**
 * The quoted `main` less its helper apps' blocks, compiled out of the app's binary. Each must
 * be a plain `#if defined(HELPER_EXECUTABLE)`, `&& !IS_MAS_BUILD()` allowed, holding no other
 * branch or conditional: anything else may run in the app's binary, so it fails.
 */
function appOnly(main: string): string {
  const lines = main.split("\n");
  const kept: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at]!.trim();
    if (!/^#\s*(if|ifdef|ifndef|elif)\b/.test(line) || !line.includes("HELPER_EXECUTABLE")) {
      kept.push(lines[at]!);
      continue;
    }
    expect(line, "a helper block's condition").toMatch(
      /^#if defined\(HELPER_EXECUTABLE\)( && !IS_MAS_BUILD\(\))?$/);
    const end = lines.findIndex((other, index) => index > at && /^\s*#\s*endif\b/.test(other));
    expect(end, `${line} has no #endif`).toBeGreaterThan(at);
    expect(lines.slice(at + 1, end).filter((inner) => /^\s*#\s*(if|else|elif)/.test(inner)),
           `${line} holds another branch or conditional`).toEqual([]);
    at = end;
  }
  return kept.join("\n");
}

/** Electron's own `main` as the log quotes it: the version its label and URL name, the calls
 * the app's binary makes. */
function upstream(): { label: string; url: string; made: string[] } {
  const at = new RegExp("Electron's own `main` at v(\\S+), quoted whole\\n\\s*" +
    "\\(https://raw\\.githubusercontent\\.com/electron/electron/v([^/]+)/shell/app/" +
    "electron_main_mac\\.cc,\\n\\s*SHA-256 `[0-9a-f]{64}`, read [^\\n]*\\n\\s*\\n" +
    "\\s*```cpp\\n([\\s\\S]*?)\\n\\s*```").exec(readFileSync(LOG, "utf8"));
  expect(at, "the log quotes no `main` of Electron's with its URL and SHA-256").not.toBeNull();
  return { label: at![1]!, url: at![2]!, made: calls(appOnly(at![3]!)) };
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
    const { label, url } = upstream();
    expect([label, url]).toEqual([electron, electron]);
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
