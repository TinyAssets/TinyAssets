/**
 * Each engine's sign-in on this computer, status only (ADR-040 decision 8; the report's
 * `signins`, `device-run.md` §1): for each record that signs in, whether its vendor's own CLI
 * here says it is signed in, by the record's own check (`status_argv` and `status_equals`, or
 * `state_checks` over its home), in the engine's one home here (`engineHomeName`). An engine
 * whose CLI is not installed here is not signed in here. Nothing of a credential is read into
 * the report: a status check's answer is read for its `status_equals` fields alone.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { type Served, served, signsIn } from "../../sources/src/served.ts";
import { COMMAND_MS } from "../../sandbox/runner/protocol.ts";
import { safeDirs, safeRead } from "../../sandbox/runner/core/fsafe.ts";
import { statesHold } from "../../sandbox/runner/core/login.ts";
import { engineEnv, homeOf, spawnBounded } from "../../sandbox/runner/core/session.ts";

import { type DeviceLayout, type DeviceSystem, engineHomeName } from "./layout.ts";

/** One engine's sign-in here, as the report names it. */
export interface Signin {
  readonly engine: string;
  readonly signed_in: boolean;
}

/** The engine's one home here, made with the folders its record's home variables name. */
export function engineHome(layout: DeviceLayout, rec: Served): string {
  const home = homeOf(layout, engineHomeName(rec));
  safeDirs("/", home, 0o700);
  for (const value of Object.values(rec.cli.home_env)) {
    safeDirs(home, value.replaceAll("{home}", home), 0o700);
  }
  safeDirs(home, join(home, "tmp"), 0o700);
  return home;
}

/** Whether `rec`'s CLI here says it is signed in, by its record's own check. */
export async function signedIn(layout: DeviceLayout, rec: Served): Promise<boolean> {
  const login = rec.cli.login;
  if (login === undefined || !existsSync(layout.bin(rec))) {
    return false;
  }
  const home = engineHome(layout, rec);
  if (login.status_argv === undefined) {
    return statesHold(login, (path) => {
      const rel = path.replace(/^\{home\}\//, "");
      return safeRead(home, join(home, rel))?.toString("utf8") ?? null;
    });
  }
  const check = spawnBounded(login.status_argv.map((arg) =>
    arg.replaceAll("{bin}", layout.bin(rec)).replaceAll("{home}", home)), {
    env: engineEnv(rec, home), cwd: home, stdio: ["ignore", "pipe", "ignore"] }, COMMAND_MS);
  const out: Buffer[] = [];
  check.child.stdout!.on("data", (chunk: Buffer) => { out.push(chunk); });
  if (await check.exit !== 0) {
    return false;
  }
  const equals = login.status_equals;
  if (equals === undefined) {
    return true;
  }
  try {
    const status = JSON.parse(Buffer.concat(out).toString("utf8")) as Record<string, unknown>;
    return Object.entries(equals).every(([key, value]) => status[key] === value);
  } catch {
    return false;
  }
}

/** Each engine whose record's pinned CLI is installed here (`engineBin`), in records' order. */
export function installed(layout: DeviceLayout): string[] {
  return [...served().values()].filter((rec) => existsSync(layout.bin(rec))).map((rec) => rec.id);
}

/**
 * Each engine whose policy tier holds here (`DevicePlacement.policy`): its record names a
 * tier, and no policy source of the machine's own (`admin_sources`, by `system`) sets it
 * aside. A source that says it merges (`merge`, a JSON file's own key) leaves the tier; any
 * other source there, or one that can't be read, sets it aside: a device that can't tell holds
 * none (`device-managed-settings.md` §3).
 */
export function policyTier(system: DeviceSystem,
                           there: (path: string) => string | "folder" | null = sourceAt):
    string[] {
  return [...served().values()].filter((rec) => {
    const decide = rec.cli.decide;
    const policy = "unsupported" in decide ? undefined : decide.device?.policy;
    if (policy === undefined) {
      return false;
    }
    return policy.admin_sources[system].every((path) => {
      const found = there(path);
      if (found === null) {
        return true;
      }
      try {
        return found !== "folder"
          && (JSON.parse(found) as Record<string, unknown>)[policy.merge.key] === policy.merge.value;
      } catch {
        return false;
      }
    });
  }).map((rec) => rec.id);
}

/** What stands at `path`: nothing, a folder, or a file's text ("" when it can't be read). */
function sourceAt(path: string): string | "folder" | null {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (stat === undefined) {
    return null;
  }
  if (stat.isDirectory()) {
    return "folder";
  }
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** Every signing engine's sign-in here, in the records' order; a check that fails is out. */
export async function signins(layout: DeviceLayout): Promise<Signin[]> {
  const found: Signin[] = [];
  for (const rec of [...served().values()].filter(signsIn)) {
    let signed = false;
    try {
      signed = await signedIn(layout, rec);
    } catch (error) {
      console.error(`the ${rec.id} sign-in check failed here`, error);
    }
    found.push({ engine: rec.id, signed_in: signed });
  }
  return found;
}
