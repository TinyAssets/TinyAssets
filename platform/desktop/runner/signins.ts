/**
 * Each engine's sign-in on this computer, status only (ADR-040 decision 8; the report's
 * `signins`, `device-run.md` §1): for each record that signs in, whether its vendor's own CLI
 * here says it is signed in, by the record's own check (`status_argv` and `status_equals`, or
 * `state_checks` over its home), in the engine's one home here (`engineHomeName`). An engine
 * whose record's CLI is not installed here (`installedAt`) is not signed in here. Nothing of a
 * credential is read into the report: a status check's answer is read for its
 * `status_equals` fields alone. Each status check runs kept to its home as a run is
 * (`engineCommand`), so it reads the sign-in a run reads.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { DevicePlacement } from "../../sources/src/schema.ts";
import { type Served, served, signsIn } from "../../sources/src/served.ts";
import { COMMAND_MS } from "../../sandbox/runner/protocol.ts";
import { safeDirs, safeRead, safeWrite } from "../../sandbox/runner/core/fsafe.ts";
import { installedAt } from "../../sandbox/runner/core/layout.ts";
import { statesHold } from "../../sandbox/runner/core/login.ts";
import { engineEnv, homeDirs } from "../../sandbox/runner/core/engine-env.ts";
import { homeOf } from "../../sandbox/runner/core/session.ts";
import { spawnBounded } from "../../sandbox/runner/core/spawn.ts";

import { keychainPlist, SYSTEMS } from "../install/system.ts";
import { type Confinement, engineCommand, homeReach } from "./confine.ts";
import { type DeviceLayout, type DeviceSystem, deviceSystem, engineHomeName } from "./layout.ts";

/** One engine's sign-in here, as the report names it. */
export interface Signin {
  readonly engine: string;
  readonly signed_in: boolean;
}

/**
 * The engine's one home here, made with the folders its record's home variables name and the
 * system's keychain view (`homeKeychain`).
 */
export function engineHome(layout: DeviceLayout, rec: Served): string {
  const home = homeOf(layout, engineHomeName(rec));
  safeDirs("/", home, 0o700);
  homeDirs(home, rec);
  homeKeychain(home);
  return home;
}

/**
 * An engine home's own temporary folder, which the core's `homeDirs` makes: each of its
 * commands' `TMPDIR` here, a run's and an engine's own command's alike.
 */
export function homeTmp(home: string): string {
  return join(home, "tmp");
}

/**
 * What an engine's own command here starts on (its sign-in, sign-out, status check): its
 * record's environment in `home`, its temporary folder the home's own, as a run's is, so one
 * kept to its home writes its temporary files where it may.
 */
export function engineHomeEnv(rec: Served, home: string): Record<string, string> {
  return { ...engineEnv(rec, home), TMPDIR: homeTmp(home) };
}

/**
 * `home` given the system's keychain view (`InstallSystem.homeKeychain`; macOS's alone,
 * `device-signin-macos-store.md`): its own keychain preferences, written whole where they say
 * anything else, so they name the System keychain its default and search list. Nothing here
 * runs `security` or touches a keychain item. A write that fails throws (a link on its path is
 * refused), so the home takes no run and its caller says why.
 */
export function homeKeychain(home: string): void {
  const view = SYSTEMS[deviceSystem()].homeKeychain;
  if (view === null) {
    return;
  }
  const path = join(home, view.path);
  const plist = new TextEncoder().encode(keychainPlist(view.entry));
  if (safeRead(home, path)?.equals(plist) !== true) {
    safeWrite(home, path, plist, 0o600);
  }
}

/** Each engine's login status here, by its record's own check (`loginStatus`). */
export type Statuses = (rec: Served) => Promise<Record<string, unknown> | null>;

/**
 * `layout`'s login statuses, each engine's check run once however often it is asked, as this
 * computer's `confinement` runs an engine's own command.
 */
export function statusesOnce(layout: DeviceLayout, confinement: Confinement): Statuses {
  const asked = new Map<string, Promise<Record<string, unknown> | null>>();
  return (rec) => {
    let status = asked.get(rec.id);
    if (status === undefined) {
      status = loginStatus(layout, rec, confinement);
      asked.set(rec.id, status);
    }
    return status;
  };
}

/** Whether `status` matches the record's own `status_equals` (none: any answer does). */
function statusMatches(rec: Served, status: Record<string, unknown>): boolean {
  return Object.entries(rec.cli.login?.status_equals ?? {})
    .every(([key, value]) => status[key] === value);
}

/** Whether `rec`'s CLI here says it is signed in, by its record's own check. */
export async function signedIn(layout: DeviceLayout, rec: Served,
                               status: Statuses): Promise<boolean> {
  const login = rec.cli.login;
  if (login === undefined || !installedAt(layout.engines, rec)) {
    return false;
  }
  if (login.status_argv === undefined) {
    const home = engineHome(layout, rec);
    return statesHold(login, (path) => {
      const rel = path.replace(/^\{home\}\//, "");
      return safeRead(home, join(home, rel))?.toString("utf8") ?? null;
    });
  }
  const answer = await status(rec);
  return answer !== null && statusMatches(rec, answer);
}

/**
 * What `rec`'s login status check (`status_argv`) answers here, as a JSON object; none when its
 * CLI isn't installed, it has no such check, the check fails, or its answer isn't an object.
 * Only the fields a record names are read from it (`status_equals`, `policy.signin`).
 */
async function loginStatus(layout: DeviceLayout, rec: Served, confinement: Confinement):
    Promise<Record<string, unknown> | null> {
  const argv = rec.cli.login?.status_argv;
  if (argv === undefined || !installedAt(layout.engines, rec)) {
    return null;
  }
  const home = engineHome(layout, rec);
  const check = spawnBounded(engineCommand(confinement, homeReach(layout, home), argv.map((arg) =>
    arg.replaceAll("{bin}", layout.bin(rec)).replaceAll("{home}", home))), {
    env: engineHomeEnv(rec, home), cwd: home, stdio: ["ignore", "pipe", "ignore"] }, COMMAND_MS);
  const out: Buffer[] = [];
  check.child.stdout!.on("data", (chunk: Buffer) => { out.push(chunk); });
  if (await check.exit !== 0) {
    return null;
  }
  try {
    const status: unknown = JSON.parse(Buffer.concat(out).toString("utf8"));
    return typeof status === "object" && status !== null && !Array.isArray(status)
      ? status as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** Each engine whose record's pinned CLI is installed here (`installedAt`), in records' order. */
export function installed(layout: DeviceLayout): string[] {
  return [...served().values()].filter((rec) => installedAt(layout.engines, rec))
    .map((rec) => rec.id);
}

/**
 * Each engine whose policy tier holds here (`DevicePlacement.policy`), and so whose device
 * placement holds at all (`placesAt`): its record names a tier; no policy source of the
 * machine's own (`admin_sources`, by `system`) sets it aside; and its sign-in here, by the
 * record's own status check, is one no server-managed policy reaches (`policy.signin`).
 * A source that says it merges (`merge`, a JSON file's own key) leaves the tier; any other
 * source there, or one that can't be read, sets it aside, as does a sign-in that doesn't match
 * the record's `status_equals`, whose plan is another or unknown, or that names a key, and a
 * status check that throws: a device that can't tell holds none
 * (`device-managed-settings.md` §3, `device-managed-settings.md` §9). It covers only runs on
 * the sign-ins `policy.signin.credentials` names (`tierCovers`).
 */
export async function policyTier(
  system: DeviceSystem, layout: DeviceLayout,
  status: Statuses,
  there: (path: string) => string | "folder" | null = sourceAt): Promise<string[]> {
  const held: string[] = [];
  for (const rec of served().values()) {
    const decide = rec.cli.decide;
    const policy = "unsupported" in decide ? undefined : decide.device?.policy;
    if (policy === undefined || !noAdminSource(policy, system, there)) {
      continue;
    }
    let answer: Record<string, unknown> | null = null;
    try {
      answer = await status(rec);
    } catch (error) {
      console.error(`the ${rec.id} sign-in check failed here: its tier is not held`, error);
    }
    if (answer !== null && statusMatches(rec, answer) && unreached(policy.signin, answer)) {
      held.push(rec.id);
    }
  }
  return held;
}

/** Whether a sign-in's status is one no server-managed policy reaches (`policy.signin`). */
function unreached(signin: NonNullable<DevicePlacement["policy"]>["signin"],
                   status: Record<string, unknown>): boolean {
  const plan = status[signin.key];
  return typeof plan === "string" && signin.plans.includes(plan)
    && signin.absent.every((key) => status[key] === undefined || status[key] === null);
}

/** Whether no policy source of the machine's own sets `policy`'s tier aside on `system`. */
function noAdminSource(policy: NonNullable<DevicePlacement["policy"]>, system: DeviceSystem,
                       there: (path: string) => string | "folder" | null): boolean {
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
export async function signins(layout: DeviceLayout, status: Statuses): Promise<Signin[]> {
  const found: Signin[] = [];
  for (const rec of [...served().values()].filter(signsIn)) {
    let signed = false;
    try {
      signed = await signedIn(layout, rec, status);
    } catch (error) {
      console.error(`the ${rec.id} sign-in check failed here`, error);
    }
    found.push({ engine: rec.id, signed_in: signed });
  }
  return found;
}
