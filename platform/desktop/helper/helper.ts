/**
 * The device's privileged helper (`docs/decisions/untangle-2026-11/device-root-install.md`
 * §7): a root service that speaks for the device, so no process of the user's can.
 *
 * - **It has a key of its own** (`device-root-install.md` §12, `identity.ts`): an Ed25519
 *   keypair made at its first start (or by the installer), its private half root-only
 *   (`<state>/identity.pem`, 0600), its public half and its fingerprint answered in `status`,
 *   the fingerprint also in a root-owned file anyone can read (`<state>/helper.fingerprint`).
 *   The app's pairing names it; the helper claims the pairing itself with its proof
 *   (`deviceClaim`), and signs each report it sends
 *   (`reportMessage`), so the owner trusts `install` and `parent_tier` from it alone, never
 *   from a key some earlier process of the user's could have copied.
 * - **It holds each user's device key**, claimed by itself, in a root-only file under its
 *   state folder (`<state>/users/<uid>/device.json`, 0600 in a 0700 folder), and handed to no
 *   process of the user's: not the app, not the runner.
 * - **It starts each user's runner from the install**, as that user, only once the install is
 *   proven at that start (`install/proof.ts`): an install that is missing, tampered or
 *   unprotected starts no runner and makes no call with the key, so a process of the user's
 *   can't speak for the device through it. It holds that runner's link: the link's frames go
 *   down their pipe (`runner/relay.ts`), and each of the runner's calls comes up it and goes on
 *   with the key put in, only if it is one of the device's own calls (`deviceCall`).
 * - **It vouches for the report**: the install's state in it is the helper's own proof, and a
 *   report names no tier unless that proof is `proven` (`device-root-install.md` §6).
 * - **It serves each user at a socket of that user's alone**, `<run>/<uid>.sock`, owned by the
 *   user, 0600, in a root-owned folder the user can't write: its peer is that user (or root),
 *   and no one can stand in for it. On a Mac's Developer ID install it serves a connection only
 *   once its peer's code is the app, signed by the install's Team ID (`client`, `peer.ts`):
 *   a refused one is closed unanswered. Nothing it answers holds the key, and nothing a client
 *   asks names code to run, so a client the user swapped can neither read the key nor start
 *   anything but the proven runner.
 *
 * Its requests, one JSON object a line, each answered by one with the same `id`:
 * `status` (the install as last proven, the pairing without its key, the runner, its link, and
 * how many runs it holds, `runs`, so the app keeps this computer awake for them); `claim` (the
 * device code of a pairing the app asked with this helper's key, which the helper polls itself
 * until it is answered, a new one ending the one under way); `cancel` (the claim under way ended);
 * `forget`; `run` (this connection is the user's session: their runner runs while it stays
 * open, and is stopped once it closes, its runs ended as at a quit, `#stop`); `reattach`;
 * `capacity` (the owner's runs at once, which their app keeps: null for off, else held to
 * `runsAtOnce`, and handed to their runner at each start and at once while one runs);
 * `folders` (the folders of their computer they granted its runs, which their app keeps: null
 * for none, else held to `grantedFolders`, and handed to their runner as `capacity` is); and the
 * owner's asks of an engine's sign-in, `login`, `code`, `cancel-login` and `logout`, each sent
 * down the pipe of the asking socket's own user's runner alone, rebuilt of its typed fields
 * (`signinAsk`), and refused while none runs. That runner's reports of a sign-in (`signin`) and
 * its engines' rows (`engines`) come up its pipe, and `status` says the last of each, none
 * while none runs. The helper never touches a vendor's credential: the runner signs in as the
 * user, in its own context (`docs/decisions/untangle-2026-11/device-install-helper-signin.md`).
 */
import { Buffer } from "node:buffer";
import { type ChildProcess, spawn } from "node:child_process";
import { type KeyObject, sign } from "node:crypto";
import {
  chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import type { Duplex } from "node:stream";

import {
  DEVICE_REPORT_PATH, DEVICE_TOKEN_PATH, deviceClaim, devicePoll, helperFingerprint,
  grantedFolders, type InstallState, REPORT_SIGNATURE_HEADER, reportMessage, runCount,
  runsAtOnce,
} from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { EGRESS_ORIGIN, egressDoor } from "../../contract/src/egress.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { type Served, served, servedRecord } from "../../sources/src/served.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";

import { runnerPath } from "../install/env.ts";
import { PROVEN, type Proof, proveInstall } from "../install/proof.ts";
import type { Account } from "../install/system.ts";
import { Link, type LinkNet, NODE_NET } from "../runner/link.ts";
import { type Call, type Down, KEY_STAND_IN, lines, type Up } from "../runner/relay.ts";
import { END_MS } from "../runner/stop.ts";

import { helperIdentity, publicKeyOf, stateFolder } from "./identity.ts";
import { helperSocket } from "./paths.ts";
import type { ClientCheck } from "./peer.ts";

/**
 * The environment `account`'s runner runs on, started on `runtime` (the install's Node): who
 * it is, and the runner's PATH (`runnerPath`), so an engine started by `#!/usr/bin/env node`
 * runs on the install's Node, never a `node` in `/usr/local/bin`, which Homebrew gives an Intel
 * Mac's user to write (`docs/decisions/untangle-2026-11/device-node.md`).
 */
export function runnerEnv(account: Account, runtime: string): Record<string, string> {
  return { HOME: account.home, USER: account.name, LOGNAME: account.name,
           PATH: runnerPath(runtime), LANG: "C.UTF-8" };
}

/** The owner's asks of a sign-in, as the pipe takes them down (`relay.ts`). */
type SigninAsk = Extract<Down, { type: "login" | "code" | "cancel-login" | "logout" }>;
/** Each engine's row, and a sign-in's report, as the runner says them up the pipe. */
type EngineRows = Extract<Up, { type: "engines" }>["engines"];
type SigninReport = Omit<Extract<Up, { type: "signin" }>, "type">;

/** A device as its claim was answered at pairing (`app/pairing.ts` `Device`). */
export interface HeldDevice {
  readonly device_key: string;
  readonly device_id: string;
  readonly name: string;
  readonly claimed_at: number;
}

/** Where the helper keeps and serves things, and how it reads the machine. */
export interface HelperOptions {
  /** The protected install (`install/system.ts` `root`). */
  readonly root: string;
  /** Its own root-only state (`install/system.ts` `state`). */
  readonly state: string;
  /** Where its sockets are (`install/system.ts` `run`). */
  readonly run: string;
  /** A user's account by uid, or null for none. */
  readonly account: (uid: number) => Account | null;
  /** The proof's options (a test's owner stands in for root). */
  readonly proof?: Parameters<typeof proveInstall>[1];
  /** The link's network, and the runner's calls': Node's own unless a test's. */
  readonly net?: LinkNet;
  /**
   * Each connection's check before it is served (`peer.ts`, a Developer ID install's): none,
   * the socket's owner and mode alone.
   */
  readonly client?: ClientCheck;
  readonly fetch?: typeof fetch;
}

/** What a client is told: never the key. */
export interface HelperStatus {
  /** This helper's own public key, which a pairing it will claim names (`helper_key`). */
  readonly helper_key: string;
  /** Its fingerprint, which the owner matches on the approval page (`helperFingerprint`). */
  readonly fingerprint: string;
  /**
   * The install's last proof (`Helper#proof`), taken for a status only before any is kept: the
   * app reads status at its own pace for the link's state (`app/store.ts` `HelperLink`).
   */
  readonly install: Proof;
  readonly paired: Omit<HeldDevice, "device_key"> | null;
  readonly runner: boolean;
  readonly link: unknown;
  /** How many runs their runner holds now, as it last said (`runs`); 0 while none runs. */
  readonly runs: number;
  /** Each engine as their runner last said it (`engines`); null while none runs. */
  readonly engines: EngineRows | null;
  /** The last report of a sign-in or sign-out their runner said (`signin`); null before one. */
  readonly signin: SigninReport | null;
}

/** One user's served state. */
interface User {
  readonly account: Account;
  readonly server: Server;
  runner: ChildProcess | null;
  session: Socket | null;
  /** The runner's link, which the helper holds, and where it stands for the app. */
  deviceLink: Link | null;
  link: unknown;
  /** The claim under way, which a new claim or a cancel ends (`#claim`); else null. */
  claim: AbortController | null;
  /** The owner's runs at once, as their app last handed it (`capacity`); null for off. */
  capacity: number | null;
  /** The folders the owner granted, as their app last handed them (`folders`); none, empty. */
  folders: readonly string[];
  /** The way down their runner's pipe, while one runs. */
  down: ((message: Down) => void) | null;
  /** How many runs their runner holds now, as it last said; 0 while none runs. */
  runs: number;
  /** Each engine as their runner last said it; null while none runs. */
  engines: EngineRows | null;
  /** The last report of a sign-in or sign-out their runner said; null before one. */
  signin: SigninReport | null;
  /** Their runner's exit, resolved once it exits; resolved while none runs. */
  exited: Promise<void>;
  /** When their runner was asked to stop (`#stop`), until it exits; else null. */
  stopping: number | null;
}

const DEVICE_FILE = "device.json";

/**
 * How many of a user's connections may be checked at once (`client`), each check a process of
 * root's: the app holds one connection (`app/store.ts` `Connection`), and a second covers its
 * reconnect while the first's check ends. More are closed unchecked, so no process of the
 * user's can make root start more than this many at once.
 */
export const CLIENT_CHECKS = 2;

/** A client's request, as it comes: each field checked where it is read. */
interface Ask {
  readonly id?: unknown;
  readonly op?: unknown;
  readonly device_code?: unknown;
  readonly interval?: unknown;
  readonly capacity?: unknown;
  readonly folders?: unknown;
  readonly engine?: unknown;
  readonly code?: unknown;
}

/** Whether `value` is a device as pairing hands one. */
function heldDevice(value: unknown): value is HeldDevice {
  const d = value as Partial<HeldDevice> | null;
  return typeof d === "object" && d !== null && typeof d.device_key === "string"
    && d.device_key !== "" && typeof d.device_id === "string" && typeof d.name === "string"
    && typeof d.claimed_at === "number";
}

/**
 * A client's ask of a sign-in as the helper sends it down: rebuilt of its own fields alone, the
 * engine a record's id and a code text (the runner holds each to its record, `DeviceRunner`);
 * null for any other.
 */
function signinAsk(ask: Ask): SigninAsk | null {
  const engine = typeof ask.engine === "string" && servedRecord(ask.engine) !== undefined
    ? ask.engine : null;
  switch (ask.op) {
    case "cancel-login":
      return { type: "cancel-login" };
    case "login":
    case "logout":
      return engine === null ? null : { type: ask.op, engine };
    case "code":
      return engine === null || typeof ask.code !== "string" ? null
        : { type: "code", engine, code: ask.code };
    default:
      return null;
  }
}

/**
 * Which of the device's own calls `method` to `url` is, or null for any other: its report
 * (`POST` to the doors' `DEVICE_REPORT_PATH`, with no query), or a call at one of the egress
 * host's run doors (`egressDoor`), whose query is the engine's own (the model door's
 * `?beta=true`). Read from the parsed URL, so no spelling of another path passes (a port is
 * its origin's); a fragment or a user is refused.
 */
export function deviceCall(method: string, url: string): "report" | "door" | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hash !== "" || parsed.username !== "" || parsed.password !== "") {
    return null;
  }
  if (parsed.origin === ORIGIN) {
    return method === "POST" && parsed.pathname === DEVICE_REPORT_PATH && parsed.search === ""
      && !url.includes("?") ? "report" : null;
  }
  return parsed.origin === EGRESS_ORIGIN && egressDoor(parsed.pathname) !== null ? "door" : null;
}

/**
 * A runner's report as the helper sends it: the install's state its own, and with no tier
 * unless that install is proven (`device-root-install.md` §6).
 */
export function vouched(report: Record<string, unknown>, install: InstallState):
    Record<string, unknown> {
  return { ...report, install, ...install === "proven" ? {} : { parent_tier: [] } };
}

export class Helper {
  readonly #o: HelperOptions;
  readonly #users = new Map<number, User>();
  /** Each user's connections whose check (`client`) is running, by uid. */
  readonly #checking = new Map<number, number>();
  /** Stopping for good (`close`): no runner is started again. */
  #closing = false;
  /**
   * The install's last proof (`#prove`): taken at each runner's start, or at the first status
   * before one. Only root changes what it found, and the installer restarts the helper after
   * an install (`install/install.ts`, bar `--no-unit`), so it stands until the next runner's
   * start. A change root makes without that restart shows only then: the window's install
   * line is the last proof, not a fresh one (`device-helper-status.md`).
   */
  #proof: Proof | null = null;

  constructor(o: HelperOptions) {
    this.#o = o;
  }

  /** The users the install registered (`<state>/users/<uid>`). */
  registered(): number[] {
    const users = join(this.#o.state, "users");
    return existsSync(users) ? readdirSync(users).map(Number).filter(Number.isInteger) : [];
  }

  /** This helper's own key, made at its first start and kept root-only (`identity`). */
  #identity: KeyObject | null = null;

  /** This helper's own Ed25519 key (`identity.ts`): it never leaves root. */
  identity(): KeyObject {
    this.#identity ??= helperIdentity(this.#o.state);
    return this.#identity;
  }

  /** This helper's public key, as a pairing names it: its 32 bytes in base64url. */
  helperKey(): string {
    return publicKeyOf(this.identity());
  }

  /** `message` signed by this helper's key, in base64url. */
  #sign(message: string): string {
    return sign(null, Buffer.from(message), this.identity()).toString("base64url");
  }

  /** Each registered user served at their own socket. */
  async listen(): Promise<void> {
    this.identity();
    mkdirSync(this.#o.run, { recursive: true, mode: 0o755 });
    chmodSync(this.#o.run, 0o755);
    for (const uid of this.registered()) {
      const account = this.#o.account(uid);
      if (account !== null) {
        await this.#serve(account);
      }
    }
  }

  /** Every runner stopped (`#stop`), all at once, then every socket closed. */
  async close(): Promise<void> {
    this.#closing = true;
    await Promise.all([...this.#users.values()].map((user) => this.#stop(user)));
    for (const user of this.#users.values()) {
      await new Promise((resolve) => user.server.close(resolve));
    }
    this.#users.clear();
  }

  /** The install's proof taken now, each engine's entry hashed too, and kept (`#proof`). */
  #prove(): Proof {
    const hashed = [...served().values()]
      .map((rec) => this.#engineEntry(rec)).filter((rel): rel is string => rel !== null);
    this.#proof = proveInstall(this.#o.root, { ...this.#o.proof, hashed });
    return this.#proof;
  }

  /** The path in the install of `rec`'s CLI entry, if it is installed there. */
  #engineEntry(rec: Served): string | null {
    if (rec.cli === undefined) {
      return null;
    }
    const bin = engineBin(join(this.#o.root, "engines"), rec);
    return existsSync(bin) ? bin.slice(this.#o.root.length + 1) : null;
  }

  #deviceFile(uid: number): string {
    return join(this.#o.state, "users", String(uid), DEVICE_FILE);
  }

  /** The device kept for `uid`, if any. */
  held(uid: number): HeldDevice | null {
    try {
      const device: unknown = JSON.parse(readFileSync(this.#deviceFile(uid), "utf8"));
      return heldDevice(device) ? device : null;
    } catch {
      return null;
    }
  }

  async #serve(account: Account): Promise<void> {
    const path = helperSocket(this.#o.run, account.uid);
    rmSync(path, { force: true });
    const server = createServer((socket) => this.#client(account.uid, socket));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(path, () => resolve());
    });
    // The user's alone to connect to, in a folder they can't write: no one stands in for it.
    chownSync(path, account.uid, account.gid);
    chmodSync(path, 0o600);
    this.#users.set(account.uid, { account, server, runner: null, session: null,
                                   deviceLink: null, link: null, claim: null, capacity: null,
                                   folders: [], down: null, runs: 0, engines: null, signin: null,
                                   exited: Promise.resolve(), stopping: null });
  }

  /**
   * A connection served once its check (`client`) says it may be: until then nothing it sends
   * is read, as a socket reads nothing before its first listener; else it is closed unanswered.
   * At most `CLIENT_CHECKS` of a user's run at once: one more is closed unchecked.
   */
  #client(uid: number, socket: Socket): void {
    const check = this.#o.client;
    if (check === undefined) {
      this.#served(uid, socket);
      return;
    }
    socket.on("error", () => socket.destroy());
    const running = this.#checking.get(uid) ?? 0;
    if (running >= CLIENT_CHECKS) {
      console.error(`user ${uid}'s socket closed a client unchecked: ${running} checks of ` +
                    "theirs are running");
      socket.destroy();
      return;
    }
    this.#checking.set(uid, running + 1);
    void check(socket).catch((error: unknown) => String(error)).then((why) => {
      this.#checking.set(uid, (this.#checking.get(uid) ?? 1) - 1);
      if (why === null) {
        this.#served(uid, socket);
        // Node stops reading a socket it hands a child (`child_process` `stdio`), so it reads
        // again only now, once what it hears has its listener.
        socket.resume();
      } else {
        console.error(`user ${uid}'s socket closed a client its check refused: ${why}`);
        socket.destroy();
      }
    });
  }

  #served(uid: number, socket: Socket): void {
    let buffered = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffered += chunk;
      for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
        const line = buffered.slice(0, at);
        buffered = buffered.slice(at + 1);
        let ask: Ask;
        try {
          ask = JSON.parse(line) as Ask;
        } catch {
          socket.destroy();
          return;
        }
        // A claim is answered once its pairing is: the rest at once.
        void Promise.resolve(this.#answer(uid, socket, ask)).then((answer) => {
          if (!socket.destroyed) {
            socket.write(`${JSON.stringify({ id: ask.id ?? null, ...answer })}\n`);
          }
        });
      }
    });
    socket.on("close", () => {
      const user = this.#users.get(uid);
      if (user?.session === socket) {
        user.session = null;
        void this.#stop(user);
      }
    });
    socket.on("error", () => socket.destroy());
  }

  #answer(uid: number, socket: Socket, ask: Ask):
      Record<string, unknown> | Promise<Record<string, unknown>> {
    const user = this.#users.get(uid)!;
    switch (ask.op) {
      case "status":
        return { ok: true, status: this.status(uid) };
      case "claim":
        return this.#claim(user, ask);
      case "cancel":
        // The claim under way polls no more: a late approval of its pairing claims nothing.
        user.claim?.abort();
        return { ok: true };
      case "forget":
        void this.#stop(user);
        rmSync(this.#deviceFile(uid), { force: true });
        return { ok: true };
      case "run": {
        user.session = socket;
        const why = this.#start(user);
        return why === null ? { ok: true } : { ok: false, said: why };
      }
      case "reattach":
        user.deviceLink?.reattach();
        return { ok: true };
      case "capacity":
        try {
          user.capacity = runsAtOnce(ask.capacity);
        } catch (error) {
          return { ok: false, said: (error as Error).message };
        }
        user.down?.({ type: "capacity", capacity: user.capacity });
        return { ok: true };
      case "folders":
        try {
          user.folders = grantedFolders(ask.folders) ?? [];
        } catch (error) {
          return { ok: false, said: (error as Error).message };
        }
        user.down?.({ type: "folders", folders: user.folders });
        return { ok: true };
      case "login":
      case "code":
      case "cancel-login":
      case "logout": {
        // This socket's own user's runner alone: no ask names whose runner it is.
        const down = signinAsk(ask);
        if (down === null) {
          return { ok: false, said: "a sign-in's ask names an engine this computer knows, " +
                                    "and a code is text" };
        }
        if (user.down === null) {
          return { ok: false, said: "no runner of yours runs here now" };
        }
        user.down(down);
        return { ok: true };
      }
      default:
        return { ok: false, said: "the helper does not know that request" };
    }
  }

  /**
   * The pairing of `ask.device_code`, which the app asked with this helper's key, claimed by
   * the helper itself: polled at the app's `interval` (`devicePoll`), each poll with its proof
   * over the pairing's code hash and its key secret's hash (`deviceClaim`), until it is
   * answered. Its key is kept here alone; the client
   * is told the device, or the doors' `error` (RFC 8628's state, or their refusal), or why the
   * helper itself did not claim it (`said`).
   *
   * One at a time: a new claim, or a `cancel`, ends the one under way before its next poll, so
   * the pairing it was polling is polled no more, and an approval of it that comes later
   * claims nothing (only this helper's proof claims it). A poll already sent is answered as it
   * comes: a pairing claimed by then is kept here, and the app, which waits for this answer
   * after its cancel, drops it in Unpair's order reversed, this helper forgetting it before
   * the owner revokes it, so its link never says it was removed (`pairing.ts`
   * `#dropped`).
   */
  async #claim(user: User, ask: Ask): Promise<Record<string, unknown>> {
    const made = deviceClaim(typeof ask.device_code === "string" ? ask.device_code : "",
                             (message) => this.#sign(message));
    if (made === null) {
      return { ok: false, said: "a claim names its pairing's device code" };
    }
    user.claim?.abort();
    const claim = new AbortController();
    user.claim = claim;
    const body = made.body;
    let answer: Record<string, unknown>;
    try {
      answer = await devicePoll(`user ${user.account.uid}'s`, ask, async () => {
        const polled = await (this.#o.fetch ?? fetch)(`${ORIGIN}${DEVICE_TOKEN_PATH}`, {
          method: "POST", body, redirect: "manual",
          headers: { "Content-Type": "application/json" } });
        return (await polled.json() as Record<string, unknown> | null) ?? {};
      }, claim.signal);
    } catch {
      return { ok: false, said: "the claim was cancelled, or another took its place" };
    } finally {
      if (user.claim === claim) {
        user.claim = null;
      }
    }
    const paired = made.paired(answer);
    if (paired !== null) {
      const { device_id: id, name } = paired;
      const device = { ...paired, claimed_at: Date.now() };
      this.#keep(user.account, device);
      if (user.session !== null) {
        void this.#stop(user);
        this.#start(user);
      }
      return { ok: true, paired: { device_id: id, name, claimed_at: device.claimed_at } };
    }
    // The doors' own word, which the app says as it says its own poll's (`pairing.ts`).
    const { error } = answer;
    return typeof error === "string" ? { ok: false, error }
      : { ok: false, said: "the claim was refused" };
  }

  /**
   * What `uid`'s client is told: the install as last proven, the pairing without its key, the
   * runner.
   */
  status(uid: number): HelperStatus {
    const user = this.#users.get(uid);
    const held = this.held(uid);
    return { helper_key: this.helperKey(), fingerprint: helperFingerprint(this.helperKey())!,
             install: this.#proof ?? this.#prove(),
             paired: held === null ? null : { device_id: held.device_id, name: held.name,
                                              claimed_at: held.claimed_at },
             runner: user?.runner !== null && user?.runner !== undefined,
             link: user?.link ?? null, runs: user?.runs ?? 0, engines: user?.engines ?? null,
             signin: user?.signin ?? null };
  }

  #keep(account: Account, device: HeldDevice): void {
    const dir = join(this.#o.state, "users", String(account.uid));
    stateFolder(this.#o.state);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const file = this.#deviceFile(account.uid);
    writeFileSync(`${file}.next`, JSON.stringify(device), { mode: 0o600 });
    renameSync(`${file}.next`, file);
  }

  /**
   * `user`'s runner started from the install as the user, if they are paired and none runs:
   * its install's state proven now and said to it, and its link opened by the helper once it
   * is ready for the link's frames. While one is stopping, it is started once that one exits,
   * if their session is still open then (the app opened again, a new pairing claimed), unless
   * its key was revoked and is still the one held.
   */
  #start(user: User): string | null {
    const held = this.held(user.account.uid);
    if (held === null) {
      return "this computer is not paired";
    }
    if (user.runner !== null) {
      return null;
    }
    const proof = this.#prove();
    if (proof.state !== "proven") {
      return `the protected install is ${proof.state}: ${proof.why}`;
    }
    const install: InstallState = proof.state;
    const { uid, gid, home } = user.account;
    const runtime = join(this.#o.root, PROVEN.runtime);
    const runner = spawn(runtime, [join(this.#o.root, PROVEN.runner)], {
      uid, gid, cwd: home, env: runnerEnv(user.account, runtime),
      stdio: ["ignore", "inherit", "inherit", "pipe"] });
    user.runner = runner;
    const pipe = runner.stdio[3] as Duplex;
    const down = (message: Down) => pipe.write(`${JSON.stringify(message)}\n`);
    user.down = down;
    down({ type: "open", claimed_at: held.claimed_at, install,
           engines: join(this.#o.root, "engines"), capacity: user.capacity,
           folders: user.folders });
    lines(pipe, (heard) => {
      const message = heard as Up;
      if (message.type === "ready" && user.runner === runner && user.deviceLink === null) {
        const link = new Link(held.device_key, held.claimed_at, this.#o.net ?? NODE_NET);
        user.deviceLink = link;
        link.on("frame", (frame) => down({ type: "frame", frame }));
        link.on("state", (state) => {
          user.link = state.kind === "online" ? { kind: "online" } : state;
          down({ type: "link", state });
          // The key revoked: nothing the runner holds can be posted, so it ends (`helped.ts`
          // halts at the word), bounded by its stop, whatever it does, and starts no other.
          if (state.kind === "revoked") {
            void this.#stop(user);
          }
        });
        // A runner that starts holds no run, so its device's runs are asked of it afresh.
        link.reattach();
      } else if (message.type === "reattach") {
        user.deviceLink?.reattach();
      } else if (message.type === "runs" && user.runner === runner && runCount(message.live)) {
        user.runs = message.live;
      } else if (message.type === "engines" && user.runner === runner) {
        user.engines = message.engines;
      } else if (message.type === "signin" && user.runner === runner) {
        const { type: _, ...report } = message;
        user.signin = report;
      } else if (message.type === "fetch") {
        void this.#send(message, held, install, down);
      }
    });
    pipe.on("error", () => {});
    user.exited = new Promise((resolve) => runner.once("exit", (code, signal) => {
      const asked = user.stopping;
      // Revoked, and still the key held: no runner on it again. A key claimed while it stopped
      // (a pairing again) starts its own, as the claim found one stopping (`#claim`).
      const revoked = user.deviceLink?.state.kind === "revoked"
        && this.held(uid)?.device_key === held.device_key;
      if (asked !== null) {
        console.log(`user ${uid}'s runner stopped ${Date.now() - asked} ms after it was asked ` +
                    `(${signal ?? `exit ${code}`})`);
      }
      user.deviceLink?.close();
      user.deviceLink = null;
      user.runner = null;
      user.stopping = null;
      user.down = null;
      user.link = null;
      user.runs = 0;
      user.engines = null;
      user.signin = null;
      resolve();
      if (asked !== null && user.session !== null && !this.#closing && !revoked) {
        this.#start(user);
      }
    }));
    return null;
  }

  /**
   * One of the runner's calls sent on if it is one of the device's own (`deviceCall`), the key
   * put in where the runner put `KEY_STAND_IN`, and the report vouched for (its install the
   * helper's proof at the runner's start) and signed by the helper's own key. Its answer
   * streamed down; a redirect is not followed.
   */
  async #send(call: Call, held: HeldDevice, install: InstallState,
              down: (message: Down) => void): Promise<void> {
    const key = held.device_key;
    try {
      const kind = deviceCall(call.method, call.url);
      if (kind === null) {
        throw new Error(`the helper sends only the device's own calls, not ${call.method} ` +
                        call.url);
      }
      const headers = Object.fromEntries(Object.entries(call.headers)
        .map(([name, value]) => [name, value.split(KEY_STAND_IN).join(key)]));
      let body = call.body === null ? null : Buffer.from(call.body, "base64");
      if (kind === "report") {
        const report: unknown = JSON.parse(body?.toString("utf8") ?? "null");
        if (typeof report !== "object" || report === null || Array.isArray(report)) {
          throw new Error("a device's report is a JSON object");
        }
        const sent = vouched(report as Record<string, unknown>, install);
        const text = JSON.stringify(sent);
        body = Buffer.from(text);
        // Signed by this helper's own key: the one word for this device's install (§12).
        headers[REPORT_SIGNATURE_HEADER] = this.#sign(reportMessage(
          held.device_id, sent["epoch"] as number, sha256Hex(text)));
      }
      // Never followed: a redirect would carry the key's header wherever it led.
      const answer = await (this.#o.fetch ?? fetch)(call.url, {
        method: call.method, headers, redirect: "manual", ...body === null ? {} : { body } });
      down({ type: "head", id: call.id, status: answer.status,
             headers: [...answer.headers.entries()] });
      if (answer.body !== null) {
        for await (const chunk of answer.body) {
          down({ type: "chunk", id: call.id, data: Buffer.from(chunk).toString("base64") });
        }
      }
      down({ type: "end", id: call.id });
    } catch (error) {
      down({ type: "fail", id: call.id,
             said: error instanceof Error ? error.message : String(error) });
    }
  }

  /**
   * `user`'s runner stopped (`docs/decisions/untangle-2026-11/desktop-quit-settles.md`): asked
   * by `stop` down its pipe, so it ends its runs, each posting its end; its link and its calls'
   * relay kept until it exits, so those posts still go out with the key; sent SIGKILL past
   * `END_MS`. At its exit its link is closed (`#start`). Resolves then.
   */
  #stop(user: User): Promise<void> {
    const runner = user.runner;
    if (runner !== null && user.stopping === null) {
      user.stopping = Date.now();
      user.down?.({ type: "stop" });
      const kill = setTimeout(() => runner.kill("SIGKILL"), END_MS);
      void user.exited.then(() => clearTimeout(kill));
    }
    return user.exited;
  }
}
