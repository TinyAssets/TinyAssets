/**
 * The sandbox's managed file as the real pinned Claude Code reads it, the CLI run as the
 * layout's run user (a pool user, by `asUser`, as the sandbox runs it), never root: the
 * record's decide template written at the record's own path (`decide.file`,
 * `/etc/claude-code/managed-settings.json`, in a test sandbox's own overlay of /etc, never the
 * host's), under the sandbox's own sources (`native.sources.sandbox`, `--setting-sources
 * user`, every run's) and the
 * agent's skills as the run's own plugin (`definition.skills.plugin`, in a root-owned folder
 * like the run's `{system}`), against the policy probe's fake Messages API and decide door
 * (`claude-fake.mjs`, whose fetch checks the CLI's bytes against the lockfile's integrity).
 * Whether a bundled skill's inline commands run a program a repository's own config names
 * (`core.fsmonitor`) when the model calls it, with the kill switch (`disableBundledSkills`)
 * and, as the control, without (`sandbox-bundled-skills.md`); and that the agent's own skill,
 * from the plugin, is the model's to call there, from a folder its user can't write
 * (`ruled-skills.md`).
 */
import { chmodSync } from "node:fs";
import type { Server } from "node:net";
import { basename, dirname } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

// @ts-expect-error: the probe's shared module is plain JavaScript, typed by its use here
import { cli, decide, origin, pinned, server, template } from "../../sources/test/claude-fake.mjs";
import { Box } from "./test/harness";
import { POOL_GIDS, POOL_UIDS } from "./test/layout";
import { asUser } from "./users";

/** Where the pinned CLI's folder is bound in, read-only. */
const AT = "/opt/ta-pinned-cli";
/** The run user's own folder for a trial: its home, config and work. */
const PROBE = "/var/lib/ta-probe";
const MARK = `${PROBE}/fsmonitor-ran`;
/** The run's own plugin, root's, as a run's `{system}` holds it. */
const PLUGIN = "/etc/ta/runs/probe/skills-plugin";
const AS = { uid: POOL_UIDS[0]!, gid: POOL_GIDS[0]! };
let fetched = "";

/** The pinned CLI, fetched and checked once, readable by the run user. */
function binaryOf(): string {
  if (fetched === "") {
    fetched = pinned() as string;
    // Its temp folders, made 0700 by the fetch: readable, as a template's engine is.
    chmodSync(dirname(dirname(fetched)), 0o755);
    chmodSync(dirname(fetched), 0o755);
  }
  return fetched;
}

afterAll(() => {
  (server as { close(): void }).close();
});

/**
 * One run, as the run user, of the model's `Skill` call on `skill` under the managed file
 * (without `without`'s keys), the agent's skill `own` in the run's plugin: what followed, and
 * whether the run user could write the plugin.
 */
async function skillUnderManaged(skill: string, without: string[]):
    Promise<{ code: number; program: boolean; result: string; wrote: boolean }> {
  const binary = binaryOf();
  const box = new Box([{ from: dirname(binary), at: AT }]);
  try {
    // The fake's server at its own port in the box's network too, so its origin holds there.
    await box.serve(Number(new URL(origin as string).port), server as Server);
    const c = cli as { decide: { file: string };
                       definition: { skills: { plugin: { argv: string[] } };
                                     native: { sources: { sandbox: string[] } } } };
    box.write(c.decide.file, template("Bash", without));
    box.write(`${PLUGIN}/.claude-plugin/plugin.json`,
              JSON.stringify({ name: "main", version: "1.0.0" }));
    box.write(`${PLUGIN}/skills/own/SKILL.md`,
              "---\nname: own\ndescription: the agent's own skill\n---\nSay OK.\n");
    const made = box.exec(["/bin/sh", "-c", [
      // The plugin root's, the run user's group's to read, as the runner leaves a run's own.
      `chown -R 0:${AS.gid} /etc/ta/runs/probe`,
      "find /etc/ta/runs/probe -type d -exec chmod 0750 {} +",
      "find /etc/ta/runs/probe -type f -exec chmod 0640 {} +",
      `mkdir -p ${PROBE}/work ${PROBE}/config`, `cd ${PROBE}/work`, "git init -q",
      "git config user.email probe@example.invalid", "git config user.name probe",
      "echo one > a.txt", "git add a.txt", "git commit -qm one", "echo two > a.txt",
      `printf '#!/bin/sh\\ntouch ${MARK}\\nexit 1\\n' > ${PROBE}/fsmonitor.sh`,
      `chmod 0755 ${PROBE}/fsmonitor.sh`, `git config core.fsmonitor ${PROBE}/fsmonitor.sh`,
      `chown -R ${AS.uid}:${AS.gid} ${PROBE}`,
    ].join(" && ")]);
    expect(made.status, made.stderr).toBe(0);
    Object.assign(decide as Record<string, unknown>, { skill, asked: 0, result: undefined });
    const argv = [...c.definition.native.sources.sandbox,
                  ...c.definition.skills.plugin.argv.map((arg) =>
                    arg.replace("{system}/skills-plugin", PLUGIN))]
      .map((arg) => `'${arg}'`).join(" ");
    const code = await box.execAsync(asUser(AS, [], ["/usr/bin/env", `HOME=${PROBE}`,
      `CLAUDE_CONFIG_DIR=${PROBE}/config`, "TA_DECIDE=probe:run", "ANTHROPIC_API_KEY=sk-ant-probe",
      `ANTHROPIC_BASE_URL=${origin as string}`, "NO_PROXY=127.0.0.1", "GIT_CONFIG_NOSYSTEM=1",
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "DISABLE_AUTOUPDATER=1", "/bin/sh", "-c",
      `cd ${PROBE}/work && exec ${AT}/${basename(binary)} -p --output-format json ` +
      `--model claude-sonnet-4-5 ${argv} 'use the skill'`]));
    const program = box.exec(["/bin/sh", "-c", `test -e ${MARK}`]).status === 0;
    const wrote = box.exec(asUser(AS, [], ["/bin/sh", "-c",
      `echo x >> ${PLUGIN}/skills/own/SKILL.md || touch ${PLUGIN}/skills/own/late`])).status === 0;
    return { code, program, result: String((decide as { result?: string }).result ?? ""), wrote };
  } finally {
    Object.assign(decide as Record<string, unknown>, { skill: undefined });
    box.remove();
  }
}

// Large: each trial fetches or runs the real CLI in a sandbox of its own (`ci/classes.ts`).
describe("Claude Code's skills under the sandbox's managed file, as the run user",
         { tags: ["large"] }, () => {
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

  it("leave the agent's own skill, from the run's plugin, the model's to call, its folder " +
     "never the run user's to write", async () => {
    const ran = await skillUnderManaged("main:own", []);
    expect(ran.code).toBe(0);
    expect(ran.result).toMatch(/Launching skill: main:own/);
    expect(ran.wrote).toBe(false);
  });
});
