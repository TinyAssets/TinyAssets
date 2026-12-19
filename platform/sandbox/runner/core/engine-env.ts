/**
 * An engine's home and environment as its record names them, at any place: what a run, a
 * sign-in, a status check and an install's check of its CLI start it on. It reads only the
 * record's home and environment, and no other module of the runner's, so what imports it
 * (the install, `install.ts`) carries nothing else of the runner.
 */
import { join } from "node:path";

import { RUN_BASICS } from "../../../sources/src/run-env";
import type { CliSpec } from "../../../sources/src/schema";

import { safeDirs } from "./fsafe";

/** What of a record an engine's home and environment are made from. */
export interface EngineHome {
  readonly cli: Pick<CliSpec, "home_env" | "env" | "no_update">;
}

/**
 * What an engine's own command starts on, at every place (its sign-in, sign-out and status
 * check, and the install's check of its CLI): its record variables filled for `home`, `HOME`
 * that home and `TMPDIR` the home's own (`homeTmp`), over the runner's own.
 */
export function engineEnv(rec: EngineHome, home: string): Record<string, string> {
  const cli = rec.cli;
  const env: Record<string, string> = {};
  for (const name of RUN_BASICS) {
    const value = process.env[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  const fill = (text: string) => text.replaceAll("{home}", home).replaceAll("{agent}", "");
  for (const [name, value] of Object.entries({
    ...cli.home_env, ...cli.env, ...("env" in cli.no_update ? cli.no_update.env : {}) })) {
    if (!value.includes("{system}")) {
      env[name] = fill(value);
    }
  }
  env["HOME"] = home;
  env["TMPDIR"] = homeTmp(home);
  return env;
}

/**
 * A home's own temporary folder, `TMPDIR` for every command started in it: a run's
 * (`engine.ts` `invocation`) and each of its hook checks', and an engine's own command's
 * (`engineEnv`). `homeDirs` makes it.
 */
export function homeTmp(home: string): string {
  return join(home, "tmp");
}

/**
 * Each directory `rec`'s home variables name under `home`, and its `homeTmp`, made the user's
 * alone: a CLI may refuse a configured home that is not there yet (a first sign-in has nothing
 * in its store).
 */
export function homeDirs(home: string, rec: EngineHome): void {
  for (const value of Object.values(rec.cli.home_env)) {
    safeDirs(home, value.replaceAll("{home}", home), 0o700);
  }
  safeDirs(home, homeTmp(home), 0o700);
}
