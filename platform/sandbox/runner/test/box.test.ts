/**
 * The runner tests' sandboxes themselves (`harness.ts`, `Box`): no host path a test sandbox
 * sees is writable from it (its runner, as root, `chmod`s under `find /` at `prepare` and
 * deletes a run user's files under `/tmp`, `/var/tmp` and `/dev/shm`, so a writable host
 * path would be the host's files changed), nor does the making of one write through the
 * host's `/etc`; its network is its own, as a sandbox's is; its teardown leaves nothing; and
 * the suite refuses loudly, never skips, on a host where a sandbox cannot be made
 * (`root-tests.mjs`).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync,
         writeFileSync } from "node:fs";
import { createServer as createTlsServer } from "node:https";
import { createServer as createNetServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { EGRESS_HOST, EGRESS_ORIGIN } from "../../../contract/src/egress";
import { TRUST_ENV } from "../core/send";
import { SANDBOX } from "../sandbox";
import { authority, Box, DOORS_PORT, mountsOf, simulated, TRUST } from "./harness";
import { NODE, POOL_GIDS, POOL_UIDS } from "./layout";

let box: Box | null = null;
let other: Box | null = null;
afterEach(() => {
  box?.remove();
  box = null;
  other?.remove();
  other = null;
});

/** `server` listening on the host's loopback, at a port of the system's choice. */
async function listening<S extends Server>(server: S): Promise<S> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

describe("a test sandbox's network", () => {
  it("is its own: the egress host on its loopback, served there by the test alone, under the " +
     "box's trust; the host's listeners out of reach; its low ports root's, in each box at once",
     async () => {
    const node = authority("a box's node");
    box = new Box();
    other = new Box();
    expect(box.exec(["getent", "hosts", EGRESS_HOST]).stdout.split(/\s+/)[0]).toBe("127.0.0.1");
    // Each box's doors, a server of the test's, at the egress origin's port in each at once.
    const seen: string[] = [];
    const doors = (name: string) => listening(createTlsServer(node.tls, (request, response) => {
      seen.push(`${name} ${request.method} ${request.headers.host} ${request.url}`);
      response.end(name);
    }));
    const [mine, theirs] = await Promise.all([doors("mine"), doors("theirs")]);
    const host = await listening(createNetServer());
    try {
      // A server not listening yet is refused: its connections could not be tracked.
      await expect(box.serve(DOORS_PORT, createNetServer())).rejects.toThrow(/listens first/);
      await box.serve(DOORS_PORT, mine);
      await other.serve(DOORS_PORT, theirs);
      // A fetch in the box, by its trust bundle as the runner's is: 0 where `argv[1]`
      // answered, 5 where the certificate was refused, 4 where nothing answered.
      const fetched = (sandbox: Box, name: string) => sandbox.execAsync([
        "/usr/bin/env", `${TRUST_ENV}=${TRUST}`, NODE, "-e",
        `fetch("${EGRESS_ORIGIN}/x").then(async (r) => process.exit(` +
        "await r.text() === process.argv[1] ? 0 : 3), (e) => process.exit(" +
        "/CERT|VERIFY|SIGNATURE/.test(String(e.cause?.code)) ? 5 : 4))", name]);
      box.trust(node.ca);
      other.trust(node.ca);
      expect(await fetched(box, "mine")).toBe(0);
      expect(await fetched(other, "theirs")).toBe(0);
      expect(seen).toEqual([`mine GET ${EGRESS_HOST} /x`, `theirs GET ${EGRESS_HOST} /x`]);
      rmSync(box.path(TRUST));
      expect(await fetched(box, "mine")).toBe(5);
      // A listener of the host's that no test served in: the host's loopback is not the box's.
      const port = (host.address() as { port: number }).port;
      expect(box.exec([NODE, "-e", `require("node:net").connect(${port}, "127.0.0.1")` +
                       '.on("connect", () => process.exit(3))' +
                       '.on("error", (e) => console.log(e.code))']).stdout.trim())
        .toBe("ECONNREFUSED");
      // A fresh network's own sysctl, as the sandbox's: a run user binds no port below it,
      // the door forwarder's among them, which root binds.
      expect(box.exec(["cat", "/proc/sys/net/ipv4/ip_unprivileged_port_start"]).stdout.trim())
        .toBe("1024");
      const bind = `require("node:net").createServer().on("error", (e) => console.log(e.code))` +
        `.listen(${SANDBOX.doorsPort}, "127.0.0.1", () => { console.log("bound"); ` +
        "process.exit(0); })";
      expect(box.exec(["setpriv", `--reuid=${POOL_UIDS[0]}`, `--regid=${POOL_GIDS[0]}`,
                       "--clear-groups", NODE, "-e", bind]).stdout.trim()).toBe("EACCES");
      expect(box.exec([NODE, "-e", bind]).stdout.trim()).toBe("bound");
    } finally {
      for (const server of [mine, theirs, host]) {
        server.close();
      }
    }
  });
});

describe("a test sandbox", () => {
  it("sees no host path it can write: each host mount in it is read-only, the rest its own",
     () => {
    box = new Box();
    const root = mountsOf("self").find((mount) => mount.target === box!.root)!;
    // The host's mounts, as the suite sees them (the box's own aside: its root, its /etc).
    const own = (target: string) => target === box!.base || target.startsWith(`${box!.base}/`);
    const host = new Set(mountsOf("self").filter((mount) => !own(mount.target))
      .map((mount) => mount.device));
    const mounts = box.mounts();
    const hosts = mounts.filter((mount) => host.has(mount.device));
    expect(hosts.map((mount) => mount.target)).toEqual(expect.arrayContaining(
      ["/usr/local/bin/node"]));
    // Its Node is root's alone, as the template's is, read-only, the host's own bytes.
    expect(box.exec(["stat", "-c", "%u %g %a", NODE]).stdout.trim()).toBe("0 0 755");
    expect(box.exec(["sha256sum", NODE]).stdout.split(" ")[0])
      .toBe(createHash("sha256").update(readFileSync(process.execPath)).digest("hex"));
    expect(hosts.filter((mount) => !mount.options.includes("ro"))
      .map((mount) => mount.target)).toEqual([]);
    // What is not the host's is the box's own: its root (and so its /tmp, /var/tmp), its
    // /etc and /usr overlays, /usr/local, /dev, /dev/pts, /dev/shm and /proc.
    expect(mounts.filter((mount) => !host.has(mount.device)).map((mount) => mount.target)
      .filter((target) => target !== "/proc/sysrq-trigger")
      .sort()).toEqual(["/", "/dev", "/dev/pts", "/dev/shm", "/etc", "/proc", "/proc/sys",
                        "/usr", "/usr/local"]);
    expect(mounts.find((mount) => mount.target === "/")!.device).toBe(root.device);
    // Its /etc and /usr are overlays: the host's beneath, never written, its writes on a disk
    // of the box's own above, outside its root. A write there lands above, never in the
    // host's; the overlays copy up metadata alone (`metacopy`).
    for (const tree of ["/etc", "/usr"]) {
      const overlay = mounts.find((mount) => mount.target === tree)!;
      expect(overlay.type, tree).toBe("overlay");
      expect(overlay.super, tree).toEqual(expect.arrayContaining([
        `lowerdir=${tree}`, `upperdir=${box.upperOf(tree)}`, "metacopy=on"]));
      expect(box.exec(["touch", `${tree}/.ta-guard`]).status, tree).toBe(0);
      expect(existsSync(join(box.upperOf(tree), ".ta-guard")), tree).toBe(true);
      expect(existsSync(`${tree}/.ta-guard`), tree).toBe(false);
    }
    // Its /etc's files are its own: regular files, never a link out of the copy.
    for (const file of ["passwd", "group", "gshadow", "resolv.conf", "hosts"]) {
      expect(box.exec(["/bin/sh", "-c", '[ -f "$0" ] && [ ! -L "$0" ]', `/etc/${file}`]).status,
             file).toBe(0);
    }
    // Its /proc is its own, but the kernel's knobs in it are the host's: read-only.
    for (const knob of mounts.filter((mount) => /^\/proc\/sys(rq-trigger)?$/.test(mount.target))) {
      expect(knob.options, knob.target).toContain("ro");
    }
    expect(box.exec(["/bin/sh", "-c", ": >> /proc/sys/kernel/printk"]).stderr)
      .toMatch(/Read-only file system/);
    // Root in the box writes none of them.
    for (const mount of hosts) {
      const done = box.exec(["/bin/sh", "-c", `if [ -d "$0" ]; then touch "$0/.ta-guard"; ` +
                                              'else touch -c "$0"; fi', mount.target]);
      expect(done.status, mount.target).not.toBe(0);
      expect(done.stderr, mount.target).toMatch(/Read-only file system/);
    }
  });
});

describe("the suite", () => {
  it("refuses loudly, exit 2 with its reason, where a sandbox cannot be made: never a skip",
     () => {
    // A host with none of util-linux's tools: the preflight's first check refuses.
    const empty = mkdtempSync(join(tmpdir(), "ta-no-tools-"));
    try {
      const done = spawnSync(process.execPath, [
        join(import.meta.dirname, "..", "..", "root-tests.mjs"), "runner/no-such-file.test.ts",
      ], { env: { ...process.env, PATH: empty }, encoding: "utf8" });
      expect(done.status, done.stderr).toBe(2);
      expect(done.stderr).toMatch(new RegExp("^root-tests: the runner's test sandboxes " +
                                             "cannot be made on this host: `unshare` does not " +
                                             "run \\("));
      expect(done.stderr).toMatch(/They are not skipped: a skip is not a pass\.\n$/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("removes what a suite killed outright left, and keeps what a running suite holds", () => {
    // A suite's temp dir is named by its pid: one of a suite gone (a process that ran and
    // ended), one of a suite that runs (this one), and a name of no suite's.
    const dir = mkdtempSync(join(tmpdir(), "ta-sweep-"));
    try {
      const gone = spawnSync("true").pid!;
      for (const name of [`ta-suite-${gone}-AbC123`, `ta-suite-${process.pid}-dEf456`,
                          "ta-suite-GhI789"]) {
        mkdirSync(join(dir, name));
        writeFileSync(join(dir, name, "node"), "a copy of Node");
      }
      const done = spawnSync(process.execPath, [
        join(import.meta.dirname, "..", "..", "root-tests.mjs"), "runner/no-such-file.test.ts",
      ], { env: { ...process.env, PATH: "", TMPDIR: dir }, encoding: "utf8" });
      expect(done.status, done.stderr).toBe(2);
      expect(readdirSync(dir).sort()).toEqual([`ta-suite-${process.pid}-dEf456`,
                                               "ta-suite-GhI789"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses loudly, exit 2 with its reason, where its boxes' root-owned Node cannot be made",
     () => {
    // A temp dir no one may write (a read-only bind of an empty one, in a namespace of its
    // own): the suite's copy of Node has nowhere to go.
    const done = spawnSync("unshare", ["--mount", "--propagation", "private", "--", "/bin/sh",
                                       "-c", 'd=$(mktemp -d) && mount --bind "$d" "$d" && ' +
                                       'mount -o remount,bind,ro "$d" && { TMPDIR="$d" "$0" ' +
                                       '"$1" runner/no-such-file.test.ts; s=$?; umount "$d"; ' +
                                       'rmdir "$d"; exit "$s"; }', process.execPath,
                                       join(import.meta.dirname, "..", "..", "root-tests.mjs")],
                           { encoding: "utf8" });
    expect(done.status, done.stderr).toBe(2);
    expect(done.stderr).toMatch(new RegExp("^root-tests: the runner's test sandboxes cannot " +
                                           "be made on this host: a root-owned copy of Node " +
                                           "could not be made"));
  });

  // A host whose tools run but refuse one step of a box: the tool answers its probe, then
  // refuses its real use (or, for the read-only bind, does nothing and answers 0).
  it.each([
    ["pivot_root", "the pivot", "true", "exit 1"],
    ["mount", "a read-only bind", 'echo " $* " | grep -q -- "remount,bind,ro"', "exit 0"],
    ["mount", "an overlay", 'echo " $* " | grep -q -- " overlay "', "exit 32"],
    // A host that lets root make a network but not set it up (no CAP_NET_ADMIN).
    ["perl", "the loopback", 'echo " $* " | grep -q -- "/loopback.pl "', "exit 1"],
  ])("refuses loudly, exit 2, where %s refuses %s", (tool, _step, when, then) => {
    const shims = mkdtempSync(join(tmpdir(), "ta-shims-"));
    try {
      const real = spawnSync("/bin/sh", ["-c", `command -v ${tool}`], { encoding: "utf8" })
        .stdout.trim();
      writeFileSync(join(shims, tool), `#!/bin/sh\ncase " $* " in *" --version "*) exec ${
        real} "$@" ;; esac\nif ${when}; then ${then}; fi\nexec ${real} "$@"\n`, { mode: 0o755 });
      const done = spawnSync(process.execPath, [
        join(import.meta.dirname, "..", "..", "root-tests.mjs"), "runner/no-such-file.test.ts",
      ], { env: { ...process.env, PATH: `${shims}:${process.env["PATH"]}` }, encoding: "utf8" });
      expect(done.status, done.stderr).toBe(2);
      expect(done.stderr).toMatch(/^root-tests: the runner's test sandboxes cannot be made on this host: a box of the preflight's own/);
      // However the host refused, the preflight's probes wrote nothing of the host's.
      for (const tree of ["/etc", "/usr"]) {
        expect(readdirSync(tree).filter((name) => name.startsWith(".ta-")), tree).toEqual([]);
      }
    } finally {
      rmSync(shims, { recursive: true, force: true });
    }
  });
});

describe("a test sandbox's teardown", () => {
  it("leaves no process of the box, no mount and no root behind", () => {
    box = new Box();
    box.live();
    const { init, base, root } = box;
    const processes = box.processesOf(0);
    expect(processes.length).toBeGreaterThanOrEqual(2);  // its init and the live one
    box.remove();
    box = null;
    for (const pid of [init, ...processes]) {
      expect(existsSync(`/proc/${pid}`), String(pid)).toBe(false);
    }
    expect(mountsOf("self").some((mount) => mount.target === root)).toBe(false);
    expect(existsSync(base)).toBe(false);
  });

  it("is its init's own when the harness dies: the box ends as the harness's end of its " +
     "lifeline closes, as at a worker killed outright", async () => {
    box = new Box();
    box.live();
    const processes = box.processesOf(0);  // its init and the live one
    expect(processes).toContain(box.init);
    box.lifeline!.end();
    for (const until = Date.now() + 5_000; processes.some((pid) => existsSync(`/proc/${pid}`));) {
      expect(Date.now()).toBeLessThan(until);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  });
});

describe("a test sandbox's /etc", () => {
  // A host whose /etc/resolv.conf is a link (systemd-resolved's relative one, as GitHub's
  // runner has, or an absolute one): the box must work, and write nothing through the link.
  it.each(["relative", "absolute"])("is the box's own where the host's resolv.conf is a %s link: " +
                                    "no write reaches the host, and the box works", (kind) => {
    const scratch = mkdtempSync(join(tmpdir(), "ta-victim-"));
    try {
      const victim = join(scratch, "victim");
      writeFileSync(victim, "nameserver 192.0.2.1\n");
      const target = kind === "relative" ? "../run/systemd/resolve/stub-resolv.conf" : victim;
      const done = simulated('ln -sfn "$ARG" "$SIM/etc/resolv.conf" && ' +
                             '[ -L "$SIM/etc/resolv.conf" ]', { arg: target });
      expect(done.status, `${done.stdout}${done.stderr}`).toBe(0);
      expect(done.stdout).toMatch(/1 passed/);
      expect(readFileSync(victim, "utf8")).toBe("nameserver 192.0.2.1\n");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  // A host whose /etc is larger than a box's whole disk, as GitHub's runner's is (its
  // /etc/skel holds a Rust and a .NET toolchain, gigabytes): the box takes none of it.
  it("is the box's own where the host's /etc is larger than the box's disk, and the box works",
     () => {
    // 480 MiB of real (not sparse) bytes, past a box's 384 MiB.
    const done = simulated('mkdir -p "$SIM/etc/skel/.toolchain" && for n in 1 2 3; do ' +
                           'head -c 160M /dev/zero > "$SIM/etc/skel/.toolchain/$n" || exit 1; ' +
                           'done');
    expect(done.status, `${done.stdout}${done.stderr}`).toBe(0);
    expect(done.stdout).toMatch(/1 passed/);
  });
});
