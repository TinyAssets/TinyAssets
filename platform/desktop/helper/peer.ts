/**
 * A client of the helper checked by its code's signature (`docs/decisions/untangle-2026-11/
 * device-install-macos-signed.md`), on a Developer ID install: the service bundle's tool is
 * handed the accepted connection at descriptor 3 and reads its peer's audit token
 * (`LOCAL_PEERTOKEN`, taken when it connected), whose code must satisfy `requirement` (the app,
 * by the install's Team ID: `install/system.ts` `clientRequirement`). Node can read neither the
 * token nor a signature itself; it hands a child a socket as it would a file
 * (`child_process` `stdio`).
 */
import { spawn } from "node:child_process";
import type { Socket } from "node:net";

import { rootEnv } from "../install/system.ts";

/** Whether a connection may be served: null, or why not. */
export type ClientCheck = (socket: Socket) => Promise<string | null>;

/** The check of each connection's peer against `requirement`, by `tool`'s `peer`. */
export function signedClient(tool: string, requirement: string): ClientCheck {
  return (socket) => new Promise((resolve) => {
    const child = spawn(tool, ["peer", requirement],
                        { stdio: ["ignore", "ignore", "pipe", socket], env: rootEnv() });
    let said = "";
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => {
      said += chunk;
    });
    child.once("error", (error) => resolve(`${tool} did not run: ${error.message}`));
    child.once("close", (status) => resolve(status === 0 ? null
      : said.trim() || `${tool} peer exited ${status}`));
  });
}
