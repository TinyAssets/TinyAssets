/**
 * What a place's shell checks before a run's CLI starts, the same at every place: the hook's
 * start check and the agent's hooks' (each run as the CLI will run it, in the CLI's own
 * environment, as the run's user: `CheckAt.as`), and the env files the CLI would load
 * (`envFiles`), which the definition's refusals read (`guards.ts`). The sandbox's shell runs
 * each as a run's pool user; a device's as the user.
 */
import { dirname, join } from "node:path";

import type { Decide, DefinitionHooks } from "../../../sources/src/schema";
import { FRAME_UNITS_MAX } from "../../../contract/src/run-events";

import { DECIDE_ENV, DECIDE_MS, helperArgv, helperCommand, hookTools } from "./decide";
import { dispatcherArgv, type Invocation, shellWord } from "./engine";
import { safeRead } from "./fsafe";
import { ancestorEnvFile, envScanReach, homeEnvFile, projectEnvFile } from "./guards";
import type { Layout } from "./layout";
import type { Send } from "./send";
import { sortedWalk, spawnBounded } from "./session";

/** Where a check runs: the place's layout, its hook program's digest, and as whom. */
export interface CheckAt {
  readonly layout: Layout;
  readonly digest: string;
  /** `argv` as the run's user runs it (the sandbox's `asUser`; a device's, as it is). */
  readonly as: (argv: readonly string[]) => readonly string[];
}

/**
 * The hook's start check, the hook run as its CLI runs it (`runs`), in the CLI's own
 * environment: an `http` hook's post of the door's check, by the credential its header takes
 * from that environment; the helper's command line through the CLI's shell, as the run's
 * user; or the helper's argv as the record's own file starts it, with only what that file
 * hands it. Any failure fails the run loudly. The `http` hook's post is the place's own, by
 * `send`: the sandbox's job's (`sendWith`), a device's `fetch`.
 */
export async function startCheck(at: CheckAt, call: Invocation,
                                 decide: Exclude<Decide, { unsupported: string }>, url: string,
                                 send: Send): Promise<void> {
  const runs = decide.runs;
  if ("http" in runs) {
    await hookTools(url, call.env[DECIDE_ENV] ?? "", send).catch((error: unknown) => {
      throw new Error(`the CLI's hook could not reach the owner's rules: ${String(error)}`);
    });
    return;
  }
  const argv = "shell" in runs
    ? [...runs.shell, `${helperCommand(at.layout, at.digest, url)} check`]
    : [...helperArgv(at.layout, at.digest, url), "check"];
  const env = "shell" in runs ? { ...call.env }
    : Object.fromEntries([DECIDE_ENV, "NODE_EXTRA_CA_CERTS"].flatMap((name) =>
      call.env[name] === undefined ? [] : [[name, call.env[name]!]]));
  await checkAs(at, argv, call.cwd, env, "the CLI's hook could not reach the owner's rules");
}

/**
 * The agent's hooks' start check (D5): the dispatcher's `check` run as its CLI runs the
 * dispatcher, past `dispatcherCommand`'s skip, which no `check` would pass
 * (`definition.hooks.runs`: through the CLI's shell, or by its argv as the record's own file
 * starts it), as the run's user, in the CLI's own environment, so a hook whose program is not
 * there, or a dispatcher that cannot read the run's hooks, fails the run loudly before its CLI.
 */
export async function hooksCheck(at: CheckAt, call: Invocation,
                                 hooks: Exclude<DefinitionHooks, { unsupported: string }>,
                                 system: string): Promise<void> {
  const argv = [...dispatcherArgv(at.layout, at.digest), system, "check"];
  await checkAs(at, "shell" in hooks.runs ? [...hooks.runs.shell, argv.map(shellWord).join(" ")]
    : argv, call.cwd, { ...call.env }, "the agent's hooks cannot run");
}

/** `argv` run as the run's user, in `cwd` and `env`, bounded; any exit but 0 throws `what`. */
async function checkAs(at: CheckAt, argv: readonly string[], cwd: string,
                       env: Record<string, string>, what: string): Promise<void> {
  const check = spawnBounded(at.as(argv), {
    cwd, env, stdio: ["ignore", "ignore", "pipe"] }, DECIDE_MS * 2);
  let stderr = "";
  check.child.stderr!.on("data", (data: Buffer) => {
    stderr = (stderr + data.toString("utf8")).slice(-FRAME_UNITS_MAX);
  });
  const code = await check.exit;
  if (code !== 0) {
    throw new Error(`${what} (exit ${code}): ${stderr}`);
  }
}

/**
 * The env files a CLI would load: its home's (but the run's own config files, `own`, which
 * its runner wrote), its cwd's, and each ancestor's of its cwd.
 */
export function envFiles(home: string, cwd: string, own: ReadonlyMap<string, string>):
    { home: Map<string, string>; project: Map<string, string>; above: Map<string, string> } {
  const read = (base: string, rel: string) => safeRead(base, join(base, rel))?.toString("utf8");
  const out = { home: new Map<string, string>(), project: new Map<string, string>(),
                above: new Map<string, string>() };
  for (const rel of sortedWalk(home)) {
    const text = homeEnvFile(rel) === null || own.has(join(home, rel)) ? undefined
      : read(home, rel);
    if (text !== undefined) {
      out.home.set(rel, text);
    }
  }
  const beyond = (rel: string) => !envScanReach(rel);
  for (const rel of sortedWalk(cwd, beyond)) {
    const text = projectEnvFile(rel) === null ? undefined : read(cwd, rel);
    if (text !== undefined) {
      out.project.set(rel, text);
    }
  }
  for (let dir = dirname(cwd); ; dir = dirname(dir)) {
    for (const rel of sortedWalk(dir, beyond)) {
      const text = ancestorEnvFile(rel) === null ? undefined : read(dir, rel);
      if (text !== undefined) {
        out.above.set(`${dir}/${rel}`, text);
      }
    }
    if (dir === dirname(dir)) {
      break;
    }
  }
  return out;
}
