/**
 * A paired device's door (ADR-040 decision 8; `docs/decisions/untangle-2026-11/device-door.md`):
 * the pairing by a device code (RFC 8628's shape), the device's key, and the link, a
 * hibernating WebSocket from the device to the owner's object through the doors. The doors,
 * the owner's object, the owner's app and the device's runner all read it, so it is the
 * contract's.
 *
 * - **Pairing.** The desktop app, signed in as the first-party `desktop` client, asks for a
 *   pairing (`devicePair`), naming a key its device holds (`PAIRING_KEY`): a device code (a
 *   `pair` routing-MAC token naming the owner, live while its pairing's row stands), and a user
 *   code (`USER_CODE_LENGTH` letters of RFC 8628 §6.1's base-20 alphabet), which the device
 *   shows and the owner's app shows beside the device's name and system. The owner approves or
 *   denies it in the app, in their own session (`devicePairAnswer`), and may withdraw it until
 *   it is claimed. The device polls `DEVICE_TOKEN_PATH` with its device code, the hash of a
 *   key secret it made, and its key's proof over both (`deviceClaim`) at `PAIR_INTERVAL_S`,
 *   and once approved is answered its device's id: its key is an ADR-028 key
 *   (`ta_key_<id>_<secret>`) of that id and its own secret, whose object row is the device's.
 *   A device that gives its pairing up says so at `DEVICE_CANCEL_PATH`, with its device code.
 * - **The link.** `GET DEVICE_PATH` upgraded, the device key its bearer. The object keeps one
 *   socket a device (a newer one replaces it), answers `LINK_PING` with `LINK_PONG` without
 *   waking (the runtime's auto-response), and counts the device present while its socket is
 *   open and its last ping is within `LINK_PRESENT_S`. Frames down are `{v, type, ...}`;
 *   the first is `attached`, the link's own parameters. Up, the device sends only pings:
 *   its reports go over HTTPS.
 */
import { randomBytes } from "node:crypto";

import { newSecret, presentedKey } from "./api-key.ts";
import { whole } from "./checks.ts";
import { RUNS_CEILING } from "./control.ts";
import { sha256 } from "./digest.ts";
import { ENGINE_SIGNINS, RUN_ID_CHARS } from "./limits.ts";
import { heldTokenHash } from "./routing-mac.ts";
import { BINDING_HEADER } from "./socket-shape.ts";
import { SOURCE_ID_CHARS } from "./text.ts";

/**
 * The device's socket door, its pairing's token door, and the door its device gives the pairing
 * up at, on the doors' public host.
 */
export const DEVICE_PATH = "/device";
export const DEVICE_TOKEN_PATH = "/device/token";
export const DEVICE_CANCEL_PATH = "/device/cancel";

/** The upgrade the binder forwards to the owner's object (`owner/src/devices.ts`). */
export const DEVICE_SOCKET_URL = "https://owner.internal/device";
export const DEVICE_SHAPE_HEADERS: readonly string[] = Object.freeze(["upgrade",
                                                                      BINDING_HEADER]);

/** The least wait between a device's polls (RFC 8628 §3.2 `interval`, its default 5). */
export const PAIR_INTERVAL_S = 5;
/** What a poll sooner than its interval adds to it (RFC 8628 §3.5 `slow_down`). */
export const SLOW_DOWN_S = 5;

/** RFC 8628 §6.1: no vowels and no digits, case-insensitive, easy on a phone's keyboard. */
export const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
/** 20^8, about 34.5 bits (RFC 8628 §5.1), against a code tried only in the owner's session. */
export const USER_CODE_LENGTH = 8;

/** The systems a device may name, shown to the owner beside its name (RFC 8628 §5.4). */
export const DEVICE_OSES: readonly string[] = Object.freeze(["macos", "windows", "linux"]);

/**
 * A device's poll's answers (RFC 8628 §3.5's error codes, and its success): what the token
 * door answers the device, and what the owner's object answers the door.
 */
export const PAIR_STATES = Object.freeze({
  pending: "authorization_pending",
  slow: "slow_down",
  denied: "access_denied",
  expired: "expired_token",
} as const);

/**
 * A device's poll of its pairing (RFC 8628 §3.5), as both of the desktop's pollers run it: the
 * app's (`desktop/app/pairing.ts`) and its protected install's helper's
 * (`desktop/helper/helper.ts`), each with its own `poll`, one POST to `DEVICE_TOKEN_PATH`
 * answered with its body, which throws when no answer comes. It waits `asked.interval` (a
 * whole number of seconds, 1 or more, else `PAIR_INTERVAL_S`) before each poll, `SLOW_DOWN_S`
 * more at each `slow_down`, twice as long after a poll that throws, each wait at most
 * `LINK_PING_S`, as the doors hold the pairing's own interval (`owner/src/devices.ts`
 * `claim`), so the device's never sits below theirs; it polls again at
 * `authorization_pending`. A pairing has no life of its own: it resolves with the first other
 * answer, the device's key or why not (the owner's refusal, or its pairing gone). Each wait is
 * said in the device's output, its record of the cadence it chose, as `whose` pairing it is:
 * `this computer's` in the app, `user <uid>'s` in the helper, which claims for every user on
 * the computer into one log. `signal` ends it at its next wait, rejecting with its reason; a
 * poll already sent is answered as it comes.
 */
export async function devicePoll(whose: string, asked: { readonly interval?: unknown },
                                 poll: () => Promise<Record<string, unknown>>,
                                 signal: AbortSignal): Promise<Record<string, unknown>> {
  let interval = Math.min(whole(asked.interval, 1) ? asked.interval : PAIR_INTERVAL_S,
                          LINK_PING_S);
  for (;;) {
    console.log(`${whose} pairing polls the doors in ${interval} s`);
    await waited(interval * 1000, signal);
    let answer: Record<string, unknown>;
    try {
      answer = await poll();
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      interval = Math.min(interval * 2, LINK_PING_S);
      continue;
    }
    if (answer["error"] === PAIR_STATES.slow) {
      interval = Math.min(interval + SLOW_DOWN_S, LINK_PING_S);
    } else if (answer["error"] !== PAIR_STATES.pending) {
      return answer;
    }
  }
}

/** Resolves after `ms`; rejects with `signal`'s reason once it aborts. */
function waited(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason as Error);
      return;
    }
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

/**
 * How long after its claim a device's key may still be missing from the doors' directory at
 * some location: twice KV's propagation of up to 60 s (`doors/src/directory.ts`). Past it, an
 * `unknown` close means the key's entry was deleted (a revoke, an erasure).
 */
export const KEY_SETTLED_S = 2 * 60;

/** The link's frame version. */
export const LINK_VERSION = 1;
/** The device's keepalive, answered by the runtime without waking the object. */
export const LINK_PING = "ping";
export const LINK_PONG = "pong";
/**
 * How often a device pings, and the longest a pairing device waits between its polls, on its
 * side and the doors' alike: a linked device already reaches the doors at this cadence.
 */
export const LINK_PING_S = 30;
/** A device is present while its socket is open and its last ping is this recent: 3 pings. */
export const LINK_PRESENT_S = 3 * LINK_PING_S;

/** The first frame down a device's socket: which device the key is, and how to keep it. */
export interface AttachedFrame {
  readonly v: typeof LINK_VERSION;
  readonly type: "attached";
  readonly device_id: string;
  readonly name: string;
  readonly ping: string;
  readonly ping_s: number;
}

export type DeviceCloseKind =
  "revoked" | "unknown" | "replaced" | "erased" | "suspended" | "frame" | "lost";
/**
 * Why a device's socket was closed, each a fixed code and reason: by the object, or at the
 * upgrade, since a WebSocket client reads no refused handshake's status. `revoked` is said
 * only by the object, strongly consistent: the device's row is gone, so its key opens
 * nothing. `unknown` is the doors' directory not holding the key, which a revoke leaves but
 * so does KV's lag after a claim (`KEY_SETTLED_S`).
 */
export const DEVICE_CLOSE: Readonly<Record<DeviceCloseKind, readonly [number, string]>> =
  Object.freeze({
    frame: Object.freeze([4400, "frame_refused"] as const),
    revoked: Object.freeze([4401, "device_revoked"] as const),
    unknown: Object.freeze([4404, "device_key_unknown"] as const),
    suspended: Object.freeze([4403, "owner_suspended"] as const),
    replaced: Object.freeze([4409, "device_replaced"] as const),
    erased: Object.freeze([4410, "owner_erased"] as const),
    lost: Object.freeze([4500, "socket_lost"] as const),
  });

/** A fresh user code, uniform over the alphabet (each byte past the last whole 20 drawn again). */
export function newUserCode(): string {
  let code = "";
  while (code.length < USER_CODE_LENGTH) {
    for (const byte of randomBytes(USER_CODE_LENGTH)) {
      if (byte < 240 && code.length < USER_CODE_LENGTH) {
        code += USER_CODE_ALPHABET[byte % 20];
      }
    }
  }
  return code;
}

/**
 * A user code as typed, or null: its letters upper-cased, and the dashes and spaces that
 * group it dropped (RFC 8628 §6.1), exactly `USER_CODE_LENGTH` of the alphabet.
 */
export function userCodeOf(typed: unknown): string | null {
  if (typeof typed !== "string") {
    return null;
  }
  const code = typed.toUpperCase().replace(/[\s-]/g, "");
  return code.length === USER_CODE_LENGTH && [...code].every((c) => USER_CODE_ALPHABET.includes(c))
    ? code : null;
}

/** A user code as shown: its two halves (`WDJB-MJHT`). */
export function shownUserCode(code: string): string {
  const half = USER_CODE_LENGTH / 2;
  return `${code.slice(0, half)}-${code.slice(half)}`;
}

// -- The commands down the link, and the device's report up (`untangle-2026-11/device-run.md`)

/**
 * The device's report, the answer to a `signin-check`: `POST` here, on the doors' public host,
 * the device's key its bearer, as `DEVICE_PATH` takes it. Up the link go only pings (ADR-040
 * decision 8: what a device reports goes over HTTPS).
 */
export const DEVICE_REPORT_PATH = "/device/report";
/** The digits of the widest whole number a report names (`Number.MAX_SAFE_INTEGER`). */
const WHOLE_DIGITS = 16;

/**
 * The widest run a report lists, and the comma after it: `{"run_id":"","epoch":}`'s 22
 * characters around its id at `RUN_ID_CHARS` (`run_` and 32 hex, `RUN_ID`) and the widest
 * whole epoch. The contract's guard holds each part to `JSON.stringify` and the grammars.
 */
export const REPORT_RUN_BYTES = 22 + RUN_ID_CHARS + WHOLE_DIGITS + 1;
/**
 * The widest sign-in a report lists, and its comma: `{"engine":"","signed_in":false}`'s 31
 * characters around an engine's id at its grammar's widest (`SOURCE_ID_CHARS`).
 */
export const REPORT_SIGNIN_BYTES = 31 + SOURCE_ID_CHARS + 1;
/** The widest engine `installed` lists, and its comma: its id quoted, at `SOURCE_ID_CHARS`. */
export const REPORT_ENGINE_BYTES = 2 + SOURCE_ID_CHARS + 1;

/**
 * The longest report body the doors read: `RUNS_CEILING` runs, `ENGINE_SIGNINS` sign-ins and
 * as many engines installed and as many with their policy tier at their widest, and the
 * report's own fields around them (`{"epoch":,"capacity":,"signins":[],"runs":[],
 * "installed":[],"hooks":false,"parent_tier":[],"install":"unprotected",
 * "confined":"seatbelt_missing"}`, 145 characters, each number at its widest), so a report a
 * device may send (`deviceReportRequest`'s bounds) always fits, and raising any bound raises
 * this.
 */
export const DEVICE_REPORT_MAX = RUNS_CEILING * REPORT_RUN_BYTES
  + ENGINE_SIGNINS * (REPORT_SIGNIN_BYTES + 2 * REPORT_ENGINE_BYTES) + 145 + 2 * WHOLE_DIGITS;

/**
 * Where the device's protected install stands (`device-root-install.md` §6): `proven`, the
 * root-owned copy its helper started this runner from, checked at this start; `missing`, none
 * (declined, or not installed yet, or a runner the app started itself); `tampered`, a copy a
 * process of the user's could have changed; `unprotected`, a copy whose runner other processes
 * of the user's could read (Linux's ptrace scope). Only `proven` holds any rule kind there.
 */
export const INSTALL_STATES = Object.freeze(
  ["proven", "missing", "tampered", "unprotected"] as const);
export type InstallState = (typeof INSTALL_STATES)[number];

/**
 * Whether the device's runner keeps each run to its own paths by the operating system
 * (`docs/decisions/untangle-2026-11/device-confine.md`): `held`, its profile proved at the
 * runner's start; else why not: `seatbelt_missing`, a Mac with no `/usr/bin/sandbox-exec`;
 * `profile_failed`, the profile did not hold at the start's self-test; `launcher_missing`, a
 * Linux computer, whose launcher is not built yet (`untangle/device-confine-linux`);
 * `runner_outdated`, a runner from before confinement, which sends none (the object's own
 * reading of a report without it). Only `held` takes runs (`owner/src/runs.ts` `takes`).
 */
export const CONFINED_STATES = Object.freeze(
  ["held", "seatbelt_missing", "profile_failed", "launcher_missing", "runner_outdated"] as const);
export type ConfinedState = (typeof CONFINED_STATES)[number];

// -- A pairing's key, and the helper's identity (`docs/decisions/untangle-2026-11/
// device-root-install.md` §12, `pairing-life.md`) --------------------------------------------

/**
 * The Ed25519 key a pairing names, its public half's 32 raw bytes in base64url: one its device
 * holds, which proves the claim (`claimMessage`), so a process that copied the device code
 * claims nothing. Either the protected install's helper's own, made inside it at its first
 * start and never leaving root, which also signs each report, so the owner trusts `install` and
 * `parent_tier` only from the helper, never from a bearer key some earlier process of the
 * user's could have copied; or one the desktop app makes for that pairing alone.
 */
export const PAIRING_KEY = /^[A-Za-z0-9_-]{43}$/;
/** An Ed25519 signature, its 64 bytes in base64url. */
export const KEY_SIGNATURE = /^[A-Za-z0-9_-]{86}$/;
/** The header a helper's report carries its signature in. */
export const REPORT_SIGNATURE_HEADER = "X-TA-Report-Signature";

/**
 * What a device signs to claim a pairing: the hash the owner's object keeps of its device
 * code (`routing-mac.ts` `heldTokenHash`), so only the holder of the pairing's key claims it,
 * and the proof names the pairing the object checks it against, whatever hands it on; and the
 * hash of the key secret the device made for its claim (`api-key.ts` `secretHash`), which the
 * doors write as its key's, so a proof copied from a poll claims only a key whose secret that
 * device alone holds (`untangle-2026-11/pairing-claim-retry.md`).
 */
export function claimMessage(codeHash: string, secretHash: string): string {
  return `ta-device-claim\n${codeHash}\n${secretHash}`;
}

/** A pairing's device as its claim was answered: its key, its id and the name it paired as. */
export interface ClaimedDevice {
  readonly device_key: string;
  readonly device_id: string;
  readonly name: string;
}

/**
 * A device's claim of the pairing of `deviceCode`, as both of the desktop's claimers make it
 * (`desktop/app/pairing.ts`, `desktop/helper/helper.ts`): a key secret made here for it alone
 * and held in memory, and the poll's body, the same at every poll of it: the code, that
 * secret's hash, and the pairing key's proof over both (`claimMessage`, by `sign`). A retry
 * whose answer was lost is answered the same key, and a body copied from any poll claims a key
 * whose secret only this claim holds. `paired` reads the doors' answer: the device, its key
 * that id's with this secret, or null for no device. Null for a code of no token's shape.
 */
export function deviceClaim(deviceCode: string, sign: (message: string) => string):
    { readonly body: string; paired(answer: Record<string, unknown>): ClaimedDevice | null }
    | null {
  const code = heldTokenHash(deviceCode);
  if (code === null) {
    return null;
  }
  const { secret, hash } = newSecret();
  return {
    body: JSON.stringify({ device_code: deviceCode, secret_hash: hash,
                           proof: sign(claimMessage(code, hash)) }),
    paired: ({ device_id: id, name }) => typeof id === "string" && typeof name === "string"
      ? { device_key: presentedKey(id, secret), device_id: id, name } : null,
  };
}

/**
 * What the helper signs of a report: the device, the check it answers (`epoch`, so a report
 * answers no later check), and its body's SHA-256 (hex, the body's bytes as sent).
 */
export function reportMessage(device: string, epoch: number, bodySha256: string): string {
  return `ta-device-report\n${device}\n${epoch}\n${bodySha256}`;
}

/**
 * Where a protected install's helper keeps its state (`desktop/helper`), by system
 * (`DEVICE_OSES`), each root's alone. A helper's pairing is taken only from a system named here,
 * so a new system's entry is what opens it there (`device-root-install.md` §12).
 */
export const HELPER_STATES: Readonly<Record<string, string>> = Object.freeze({
  linux: "/var/lib/tinyassets",
  macos: "/var/db/tinyassets",
});
export const HELPER_FINGERPRINT_NAME = "helper.fingerprint";

/**
 * The root-owned file a protected install keeps its helper's fingerprint in on `os`, in its
 * state, which anyone on that computer can read and only root writes: what the owner reads there
 * to match the approval page's (§12), as that page names it. Null on a system with no helper,
 * where the owner refuses a helper's pairing.
 */
export function helperFingerprintFile(os: string): string | null {
  return Object.hasOwn(HELPER_STATES, os) ? `${HELPER_STATES[os]!}/${HELPER_FINGERPRINT_NAME}`
    : null;
}

/** RFC 4648's base32 alphabet: no 0, 1, 8 or 9, so none reads as a letter. */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** A fingerprint's bytes of the digest: 80 bits, 16 base32 characters. */
const FINGERPRINT_BYTES = 10;

/**
 * A helper key's fingerprint, the one way an owner tells the helper's pairing from a forged one
 * (`device-root-install.md` §12): the first 80 bits of the SHA-256 of its 32 bytes, in base32,
 * four groups of four (`ABCD-EFGH-IJKL-MNOP`). The owner's approval page shows it beside a
 * helper's pairing, and the helper shows its own where the owner reads it on that computer, so
 * a key some process of the user's made itself fails the match. Null for no helper key.
 */
export function helperFingerprint(key: string): string | null {
  const raw = PAIRING_KEY.test(key) ? bytesOf(key) : null;
  if (raw === null || raw.length !== 32) {
    return null;
  }
  let bits = 0;
  let held = 0;
  let out = "";
  for (const byte of sha256(raw).subarray(0, FINGERPRINT_BYTES)) {
    held = (held << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(held >> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join("-");
}

/** `text` in base64url's bytes; null when it is not base64url. */
function bytesOf(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) {
    return null;
  }
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/")
    .padEnd(Math.ceil(text.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/**
 * Whether `signature` is the pairing key `key`'s over `message` (Ed25519, WebCrypto's in the
 * Workers and in Node alike). Any malformed part is false.
 */
export async function keySigned(key: string, message: string, signature: string):
    Promise<boolean> {
  const raw = PAIRING_KEY.test(key) ? bytesOf(key) : null;
  const sig = KEY_SIGNATURE.test(signature) ? bytesOf(signature) : null;
  if (raw === null || raw.length !== 32 || sig === null || sig.length !== 64) {
    return false;
  }
  try {
    const imported = await crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false,
                                                   ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, imported, sig,
                                      new TextEncoder().encode(message));
  } catch {
    return false;
  }
}

/**
 * Asks the device for its report, sent at each attach after `attached`: `epoch` is the lease
 * counter as it stood, which the report names back, so it settles only the runs launched
 * before it was asked (a later launch the report may not hold yet).
 */
export interface SigninCheckFrame {
  readonly v: typeof LINK_VERSION;
  readonly type: "signin-check";
  readonly epoch: number;
}

/**
 * A run the admission placed at this device, to run as the user: its start, as the sandbox's
 * (`SandboxStart`) but for what only a sandbox has (its lease's tokens, its network, its vendor
 * hosts and its route). Its lease is its own (`lease_id`, `epoch`), its authority the owner's.
 */
export interface LaunchFrame<Start = unknown> {
  readonly v: typeof LINK_VERSION;
  readonly type: "launch";
  readonly start: Start;
}

/** A run to stop: the owner's cancel or Stop, or one the device holds that the object does not. */
export interface CancelFrame {
  readonly v: typeof LINK_VERSION;
  readonly type: "cancel";
  readonly run: string;
}

/**
 * Why a device's run ended for its device (ADR-040 decision 7; `owner/src/runs.ts`), each in
 * the owner's app's own words (`doors/app/app.js` `DEVICE_ENDED`): its device came back without
 * it, was revoked, was away past the owner's own bound (`places.away_s`), each `unknown`; or its
 * device said TinyAssets quit there (its runner's `QUIT_FRAME`), `failed` once its end came,
 * else `unknown` once its heartbeat lapsed, never `away`. A Stop's is `cancelled`.
 */
export const DEVICE_LOST = "device_lost";
export const DEVICE_REVOKED = "device_revoked";
export const AWAY_BOUND = "away_bound";
export const DEVICE_QUIT = "device_quit";
export const DEVICE_ENDS = Object.freeze([DEVICE_LOST, DEVICE_REVOKED, AWAY_BOUND,
                                          DEVICE_QUIT] as const);

/** A run the device holds live, under the lease epoch it was launched with. */
export interface ReportedRun {
  readonly run_id: string;
  readonly epoch: number;
}

/**
 * The device's report: the check's epoch it answers, how many runs it takes at once (its
 * owner's own setting on it), each engine's sign-in there whose record signs in (presence only,
 * never a credential: an engine it does not name is not signed in there), its live runs, and
 * what runs it can take: each engine whose CLI is installed there (one it does not name runs
 * nothing there), and whether it carries a run's hooks (the agent's own, and the owner's rules
 * on its tool calls). `choose` places at it only a run it can take (`owner/src/runs.ts`).
 */
export interface DeviceReport {
  readonly epoch: number;
  readonly capacity: number;
  readonly signins: readonly { readonly engine: string; readonly signed_in: boolean }[];
  readonly runs: readonly ReportedRun[];
  /**
   * Optional only while the stage may serve doors from before them, which hand neither: the
   * object reads each absent one failing safe (`owner/src/reports.ts`).
   */
  readonly installed?: readonly string[];
  readonly hooks?: boolean;
  /**
   * The engines whose policy tier holds here (`DevicePlacement.policy`), and so whose device
   * placement holds any rule kind here: no policy source of the machine's own sets it aside,
   * and its sign-in is one no server-managed policy reaches (`policy.signin`). Absent, none:
   * a device that can't tell holds none.
   */
  readonly parent_tier?: readonly string[];
  /**
   * Where its protected install stands (`InstallState`). Absent, `missing`: a runner from
   * before it holds no rule kind there, whatever its `parent_tier` says.
   */
  readonly install?: InstallState;
  /**
   * Whether it keeps each run to its own paths (`ConfinedState`). Absent, `runner_outdated`:
   * a runner from before confinement takes no run.
   */
  readonly confined?: ConfinedState;
}

/**
 * The owner's own limit on how many runs their device takes at once, its "Runs at once" (Fact
 * 15: their own setting, off by default), as their app keeps it and hands it to the device's
 * runner: null, off, so the report's `capacity` is the platform's ceiling, `RUNS_CEILING`;
 * else a whole number of runs from 1 to it. Anything else throws, so a value off it is refused
 * where it is set, read back or taken, never clamped into one the owner did not choose.
 */
export function runsAtOnce(value: unknown): number | null {
  if (value !== null && !whole(value, 1, RUNS_CEILING)) {
    throw new RangeError(`runs at once is off, or a whole number from 1 to ${RUNS_CEILING}`);
  }
  return value;
}

/**
 * The folders of their computer the owner granted its runs (ADR-040 decision 8: "Other local
 * folders are off until granted"), as their app keeps them and hands them to the device's
 * runner, each picked one at a time (`desktop/app/folders.ts`): null, none; else each an
 * absolute path, once, as the picker's real path named it. Anything else throws. Whether a
 * folder may be granted on that computer, and is there now, is its runner's to judge
 * (`desktop/runner/folders.ts` `grantRefused`); the doors never learn them.
 */
export function grantedFolders(value: unknown): string[] | null {
  if (value === null) {
    return null;
  }
  if (!Array.isArray(value) || !value.every((folder) => typeof folder === "string"
        && folder.startsWith("/") && !folder.includes("\0"))
      || new Set(value).size !== value.length) {
    throw new TypeError("the granted folders are none, or absolute paths, each once");
  }
  return value.length === 0 ? null : [...value as string[]];
}

/**
 * The variable that names to a run's agent the folders its run took of those granted, as a
 * JSON array of their paths, `[]` where none (a sandbox's run, `sandbox/runner/core/engine.ts`
 * `invocation`); the starter's `AGENTS.md` tells the agent to read it, so every engine's agent
 * learns them alike, by its shell. Made on the computer, so the doors never learn them.
 */
export const FOLDERS_ENV = "TA_FOLDERS";

/**
 * Whether `value` is a count of the runs a device's runner holds now, as it tells its app (its
 * `runs`, up the app's own runner's port or the helper's pipe, `desktop/runner/relay.ts`): a
 * whole number, 0 or more. The helper, its status's reader in the app and the app's host each
 * take no other, so a count none of them can read is no count, never 0.
 */
export function runCount(value: unknown): value is number {
  return whole(value, 0);
}
