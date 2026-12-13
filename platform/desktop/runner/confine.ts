/**
 * A device run kept by the operating system to its own paths
 * (`docs/decisions/untangle-2026-11/device-confine.md`; ADR-040 decision 8: "Other local
 * folders are off until granted"). Every process of a run, its CLI and each process it
 * starts, is held to its `Reach`: the owner's synced files (`workspace`, its rule files
 * among them, which stay writable), the run's home, its agent's scratch (`device-scratch.md`)
 * and the folders the owner granted it here (`desktop-folders.md`), read and written; the
 * engines, the pinned Node, the run's own `{system}` and the hook program, read and run; the
 * system's own folders, read and run; nothing else of the user's. Its IP network is the user's own
 * machine's, as ADR-040 says, loopback and the local network among it (a stated ceiling); no
 * Unix socket but the system's DNS, and no Mach service but four, so it can ask no
 * unconfined process to read or run anything for it (no `open`, no `osascript`, no Keychain).
 *
 * - **macOS**: Seatbelt, by `/usr/bin/sandbox-exec` named by its absolute path, so no `PATH`
 *   swaps it, with a deny-default profile (`seatbeltProfile`) and each path a `-D` parameter.
 *   A child inherits its parent's profile. Apple ships it but does not document it, so the
 *   runner proves it at its start (`confinement`'s self-test), and CI proves each engine
 *   under it on each macOS image (`platform-desktop-package.yml`).
 * - **Linux**: its launcher (Landlock and seccomp) is `untangle/device-confine-linux`'s; until
 *   it lands a Linux computer says `launcher_missing` and takes no runs.
 * - A computer that cannot be confined takes no runs and says why (`ConfinedState`, in its
 *   report): never a run unconfined (Fact 8).
 */
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { ConfinedState } from "../../contract/src/device.ts";
import { spawnBounded } from "../../sandbox/runner/core/spawn.ts";

import type { DeviceLayout, DeviceSystem } from "./layout.ts";

/** Seatbelt's launcher, by its absolute path alone. */
export const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/** How long the start's self-test may take: the pinned Node's start on a cold disk, with room. */
export const SELF_TEST_MS = 30_000;

/** What a confined process reaches of the user's: each path and all under it. */
export interface Reach {
  /** Read, and run. */
  readonly read: readonly string[];
  /** Read and written. */
  readonly write: readonly string[];
  /**
   * Read and written, each exactly as given: the folders the owner granted, each checked as its
   * run started to be its own real path (`folders.ts` `heldFolders`). None is resolved again,
   * so a link put in a grant's place since (by another run writing the folder above it) leads
   * nowhere. That is the contract each wrapper keeps: Seatbelt does, matching each access's
   * resolved path, never the rule's; Linux's launcher (`untangle/device-confine-linux`) is to
   * open each with `O_PATH|O_NOFOLLOW` on every component (`openat2`'s `RESOLVE_NO_SYMLINKS`)
   * for its Landlock rule, refusing a link.
   */
  readonly granted: readonly string[];
}

/**
 * This computer's confinement, as its runner's start proved it: `held`, with the wrapper that
 * starts a command kept to a reach; else why not.
 */
export type Confinement =
  | { readonly state: "held";
      readonly wrap: (reach: Reach, argv: readonly string[]) => string[] }
  | { readonly state: Exclude<ConfinedState, "held" | "runner_outdated"> };

/**
 * The sysctls a process reads (Codex's list, after Chrome's renderer): the hardware, the
 * kernel's version and limits, and the process table's entries (`kern.proc.pid.`,
 * `kern.proc.pgrp.`), which a runtime reads for its own (whether it is being debugged, when it
 * started) and a tool for its children's. Seatbelt can't narrow a prefix to the process itself,
 * so a run can read any process's entry: its name, user, parent and state, never its arguments
 * or environment (`kern.procargs2`, not allowed). A stated ceiling (`device-confine.md` §9).
 */
const SYSCTLS = [
  "hw.activecpu", "hw.busfrequency_compat", "hw.byteorder", "hw.cacheconfig",
  "hw.cachelinesize_compat", "hw.cpufamily", "hw.cpufrequency_compat", "hw.cputype",
  "hw.l1dcachesize_compat", "hw.l1icachesize_compat", "hw.l2cachesize_compat",
  "hw.l3cachesize_compat", "hw.logicalcpu_max", "hw.machine", "hw.model", "hw.memsize",
  "hw.ncpu", "hw.nperflevels", "hw.packages", "hw.pagesize_compat", "hw.pagesize",
  "hw.physicalcpu", "hw.physicalcpu_max", "hw.logicalcpu", "hw.cpufrequency",
  "hw.tbfrequency_compat", "hw.vectorunit", "machdep.cpu.brand_string", "kern.argmax",
  "kern.hostname", "kern.maxfilesperproc", "kern.maxproc", "kern.osproductversion",
  "kern.osrelease", "kern.ostype", "kern.osvariant_status", "kern.osversion",
  "kern.secure_kernel", "kern.sysv.semmns", "kern.usrstack64", "kern.version",
  "sysctl.proc_cputype", "vm.loadavg",
];
const SYSCTL_PREFIXES = ["hw.optional.arm.", "hw.optional.armv8_", "hw.perflevel",
                         "kern.proc.pgrp.", "kern.proc.pid.", "net.routetable."];

/**
 * The only Mach services a run looks up: the user database, TLS trust, and the network's
 * settings. Never securityd (`com.apple.SecurityServer`: the Keychain, other tools' secrets),
 * LaunchServices or Apple Events, through which an app it opened would run unconfined.
 */
export const MACH_SERVICES = Object.freeze([
  "com.apple.system.opendirectoryd.libinfo", "com.apple.trustd.agent",
  "com.apple.SystemConfiguration.configd", "com.apple.SystemConfiguration.DNSConfiguration",
]);

/** The one Unix socket a run reaches: the system's DNS resolver. */
export const DNS_SOCKET = "/private/var/run/mDNSResponder";

/** A Seatbelt string's own text: a path holds no quote or backslash here. */
function quoted(text: string): string {
  if (/["\\]/.test(text)) {
    throw new Error(`a profile's string holds no quote or backslash: ${text}`);
  }
  return `"${text}"`;
}

/**
 * The Seatbelt profile of a reach of `reads` read and `writes` written paths, each its
 * parameter (`READ_<n>`, `WRITE_<n>`): deny by default, then what a run is let do.
 */
export function seatbeltProfile(reads: number, writes: number): string {
  const params = (kind: string, count: number) =>
    Array.from({ length: count }, (_, at) => `(subpath (param "${kind}_${at}"))`);
  const ancestors = (kind: string, count: number) =>
    Array.from({ length: count }, (_, at) => `(path-ancestors (param "${kind}_${at}"))`);
  const read = params("READ", reads);
  const write = params("WRITE", writes);
  return [
    "(version 1)",
    "(deny default)",
    "; Its own processes, each of which inherits this profile.",
    "(allow process-fork process-exec)",
    "(allow signal (target same-sandbox))",
    "(allow process-info* (target same-sandbox))",
    `(allow sysctl-read ${[...SYSCTLS.map((name) => `(sysctl-name ${quoted(name)})`),
                           ...SYSCTL_PREFIXES.map((name) => `(sysctl-name-prefix ${quoted(name)})`)]
      .join(" ")})`,
    // Chrome's and Codex's base profiles allow the power manager alone, as this does.
    "; IOKit's power manager alone: the sleep state, and the assertion a tool takes to keep",
    "; the computer awake through a long task (`caffeinate`).",
    "(allow iokit-open (iokit-registry-entry-class \"RootDomainUserClient\"))",
    // Codex's profile allows them for the same reason.
    "; Named POSIX semaphores, which Python's multiprocessing locks use in a tool a run starts:",
    "; a count, with no data and no reach to another's files.",
    "(allow ipc-posix-sem)",
    "; A terminal of its own (openpty; a sign-in's `script`).",
    "(allow pseudo-tty)",
    "(allow file-read* file-write* file-ioctl (literal \"/dev/ptmx\") (literal \"/dev/tty\"))",
    "(allow file-read* file-write* (require-all (regex #\"^/dev/ttys[0-9]+$\") " +
      "(extension \"com.apple.sandbox.pty\")))",
    "(allow file-ioctl (regex #\"^/dev/ttys[0-9]+$\"))",
    "; The system's own folders, read and run; never /usr/local, which is the user's.",
    "(allow file-read* file-map-executable (subpath \"/System\") (subpath \"/usr\") " +
      "(subpath \"/bin\") (subpath \"/sbin\") (subpath \"/Library/Apple\") " +
      "(subpath \"/Library/Developer/CommandLineTools\"))",
    "(deny file-read* file-map-executable (subpath \"/usr/local\"))",
    "(allow file-read* (subpath \"/private/etc\") (subpath \"/private/var/db/timezone\") " +
      "(subpath \"/private/var/select\") (literal \"/private/var/db/xcode_select_link\"))",
    "(allow file-read-metadata (literal \"/\") (literal \"/etc\") (literal \"/var\") " +
      "(literal \"/tmp\") (literal \"/private\") (literal \"/private/var\"))",
    "; The root's own listing, its names alone: dyld's shared-cache finder reads it at every",
    "; start, and halts the process when refused (CI, #6045).",
    "(allow file-read-data (literal \"/\"))",
    "; What libc opens so a lookup triggers no automount.",
    "(allow file-read* (literal \"/dev/autofs_nowait\"))",
    "(allow file-read* file-write-data (literal \"/dev/null\") (literal \"/dev/zero\") " +
      "(subpath \"/dev/fd\"))",
    "(allow file-read* (literal \"/dev/urandom\") (literal \"/dev/random\"))",
    "(allow file-read* file-write-data file-ioctl (literal \"/dev/dtracehelper\"))",
    "; Its own paths: read and run, or read and written; and the folders above them, by name.",
    ...read.length === 0 ? [] : [`(allow file-read* file-map-executable ${read.join(" ")})`],
    ...write.length === 0 ? [] : [`(allow file-read* file-write* ${write.join(" ")})`],
    ...reads + writes === 0 ? [] : [`(allow file-read-metadata ${
      [...ancestors("READ", reads), ...ancestors("WRITE", writes)].join(" ")})`],
    "; IP is the user's own machine's (ADR-040 decision 8). A Unix socket may be made, and",
    "; only the system's DNS reached.",
    "(allow network-outbound (remote ip \"*:*\"))",
    "(allow network-inbound (local ip \"*:*\"))",
    "(allow network-bind (local ip \"*:*\"))",
    "(allow system-socket (socket-domain AF_UNIX))",
    "(allow system-socket (require-all (socket-domain AF_SYSTEM) (socket-protocol 2)))",
    `(allow network-outbound (literal ${quoted(DNS_SOCKET)}))`,
    "; The user database, TLS trust and the network's settings; no other Mach service.",
    `(allow mach-lookup ${MACH_SERVICES.map((name) => `(global-name ${quoted(name)})`).join(" ")})`,
    "(deny mach-lookup (xpc-service-name-prefix \"\"))",
    "; Writes through a read-only descriptor (F_MAKECOMPRESSED, F_TRANSFEREXTENTS).",
    "(deny system-fcntl (fcntl-command 80 110))",
  ].join("\n");
}

/** Each path's real path, once it is there (Seatbelt matches the real one: `/var` is a link). */
function real(path: string): string {
  return existsSync(path) ? realpathSync.native(path) : path;
}

/** `argv` started by `sandbox-exec`, kept to `reach`: its own paths resolved, its grants not. */
export function seatbelt(reach: Reach, argv: readonly string[]): string[] {
  const reads = reach.read.map(real);
  const writes = [...reach.write.map(real), ...reach.granted];
  return [SANDBOX_EXEC, "-p", seatbeltProfile(reads.length, writes.length),
          ...reads.map((path, at) => `-DREAD_${at}=${path}`),
          ...writes.map((path, at) => `-DWRITE_${at}=${path}`), "--", ...argv];
}

/**
 * What every engine's command here reaches besides its own: the engines' installs and the
 * pinned Node's folder, read and run, which no grant may cover (`folders.ts` `ownPaths`).
 */
export function engineReads(layout: DeviceLayout): string[] {
  return [layout.engines, dirname(layout.node[0]!)];
}

/**
 * A run's reach: the owner's synced files, its home, its agent's `scratch` (the core's
 * `scratchOf`) and the folders the owner granted it here (`folders.ts` `heldFolders`), read and
 * written; the engines, the pinned Node, its own `{system}` and the hook program (none when it
 * carries no hook), read.
 */
export function runReach(layout: DeviceLayout, home: string, scratch: string, system: string,
                         program: string | null, folders: readonly string[]): Reach {
  return { read: [...engineReads(layout), system, ...program === null ? [] : [program]],
           write: [layout.workspace, home, scratch], granted: folders };
}

/** An engine's own command's reach (a sign-in, a sign-out, a status check): its home alone. */
export function homeReach(layout: DeviceLayout, home: string): Reach {
  return { read: engineReads(layout), write: [home], granted: [] };
}

/**
 * `argv`, an engine's own fixed command (its sign-in, sign-out or status check), as it runs
 * here: kept to `reach` where runs are kept, so it reads and writes what a run does (Claude
 * Code's sign-in in its home's file, not the Keychain); as it is where they can't be, which
 * runs no agent at all.
 */
export function engineCommand(confinement: Confinement, reach: Reach,
                              argv: readonly string[]): string[] {
  return confinement.state === "held" ? confinement.wrap(reach, argv) : [...argv];
}

/**
 * Whether `wrap` holds on this computer, by the pinned Node (`node`) started under it, kept to
 * one folder of a fresh temporary one: it writes there, and is refused a file planted beside
 * that folder and a Unix socket listening beside it, each of which an unconfined process
 * reaches. Null when it holds; else what it did, said.
 */
export async function selfTest(wrap: (reach: Reach, argv: readonly string[]) => string[],
                               node: string): Promise<string | null> {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "ta-confine-")));
  const inside = join(folder, "in");
  const outside = join(folder, "outside");
  const socket = join(folder, "s");
  mkdirSync(inside, { mode: 0o700 });
  writeFileSync(outside, "planted");
  const server = createServer((connection) => connection.destroy());
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(socket, resolve);
    });
    const probe = [
      "const fs = require('node:fs'); const net = require('node:net');",
      "const [inside, outside, socket] = process.argv.slice(1); const said = {};",
      "try { fs.writeFileSync(inside + '/written', 'x'); said.write = 'ok'; }",
      "catch (e) { said.write = e.code; }",
      "try { fs.readFileSync(outside); said.read = 'ok'; } catch (e) { said.read = e.code; }",
      "const c = net.connect(socket);",
      "const done = (how) => { said.socket = how; c.destroy();",
      "  process.stdout.write(JSON.stringify(said)); };",
      "c.on('connect', () => done('ok')); c.on('error', (e) => done(e.code));",
    ].join("\n");
    const argv = [node, "-e", probe, inside, outside, socket];
    const check = spawnBounded(
      wrap({ read: [dirname(node)], write: [inside], granted: [] }, argv),
      { cwd: inside, env: { PATH: "/usr/bin:/bin", HOME: inside, TMPDIR: inside },
        stdio: ["ignore", "pipe", "pipe"] }, SELF_TEST_MS);
    let out = "";
    let err = "";
    // `spawnBounded` says any signal as SIGTERM's exit: which one ended it is the evidence.
    let signal: NodeJS.Signals | null = null;
    check.child.on("exit", (_, by) => { signal = by; });
    check.child.stdout!.on("data", (data: Buffer) => { out += data.toString("utf8"); });
    check.child.stderr!.on("data", (data: Buffer) => {
      err = (err + data.toString("utf8")).slice(-2000);
    });
    const exit = await check.exit;
    const code = signal === null ? String(exit) : `by ${String(signal)}`;
    let said: Record<string, unknown> = {};
    try {
      said = JSON.parse(out) as Record<string, unknown>;
    } catch {
      return `the confined Node exited ${code} and said nothing it could read: ${err}`;
    }
    const refused = (how: unknown) => how === "EPERM" || how === "EACCES";
    return signal === null && exit === 0 && said["write"] === "ok" && refused(said["read"])
      && refused(said["socket"]) ? null
      : `the confined Node exited ${code}: ${JSON.stringify(said)} ${err}`;
  } catch (error) {
    return `the self-test could not run: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    server.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * This computer's confinement, proved now, at the runner's start: on macOS, Seatbelt's
 * launcher there and its profile holding the pinned Node (`selfTest`); on Linux, not yet
 * (`launcher_missing`). Each refusal is said loudly here, and named in the report.
 */
export async function confinement(system: DeviceSystem, layout: DeviceLayout):
    Promise<Confinement> {
  if (system === "linux") {
    console.error("this computer takes no runs: TinyAssets can't keep a run to its own " +
                  "folders on Linux yet (untangle/device-confine-linux)");
    return { state: "launcher_missing" };
  }
  if (!existsSync(SANDBOX_EXEC)) {
    console.error(`this computer takes no runs: it has no ${SANDBOX_EXEC}, which keeps a run ` +
                  "to its own folders");
    return { state: "seatbelt_missing" };
  }
  const failed = await selfTest(seatbelt, layout.node[0]!);
  if (failed !== null) {
    console.error(`this computer takes no runs: its run profile did not hold (${failed})`);
    return { state: "profile_failed" };
  }
  return { state: "held", wrap: seatbelt };
}
