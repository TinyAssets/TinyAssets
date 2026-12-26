/**
 * What the protected install does differently on each system it installs on
 * (`docs/decisions/untangle-2026-11/device-root-install.md` §3, §5, "Slice 2, as built"), as
 * data, one entry a system: the installer, the helper and the proof run the same code on each,
 * and read only here how the system does a thing.
 *
 * - **Linux** (slice 1): `/opt/tinyassets`, the helper a systemd system service, and Yama's
 *   ptrace scope the protection a start needs.
 * - **macOS**: `/Library/Application Support/TinyAssets`, and no ACL may grant a write the
 *   mode bits don't show; the runtime signed with the hardened runtime and without
 *   `get-task-allow`, so no process of the user's may attach to the runner while SIP holds.
 *   Its two paths (`signed`, `docs/decisions/untangle-2026-11/device-install-macos-signed.md`):
 *   - signed Developer ID (a release's): the runtime and the service bundle (`SERVICE`) as the
 *     release signed them, each checked against its Team ID; the helper an `SMAppService`
 *     daemon, its plist in that bundle, registered by the user and approved in Login Items;
 *   - ad hoc (a dev build's, slice 2's dev path): the release's Node re-signed ad hoc here, the
 *     helper a legacy launch daemon (`/Library/LaunchDaemons`, `launchctl bootstrap system`).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";

import { HELPER_STATES } from "../../contract/src/device.ts";
import type { Terminal } from "../../sandbox/runner/core/login.ts";

import { networkEnv, SYSTEM_PATH } from "./env.ts";

/**
 * Each kind of signature a release's Mac code may carry (`build/mac.mjs` `SIGNING`): Developer
 * ID's, which a release's installer alone accepts, and ad hoc, which only a dev build's does.
 */
export const SIGNING_KINDS = Object.freeze(["developer-id", "ad-hoc"] as const);
export type SigningKind = (typeof SIGNING_KINDS)[number];

/** An Apple Team ID: ten capital letters and digits. */
export const TEAM_ID = /^[A-Z0-9]{10}$/;

/** A user the helper serves and the install checks its engines as: uid, gid, home and name. */
export interface Account {
  readonly uid: number;
  readonly gid: number;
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
  /**
   * The keychain view every engine home a device makes gets (`homeKeychain`;
   * `device-signin-macos-store.md`), or null where a home needs none: the home's own keychain
   * preferences (`path`, under the home: the file the Security framework reads for the user's
   * domain, by `HOME`), naming `entry`, a keychain the user cannot write, its default and its
   * whole search list (`keychainPlist`, the file's one maker). So a CLI run with `HOME` that home
   * finds no item and has its write refused at once, and keeps its sign-in in its own file
   * store, as under the helper's daemon.
   */
  readonly homeKeychain: { readonly path: string; readonly entry: KeychainEntry } | null;
  /**
   * The system's signed install (macOS's), or null where its code is not signed: how a
   * signature is checked, the service bundle unpacked, and the service registered by its user
   * and restarted.
   */
  readonly signed: SignedInstall | null;
}

/** How a system checks and starts an install whose code is signed (macOS's `codesign`). */
export interface SignedInstall {
  /**
   * The command that succeeds only when `path`'s signature holds strictly (a bundle's nested
   * code too, `deep`) and, where `requirement` is given, satisfies it.
   */
  readonly verify: (path: string, requirement: string | null, deep: boolean) =>
    readonly string[];
  /** The command unpacking the zip at `zip` into the folder `into`, links and modes kept. */
  readonly unzip: (zip: string, into: string) => readonly string[];
  /**
   * The command, run as root, that runs `argv` as `uid` in that user's own session, where an
   * `SMAppService` is registered from.
   */
  readonly asUser: (uid: number, argv: readonly string[]) => readonly string[];
  /** The command restarting the service once it is registered and approved. */
  readonly restart: readonly string[];
  /** The command that succeeds only while a job of the service's label is loaded. */
  readonly loaded: readonly string[];
}

/**
 * A keychain as an entry of the Security framework's preferences (`DLDBListCFPref.cpp`): its
 * path, its storage module's GUID and that module's subservice type.
 */
export interface KeychainEntry {
  readonly DbName: string;
  readonly GUID: string;
  readonly SubserviceType: number;
}

/** The helper's launch daemon's label (macOS). */
export const DAEMON_LABEL = "io.tinyassets.helper";

/**
 * The desktop app's bundle id: its own, not the iOS app's (`io.tinyassets.app`). The packaged
 * app is made with it (`build/package.mjs`); the keychain grants the app's items to it, with the
 * Team ID, once the app is Developer ID-signed; and a Developer ID install's helper serves only
 * that app, by its signature (`clientRequirement`).
 */
export const APP_BUNDLE_ID = "io.tinyassets.desktop";

/**
 * The service bundle of macOS's signed path (`device-install-macos-signed.md`), a GUI-less app
 * in the install's root, as Apple's own package sample installs one: its name, its id, and its
 * one tool (`build/service.m`), which registers the helper's daemon (`SMAppService`, its plist
 * in this bundle, `serviceDaemon`), says its state, opens Login Items for its approval, checks
 * a client's signature, and runs as that daemon. Its name is not `<product> Helper`, which
 * names Electron's own helper apps in the app's `Contents/Frameworks`.
 */
export const SERVICE = Object.freeze({
  bundle: "TinyAssets Service.app",
  id: "io.tinyassets.helper",
  tool: "tinyassets-service",
});

/** The service tool's path in the bundle. */
export const SERVICE_TOOL = `Contents/MacOS/${SERVICE.tool}`;

/** The service tool in the install at `root`. */
export function serviceTool(root: string): string {
  return `${root}/${SERVICE.bundle}/${SERVICE_TOOL}`;
}

/**
 * The code-signing requirement of Developer ID code of `team` (TN3127): Apple's anchor, the
 * Developer ID intermediate's and leaf's markers, which mean something only under that anchor,
 * and the leaf's Team ID; and, where given, the code's identifier.
 */
export function teamRequirement(team: string, identifier: string | null = null): string {
  if (!TEAM_ID.test(team)) {
    throw new Error(`${JSON.stringify(team)} is not a Team ID`);
  }
  return ["anchor apple generic", ...identifier === null ? [] : [`identifier "${identifier}"`],
          "certificate 1[field.1.2.840.113635.100.6.2.6]",
          "certificate leaf[field.1.2.840.113635.100.6.1.13]",
          `certificate leaf[subject.OU] = "${team}"`].join(" and ");
}

/** The client a Developer ID install's helper serves: the desktop app, signed by `team`. */
export function clientRequirement(team: string): string {
  return teamRequirement(team, APP_BUNDLE_ID);
}

/**
 * How an install is signed, as its manifest records it (`proof.ts` `Manifest`): its kind, and
 * the Team ID of Developer ID's.
 */
export interface InstallSigning {
  readonly kind: SigningKind;
  readonly team: string | null;
}

/**
 * Each signed piece of an install of `signing`, by its path in the root, with the requirement
 * it must satisfy: on Developer ID, the runtime the team's and the service bundle the team's
 * with its id; ad hoc, none (an ad-hoc signature names no stable identity), its signature still
 * held strictly. An ad-hoc install with no service bundle (the dev path) has its runtime alone.
 */
export function signedPieces(signing: InstallSigning, runtime: string, bundled: boolean):
    { readonly path: string; readonly requirement: string | null; readonly deep: boolean }[] {
  const team = signing.kind === "developer-id" ? signing.team : null;
  if (signing.kind === "developer-id" && (team === null || !bundled)) {
    throw new Error("a Developer ID install names its Team ID and holds its service bundle");
  }
  return [
    { path: runtime, requirement: team === null ? null : teamRequirement(team), deep: false },
    ...bundled ? [{ path: SERVICE.bundle, deep: true,
                    requirement: team === null ? null : teamRequirement(team, SERVICE.id) }] : [],
  ];
}

/**
 * The daemon's plist in the service bundle (`Contents/Library/LaunchDaemons/<label>.plist`),
 * which `SMAppService` registers: the bundle's tool by its path in the bundle (`BundleProgram`,
 * `execv`'s first argument) run as the daemon (`ProgramArguments`, its second), as root, kept
 * alive as the legacy daemon is (`helperDaemon`), and shown in Login Items as the app's
 * (`AssociatedBundleIdentifiers`; launchd.plist(5)).
 */
export function serviceDaemon(): string {
  return plist([
    "\t<key>Label</key>", `\t<string>${DAEMON_LABEL}</string>`,
    "\t<key>BundleProgram</key>", `\t<string>${SERVICE_TOOL}</string>`,
    "\t<key>ProgramArguments</key>", "\t<array>", `\t\t<string>${SERVICE.tool}</string>`,
    "\t\t<string>daemon</string>", "\t</array>",
    "\t<key>AssociatedBundleIdentifiers</key>", "\t<array>",
    `\t\t<string>${APP_BUNDLE_ID}</string>`, "\t</array>",
    "\t<key>KeepAlive</key>", "\t<dict>", "\t\t<key>SuccessfulExit</key>", "\t\t<false/>",
    "\t</dict>",
  ]);
}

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
 * A property list holding each of `keys` true: an entitlements file granting each (the runtime
 * is signed with `RUNTIME_ENTITLEMENTS`, and the desktop app's code with its signature's,
 * `build/mac.mjs`), or a launch constraint whose facts each hold (`mac.mjs` `LAUNCH_PARENT`).
 */
export function truePlist(keys: readonly string[]): string {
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
  homeKeychain: null,
  signed: null,
};

/**
 * macOS's System keychain, which every user reads and none but root writes, as the entry
 * `security list-keychains -s` writes for it: the Apple file CSP/DL module's GUID, a CSP and DL
 * (6). Set as a default by `security default-keychain -s`, it is refused, since the user does
 * not own it (`StorageManager.cpp` `keychainOwnerPermissionsValidForDomain`); read from the
 * file, it is honoured. The keychain probe holds this entry to the one `security` writes.
 */
const SYSTEM_KEYCHAIN: KeychainEntry = Object.freeze({
  DbName: "/Library/Keychains/System.keychain", GUID: "{87191ca3-0fc9-11d4-849a-000502b52122}",
  SubserviceType: 6 });

/**
 * Keychain preferences naming `entry` the default keychain and the whole search list: the file
 * a device writes in each home (`homeKeychain`), made from the entry alone, so the entry the
 * probe holds to `security`'s is the one written.
 */
export function keychainPlist(entry: KeychainEntry): string {
  const dict = ["\t\t<dict>", "\t\t\t<key>DbName</key>", `\t\t\t<string>${entry.DbName}</string>`,
                "\t\t\t<key>GUID</key>", `\t\t\t<string>${entry.GUID}</string>`,
                "\t\t\t<key>SubserviceType</key>",
                `\t\t\t<integer>${entry.SubserviceType}</integer>`, "\t\t</dict>"];
  return plist(["DLDBSearchList", "DefaultKeychain"].flatMap((key) =>
    [`\t<key>${key}</key>`, "\t<array>", ...dict, "\t</array>"]));
}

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
  terminal: "bsd",
  homeKeychain: { path: "Library/Preferences/com.apple.security.plist", entry: SYSTEM_KEYCHAIN },
  signed: {
    verify: (path, requirement, deep) => ["codesign", "--verify", "--strict",
                                          ...deep ? ["--deep"] : [],
                                          ...requirement === null ? []
                                            : ["--test-requirement", `=${requirement}`], path],
    unzip: (zip, into) => ["ditto", "-x", "-k", zip, into],
    // `launchctl asuser` puts the command in the user's own bootstrap, and `sudo` makes it the
    // user's: what Apple's package sample does by hand, in that user's Terminal.
    asUser: (uid, argv) => ["launchctl", "asuser", String(uid), "sudo", "-u", `#${uid}`, "--",
                            ...argv],
    restart: ["launchctl", "kickstart", "-k", `system/${DAEMON_LABEL}`],
    loaded: ["launchctl", "print", `system/${DAEMON_LABEL}`],
  },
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
