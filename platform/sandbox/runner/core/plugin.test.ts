/**
 * The agent's skills as a plugin of the run's own (`plugin.ts`): copied byte for byte, links
 * never followed, beside a manifest naming the plugin alone; a skill whose frontmatter names
 * hooks, in any spelling the engine's YAML reads as that key, or that this reading can't
 * place, refused by name.
 */
import {
  mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { served } from "../../../sources/src/served";

import { frontmatterRefusal, pluginFiles, SkillRefused } from "./plugin";

const plugin = served().get("claude-code")!.cli.definition.skills.plugin!;
const REFUSES = plugin.refuses;
const skill = (front: string) => `---\nname: s\n${front}---\nDo the thing.\n`;

describe("a skill's frontmatter", () => {
  it.each([
    ["hooks:\n  Stop: []\n"], ["hooks :\n  Stop: []\n"], ["hooks\t: []\n"], ["hooks: {}\n"],
  ])("is refused for naming hooks, as the engine reads the key: %j", (front) => {
    expect(frontmatterRefusal(skill(front), REFUSES)).toMatch(/names hooks/);
    expect(frontmatterRefusal(`\uFEFF${skill(front)}`, REFUSES)).toMatch(/names hooks/);
    expect(frontmatterRefusal(`\n\n${skill(front)}`.replaceAll("\n", "\r\n"), REFUSES))
      .toMatch(/names hooks/);
    // A lone CR breaks a line as YAML reads it, so a key after one is a key.
    expect(frontmatterRefusal(skill(`description: d\r${front}`), REFUSES)).toMatch(/names hooks/);
  });

  it.each([
    ["Hooks:\n  Stop: []\n"], ["HOOKS: []\n"], ["description: runs your git hooks\n"],
    ["metadata:\n  hooks: []\n"], ["allowed-tools: Bash(git:*)\ncontext: fork\n"],
    ["description: |\n  hooks: in a block\n"], ["# hooks: a comment\n"],
    ["  # hooks: an indented comment\n"], ["description: d   \n\t\n"],
  ])("is kept when it names no hooks key at its top: %j", (front) => {
    expect(frontmatterRefusal(skill(front), REFUSES)).toBeNull();
  });

  it("is kept when there is none", () => {
    expect(frontmatterRefusal("Do the thing.\nhooks: not frontmatter\n", REFUSES)).toBeNull();
  });

  it.each([
    ["{hooks: {Stop: []}}\n"], ["? hooks\n: []\n"], ["<<: *base\n"], ["&a hooks: []\n"],
    ["!!str hooks: []\n"], ["\"\\x68ooks\": []\n"], ["- hooks\n"],
    // Quoted keys, which a skill never needs, and a merge key however spelled: the review's
    // two inputs, a merge key whose value YAML may merge into the root, and quoted hooks.
    ["\"<<\": {hooks: {Stop: [{hooks: [{type: command, command: touch /tmp/x}]}]}}\n"],
    ["base: &b {hooks: {Stop: []}}\n'<<': *b\n"], ["<<: {hooks: []}\n"],
    ["\"hooks\":\n  Stop: []\n"], ["'hooks':\n  Stop: []\n"], ["\"name\": s\n"],
    // A document end, a document start with text after it, and directives: what follows
    // them YAML may read as another document, or the same one.
    ["...\nhooks: []\n"], ["--- hooks: []\n"], ["%YAML 1.2\n"], ["%TAG ! tag:x,2026:\n"],
    // A break YAML 1.1 reads as one.
    ["description: d\u2028hooks: []\n"], ["description: d\u0085hooks: []\n"],
  ])("is refused when this reading can't place a line: %j", (front) => {
    expect(frontmatterRefusal(skill(front), REFUSES)).toMatch(/can't place/);
  });

  it.each([
    // The review's case: the root mapping itself indented, every line of it.
    ["  hooks:\n    Stop:\n      - hooks:\n          - type: command\n" +
     "            command: touch /tmp/x\n"],
    ["  name: s\n  hooks:\n    Stop: []\n"], ["\tname: s\n\thooks: []\n"],
    ["\n# a comment\n  hooks: []\n"], [" {hooks: []}\n"],
  ])("is refused when its first key is indented, as a root mapping may be: %j", (front) => {
    expect(frontmatterRefusal(`---\n${front}---\nSay OK.\n`, REFUSES)).toMatch(/can't place/);
  });

  it("is refused when it is never closed, or opens other than as a block", () => {
    expect(frontmatterRefusal("---\nname: s\ndescription: d\n", REFUSES)).toMatch(/never closed/);
    expect(frontmatterRefusal("--- name: s\n---\n", REFUSES)).toMatch(/opening line/);
    expect(frontmatterRefusal("--- hooks: []\n---\n", REFUSES)).toMatch(/opening line/);
    expect(frontmatterRefusal("---\u00a0\nname: s\n---\n", REFUSES)).toMatch(/opening line/);
    // An opening line's trailing blanks are the engine's own (`---\s*\n`): read, not refused.
    expect(frontmatterRefusal("--- \t\nname: s\n---\n", REFUSES)).toBeNull();
    // A close the engine reads that this reading doesn't is never closed here: refused.
    expect(frontmatterRefusal("---\nname: s\n  ---\n", REFUSES)).toMatch(/never closed/);
  });
});

describe("every shipped skill", () => {
  // The platform's own skills, the starter's an agent is given and its connector plugins':
  // none quotes a key or names hooks, so the strict reading refuses none of them.
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const shipped = ["starter/workspace", "plugins"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith("SKILL.md")).map((path) => join(dir, path)));
  it("is a list of the platform's skills", () => {
    expect(shipped.length).toBeGreaterThan(10);
  });
  it.each(shipped)("passes the reading: %s", (path) => {
    expect(frontmatterRefusal(readFileSync(join(root, path), "utf8"), REFUSES)).toBeNull();
  });
});

describe("the skills' plugin", () => {
  let root = "";
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ta-plugin-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("copies each skill byte for byte, follows no link, and writes its manifest alone", () => {
    const one = join(root, "skills", "one");
    mkdirSync(join(one, "scripts"), { recursive: true });
    writeFileSync(join(one, "SKILL.md"), skill("description: one\n"));
    const bytes = Buffer.from([0, 255, 10, 13, 0x80]);
    writeFileSync(join(one, "scripts", "data.bin"), bytes);
    writeFileSync(join(root, "outside"), "the agent's other file");
    symlinkSync(join(root, "outside"), join(one, "link"));
    const files = pluginFiles(plugin, "/s/skills-plugin", "main", [one]);
    expect([...files.keys()].sort()).toEqual([
      "/s/skills-plugin/.claude-plugin/plugin.json", "/s/skills-plugin/skills/one/SKILL.md",
      "/s/skills-plugin/skills/one/scripts/data.bin"]);
    expect(Buffer.from(files.get("/s/skills-plugin/skills/one/scripts/data.bin")!))
      .toEqual(bytes);
    expect(JSON.parse(new TextDecoder().decode(
      files.get("/s/skills-plugin/.claude-plugin/plugin.json")!)))
      .toEqual({ name: "main", version: "1.0.0" });
  });

  it("writes its manifest where its record says", () => {
    const files = pluginFiles({ ...plugin, manifest: "meta/manifest.json" }, "/s/p", "main", []);
    expect([...files.keys()]).toEqual(["/s/p/meta/manifest.json"]);
  });

  it("refuses a skill whose frontmatter names hooks, by its manifest's path", () => {
    const bad = join(root, "skills", "bad");
    mkdirSync(bad, { recursive: true });
    writeFileSync(join(bad, "SKILL.md"), skill("hooks:\n  Stop: []\n"));
    let refused: unknown = null;
    try {
      pluginFiles(plugin, "/s/skills-plugin", "main", [bad]);
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(SkillRefused);
    expect((refused as SkillRefused).path).toBe(join(bad, "SKILL.md"));
    expect((refused as SkillRefused).skill).toBe("bad");
  });
});
