/**
 * The agent's skills as a plugin of the run's own (`DefinitionSkills.plugin`,
 * `docs/decisions/untangle-2026-11/ruled-skills.md`): the one path an engine whose record names
 * one takes to them, every run alike. Each skill is copied byte for byte, never linked, from the
 * agent's local skill folder (`skillsOf`) into the plugin's `skills/<name>/`: regular files and
 * folders alone, no link followed or copied, so a change to the agent's folder mid-run never
 * reaches the run. Beside them, the manifest the runner writes where the record says, naming
 * the plugin and its version and nothing else, so nothing but the skills loads from the
 * folder. A skill whose `SKILL.md` frontmatter holds a top-level key the record refuses
 * (`hooks`: commands the engine would run outside the owner's rules), or frontmatter this
 * strict reading can't read, refuses the run, naming it (`SkillRefused`, `skill_refused`).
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
  files.set(join(dir, plugin.manifest), new TextEncoder().encode(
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
 * A top-level YAML mapping key, plain (unquoted), the spaces before its colon dropped: the only
 * line shape a top-level key may take here. A quoted key, which a skill's frontmatter has no
 * need for, is never placed, nor a merge key (`<<`) in any spelling: neither can be read as
 * putting no key at the root, so both are refused rather than read (review 6113803934).
 */
const TOP_KEY = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)[ \t]*:(?:[ \t]|$)/;

/**
 * A line break as YAML reads one (CR, LF or both), and the characters YAML 1.1 also read as
 * one (NEL, LS, PS), which this reading never places.
 */
const BREAK = /\r\n|\r|\n/;
const OTHER_BREAK = /[\u0085\u2028\u2029]/;

/**
 * Why `text` (a `SKILL.md`) is refused, or null: its frontmatter (a leading `---` block, a
 * byte-order mark and blank lines before it ignored) holds a top-level key of `refuses`,
 * matched as the engine reads it (case and all), or a line this reading can't place.
 *
 * The reading fails closed on structure. The top level is column 0: every line there is a
 * key of the plain shape `TOP_KEY` names, a comment, or the closing `---`; any other (a quoted
 * key, a merge key however spelled, a flow mapping, an explicit `?` key, an anchor, alias, tag,
 * directive, sequence, `...` document end or other `---`) is refused. An indented line is a value only under a key
 * already read: one before the first key (an indented root mapping, spaces or tabs) is
 * refused. Lines break as YAML breaks them (a lone CR too), and a NEL, LS or PS anywhere in the
 * block is refused. The engine's own split (`^---\s*\n([\s\S]*?)---`) closes at the first
 * `---` anywhere, so its block is never longer than this one: what it reads, this reads.
 */
export function frontmatterRefusal(text: string, refuses: readonly string[]): string | null {
  const lines = text.replace(/^\uFEFF/, "").split(BREAK);
  let at = 0;
  while (at < lines.length && lines[at]!.trim() === "") {
    at += 1;
  }
  if (at >= lines.length || !/^---[ \t]*$/.test(lines[at]!)) {
    return lines[at]?.trimStart().startsWith("---") === true
      ? "its frontmatter's opening line can't be read" : null;
  }
  let keyed = false;
  for (at += 1; at < lines.length; at += 1) {
    const line = lines[at]!;
    if (OTHER_BREAK.test(line)) {
      return "its frontmatter holds a line this reading can't place";
    }
    if (/^---[ \t]*$/.test(line)) {
      return null;
    }
    if (/^[ \t]*(?:#|$)/.test(line)) {
      continue;  // blank, or a comment: YAML's own blanks (space, tab) alone
    }
    if (/^[ \t]/.test(line)) {
      if (!keyed) {
        return "its frontmatter holds a line this reading can't place";
      }
      continue;
    }
    const key = TOP_KEY.exec(line);
    if (key === null) {
      return "its frontmatter holds a line this reading can't place";
    }
    keyed = true;
    const name = key[1]!;
    if (refuses.includes(name)) {
      return `its frontmatter names ${name}, which its engine would run outside your rules`;
    }
  }
  return "its frontmatter is never closed";
}
