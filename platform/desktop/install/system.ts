/**
 * What the protected install does differently on each system it installs on
 * (`docs/decisions/untangle-2026-11/device-root-install.md` §3, §5, "Slice 2, as built"), as
 * data, one entry a system: the installer, the helper and the proof run the same code on each,
 * and read only here how the system does a thing.
 *
 * - **Linux** (slice 1): `/opt/tinyassets`, the helper a systemd system service, the build
 *   account made by `useradd` and run by `setpriv` in a PID namespace of its own (`unshare`),
 *   and Yama's ptrace scope the protection a start needs.
 * - **macOS** (slice 2's dev path, before any Apple signing): `/Library/Application Support/
 *   TinyAssets`, the helper a legacy launch daemon (`/Library/LaunchDaemons`, loaded by
 *   `launchctl bootstrap system`), since `SMAppService` needs a signed app with a Team ID; the
 *   build account made by `dscl` and run by Node's own `uid`/`gid`, with no PID namespace, so
 *   whatever its scripts leave running is killed after (`sweepBuildAccount`); the release's
 *   Node re-signed ad hoc with the hardened runtime and without `get-task-allow`, so no process
 *   of the user's may attach to the runner while SIP holds; and no ACL may grant a write the
 *   mode bits don't show.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, readlinkSync } from "node:fs";
import { dirname } from "node:path";

import { HELPER_STATES } from "../../contract/src/device.ts";
import type { Terminal } from "../../sandbox/runner/core/login.ts";

import { networkEnv, SYSTEM_PATH } from "./env.ts";

/** An account's ids. */
export interface Ids {
  readonly uid: number;
  readonly gid: number;
}

/** A user the helper serves: their uid and gid, home and name. */
export interface Account extends Ids {
  readonly home: string;
  readonly name: string;
}

/**
 * Each system's name as a device names it (`DEVICE_OSES`), by Node's name for it: the app's
 * pairing names its computer by it, and the table below its entries. Windows has no protected
 * install yet, so no entry.
 */
export const DEVICE_OS: Readonly<Record<string, string>> = Object.freeze({
  linux: "linux", darwin: "macos", win32: "windows" });

/** One system's ways, as the installer, the helper and the proof use them. */
export interface InstallSystem {
  /** Its name as a device names it (`DEVICE_OS`). */
  readonly os: string;
  /** The locale root's processes run on (`rootEnv`): `C.UTF-8`, or `C` where there is none. */
  readonly locale: string;
  /**
   * The variables the system itself puts in every process it starts, which `env -i` can't keep
   * out, so the installer's clean environment holds them (`carried`).
   */
  readonly own: readonly string[];
  /** The install's root, every folder from `/` to it root's. */
  readonly root: string;
  /** The helper's own state (the contract's `HELPER_STATES`, which the owner names too). */
  readonly state: string;
  /** The folder of the helper's sockets, one a user (`helper/paths.ts`). */
  readonly run: string;
  /**
   * The helper's service: its file and that file's text, which runs the helper by `argv`; the
   * command that stops one already running, failing when none is (null: `start` restarts it);
   * and the commands that start it from the file, each of which must succeed.
   */
  readonly service: { readonly file: string;
                      readonly text: (argv: readonly string[]) => string;
                      readonly stop: readonly string[] | null;
                      readonly start: readonly (readonly string[])[] };
  /** The command printing `uid`'s account as a line of the password file. */
  readonly passwd: (uid: number) => readonly string[];
  /**
   * The commands making the build account `name` whole, a system account of its own, from
   * wherever it stands: none where it is, all of them where a first making was cut short.
   */
  readonly makeAccount: (name: string) => readonly (readonly string[])[];
  /**
   * How a command runs as the build account: the argv put before it, and the ids Node's spawn
   * drops to itself where no tool does (macOS has no `setpriv`).
   */
  readonly asAccount: (account: Ids) => { readonly before: readonly string[];
                                          readonly ids: Ids | null };
  /**
   * The command ending what the system itself keeps running for an account once it has run
   * anything, which would start it again if only killed (macOS's launchd starts `distnoted` and
   * its like for each uid, in its `user/<uid>` domain); null where the system keeps nothing.
   * It fails when the account has nothing of the kind.
   */
  readonly endSession: ((uid: number) => readonly string[]) | null;
  /** Where the open descriptor `fd` of this process leads, as the kernel resolved its open. */
  readonly openedPath: (fd: number) => string;
  /**
   * The command that signs the install's runtime at `path` so it holds the protection a start
   * checks (`unprotected`), its entitlements at `entitlements`; null where none is needed.
   */
  readonly signRuntime: ((path: string, entitlements: string) => readonly string[]) | null;
  /** The command clearing every ACL under `dir`; null where the mode bits show them. */
  readonly clearAcls: ((dir: string) => readonly string[]) | null;
  /**
   * Why a path in the install's tree (`root`) or above it is writable by another than root
   * though its mode says not, or null: macOS's ACLs. Linux's POSIX ACLs show in the group bits
   * (their mask), which the proof reads already.
   */
  readonly aclWriter: (root: string) => string | null;
  /**
   * Why a process of the user's could read or change the runner's memory on this machine, or
   * null when it can't; `runtime` the install's Node, `ptraceScope` Yama's file (a trial's own
   * may stand in).
   */
  readonly unprotected: (o: { readonly runtime: string; readonly ptraceScope?: string }) =>
    string | null;
  /**
   * The system's `script`, by which a device's runner runs a vendor's sign-in on a terminal of
   * its own (`onTerminal`), with no native terminal module: util-linux's on Linux, BSD's on
   * macOS (its own synopsis, `script [-q] [file [command ...]]`).
   */
  readonly terminal: Terminal;
}

/** The helper's launch daemon's label (macOS). */
export const DAEMON_LABEL = "io.tinyassets.helper";

/**
 * The entitlements the macOS runtime is re-signed with: V8's JIT and nothing more. Node's own
 * release adds `get-task-allow` (a debugger may attach), `allow-dyld-environment-variables` and
 * `disable-library-validation` (code may be loaded into it), each of which would let a process
 * of the user's into the runner (§14).
 */
export const RUNTIME_ENTITLEMENTS = Object.freeze([
  "com.apple.security.cs.allow-jit",
  "com.apple.security.cs.allow-unsigned-executable-memory",
  "com.apple.security.cs.disable-executable-page-protection",
]);

/** A property list whose top dictionary holds `lines`. */
function plist(lines: readonly string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" ' +
      '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">', "<dict>", ...lines, "</dict>", "</plist>", "",
  ].join("\n");
}

/**
 * An entitlements file granting each of `keys`: the runtime is signed with
 * `RUNTIME_ENTITLEMENTS`, and the desktop app's code with its signature's (`build/mac.mjs`).
 */
export function entitlementsPlist(keys: readonly string[]): string {
  return plist(keys.flatMap((key) => [`\t<key>${key}</key>`, "\t<true/>"]));
}

/** The entitlements an entitlements file grants, as `codesign --display --entitlements - --xml`. */
export function entitlementKeys(entitlements: string): string[] {
  return [...entitlements.matchAll(/<key>([^<]+)<\/key>/g)].map((key) => key[1]!);
}

/** The helper's systemd unit, which runs it by `argv` (a path with no space). */
export function helperUnit(argv: readonly string[]): string {
  return ["[Unit]", "Description=TinyAssets device helper", "After=network-online.target", "",
          "[Service]", `ExecStart=${argv.join(" ")}`,
          "Restart=on-failure", "", "[Install]", "WantedBy=multi-user.target", ""].join("\n");
}

/**
 * The helper's launch daemon, which runs it by `argv`: as root (a daemon names no `UserName`),
 * at load and again whenever it fails, as the systemd unit's `Restart=on-failure`
 * (`KeepAlive`'s `SuccessfulExit` false, which implies `RunAtLoad`; launchd.plist(5)).
 */
export function helperDaemon(argv: readonly string[]): string {
  return plist([
    "\t<key>Label</key>", `\t<string>${DAEMON_LABEL}</string>`,
    "\t<key>ProgramArguments</key>", "\t<array>",
    ...argv.map((arg) => `\t\t<string>${arg}</string>`),
    "\t</array>",
    "\t<key>KeepAlive</key>", "\t<dict>", "\t\t<key>SuccessfulExit</key>", "\t\t<false/>",
    "\t</dict>",
  ]);
}

/**
 * The environment a process root starts runs on: the system's PATH and locale, root's home,
 * of the caller's only the network's way out (`env.ts`), then `extra`, the process's own.
 */
export function rootEnv(extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  return { PATH: SYSTEM_PATH, HOME: "/root", LANG: installSystem().locale, ...networkEnv(),
           ...extra };
}

/** `argv` run as root on root's own environment: its output, or why it failed, loudly. */
function ran(argv: readonly string[]): { readonly out: string; readonly err: string } {
  const done = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env: rootEnv() });
  if (done.status !== 0) {
    throw new Error(`${argv.join(" ")} failed: ${(done.stderr ?? "").trim() ||
      done.error?.message || `status ${done.status}`}`);
  }
  return { out: done.stdout, err: done.stderr };
}

/** The ACL rights that let their holder change a file or a folder's entries. */
const WRITE_RIGHTS = new Set(["write", "append", "delete", "add_file", "add_subdirectory",
                              "delete_child", "writeattr", "writeextattr", "writesecurity",
                              "chown"]);

/**
 * The first ACL entry `ls -le` shows in `listing` that allows a write right (macOS's `ls -le`:
 * ` 0: group:staff inherited allow list,add_file`), or null. A deny takes nothing away.
 */
export function aclWrite(listing: string): string | null {
  for (const line of listing.split("\n")) {
    const entry = line.match(/^\s*\d+:\s+\S+\s+(?:inherited\s+)?(allow|deny)\s+(\S+)/);
    if (entry?.[1] === "allow" && entry[2]!.split(",").some((right) => WRITE_RIGHTS.has(right))) {
      return line.trim();
    }
  }
  return null;
}

/** Whether `csrutil status` says SIP is on, whole: a custom configuration may lift a part. */
export function sipHeld(status: string): boolean {
  return /^System Integrity Protection status: enabled\.\s*$/.test(status.trim());
}

/**
 * Why the runtime's signature lets another process in, or null: its code directory's flags
 * (`codesign --display --verbose=1`, on stderr) must name the hardened runtime, and its
 * entitlements (`codesign --display --entitlements - --xml`) only `RUNTIME_ENTITLEMENTS`.
 */
export function runtimeOpen(display: string, entitlements: string): string | null {
  const flags = display.match(/^CodeDirectory .*\bflags=0x[0-9a-f]+\(([^)]*)\)/m)?.[1];
  if (flags === undefined || !flags.split(",").includes("runtime")) {
    return "the runtime is not signed with the hardened runtime, so a process of the user's " +
           "could attach to the runner";
  }
  const extra = entitlementKeys(entitlements)
    .filter((key) => !RUNTIME_ENTITLEMENTS.includes(key));
  return extra.length === 0 ? null : `the runtime's signature grants ${extra.join(", ")}, so a ${
    ""}process of the user's could reach into the runner`;
}

/** The ancestors of `path` from `/` down, `path` too. */
function chain(path: string): string[] {
  const found = [path];
  for (let at = path; dirname(at) !== at; at = dirname(at)) {
    found.unshift(dirname(at));
  }
  return found;
}

const LINUX: InstallSystem = {
  os: DEVICE_OS["linux"]!,
  locale: "C.UTF-8",
  own: [],
  root: "/opt/tinyassets",
  state: HELPER_STATES["linux"]!,
  run: "/run/tinyassets",
  service: {
    file: "/etc/systemd/system/tinyassets-helper.service",
    text: helperUnit,
    stop: null,
    start: [["systemctl", "daemon-reload"], ["systemctl", "enable", "tinyassets-helper.service"],
            ["systemctl", "restart", "tinyassets-helper.service"]],
  },
  passwd: (uid) => ["getent", "passwd", String(uid)],
  // `useradd` writes the account whole or not at all.
  makeAccount: (name) => spawnSync("id", ["-u", name], { env: rootEnv() }).status === 0 ? []
    : [["useradd", "--system", "--user-group", "--no-create-home", "--home-dir", "/nonexistent",
        "--shell", "/usr/sbin/nologin", name]],
  // A PID namespace of its own (`unshare`), so when it ends every process it started ends with
  // it; no other groups and no way to gain privilege (`setpriv`).
  asAccount: (account) => ({
    before: ["unshare", "--pid", "--fork", "--kill-child", "--mount-proc", "setpriv",
             `--reuid=${account.uid}`, `--regid=${account.gid}`, "--clear-groups",
             "--no-new-privs"],
    ids: null }),
  // A system account has no login session, and the PID namespace ended all it ran.
  endSession: null,
  openedPath: (fd) => readlinkSync(`/proc/self/fd/${fd}`),
  signRuntime: null,
  clearAcls: null,
  aclWriter: () => null,
  unprotected: ({ ptraceScope = "/proc/sys/kernel/yama/ptrace_scope" }) => {
    let scope = NaN;
    try {
      scope = Number(readFileSync(ptraceScope, "utf8").trim());
    } catch {
      // no Yama: any process of the user's may trace the runner
    }
    return scope >= 1 ? null : "kernel.yama.ptrace_scope is not 1 or more, so any process of " +
      "the user's could read or change the runner's memory";
  },
  terminal: "util-linux",
};

const MACOS: InstallSystem = {
  os: DEVICE_OS["darwin"]!,
  // macOS has no `C.UTF-8`.
  locale: "C",
  // CoreFoundation sets it (a text encoding's number, steering nothing root runs) in any
  // process that lacks it.
  own: ["__CF_USER_TEXT_ENCODING"],
  root: "/Library/Application Support/TinyAssets",
  state: HELPER_STATES["macos"]!,
  run: "/var/run/tinyassets",
  service: {
    file: `/Library/LaunchDaemons/${DAEMON_LABEL}.plist`,
    text: helperDaemon,
    stop: ["launchctl", "bootout", `system/${DAEMON_LABEL}`],
    start: [["launchctl", "bootstrap", "system", `/Library/LaunchDaemons/${DAEMON_LABEL}.plist`]],
  },
  passwd: (uid) => ["id", "-P", String(uid)],
  // Each `dscl -create` sets what it names, so all of them run every time, on the id the
  // account or its group already has (`accountId`): an account a cut-short making left half
  // made (an id but no shell, password or group) is made whole.
  makeAccount: (name) => {
    const id = accountId(name, dsclId(`/Users/${name}`, "UniqueID"),
                         dsclId(`/Groups/${name}`, "PrimaryGroupID")) ?? freeSystemId();
    return [
      ["dscl", ".", "-create", `/Groups/${name}`],
      ["dscl", ".", "-create", `/Groups/${name}`, "PrimaryGroupID", String(id)],
      ["dscl", ".", "-create", `/Groups/${name}`, "Password", "*"],
      ["dscl", ".", "-create", `/Users/${name}`],
      ["dscl", ".", "-create", `/Users/${name}`, "UniqueID", String(id)],
      ["dscl", ".", "-create", `/Users/${name}`, "PrimaryGroupID", String(id)],
      ["dscl", ".", "-create", `/Users/${name}`, "UserShell", "/usr/bin/false"],
      ["dscl", ".", "-create", `/Users/${name}`, "NFSHomeDirectory", "/var/empty"],
      ["dscl", ".", "-create", `/Users/${name}`, "Password", "*"],
      ["dscl", ".", "-create", `/Users/${name}`, "IsHidden", "1"],
    ];
  },
  // Node's spawn drops to the ids itself, its supplementary groups cleared (libuv's
  // `setgroups(0)`); macOS has no PID namespace, so `sweepBuildAccount` ends what is left.
  asAccount: (account) => ({ before: [], ids: account }),
  endSession: (uid) => ["launchctl", "bootout", `user/${uid}`],
  openedPath: (fd) => {
    const listed = ran(["lsof", "-a", "-p", String(process.pid), "-d", String(fd), "-Fn"]).out;
    const named = listed.match(/^n(.+)$/m)?.[1];
    if (named === undefined) {
      throw new Error(`lsof names no path for descriptor ${fd}`);
    }
    return named;
  },
  // `--sign` before `--options`, or the options are ignored silently (codesign(1)).
  signRuntime: (path, entitlements) => ["codesign", "--sign", "-", "--force", "--options",
                                        "runtime", "--entitlements", entitlements, path],
  clearAcls: (dir) => ["chmod", "-R", "-N", dir],
  // The tree's listing grows with the install, so only its ACL entries come back: `awk`
  // passes them alone, and bash's `pipefail` (macOS's own bash; its `sh` may be another shell)
  // keeps a failed `ls` a failure, so the proof says `tampered`.
  aclWriter: (root) => aclWrite(ran(["ls", "-led", ...chain(root)]).out)
    ?? aclWrite(ran(["/bin/bash", "-c", "set -o pipefail; ls -leaR -- \"$1\" | " +
                     "awk '/^ *[0-9]+: /'", "bash", root]).out),
  unprotected: ({ runtime }) => {
    if (!sipHeld(ran(["csrutil", "status"]).out)) {
      return "System Integrity Protection is not wholly on, so a process of the user's could " +
             "attach to the runner";
    }
    return runtimeOpen(ran(["codesign", "--display", "--verbose=1", runtime]).err,
                       ran(["codesign", "--display", "--entitlements", "-", "--xml", runtime]).out);
  },
  terminal: "util-linux",
};

/** Every system the protected install installs on, by Node's name for it. */
export const SYSTEMS = Object.freeze({ linux: LINUX, darwin: MACOS });

/** This machine's system, or null where the protected install has none yet (Windows). */
export function systemOf(platform: string = process.platform): InstallSystem | null {
  return Object.hasOwn(SYSTEMS, platform) ? SYSTEMS[platform as keyof typeof SYSTEMS] : null;
}

/** This machine's system, as root's code installs and proves on it, or the refusal of one. */
export function installSystem(platform: string = process.platform): InstallSystem {
  const system = systemOf(platform);
  if (system === null) {
    throw new Error(`a ${platform} computer has no protected install yet ` +
                    "(untangle/device-windows)");
  }
  return system;
}

/**
 * The one id a macOS account `name` and its group are made on, from the user's `UniqueID` and
 * the group's `PrimaryGroupID` as they stand: the one either has, as a making cut short left
 * it, or null where neither has one yet. Refused when both have one and they differ, which no
 * making of the install's leaves: someone else's account, whose records it does not renumber.
 */
export function accountId(name: string, user: number | null, group: number | null):
    number | null {
  if (user !== null && group !== null && user !== group) {
    throw new Error(`the ${name} user's UniqueID (${user}) and its group's PrimaryGroupID ` +
      `(${group}) differ, so this install did not make them and will not renumber them: ` +
      `delete both (dscl . -delete /Users/${name}, then /Groups/${name}) or give them one id, ` +
      "then install again");
  }
  return user ?? group;
}

/** The id `key` of the record at `path` (`dscl . -read`), or null where it has none. */
function dsclId(path: string, key: string): number | null {
  const read = spawnSync("dscl", [".", "-read", path, key], { encoding: "utf8", env: rootEnv() });
  const id = read.status === 0 ? Number(read.stdout.match(/^\S+:\s*(\d+)\s*$/m)?.[1]) : NaN;
  return Number.isInteger(id) ? id : null;
}

/**
 * The lowest id from 400 to 499 that no account and no group holds on this Mac: a system
 * account's (below 500, so no login window shows it), for the build account and its group.
 */
function freeSystemId(): number {
  const held = new Set([...ran(["dscl", ".", "-list", "/Users", "UniqueID"]).out.split("\n"),
                        ...ran(["dscl", ".", "-list", "/Groups", "PrimaryGroupID"]).out
                          .split("\n")]
    .map((line) => Number(line.trim().split(/\s+/).at(-1))));
  for (let id = 400; id < 500; id++) {
    if (!held.has(id)) {
      return id;
    }
  }
  throw new Error("no system account id from 400 to 499 is free on this Mac");
}

/**
 * The account of `uid` on `system`, from its own directory (`passwd`: Linux's `getent`, which
 * reads what NSS does; macOS's `id -P`, since its users are not in `/etc/passwd`), or null. Both
 * print a password file's line, whose home is its last field but one.
 */
export function accountOf(system: InstallSystem, uid: number): Account | null {
  const argv = system.passwd(uid);
  const done = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env: rootEnv() });
  const fields = done.status === 0 ? done.stdout.trim().split("\n")[0]!.split(":") : [];
  if (fields.length < 7 || Number(fields[2]) !== uid) {
    return null;
  }
  return { uid, gid: Number(fields[3]), home: fields.at(-2)!, name: fields[0]! };
}
