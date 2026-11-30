/**
 * The device runner as the privileged helper starts it (`helper/helper.ts`;
 * `docs/decisions/untangle-2026-11/device-root-install.md` §7): from the protected install, as
 * the user, its key handed over its own pipe (fd 3), never an environment or an argument. It
 * holds the link and sends the report itself, so the app never holds the key.
 *
 * Its messages on fd 3, one JSON object a line:
 * - down: `{type: "open", key, claimed_at, install, engines}` first, then `{type: "reattach"}`;
 * - up: `{type: "link", state}` at each change of the link, for the helper's status.
 *
 * Its network is its own Node's (`fetch`, `WebSocket`): not the owner's system proxy, which
 * the app's Chromium would apply (owed with the macOS slice, where the helper's runner meets
 * it first).
 */
import { Socket } from "node:net";

import type { InstallState } from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";

import { DeviceRunner } from "./device.ts";
import { dataFolder, deviceLayout, deviceSystem } from "./layout.ts";
import { Link, type LinkNet, type LinkSocket } from "./link.ts";

/** The hook program built into this bundle (`build/runner.mjs`, from `hook-entry.ts`). */
declare const TA_HOOK_PROGRAM: string;

/** Node's own network for the link: its `WebSocket` takes the bearer as a header. */
const NODE: LinkNet = {
  open: (url, headers) => new (WebSocket as unknown as new (url: string, init: unknown) =>
    LinkSocket)(url, { headers }),
};

interface Open {
  readonly type: "open";
  readonly key: string;
  readonly claimed_at: number;
  readonly install: InstallState;
  readonly engines: string;
}

const pipe = new Socket({ fd: 3, readable: true, writable: true });
const up = (message: unknown) => pipe.write(`${JSON.stringify(message)}\n`);
let link: Link | null = null;
let buffered = "";

async function open(o: Open): Promise<void> {
  const layout = deviceLayout(dataFolder(deviceSystem(), process.env), o.engines);
  const opened = new Link(o.key, o.claimed_at, NODE);
  link = opened;
  const runner = await DeviceRunner.open({
    layout, key: o.key, fetch: (url, init) => fetch(url, init),
    reattach: () => opened.reattach(),
    program: { text: TA_HOOK_PROGRAM, digest: sha256Hex(TA_HOOK_PROGRAM) },
    install: o.install,
  });
  opened.on("frame", (frame) => {
    void runner.frame(frame).catch((error: unknown) =>
      console.error("a frame down the link failed here", error));
  });
  opened.on("state", (state) => {
    runner.link(state.kind === "online");
    up({ type: "link", state: state.kind === "online" ? { kind: "online" } : state });
    if (state.kind === "revoked") {
      void runner.close().then(() => process.exit(0));
    }
  });
  // A runner that starts holds no run, so its device's runs are asked of it afresh.
  opened.reattach();
}

pipe.setEncoding("utf8");
pipe.on("data", (chunk: string) => {
  buffered += chunk;
  for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
    const line = buffered.slice(0, at);
    buffered = buffered.slice(at + 1);
    const message = JSON.parse(line) as { type?: unknown };
    if (message.type === "open" && link === null) {
      void open(message as Open).catch((error: unknown) => {
        console.error("this computer's runner could not start", error);
        process.exit(1);
      });
    } else if (message.type === "reattach") {
      link?.reattach();
    }
  }
});
// The helper gone, its runner goes with it.
pipe.on("close", () => process.exit(0));
