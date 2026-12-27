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

/**
 * How long a peer check may take before its process is killed and the connection refused:
 * reading a token and checking a signature takes milliseconds, so this bounds only a tool
 * that hangs, which would otherwise hold its connection and its process for good.
 */
export const PEER_CHECK_MS = 3_000;

/** The check of each connection's peer against `requirement`, by `tool`'s `peer`. */
export function signedClient(tool: string, requirement: string): ClientCheck {
  return (socket) => new Promise((resolve) => {
    const child = spawn(tool, ["peer", requirement],
                        { stdio: ["ignore", "ignore", "pipe", socket], env: rootEnv(),
                          timeout: PEER_CHECK_MS, killSignal: "SIGKILL" });
    let said = "";
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => {
      said += chunk;
    });
    child.once("error", (error) => resolve(`${tool} did not run: ${error.message}`));
    // `killed` is set only by the kill at the deadline (`timeout`): another signal is the
    // tool's own end, a crash among them.
    child.once("close", (status, signal) => resolve(status === 0 ? null
      : child.killed ? `${tool} peer did not answer within ${PEER_CHECK_MS} ms (${signal})`
        : signal !== null ? `${tool} peer ended by ${signal} ${said}`.trim()
          : said.trim() || `${tool} peer exited ${status}`));
  });
}
