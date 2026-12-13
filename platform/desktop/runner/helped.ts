/**
 * The device runner as the privileged helper starts it (`helper/helper.ts`;
 * `docs/decisions/untangle-2026-11/device-root-install.md` §7): from the protected install, as
 * the user. It holds neither the device's key nor its link: the helper does, and hands it the
 * link's frames over their pipe (fd 3, `relay.ts`), and sends each of its calls to the doors
 * with the key put in where it put `KEY_STAND_IN`. So no process of the user's, this one
 * included, reads the key.
 *
 * The owner's asks of an engine's sign-in come down the same pipe, which the helper takes only
 * at the user's own socket, and each report of one goes up, with each engine's row: it signs
 * in exactly as the app's own runner does, in its own context, the CLI keeping its sign-in in
 * its own store in the engine's home (`docs/decisions/untangle-2026-11/
 * device-install-helper-signin.md`).
 *
 * The helper's network is its own Node's (`fetch`, `WebSocket`): not the owner's system proxy,
 * which the app's Chromium would apply (owed with the macOS slice, where the helper meets it
 * first).
 */
import { spawnSync } from "node:child_process";
import { Socket } from "node:net";

import { sha256Hex } from "../../contract/src/digest.ts";

import { confinement } from "./confine.ts";
import { DeviceRunner } from "./device.ts";
import { cacheFolder, dataFolder, deviceLayout, deviceSystem } from "./layout.ts";
import { type Down, KEY_STAND_IN, lines, relayedFetch, type Up } from "./relay.ts";
import { exitStopped } from "./stop.ts";

/** The hook program built into this bundle (`build/runner.mjs`, from `hook-entry.ts`). */
declare const TA_HOOK_PROGRAM: string;

/**
 * Whether no program this runner starts (an engine, the agent's shell) holds `fd`: asked of a
 * program it starts, a shell, which finds `/dev/fd/<fd>` only while it holds that descriptor
 * (Linux's `/proc/self/fd`, macOS's fdesc). The helper's spawn sets no close-on-exec flag and
 * Node has no `fcntl`, so the runner checks it rather than trusts it.
 *
 * What it shows differs by system. On Linux, libuv's spawn passes on every descriptor that is
 * not close-on-exec, so this reads `fd`'s own flag. On macOS, libuv spawns with
 * `POSIX_SPAWN_CLOEXEC_DEFAULT`, so no child of a Node process, this one's or an engine's,
 * inherits any descriptor it isn't handed, whatever `fd`'s flag: there the guarantee is that
 * spawn default, and this shows it still holds.
 */
function closesOnExec(fd: number): boolean {
  return spawnSync("/bin/sh", ["-c", `test ! -e /dev/fd/${fd}`], { stdio: "ignore" }).status === 0;
}

if (!closesOnExec(3)) {
  console.error("this computer's runner holds its pipe to the helper open across exec, so a " +
                "program it starts could speak for the device: it does not start");
  process.exit(1);
}
const pipe = new Socket({ fd: 3, readable: true, writable: true });
const up = (message: Up) => pipe.write(`${JSON.stringify(message)}\n`);
const relay = relayedFetch(up);
let runner: Promise<DeviceRunner> | null = null;
/**
 * The runner once open, which its end stops (`exitStopped`), or halts where nothing it holds can
 * be posted (`exitHalted`).
 */
let opened: DeviceRunner | null = null;

/**
 * Each run's CLI stopped, and this runner's exit, at once: where nothing it holds can be posted,
 * the helper gone or the device's key revoked, so a stop would only wait on posts held for ever.
 */
function exitHalted(): void {
  opened?.halt();
  process.exit(0);
}

// The system's own stop, at a logout or a shutdown, is the helper's `stop`: the same end.
process.on("SIGTERM", () => exitStopped(opened));

/** The runner, opened at the device's layout, its install's state as the helper proved it. */
async function open(o: Extract<Down, { type: "open" }>): Promise<DeviceRunner> {
  // Its hooks run on the Node it runs on: the install's, which the helper starts it by.
  const layout = deviceLayout(dataFolder(deviceSystem(), process.env),
                              cacheFolder(deviceSystem(), process.env), process.execPath,
                              o.engines);
  opened = await DeviceRunner.open({
    layout, key: KEY_STAND_IN, fetch: relay.fetch,
    confinement: await confinement(deviceSystem(), layout),
    reattach: () => up({ type: "reattach" }),
    live: (count) => up({ type: "runs", live: count }),
    capacity: o.capacity,
    folders: o.folders,
    program: { text: TA_HOOK_PROGRAM, digest: sha256Hex(TA_HOOK_PROGRAM) },
    install: o.install,
  });
  // The helper opens the link once this can take its frames.
  up({ type: "ready" });
  up({ type: "engines", engines: opened.engines() });
  return opened;
}

lines(pipe, (heard) => {
  const message = heard as Down;
  if (message.type === "open" && runner === null) {
    runner = open(message);
    runner.catch((error: unknown) => {
      console.error("this computer's runner could not start", error);
      process.exit(1);
    });
  } else if (message.type === "frame") {
    void runner?.then((opened) => opened.frame(message.frame)).catch((error: unknown) =>
      console.error("a frame down the link failed here", error));
  } else if (message.type === "capacity") {
    void runner?.then((opened) => {
      opened.capacity = message.capacity;
    });
  } else if (message.type === "folders") {
    void runner?.then((opened) => {
      opened.folders = message.folders;
    });
  } else if (message.type === "link") {
    void runner?.then((opened) => {
      opened.link(message.state.kind === "online");
      if (message.state.kind === "revoked") {
        exitHalted();
      }
    });
  } else if (message.type === "stop") {
    exitStopped(opened);
  } else if (message.type === "login" || message.type === "code"
             || message.type === "cancel-login" || message.type === "logout") {
    void runner?.then((opened) => opened.ask(message, up));
  } else {
    relay.down(message);
  }
});
pipe.on("close", exitHalted);
