/**
 * The app's side of macOS's signed path (`docs/decisions/untangle-2026-11/
 * device-install-macos-signed.md`): the helper's daemon is an `SMAppService` daemon, which the
 * user registers from the service bundle the install holds and an administrator approves in
 * Login Items. Apple: an app that depends on its helper "needs to check the authorization state"
 * and open Login Items for it. The service bundle's own tool does both, as the user, since
 * `SMAppService` registers a bundle's daemon only from that bundle (`build/service.m`).
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

import { serviceTool } from "./system.ts";

/** The service's state as its tool says it (`status`), or null where none is installed. */
export function serviceState(root: string): string | null {
  const tool = serviceTool(root);
  if (!existsSync(tool)) {
    return null;
  }
  const done = spawnSync(tool, ["status"], { encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`the protected copy's service did not say its state: ${
      (done.stderr ?? "").trim() || done.error?.message || `status ${done.status}`}`);
  }
  return done.stdout.trim();
}

/**
 * The service registered by this user, and, unless that leaves it enabled, Login Items opened
 * for an administrator's approval: its state after, or the refusal, loudly.
 */
export function askApproval(root: string): string {
  const tool = serviceTool(root);
  const registered = spawnSync(tool, ["register"], { encoding: "utf8" });
  const state = (registered.stdout ?? "").trim();
  if (state === "enabled") {
    return state;
  }
  if (state !== "requires-approval") {
    throw new Error(`the protected copy's service could not be registered: ${
      (registered.stderr ?? "").trim() || state || registered.error?.message
      || `status ${registered.status}`}`);
  }
  const opened = spawnSync(tool, ["approve"], { encoding: "utf8" });
  if (opened.status !== 0) {
    throw new Error("Login Items could not be opened: allow TinyAssets in System Settings > " +
                    "General > Login Items");
  }
  return state;
}
