/**
 * The device's privileged helper (`docs/decisions/untangle-2026-11/device-root-install.md`
 * §7): a root service that speaks for the device, so no process of the user's can.
 *
 * - **It holds each user's device key**, in a root-only file under its state folder
 *   (`<state>/users/<uid>/device.json`, 0600 in a 0700 folder), never handed to the app.
 * - **It starts each user's runner from the install**, as that user, once the install is
 *   proven (`install/proof.ts`), handing it the key over a pipe of its own: the runner holds
 *   the link and sends the report, so only a runner the helper started speaks for the device.
 *   A runner whose install is not proven still runs, saying so (`install`), and holds no rule
 *   kind there.
 * - **It serves each user at a socket of that user's alone**, `<run>/<uid>.sock`, owned by the
 *   user, 0600, in a root-owned folder the user can't write: its peer is that user (or root),
 *   and no one can stand in for it. Nothing it answers holds the key, and nothing a client
 *   asks names code to run, so a client the user swapped can neither read the key nor start
 *   anything but the proven runner.
 *
 * Its requests, one JSON object a line, each answered by one with the same `id`:
 * `status`; `pair` (the device the app was handed, kept); `forget`; `run` (this connection is
 * the user's session: their runner runs while it stays open); `reattach`.
 */
import { type ChildProcess, spawn } from "node:child_process";
import {
  chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";

import type { InstallState } from "../../contract/src/device.ts";
import { type Served, served } from "../../sources/src/served.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";

import { PROVEN, type Proof, proveInstall } from "../install/proof.ts";

import { helperSocket } from "./paths.ts";

/** A device as the app was handed it at pairing (`app/pairing.ts` `Device`). */
export interface HeldDevice {
  readonly device_key: string;
  readonly device_id: string;
  readonly name: string;
  readonly claimed_at: number;
}

/** A user the helper serves: their uid and gid, home and name. */
export interface Account {
  readonly uid: number;
  readonly gid: number;
  readonly home: string;
  readonly name: string;
}

/** Where the helper keeps and serves things, and how it reads the machine. */
export interface HelperOptions {
  /** The protected install (`INSTALL_ROOT`). */
  readonly root: string;
  /** Its own root-only state (`/var/lib/tinyassets`). */
  readonly state: string;
  /** Where its sockets are (`/run/tinyassets`). */
  readonly run: string;
  /** A user's account by uid, or null for none. */
  readonly account: (uid: number) => Account | null;
  /** The proof's options (a test's owner stands in for root). */
  readonly proof?: Parameters<typeof proveInstall>[1];
}

/** What a client is told: never the key. */
export interface HelperStatus {
  readonly install: Proof;
  readonly paired: Omit<HeldDevice, "device_key"> | null;
  readonly runner: boolean;
  readonly link: unknown;
}

/** One user's served state. */
interface User {
  readonly account: Account;
  readonly server: Server;
  runner: ChildProcess | null;
  session: Socket | null;
  link: unknown;
}

const DEVICE_FILE = "device.json";

/** Whether `value` is a device as pairing hands one. */
function heldDevice(value: unknown): value is HeldDevice {
  const d = value as Partial<HeldDevice> | null;
  return typeof d === "object" && d !== null && typeof d.device_key === "string"
    && d.device_key !== "" && typeof d.device_id === "string" && typeof d.name === "string"
    && typeof d.claimed_at === "number";
}

/** The account of `uid` from the system's password database (`getent passwd`). */
export function passwdAccount(uid: number): Account | null {
  const lines = readFileSync("/etc/passwd", "utf8").split("\n");
  for (const line of lines) {
    const [name, , u, g, , home] = line.split(":");
    if (Number(u) === uid && name !== undefined && home !== undefined) {
      return { uid, gid: Number(g), home, name };
    }
  }
  return null;
}

export class Helper {
  readonly #o: HelperOptions;
  readonly #users = new Map<number, User>();

  constructor(o: HelperOptions) {
    this.#o = o;
  }

  /** The users the install registered (`<state>/users/<uid>`). */
  registered(): number[] {
    const users = join(this.#o.state, "users");
    return existsSync(users) ? readdirSync(users).map(Number).filter(Number.isInteger) : [];
  }

  /** Each registered user served at their own socket. */
  async listen(): Promise<void> {
    mkdirSync(this.#o.run, { recursive: true, mode: 0o755 });
    chmodSync(this.#o.run, 0o755);
    for (const uid of this.registered()) {
      const account = this.#o.account(uid);
      if (account !== null) {
        await this.#serve(account);
      }
    }
  }

  /** Every socket closed and every runner stopped. */
  async close(): Promise<void> {
    for (const user of this.#users.values()) {
      user.runner?.kill();
      await new Promise((resolve) => user.server.close(resolve));
    }
    this.#users.clear();
  }

  /** The install's proof, each engine's entry hashed too. */
  prove(): Proof {
    const hashed = [...served().values()]
      .map((rec) => this.#engineEntry(rec)).filter((rel): rel is string => rel !== null);
    return proveInstall(this.#o.root, { ...this.#o.proof, hashed });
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
    this.#users.set(account.uid, { account, server, runner: null, session: null, link: null });
  }

  #client(uid: number, socket: Socket): void {
    let buffered = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffered += chunk;
      for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
        const line = buffered.slice(0, at);
        buffered = buffered.slice(at + 1);
        let ask: { id?: unknown; op?: unknown; device?: unknown };
        try {
          ask = JSON.parse(line) as typeof ask;
        } catch {
          socket.destroy();
          return;
        }
        const answer = this.#answer(uid, socket, ask);
        socket.write(`${JSON.stringify({ id: ask.id ?? null, ...answer })}\n`);
      }
    });
    socket.on("close", () => {
      const user = this.#users.get(uid);
      if (user?.session === socket) {
        user.session = null;
        this.#stop(user);
      }
    });
    socket.on("error", () => socket.destroy());
  }

  #answer(uid: number, socket: Socket, ask: { op?: unknown; device?: unknown }):
      Record<string, unknown> {
    const user = this.#users.get(uid)!;
    switch (ask.op) {
      case "status":
        return { ok: true, status: this.status(uid) };
      case "pair": {
        if (!heldDevice(ask.device)) {
          return { ok: false, said: "a pairing names its device's key, id, name and claim" };
        }
        this.#keep(user.account, ask.device);
        if (user.session !== null) {
          this.#stop(user);
          this.#start(user);
        }
        return { ok: true };
      }
      case "forget":
        this.#stop(user);
        rmSync(this.#deviceFile(uid), { force: true });
        return { ok: true };
      case "run":
        user.session = socket;
        this.#start(user);
        return { ok: true };
      case "reattach":
        (user.runner?.stdio[3] as Socket | null | undefined)
          ?.write(`${JSON.stringify({ type: "reattach" })}\n`);
        return { ok: true };
      default:
        return { ok: false, said: "the helper does not know that request" };
    }
  }

  /** What `uid`'s client is told: the install, the pairing without its key, the runner. */
  status(uid: number): HelperStatus {
    const user = this.#users.get(uid);
    const held = this.held(uid);
    return { install: this.prove(),
             paired: held === null ? null : { device_id: held.device_id, name: held.name,
                                              claimed_at: held.claimed_at },
             runner: user?.runner !== null && user?.runner !== undefined,
             link: user?.link ?? null };
  }

  #keep(account: Account, device: HeldDevice): void {
    const dir = join(this.#o.state, "users", String(account.uid));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(this.#o.state, 0o700);
    chmodSync(dir, 0o700);
    const file = this.#deviceFile(account.uid);
    writeFileSync(`${file}.next`, JSON.stringify(device), { mode: 0o600 });
    renameSync(`${file}.next`, file);
  }

  /**
   * `user`'s runner started from the install as the user, handed the key over its own pipe,
   * if they are paired and none runs: its install's state said to it, so a runner the helper
   * can't prove holds no rule kind.
   */
  #start(user: User): void {
    const held = this.held(user.account.uid);
    if (held === null || user.runner !== null) {
      return;
    }
    const proof = this.prove();
    const install: InstallState = proof.state;
    const { uid, gid, home, name } = user.account;
    const runner = spawn(join(this.#o.root, PROVEN.runtime),
                         [join(this.#o.root, PROVEN.runner)], {
      uid, gid, cwd: home,
      env: { HOME: home, USER: name, LOGNAME: name, PATH: "/usr/local/bin:/usr/bin:/bin",
             LANG: "C.UTF-8" },
      stdio: ["ignore", "inherit", "inherit", "pipe"] });
    user.runner = runner;
    const pipe = runner.stdio[3] as Socket;
    pipe.write(`${JSON.stringify({ type: "open", key: held.device_key,
                                   claimed_at: held.claimed_at, install,
                                   engines: join(this.#o.root, "engines") })}\n`);
    let buffered = "";
    pipe.setEncoding("utf8");
    pipe.on("data", (chunk: string) => {
      buffered += chunk;
      for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
        const line = buffered.slice(0, at);
        buffered = buffered.slice(at + 1);
        try {
          const up = JSON.parse(line) as { type?: unknown; state?: unknown };
          if (up.type === "link") {
            user.link = up.state;
          }
        } catch {
          // a line the runner should not send: ignored
        }
      }
    });
    pipe.on("error", () => {});
    runner.once("exit", () => {
      if (user.runner === runner) {
        user.runner = null;
        user.link = null;
      }
    });
  }

  #stop(user: User): void {
    user.runner?.kill();
    user.runner = null;
    user.link = null;
  }
}
