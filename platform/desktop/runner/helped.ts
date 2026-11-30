/**
 * The device runner as the privileged helper starts it (`helper/helper.ts`;
 * `docs/decisions/untangle-2026-11/device-root-install.md` §7): from the protected install, as
 * the user. It holds neither the device's key nor its link: the helper does, and hands it the
 * link's frames over their pipe (fd 3, `relay.ts`), and sends each of its calls to the doors
 * with the key put in where it put `KEY_STAND_IN`. So no process of the user's, this one
 * included, reads the key.
 *
 * The helper's network is its own Node's (`fetch`, `WebSocket`): not the owner's system proxy,
 * which the app's Chromium would apply (owed with the macOS slice, where the helper meets it
 * first).
 */
import { readFileSync } from "node:fs";
import { Socket } from "node:net";

import { sha256Hex } from "../../contract/src/digest.ts";

import { DeviceRunner } from "./device.ts";
import { dataFolder, deviceLayout, deviceSystem } from "./layout.ts";
import { type Down, KEY_STAND_IN, lines, relayedFetch, type Up } from "./relay.ts";

/** The hook program built into this bundle (`build/runner.mjs`, from `hook-entry.ts`). */
declare const TA_HOOK_PROGRAM: string;

/**
 * Whether `fd` closes at every exec, so no program this runner starts (an engine, the agent's
 * shell) holds it: Linux's `O_CLOEXEC`, read from the fd's own flags. The helper's spawn sets
 * no such flag and Node has no `fcntl`, so the runner checks it rather than trusts it.
 */
function closesOnExec(fd: number): boolean {
  if (process.platform !== "linux") {
    return false;  // macOS's check is slice 2's (`device-root-install.md`)
  }
  const flags = /^flags:\s*([0-7]+)$/m.exec(readFileSync(`/proc/self/fdinfo/${fd}`, "utf8"))?.[1];
  return flags !== undefined && (Number.parseInt(flags, 8) & 0o2000000) !== 0;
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

/** The runner, opened at the device's layout, its install's state as the helper proved it. */
async function open(o: Extract<Down, { type: "open" }>): Promise<DeviceRunner> {
  const layout = deviceLayout(dataFolder(deviceSystem(), process.env), o.engines);
  const opened = await DeviceRunner.open({
    layout, key: KEY_STAND_IN, fetch: relay.fetch,
    reattach: () => up({ type: "reattach" }),
    program: { text: TA_HOOK_PROGRAM, digest: sha256Hex(TA_HOOK_PROGRAM) },
    install: o.install,
  });
  // The helper opens the link once this can take its frames.
  up({ type: "ready" });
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
  } else if (message.type === "link") {
    void runner?.then(async (opened) => {
      opened.link(message.state.kind === "online");
      if (message.state.kind === "revoked") {
        await opened.close();
        process.exit(0);
      }
    });
  } else {
    relay.down(message);
  }
});
// The helper gone, its runner goes with it.
pipe.on("close", () => process.exit(0));
