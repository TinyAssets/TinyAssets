/**
 * Each engine's vendor sign-in on this computer, from the app's window
 * (`docs/decisions/untangle-2026-11/device-signin.md`): the record's own login at a device
 * (`loginAt`), run in the engine's one home here (`engineHome`), so every run of it reads the
 * sign-in, on a terminal of its own by the system's `script` (`onTerminal`, the system's
 * `terminal`, `install/system.ts`), as the sandbox's runner drives one
 * (`sandbox/runner/runner.ts` `loginRun`, by the core's `login.ts`), kept to its home as a run
 * is (`engineCommand`), so it keeps the sign-in where a run reads it (Claude Code's in its
 * home's file, since the Keychain is refused):
 *
 * - **Its prompt**: the record's patterns' first groups in the CLI's output (`prompted`), each
 *   held to the record's device page (`signinShape`) before it is told; one off its shape ends
 *   the sign-in `refused`, with its fixed reason. The CLI opens the owner's browser itself;
 *   the app opens the page told only on the owner's click, after the same check.
 * - **A pasted code** goes to the CLI's stdin alone (`pastedLine`): never written, logged or
 *   told.
 * - **Its end**: the CLI's exit, its deadline (`expires`), or the owner's cancel; then
 *   whether it signed in, by the record's own status check (`signedIn`). A throw in its start or
 *   end (its home refused as it starts or at the check, its terminal never started) ends it
 *   `failed`, said.
 * - **A sign-out** is the record's `logout_argv`, in the same home, its throw alike: told
 *   `signing_out` while it runs, so the window shows it waiting, and stopped as a sign-in is.
 *
 * Every report carries a sign-in's fixed states alone (`SIGNIN_STATES`) or a sign-out's
 * `signing_out`, the record's own URL and code, and a refusal's fixed reason
 * (`SIGNIN_REFUSALS`).
 */
import { FRAME_UNITS_MAX } from "../../contract/src/run-events.ts";
import type { LoginSpec } from "../../sources/src/schema.ts";
import type { SignsIn } from "../../sources/src/served.ts";
import {
  loginAt, type SigninRefusal, signinShape, type SigninState,
} from "../../sources/src/signin.ts";
import { COMMAND_MS } from "../../sandbox/runner/protocol.ts";
import {
  loginArgv, onTerminal, pastedLine, plain, type Prompt, prompted,
} from "../../sandbox/runner/core/login.ts";
import { engineEnv } from "../../sandbox/runner/core/engine-env.ts";
import { type Bounded, spawnBounded } from "../../sandbox/runner/core/spawn.ts";

import { SYSTEMS } from "../install/system.ts";
import { type Confinement, engineCommand, homeReach } from "./confine.ts";
import { type DeviceLayout, deviceSystem } from "./layout.ts";
import { engineHome, signedIn, statusesOnce } from "./signins.ts";

/** A sign-in's or sign-out's report, as the app's window shows it. */
export interface SigninReport {
  readonly engine: string;
  readonly state: SigninState | "signing_out";
  /** The record's own sign-in page, as its CLI showed it; null until it does. */
  readonly url: string | null;
  readonly code: string | null;
  /** Whether it takes a pasted code: the record's, never the CLI's. */
  readonly accepts_code: boolean;
  /** Why it was refused, when it was. */
  readonly reason: SigninRefusal | null;
}

/** Whether `rec`'s vendor sign-in may be made on a device: its record's verdict there. */
export function signsInHere(rec: SignsIn): boolean {
  return rec.cli.login.use.device.verdict === "allowed";
}

/** One sign-in or sign-out going: a pasted code for it, its cancel, and its end's report. */
export interface Signing {
  readonly engine: string;
  code(pasted: string): void;
  cancel(): void;
  readonly end: Promise<SigninReport>;
}

/** The login a device runs for `rec`, and how a report of it reads. */
function reporter(rec: SignsIn): { login: LoginSpec;
                                   report: (state: SigninReport["state"], shown: Prompt,
                                            reason?: SigninRefusal) => SigninReport } {
  const login = loginAt(rec.cli.login, "device");
  return { login, report: (state, shown, reason) => ({
    engine: rec.id, state, url: shown.url, code: shown.code,
    accepts_code: login.accepts_code === true, reason: reason ?? null }) };
}

/**
 * `rec`'s sign-in here, started now as `confinement` runs an engine's own command, `told` each
 * prompt it shows and each code sent; its end is `end`'s, which `told` is not told.
 */
export function signIn(layout: DeviceLayout, confinement: Confinement, rec: SignsIn,
                       told: (report: SigninReport) => void): Signing {
  const { login, report } = reporter(rec);
  let shown: Prompt = { url: null, code: null };
  let text = "";
  let reason: SigninRefusal | null = null;
  let cancelled = false;
  let expired = false;
  /** Its CLI on its terminal, once started; none if its start threw. */
  let cli: Bounded | null = null;
  told(report("starting", shown));
  // Its start runs here, before `end`'s first await, so a cancel or a code finds its CLI.
  const end = (async (): Promise<SigninReport> => {
    try {
      const home = engineHome(layout, rec);
      const argv = engineCommand(confinement, homeReach(layout, home),
                                 onTerminal(loginArgv(login, layout.bin(rec)),
                                            SYSTEMS[deviceSystem()].terminal));
      const started = spawnBounded(argv, { env: engineEnv(rec, home), cwd: home,
                                           stdio: ["pipe", "pipe", "pipe"] },
                                   Number.POSITIVE_INFINITY);
      cli = started;
      const read = (data: Buffer) => {
        if (reason !== null) {
          return;
        }
        // Its tail, as much as one frame shows: a prompt is a line of it.
        text = (text + plain(data.toString("utf8"))).slice(-FRAME_UNITS_MAX);
        const next = prompted(login, text, shown);
        if (next.url === shown.url && next.code === shown.code) {
          return;
        }
        reason = signinShape(rec, "device", next.url, next.code);
        if (reason !== null) {
          started.stop();
          return;
        }
        shown = next;
        told(report("open", shown));
      };
      started.child.stdout!.on("data", read);
      started.child.stderr!.on("data", read);
      started.child.stdin!.on("error", () => undefined);
      // The vendor's code's lifetime (`expires`, cited), past which its prompt is dead.
      const expiry = setTimeout(() => {
        expired = true;
        started.stop();
      }, login.expires.s * 1000);
      let exit: number;
      try {
        exit = await started.exit;
      } finally {
        clearTimeout(expiry);
      }
      return reason !== null ? report("refused", shown, reason)
        : cancelled ? report("cancelled", shown)
          : expired ? report("expired", shown)
            : exit === 0 && await signedIn(layout, rec, statusesOnce(layout, confinement))
              ? report("signed_in", shown)
              : report("failed", shown);
    } catch (error) {
      // Its home refused as it starts or at its check, or its terminal never started.
      return failedHere(rec, "sign-in", error, report("failed", shown));
    }
  })();
  return {
    engine: rec.id,
    code: (pasted) => {
      const line = pastedLine(login, shown, pasted);
      if (line !== null && reason === null && cli !== null) {
        cli.child.stdin!.write(line);
        told(report("code_sent", shown));
      }
    },
    cancel: () => {
      cancelled = true;
      cli?.stop();
    },
    end,
  };
}

/**
 * `rec`'s sign-out here, started now: its record's own sign-out (`logout_argv`) in its home, as
 * `confinement` runs an engine's own command, `told` `signing_out` as it starts; its end
 * `signed_out` once its status check says so, else `failed`. It takes no code, and its cancel
 * stops its process group.
 */
export function signOut(layout: DeviceLayout, confinement: Confinement, rec: SignsIn,
                        told: (report: SigninReport) => void): Signing {
  const { report } = reporter(rec);
  const none = { url: null, code: null };
  const logout = rec.cli.login.logout_argv;
  let cli: Bounded | null = null;
  told(report("signing_out", none));
  const end = (async (): Promise<SigninReport> => {
    try {
      if (logout !== undefined) {
        const home = engineHome(layout, rec);
        cli = spawnBounded(engineCommand(confinement, homeReach(layout, home),
                                         logout.map((arg) => arg.replaceAll("{bin}",
                                                                            layout.bin(rec))
                                           .replaceAll("{home}", home))),
                           { env: engineEnv(rec, home), cwd: home, stdio: "ignore" },
                           COMMAND_MS);
        await cli.exit;
      }
      return report(await signedIn(layout, rec, statusesOnce(layout, confinement))
        ? "failed" : "signed_out", none);
    } catch (error) {
      return failedHere(rec, "sign-out", error, report("failed", none));
    }
  })();
  return { engine: rec.id, code: () => undefined, cancel: () => cli?.stop(), end };
}

/**
 * `failed`, `rec`'s `what` having thrown `error`, said with the error's own message alone: a
 * spawn's or a home's refusal, never a prompt's text or a pasted code, which no error carries.
 */
function failedHere(rec: SignsIn, what: string, error: unknown,
                    failed: SigninReport): SigninReport {
  console.error(`the ${rec.id} ${what} failed here: ${
    error instanceof Error ? error.message : String(error)}`);
  return failed;
}
