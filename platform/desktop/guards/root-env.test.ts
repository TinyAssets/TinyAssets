/**
 * Everything the protected install runs as root runs on root's own environment (`install/
 * system.ts` `rootEnv`), never the caller's: under `sudo -E` that is the user's, and a variable
 * steers what root runs (`TAR_OPTIONS`, `XZ_DEFAULTS`, npm's settings). So every spawn in the
 * installer and the helper names its `env`, and none is built from `process.env`. The entry that runs
 * the installer's every command clean (`install/tinyassets-install.sh`) is the root trials' to
 * show (`test/root.mjs`).
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const DESKTOP = join(import.meta.dirname, "..");

/**
 * The sources that run as root under `base`: the installer and the helper, every folder down,
 * tests apart.
 */
export function rootSources(base = DESKTOP): Map<string, string> {
  return new Map(["install", "helper"].flatMap((dir) =>
    readdirSync(join(base, dir), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => [`${dir}/${name.split("\\").join("/")}`,
                      readFileSync(join(base, dir, name), "utf8")] as const)));
}

/**
 * `text` with its comments blanked and, unless `keepStrings`, its strings' text blanked too
 * (a template's `${...}` stays code), every line kept: so a word in a comment or a message is
 * never counted, and nothing in one hides the code after it.
 */
export function codeOf(text: string, keepStrings = false): string {
  let out = "";
  const quotes: string[] = [];  // the open strings, innermost last; "}" a template's `${`
  for (let at = 0; at < text.length; at++) {
    const c = text[at]!;
    const next = text[at + 1];
    const inString = quotes.length > 0 && quotes.at(-1) !== "}";
    if (!inString && c === "/" && next === "/") {
      const end = text.indexOf("\n", at);
      at = (end < 0 ? text.length : end) - 1;
      continue;
    }
    if (!inString && c === "/" && next === "*") {
      const end = text.indexOf("*/", at + 2);
      const comment = text.slice(at, end < 0 ? text.length : end + 2);
      out += comment.replace(/[^\n]/g, "");
      at += comment.length - 1;
      continue;
    }
    if (inString) {
      const quote = quotes.at(-1)!;
      if (c === "\\") {
        out += keepStrings ? c + (next ?? "") : "  ";
        at++;
      } else if (c === quote) {
        quotes.pop();
        out += c;
      } else if (quote === "`" && c === "$" && next === "{") {
        quotes.push("}");
        out += "${";
        at++;
      } else {
        out += keepStrings || c === "\n" ? c : " ";
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quotes.push(c);
    } else if (c === "{" && quotes.length > 0) {
      quotes.push("{");
    } else if (c === "}" && (quotes.at(-1) === "}" || quotes.at(-1) === "{")) {
      quotes.pop();
    }
    out += c;
  }
  return out;
}

/**
 * The members of `process` root-side code may use: none of them reads the environment. Any
 * other use of `process` (its `env` by any spelling, `process["env"]`, a destructuring, an
 * alias) is refused, as is `node:process` itself.
 */
const PROCESS_USES = Object.freeze(["arch", "argv", "exit", "exitCode", "getuid", "kill", "on",
                                    "once", "pid", "platform", "umask"]);
const PROCESS_USE = new RegExp(`^\\s*\\.\\s*(?:${PROCESS_USES.join("|")})\\b`);

/**
 * Each line of `text` that takes the caller's environment outside `install/env.ts`, the one
 * place that picks from it by name: any `process` but its named members, or `node:process`.
 * An `env` taken so, and passed by any name (`{ env }` included), would carry it to root.
 */
export function envReads(text: string): number[] {
  const code = codeOf(text).split("\n");
  const withStrings = codeOf(text, true).split("\n");
  return code.flatMap((line, at) => {
    const loose = [...line.matchAll(/\bprocess\b/g)]
      .some((use) => !PROCESS_USE.test(line.slice(use.index + use[0].length)));
    return loose || /["']node:process["']/.test(withStrings[at]!) ? [at + 1] : [];
  });
}

/** A process start: `child_process`'s, by any of its names. */
const START = /\b(spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\(/g;

/** Each process start in `text` with its whole argument list, and why it is unfit, if it is. */
export function unfitStarts(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(START)) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (; end < text.length; end++) {
      depth += text[end] === "(" ? 1 : text[end] === ")" ? -1 : 0;
      if (depth === 0) {
        break;
      }
    }
    const call = text.slice(match.index, end + 1);
    const line = text.slice(0, match.index).split("\n").length;
    if (!/\benv\s*:|[{,]\s*env\s*[,}]/.test(call)) {
      found.push(`line ${line}: ${match[1]} names no env, so it takes the caller's`);
    } else if (/process\.env/.test(call)) {
      found.push(`line ${line}: ${match[1]} builds its env from process.env`);
    }
  }
  return found;
}

describe("the processes the protected install starts as root", () => {
  it("each run on an env of its own, never one from process.env", () => {
    const found = [...rootSources()].flatMap(([path, text]) =>
      unfitStarts(text).map((why) => `${path} ${why}`));
    expect(found).toEqual([]);
    // It reads the installer's spawns at all: tar, npm, systemctl, the helper's runner.
    expect([...rootSources().values()].join("").match(START)?.length).toBeGreaterThanOrEqual(5);
  });

  it("read process.env only in env.ts, by name", () => {
    const found = [...rootSources()].filter(([path]) => path !== "install/env.ts")
      .flatMap(([path, text]) => envReads(text).map((line) => `${path} line ${line}`));
    expect(found).toEqual([]);
  });

  it("read every folder down", () => {
    const base = mkdtempSync(join(tmpdir(), "ta-root-sources-"));
    try {
      for (const path of ["install/a.ts", "install/deep/b.ts", "install/b.test.ts",
                          "helper/c.ts"]) {
        mkdirSync(join(base, path, ".."), { recursive: true });
        writeFileSync(join(base, path), "");
      }
      expect([...rootSources(base).keys()].sort())
        .toEqual(["helper/c.ts", "install/a.ts", "install/deep/b.ts"]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("see each unfit form", () => {
    // The shorthand passes its start, so the read that built it is what fails.
    const shorthand = 'const env = { ...process.env, A: "1" };\nspawnSync("npm", ci, { env });';
    expect(unfitStarts(shorthand)).toEqual([]);
    expect(envReads(shorthand)).toEqual([1]);
    expect(envReads('const uid = process.env["SUDO_UID"];')).toEqual([1]);
    // Every other way to the environment (review 6122042279).
    expect(envReads('const { env } = process;\nspawnSync("npm", ci, { env });')).toEqual([1]);
    expect(envReads('import { env } from "node:process";')).toEqual([1]);
    expect(envReads('const env = process["env"];')).toEqual([1]);
    expect(envReads("const p = process;\nconst env = p.env;")).toEqual([1]);
    expect(envReads("const env = globalThis.process.env;")).toEqual([1]);
    expect(envReads("const env = `${process.env.HOME}`;")).toEqual([1]);
    // Its named members, and a word in a message, are not the environment.
    expect(envReads('process.exit(1);\nif (process.getuid?.() !== 0) {}\n' +
                    'throw new Error("a process of the user\'s, `process` too");')).toEqual([]);
    expect(envReads("// never process.env\n/* nor process.env */")).toEqual([]);
    expect(envReads('/* one\n two */ fetch("https://x"); const e = process.env;')).toEqual([2]);
    expect(unfitStarts('spawnSync("tar", ["-x"], { stdio: "inherit" });')).toHaveLength(1);
    expect(unfitStarts('spawn("systemctl", args);')).toHaveLength(1);
    expect(unfitStarts('spawnSync("npm", ci, { cwd, env: process.env });')).toHaveLength(1);
    expect(unfitStarts('spawnSync("npm", ci, { env: { ...process.env, A: "1" } });'))
      .toHaveLength(1);
    expect(unfitStarts('spawnSync("tar", ["-x"], { input, env: rootEnv() });')).toEqual([]);
    expect(unfitStarts('spawnSync("npm", ci, { cwd: home, stdio: "inherit", env });'))
      .toEqual([]);
  });
});
