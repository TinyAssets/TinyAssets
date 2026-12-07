/**
 * The agent's definition as the doors serve it (`main-agent-definition.md`): each profile names
 * its MCP instructions (the owner's connector its agent's `AGENTS.md`, a directory's client a
 * fixed text that names no path of the starter's, a run's engine none), and they and the
 * starter's text name only the door table's tools (`contract/guards/tools.test.ts` holds the
 * table).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PLATFORM } from "../../ci/paths";
import { AGENT_FILES } from "../../contract/src/agent-definition";
import { RUN_CAPABILITIES } from "../../contract/src/capabilities";
import {
  profileInstructions, profileNames, toolNames, toolTable,
} from "../../contract/src/doors";

/** The directory profile's fixed text. */
const LISTED = (profileInstructions("directory") as { text: string }).text;

describe("the MCP instructions", () => {
  it("tell the owner's own connector its agent's AGENTS.md, a directory's client a fixed " +
     "text in OpenAI's 512 characters naming no path, and a run's engine none", () => {
    expect(profileInstructions("custom")).toEqual({ file: AGENT_FILES.instructions });
    expect(profileInstructions("run")).toBeNull();
    expect(LISTED.length).toBeLessThanOrEqual(512);
    // A directory's text pulls in no instructions (Anthropic's 2F) and restates no starter path.
    expect(LISTED).not.toMatch(/prompt|\/workspace|AGENTS\.md|skill/);
    for (const named of ["search", "fetch", "file_append", "file_edit", "collection_write"]) {
      expect(LISTED).toContain(named);
      expect(profileNames("directory")).toContain(named);
    }
  });
});

/**
 * The words of `text` that look like one of `tools` and are none: a word whose first segment
 * is a tool family (`file_`, `run_`, ...) that no tool, tool's field or capability is named
 * (`agent.json`'s `run_agents`), as a renamed tool left in a text would be. A family's wildcard (`file_*`) is one: name the tools, or say
 * it in prose.
 */
function strayTools(text: string, tools: readonly string[]): string[] {
  const families = new Set(tools.filter((name) => name.includes("_"))
    .map((name) => name.split("_")[0]));
  const named = new Set([...tools, ...toolFields(), ...RUN_CAPABILITIES]);
  return [...text.matchAll(/\b[a-z]+_[a-z0-9_*]*/g)].map((found) => found[0])
    .filter((word) => families.has(word.split("_")[0]) && !named.has(word));
}

/** Every tool's request fields, as the tools are served (`room_post`'s `room_id`). */
function toolFields(): string[] {
  return toolTable().flatMap((tool) => Object.keys(tool.input["properties"] ?? {}));
}

/**
 * The agent's one definition, as every engine reads it: the starter's files (the plugins
 * carry its skills byte for byte, as `npm run generate` writes them) but the vendored OKF
 * spec, which is upstream's words, and the directory's MCP instructions.
 */
describe("the agent's definition", () => {
  const starter = JSON.parse(readFileSync(join(PLATFORM, "starter", "starter.json"), "utf8")) as
    { okf: { vendored: string }; files: { path: string; text: string }[] };
  const texts: [string, string][] = [
    ...starter.files.filter((file) => file.path !== starter.okf.vendored)
      .map((file): [string, string] => [file.path, file.text]),
    ["the directory's instructions", LISTED]];

  it("names only the door table's tools", () => {
    for (const [where, text] of texts) {
      expect([where, strayTools(text, toolNames())]).toEqual([where, []]);
    }
    // A misspelt tool and a family's wildcard are seen; a field of a tool's answer, or of its
    // request, is not one.
    expect(strayTools("use `file_*` or run_stauts, then agents_list's connect_url and a " +
                      "room_id for room_post", toolNames())).toEqual(["file_*", "run_stauts"]);
  });
});
