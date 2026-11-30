/**
 * Everything the protected install runs as root runs on root's own environment (`install/
 * env.ts`), never the caller's: under `sudo -E` that is the user's, and a variable steers what
 * root runs (`TAR_OPTIONS`, `XZ_DEFAULTS`, npm's settings). So every spawn in the installer
 * and the helper names its `env`, and none is built from `process.env`. The entry that starts
 * the installer clean (`install/installer.sh`) is the root trials' to show (`test/root.mjs`).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const DESKTOP = join(import.meta.dirname, "..");

/** The sources that run as root: the installer and the helper, tests apart. */
function rootSources(): Map<string, string> {
  return new Map(["install", "helper"].flatMap((dir) => readdirSync(join(DESKTOP, dir))
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => [`${dir}/${name}`, readFileSync(join(DESKTOP, dir, name), "utf8")] as const)));
}

/**
 * Its code alone: comments blanked, their lines kept, so a word in one is never counted. A `//`
 * opens a comment only at a line's start or after a space, so a URL's never hides code after it.
 */
const code = (text: string) => text
  .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ""))
  .replace(/(^|\s)\/\/.*$/gm, "$1");

/**
 * Each line of `text` that reads `process.env` outside `install/env.ts`, the one place that
 * picks from it by name: an `env` built from it anywhere else, spread or read, and passed by
 * any name (`{ env }` included), would carry the caller's environment to root.
 */
export function envReads(text: string): number[] {
  return code(text).split("\n").flatMap((line, at) => /process\.env/.test(line) ? [at + 1] : []);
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

  it("see each unfit form", () => {
    // The shorthand passes its start, so the read that built it is what fails.
    const shorthand = 'const env = { ...process.env, A: "1" };\nspawnSync("npm", ci, { env });';
    expect(unfitStarts(shorthand)).toEqual([]);
    expect(envReads(shorthand)).toEqual([1]);
    expect(envReads('const uid = process.env["SUDO_UID"];')).toEqual([1]);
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
