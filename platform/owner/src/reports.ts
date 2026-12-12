/**
 * The runner's posts, held exactly before anything reads them: a run's events (its frames
 * numbered from 1 and rising, and an optional end: `runEvents`, and a sign-in's frames,
 * `signinEvents`), its sandbox's engines' sign-in reports (`signinReport`), and a device's
 * report (`deviceReport`).
 */
import { ENGINE_SIGNINS } from "../../contract/src/limits";
import { EVENT_FRAMES_MAX, eventsBounded, FRAME_UNITS_MAX } from "../../contract/src/run-events";
import type { PostedFrame } from "./runs";
import { Refusal } from "../../contract/src/refusal";
import { servedRecord, signsIn } from "../../sources/src/served";
import { fields } from "../../contract/src/doors";
import { RUNS_CEILING } from "../../contract/src/control";
import { whole } from "../../contract/src/checks";
import {
  CONFINED_STATES, type ConfinedState, type DeviceReport, INSTALL_STATES, type InstallState,
} from "../../contract/src/device";
import { RUN_ID } from "../../contract/src/ids";

/**
 * The runner's report, exactly: frames numbered from 1 and rising, an optional end, and its
 * sender's clock when it posted them (`sent_at`, milliseconds; null from a sender before it).
 */
export function eventsRequest(r: Record<string, unknown>): {
  frames: PostedFrame[]; end: { exit_code: number | null } | null; sent: number | null } {
  const frames = r["frames"];
  if (!Array.isArray(frames)) {
    throw new Refusal("invalid", "invalid run events");
  }
  if (!eventsBounded(r)) {
    throw new Refusal("invalid", `a post is at most ${EVENT_FRAMES_MAX} frames, each at most ` +
                      `${FRAME_UNITS_MAX} units of JSON`);
  }
  let last = 0;
  for (const frame of frames) {
    const f = fields(frame, ["seq", "at", "event"], [], "invalid run events");
    if (typeof f["seq"] !== "number" || !Number.isSafeInteger(f["seq"]) || f["seq"] <= last
        || typeof f["at"] !== "number" || !Number.isFinite(f["at"])) {
      throw new Refusal("invalid", "a frame's seq rises from 1, and its at is a time");
    }
    last = f["seq"];
  }
  let end: { exit_code: number | null } | null = null;
  if (r["end"] !== undefined) {
    const e = fields(r["end"], ["exit_code"], [], "invalid run events");
    const code = e["exit_code"];
    if (code !== null && (typeof code !== "number" || !Number.isSafeInteger(code))) {
      throw new Refusal("invalid", "an end's exit_code is a whole number, or null");
    }
    end = { exit_code: code as number | null };
  }
  const sent = r["sent_at"];
  if (sent !== undefined && (!Number.isSafeInteger(sent) || (sent as number) < 0)) {
    throw new Refusal("invalid", "a post's sent_at is its sender's clock, a whole number");
  }
  return { frames: frames as PostedFrame[], end, sent: sent === undefined ? null : sent as number };
}

/** The engine, its reports in one batch at most `ENGINE_SIGNINS`, each engine once. */
export function signinRequest(r: Record<string, unknown>):
    { engine: string; signed_in: boolean }[] {
  const signins = r["signins"];
  if (!Array.isArray(signins) || signins.length === 0 || signins.length > ENGINE_SIGNINS) {
    throw new Refusal("invalid", `a sign-in report names 1 to ${ENGINE_SIGNINS} engines`);
  }
  const seen = new Set<string>();
  return signins.map((entry) => {
    const f = fields(entry, ["engine", "signed_in"], [], "invalid sign-in report");
    const engine = f["engine"];
    if (typeof engine !== "string" || !signsIn(servedRecord(engine)) || seen.has(engine)) {
      throw new Refusal("invalid", "a sign-in report names engines that sign in, each once");
    }
    seen.add(engine);
    if (typeof f["signed_in"] !== "boolean") {
      throw new Refusal("invalid", "signed_in is true or false");
    }
    return { engine, signed_in: f["signed_in"] };
  });
}

/**
 * A device's report (`deviceReport`), exactly, each part bounded by data
 * (`untangle-2026-11/device-run.md`): the check's lease epoch it answers; how many runs it
 * takes at once, at most `RUNS_CEILING`; its engines' sign-ins as `signinRequest` holds them,
 * or none (a device with no engine signed in names none); its live runs, at most
 * `RUNS_CEILING`, each a run id and the whole epoch it was launched under, each run once; the
 * engines installed there, each a served CLI record's, once (so at most the records, under
 * `ENGINE_SIGNINS`); and whether it carries a run's hooks. The doors' version before #5888
 * hands neither, so each is taken optional, absent none (`device-shell.md` §12, owed until
 * the stage serves no older doors).
 *
 * Whether it keeps each run to its own paths (`confined`) is one of `CONFINED_STATES`; absent,
 * `runner_outdated`, a runner or doors from before confinement, which takes no run (`runs.ts`
 * `takes`): so a report from before #5888, which hands no `confined` either, takes none.
 *
 * `helperSigned` says whether the report came signed by its device's protected-install helper
 * (`devices.ts` `deviceReport`): only then is its `install` taken as it says. Any other report
 * is `missing`, whatever it names, so it holds no tier (`device-root-install.md` §12).
 */
export function deviceReportRequest(r: Record<string, unknown>, helperSigned: boolean):
    Required<DeviceReport> {
  const { epoch, capacity, signins, runs } = r;
  if (!whole(epoch, 0) || !whole(capacity, 0, RUNS_CEILING)) {
    throw new Refusal("invalid", "a device's report names its check's epoch and its capacity, " +
                      `0 to ${RUNS_CEILING} runs`);
  }
  if (!Array.isArray(signins) || !Array.isArray(runs) || runs.length > RUNS_CEILING) {
    throw new Refusal("invalid", "a device's report lists its sign-ins and at most " +
                      `${RUNS_CEILING} runs`);
  }
  const seen = new Set<string>();
  const held = runs.map((entry) => {
    const f = fields(entry, ["run_id", "epoch"], [], "invalid device report");
    if (typeof f["run_id"] !== "string" || !RUN_ID.test(f["run_id"]) || !whole(f["epoch"], 0)
        || seen.has(f["run_id"])) {
      throw new Refusal("invalid", "a device's report names each run once, by its id and epoch");
    }
    seen.add(f["run_id"]);
    return { run_id: f["run_id"], epoch: f["epoch"] };
  });
  const given = signins.length === 0 ? [] : signinRequest({ signins });
  const installed = r["installed"] ?? [];
  const hooks = r["hooks"] ?? false;
  const parentTier = r["parent_tier"] ?? [];  // absent: none, as the doors before hand it
  // Absent: none, as a runner from before the protected install sends it.
  const stated = r["install"] ?? "missing";
  if (typeof stated !== "string" || !(INSTALL_STATES as readonly string[]).includes(stated)) {
    throw new Refusal("invalid", "a device's report says where its protected install stands, " +
                      `one of ${INSTALL_STATES.join(", ")}`);
  }
  const confined = r["confined"] ?? "runner_outdated";
  if (typeof confined !== "string"
      || !(CONFINED_STATES as readonly string[]).includes(confined)) {
    throw new Refusal("invalid", "a device's report says whether it keeps runs to their own " +
                      `paths, one of ${CONFINED_STATES.join(", ")}`);
  }
  if (!Array.isArray(installed) || installed.length > ENGINE_SIGNINS
      || installed.some((engine, at) => typeof engine !== "string"
        || servedRecord(engine)?.cli === undefined || installed.indexOf(engine) !== at)
      || typeof hooks !== "boolean" || !engineList(parentTier)) {
    throw new Refusal("invalid", "a device's report names each engine installed there once, " +
                      "each a CLI record's, and whether it carries a run's hooks");
  }
  // A device whose protected install is not proven holds no rule kind, whatever it says of
  // its tier (`device-root-install.md` §6), and only its helper's signed word proves it
  // (§12): the object fails safe on its own.
  const install = helperSigned ? stated : "missing";
  return { epoch, capacity, signins: given, runs: held,
           installed: [...installed as string[]].sort(), hooks,
           parent_tier: install === "proven" ? [...parentTier as string[]].sort() : [],
           install: install as InstallState, confined: confined as ConfinedState };
}

/** Whether `value` names engines, each a served CLI record's, once, at most `ENGINE_SIGNINS`. */
function engineList(value: unknown): boolean {
  return Array.isArray(value) && value.length <= ENGINE_SIGNINS
    && value.every((engine, at) => typeof engine === "string"
      && servedRecord(engine)?.cli !== undefined && value.indexOf(engine) === at);
}
