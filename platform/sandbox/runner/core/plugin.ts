/**
 * The agent's skills as a plugin of the run's own (`DefinitionSkills.plugin`,
 * `docs/decisions/untangle-2026-11/ruled-skills.md`): the one path an engine whose record names
 * one takes to them, every run alike. Each skill is copied byte for byte, never linked, from the
 * agent's local skill folder (`skillsOf`) into the plugin's `skills/<name>/`: regular files and
 * folders alone, no link followed or copied, so a change to the agent's folder mid-run never
 * reaches the run. Beside them, the manifest the runner writes, naming the plugin and its
 * version and nothing else, so nothing but the skills loads from the folder. A skill whose
 * `SKILL.md` frontmatter holds a top-level key the record refuses (`hooks`: commands the engine
 * would run outside the owner's rules), or frontmatter this strict reading can't read, refuses
 * the run, naming it (`SkillRefused`, `skill_refused`).
 */
import { basename, join } from "node:path";

import type { DefinitionSkills } from "../../../sources/src/schema";

import { safeRead, walkTree } from "./fsafe";

/** A skill the run refuses: its `SKILL.md`'s local path, and why. */
export class SkillRefused extends Error {
  override readonly name = "SkillRefused";
  constructor(readonly skill: string, readonly path: string, readonly why: string) {
    super(`skill_refused: ${skill} (${path}): ${why}`);
  }
}

/** The version the runner's manifest names: the projection's own, not the skills'. */
const PLUGIN_VERSION = "1.0.0";

/**
 * The plugin's files (`dir`, the record's, filled) for `skills` (each skill's local folder,
 * its name its folder's), each by its absolute path; and its folder.
 */
export function pluginFiles(plugin: NonNullable<DefinitionSkills["plugin"]>, dir: string,
                            agent: string, skills: readonly string[]):
    Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  files.set(join(dir, ".claude-plugin", "plugin.json"), new TextEncoder().encode(
    JSON.stringify({ name: plugin.name.replaceAll("{agent}", agent), version: PLUGIN_VERSION })));
  for (const skill of skills) {
    const name = basename(skill);
    const manifest = safeRead(skill, join(skill, "SKILL.md"));
    if (manifest !== null) {
      const why = frontmatterRefusal(manifest.toString("utf8"), plugin.refuses);
      if (why !== null) {
        throw new SkillRefused(name, join(skill, "SKILL.md"), why);
      }
    }
    for (const met of walkTree(skill, { sorted: true })) {
      if (met.kind !== "file") {
        continue;  // a folder is made by its files; a link, or anything else, never copied
      }
      const bytes = safeRead(skill, met.at);
      if (bytes !== null) {
        files.set(join(dir, "skills", name, met.rel), bytes);
      }
    }
  }
  return files;
}

/**
 * A top-level YAML mapping key, unquoted or quoted with no escape in it, the spaces before its
 * colon dropped: the only line shape a top-level key may take here.
 */
const TOP_KEY = /^(?:"([^"\\]*)"|'([^']*)'|([A-Za-z0-9_][A-Za-z0-9_.-]*))[ \t]*:(?:[ \t]|$)/;

/**
 * Why `text` (a `SKILL.md`) is refused, or null: its frontmatter (a leading `---` block, a
 * byte-order mark and blank lines before it ignored) holds a top-level key of `refuses`,
 * matched as the engine reads it (case and all), or a line this reading can't place: a flow
 * mapping, a complex key, an anchor, alias, merge key or tag at the top, or an unclosed block.
 * Lines indented under a key, comments and blank lines are its values', never keys.
 */
export function frontmatterRefusal(text: string, refuses: readonly string[]): string | null {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  let at = 0;
  while (at < lines.length && lines[at]!.trim() === "") {
    at += 1;
  }
  if (at >= lines.length || lines[at]!.trimEnd() !== "---") {
    return lines[at]?.trimStart().startsWith("---") === true
      ? "its frontmatter's opening line can't be read" : null;
  }
  for (at += 1; at < lines.length; at += 1) {
    const line = lines[at]!;
    if (line.trimEnd() === "---" || line.trimEnd() === "...") {
      return null;
    }
    if (line.trim() === "" || /^[ \t]/.test(line) || line.startsWith("#")) {
      continue;
    }
    const key = TOP_KEY.exec(line);
    if (key === null) {
      return "its frontmatter holds a line this reading can't place";
    }
    const name = key[1] ?? key[2] ?? key[3]!;
    if (refuses.includes(name)) {
      return `its frontmatter names ${name}, which its engine would run outside your rules`;
    }
  }
  return "its frontmatter is never closed";
}
