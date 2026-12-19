/**
 * The agent's projection as the sync's user, not root (`asUser`): where a run made the folder
 * it writes read-only, what it may not make or take away is told and left by the sync's rule
 * (`left.ts`), and made once it can be. What each engine reads of it is the runner's suite's
 * (`../runner.test.ts`, "the projection").
 */
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { asUser, giveUser } from "../test/as-user";

const HERE = dirname(fileURLToPath(import.meta.url));

describe("the projection where its user may not write", () => {
  it("tells each link and folder it may not make or take away, leaves them, and makes them " +
     "once it can", () => {
    const root = mkdtempSync(join(tmpdir(), "ta-project-user-"));
    try {
      const ws = join(root, "ws");
      const agent = join(ws, "agents", "main");
      mkdirSync(join(ws, "skills", "owners"), { recursive: true });
      writeFileSync(join(ws, "skills", "owners", "SKILL.md"), "the owner's");
      mkdirSync(join(agent, ".agents", "skills"), { recursive: true });
      mkdirSync(join(agent, ".ro"));
      giveUser(root);
      // The last projection's link, of a skill the agent no longer has.
      symlinkSync(join(ws, "skills", "gone"), join(agent, ".agents", "skills", "gone"));
      for (const dir of [join(agent, ".agents", "skills"), join(agent, ".ro")]) {
        chmodSync(dir, 0o555);
      }
      const ran = JSON.parse(asUser(HERE, `import { Left } from "./left.ts";
import { project } from "./project.ts";
const fs = await import("node:fs");
const [root] = process.argv.slice(2);
const ws = root + "/ws";
const paths = [".agents/skills", ".ro/skills"];
const left = new Left();
const made = project(ws, "main", paths, [ws + "/agents/main/.agents/skills/gone"], left);
const out = [left.report(), made.map((link) => link.slice(ws.length))];
for (const dir of [".agents/skills", ".ro"]) {
  fs.chmodSync(ws + "/agents/main/" + dir, 0o755);
}
const again = new Left();
out.push(project(ws, "main", paths, made, again).map((link) => link.slice(ws.length)),
         again.report());
console.log(JSON.stringify(out));`, [root]).out) as unknown[];
      const skills = "/agents/main/.agents/skills";
      expect(ran).toEqual([
        { unremoved: [`/workspace${skills}/gone`], unremoved_count: 1,
          unwritten: [`/workspace${skills}/owners`, "/workspace/agents/main/.ro/skills"],
          unwritten_count: 2 },
        [`${skills}/gone`],
        [`${skills}/owners`, "/agents/main/.ro/skills/owners"],
        { unremoved: [], unremoved_count: 0, unwritten: [], unwritten_count: 0 },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
