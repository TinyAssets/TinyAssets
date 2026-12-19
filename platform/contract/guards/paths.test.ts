/**
 * The owner's agent trees, as the owner-object spec draws them: the owner's own authority
 * alone changes the agent definitions, the abilities' trees, the goals, the profile, the
 * model ranking, the owner's source records and the packages it publishes (`OWNER_TREES`),
 * while an outside client's sandbox holds only the definitions and the abilities' trees
 * read-only (`CLIENT_READ_ONLY`), its always-read set: a client under a full grant may write the
 * goals, the profile, the ranking and the source records, the file that says where a pasted key
 * goes. A narrowed grant never publishes a package.
 */
import { describe, expect, it } from "vitest";

import {
  ABILITY_TREES, AGENTS_DIR, CLIENT_READ_ONLY, GOALS_DIR, OWNER_TREES, PROFILE, PUBLISHED,
  RANKING, sourceFile, SOURCES_DIR,
} from "../src/paths";

describe("the owner's agent trees", () => {
  it("hold a client's sandbox read-only to the definitions and the abilities' trees alone",
     () => {
    expect(CLIENT_READ_ONLY).toEqual([AGENTS_DIR, ...ABILITY_TREES]);
    expect(CLIENT_READ_ONLY).not.toContain(GOALS_DIR);
    expect(CLIENT_READ_ONLY).not.toContain(PROFILE);
    expect(CLIENT_READ_ONLY).not.toContain(RANKING);
    expect(CLIENT_READ_ONLY).not.toContain(PUBLISHED);
  });

  it("leave the goals, the profile, the ranking, the source records and what it publishes, " +
     "beside those, to the owner's own authority", () => {
    expect(OWNER_TREES).toEqual([...CLIENT_READ_ONLY, GOALS_DIR, PROFILE, RANKING, SOURCES_DIR,
                                 PUBLISHED]);
    expect(OWNER_TREES).toEqual(["/workspace/agents", "/workspace/.agents", "/workspace/skills",
                                 "/workspace/prompts", "/workspace/goals", "/workspace/USER.md",
                                 "/workspace/model-ranking.json", "/workspace/sources",
                                 "/workspace/published.json"]);
    expect(sourceFile("my-llm")).toBe("/workspace/sources/my-llm.json");
  });
});
