/**
 * The app's side of macOS's signed path (`docs/decisions/untangle-2026-11/
 * device-install-macos-signed.md`): the helper's daemon is an `SMAppService` daemon, which the
 * user registers from the service bundle the install holds and an administrator approves in
 * Login Items. Apple: an app that depends on its helper "needs to check the authorization state"
 * and open Login Items for it. The service bundle's own tool does both, as the owner, since
 * `SMAppService` registers a bundle's daemon only from that bundle (`build/service.m`).
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";

import { serviceTool } from "../install/system.ts";

/** `verb` of the service's tool under `root`: its exit status and what it said. */
function tool(root: string, verb: string): Promise<{ status: number; out: string; err: string }> {
  return new Promise((done) => {
    execFile(serviceTool(root), [verb], { encoding: "utf8" }, (error, out, err) => {
      const status = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
      done({ status, out: out.trim(), err: err.trim() || (error?.message ?? "") });
    });
  });
}

/** The service's state as its tool says it (`status`), or null where none is installed. */
export async function serviceState(root: string): Promise<string | null> {
  if (!existsSync(serviceTool(root))) {
    return null;
  }
  const said = await tool(root, "status");
  if (said.status !== 0) {
    throw new Error(`the protected copy's service did not say its state: ${
      said.err || `status ${said.status}`}`);
  }
  return said.out;
}

/**
 * The service registered by this owner, and, unless that leaves it enabled, Login Items opened
 * for an administrator's approval: its state after, or the refusal, loudly.
 */
export async function askApproval(root: string): Promise<string> {
  const registered = await tool(root, "register");
  if (registered.out === "enabled") {
    return registered.out;
  }
  if (registered.out !== "requires-approval") {
    throw new Error(`the protected copy's service could not be registered: ${
      registered.err || registered.out || `status ${registered.status}`}`);
  }
  if ((await tool(root, "approve")).status !== 0) {
    throw new Error("Login Items could not be opened: allow TinyAssets in System Settings > " +
                    "General > Login Items");
  }
  return registered.out;
}
