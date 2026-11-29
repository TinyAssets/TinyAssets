/**
 * The platform canary's clock (d3 §J2): the doors' Cron Trigger (`triggers.crons`, every ten
 * minutes) starts the canary's workflow, which checks the platform from outside on GitHub's
 * runners (`deploy/canary.ts`): a Worker's fetch of its own zone's routes never reaches them.
 * Its three secrets are optional (`contract/canary.json`), and each tick does one of:
 *
 * - **No dispatch token** (`PLATFORM_CANARY_TOKEN`): nothing is sent, and one line says so.
 *   This is the clock until the founder mints the token and a deploy sets it, so a schedule
 *   the doors hold before then reaches nothing.
 * - **The dispatch answered `204`:** done.
 * - **Any other answer, or none** (GitHub down, the token expired or revoked): the failure is
 *   logged and the tick fails, so the Worker's own logs hold it, and the founder is paged
 *   directly on the clock's paging ticks (`pager.ts` `failTick`): GitHub can open no issue
 *   then.
 */
import { DISPATCH, dispatchRequest } from "../../contract/src/canary";

import { namedSecret } from "./config";
import type { DoorsEnv } from "./env";
import { failTick } from "./pager";

export async function canaryClock(env: DoorsEnv, scheduledTime: number): Promise<void> {
  const token = namedSecret(env, DISPATCH.token);
  if (token === null) {
    console.log(`the canary's clock has no ${DISPATCH.token}: nothing is dispatched`);
    return;
  }
  let failed: string;
  try {
    const answer = await fetch(dispatchRequest(token));
    if (answer.status === 204) {
      return;
    }
    failed = `GitHub answered the dispatch of ${DISPATCH.workflow} ${answer.status}`;
  } catch (error) {
    failed = `the dispatch of ${DISPATCH.workflow} reached no answer: ${(error as Error).message}`;
  }
  return failTick(env, scheduledTime, failed, {
    title: "TinyAssets: the platform canary is not running", urgent: false,
    message: `${failed}. No canary run checks the platform until it is fixed: a 401 or 403 ` +
             `is the token (renew ${DISPATCH.token}), anything else GitHub.` });
}
