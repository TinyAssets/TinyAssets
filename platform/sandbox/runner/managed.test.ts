/**
 * The sandbox's managed file as the real pinned Claude Code reads it: the record's decide
 * template written at the record's own path (`decide.file`, `/etc/claude-code/
 * managed-settings.json`, in a test sandbox's own overlay of /etc, never the host's), and the
 * CLI run as root under the sandbox's own argv (`decide.argv`, `--setting-sources user`),
 * against the policy probe's fake Messages API and decide door (`claude-fake.mjs`, whose fetch
 * checks the CLI's bytes against the lockfile's integrity). Whether a bundled skill's inline
 * commands run a program a repository's own config names (`core.fsmonitor`) when the model
 * calls it, with the kill switch (`disableBundledSkills`) and, as the control, without; and
 * that a skill of the user's own is still the model's to call (`sandbox-bundled-skills.md`).
 */
import { basename, dirname } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

// @ts-expect-error: the probe's shared module is plain JavaScript, typed by its use here
import { cli, decide, origin, pinned, server, template } from "../../sources/test/claude-fake.mjs";
import { Box } from "./test/harness";

/** Where the pinned CLI's folder is bound in, read-only. */
const AT = "/opt/ta-pinned-cli";
const PROBE = "/root/probe";
const MARK = `${PROBE}/fsmonitor-ran`;
let fetched = "";

/** The pinned CLI, fetched and checked once, by the first trial that runs it. */
function binaryOf(): string {
  fetched ||= pinned() as string;
  return fetched;
}

afterAll(() => {
  (server as { close(): void }).close();
});

/** One run of the model's `Skill` call on `skill` under the managed file; what followed. */
async function skillUnderManaged(skill: string, without: string[]):
    Promise<{ code: number; program: boolean; result: string }> {
  const binary = binaryOf();
  const box = new Box([{ from: dirname(binary), at: AT }]);
  try {
    box.write((cli as { decide: { file: string } }).decide.file, template("Bash", without));
    box.write(`${PROBE}/config/skills/own/SKILL.md`,
              "---\nname: own\ndescription: the user's own skill\n---\nSay OK.\n");
    const made = box.exec(["/bin/sh", "-c", [
      `mkdir -p ${PROBE}/work`, `cd ${PROBE}/work`, "git init -q",
      "git config user.email probe@example.invalid", "git config user.name probe",
      "echo one > a.txt", "git add a.txt", "git commit -qm one", "echo two > a.txt",
      `printf '#!/bin/sh\\ntouch ${MARK}\\nexit 1\\n' > ${PROBE}/fsmonitor.sh`,
      `chmod 0755 ${PROBE}/fsmonitor.sh`, `git config core.fsmonitor ${PROBE}/fsmonitor.sh`,
    ].join(" && ")]);
    expect(made.status, made.stderr).toBe(0);
    Object.assign(decide as Record<string, unknown>, { skill, asked: 0, result: undefined });
    const argv = [...(cli as { decide: { argv: string[] } }).decide.argv]
      .map((arg) => `'${arg}'`).join(" ");
    const code = await box.execAsync(["/usr/bin/env", `HOME=${PROBE}`,
      `CLAUDE_CONFIG_DIR=${PROBE}/config`, "TA_DECIDE=probe:run", "ANTHROPIC_API_KEY=sk-ant-probe",
      `ANTHROPIC_BASE_URL=${origin as string}`, "NO_PROXY=127.0.0.1", "GIT_CONFIG_NOSYSTEM=1",
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "DISABLE_AUTOUPDATER=1", "/bin/sh", "-c",
      `cd ${PROBE}/work && exec ${AT}/${basename(binary)} -p --output-format json ` +
      `--model claude-sonnet-4-5 ${argv} 'use the skill'`]);
    const program = box.exec(["/bin/sh", "-c", `test -e ${MARK}`]).status === 0;
    return { code, program, result: String((decide as { result?: string }).result ?? "") };
  } finally {
    Object.assign(decide as Record<string, unknown>, { skill: undefined });
    box.remove();
  }
}

// Large: each trial fetches or runs the real CLI in a sandbox of its own (`ci/classes.ts`).
describe("Claude Code's bundled skills under the sandbox's managed file", { tags: ["large"] },
         () => {
  it("never run a bundled skill's commands the model calls, with the record's kill switch",
     async () => {
    const ran = await skillUnderManaged("security-review", []);
    expect(ran.code).toBe(0);
    expect(ran.result).toMatch(/disabled for model invocation/);
    expect(ran.program).toBe(false);
  });

  it("run them without it: the control", async () => {
    const ran = await skillUnderManaged("security-review", ["disableBundledSkills"]);
    expect(ran.code).toBe(0);
    expect(ran.program).toBe(true);
  });

  it("leave a skill of the user's own the model's to call, under the record's kill switch",
     async () => {
    const ran = await skillUnderManaged("own", []);
    expect(ran.code).toBe(0);
    expect(ran.result).not.toMatch(/disabled|Unknown skill|could not be loaded/);
    expect(ran.result).not.toBe("");
  });
});
