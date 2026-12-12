/**
 * The engines the app's window shows, and the owner's asks of them, from whichever runs this
 * computer's runner (`window.ts`): the app's own host (`runner-host.ts`), or the protected
 * install's helper (`store.ts` `HelperStore`), whose runner signs in exactly as the app's own
 * does (`docs/decisions/untangle-2026-11/device-install-helper-signin.md`). The window is the
 * same for both; only the app's own runner installs engines from it, since the protected
 * install holds its own.
 */
import type { EventEmitter } from "node:events";

import { signinShape } from "../../sources/src/signin.ts";
import { servedRecord } from "../../sources/src/served.ts";
import type { Ask } from "../runner/device.ts";

export interface EngineHost extends EventEmitter<{ changed: [] }> {
  /** Each engine as the running runner last told them (`EngineRow`); null while none runs. */
  readonly engines: unknown;
  /** The last report of a sign-in or sign-out the running runner told; null if none. */
  readonly signin: unknown;
  /** Whether the owner installs engines here from the window. */
  readonly installs: boolean;
  /** The owner's ask, of the running runner. */
  askRunner(ask: Ask): void;
  /** The page the going sign-in showed, held to its record (`signinPage`). */
  signinPage(): string;
}

/**
 * The page `shown` (a runner's last sign-in report) showed, to open in the owner's browser:
 * only while it waits on the owner, and only the record's own device page (`signinShape`),
 * else refused, loudly.
 */
export function signinPage(shown: unknown): string {
  const report = shown as { readonly engine?: unknown; readonly state?: unknown;
                            readonly url?: unknown } | null;
  const rec = typeof report?.engine === "string" ? servedRecord(report.engine) : undefined;
  if (rec === undefined || typeof report?.url !== "string"
      || !["open", "code_sent"].includes(String(report.state))
      || signinShape(rec, "device", report.url, null) !== null) {
    throw new Error("no sign-in here shows its vendor's own page now");
  }
  return report.url;
}
