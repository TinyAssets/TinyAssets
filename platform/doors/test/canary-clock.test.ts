/**
 * The doors' clock, through the entry's `scheduled`. The canary's (`src/canary-clock.ts`):
 * without its token it sends nothing; with it, one dispatch of the canary's workflow on main;
 * a failed dispatch fails the tick and pages the founder on the half-hour's ticks alone. The
 * control record's watch (`src/control.ts` `controlWatch`) does the same while the record is
 * not read whole.
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { writeControl } from "../../ci/fixtures";
import { DISPATCH, PAGER } from "../../contract/src/canary";
import { CONTROL_KEY } from "../../contract/src/control";
import type { DoorsEnv } from "../src/env";
import doors from "../src/index";
import { OPEN } from "./support";

const DOORS = env as unknown as DoorsEnv;
const ARMED = { ...DOORS, [DISPATCH.token]: "dispatch-token" } as DoorsEnv;
const PAGED = { ...ARMED, [PAGER.user]: "user-key", [PAGER.token]: "app-token" } as DoorsEnv;
/** A tick at minute `minute` of an hour. */
const at = (minute: number) => Date.UTC(2026, 10, 14, 9, minute);

/** What each tick sent, its method, URL, headers and body; `answer` answers each by URL. */
function sent(answer: (url: string) => Response | Error) {
  const requests: { method: string; url: string; headers: Record<string, string>;
                    body: string }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const form = init?.body instanceof URLSearchParams;
    requests.push({ method: request.method, url: request.url,
                    headers: Object.fromEntries(request.headers),
                    body: form ? String(init!.body) : await request.text() });
    const answered = answer(request.url);
    if (answered instanceof Error) {
      throw answered;
    }
    return answered;
  });
  return requests;
}

function tick(on: DoorsEnv, minute: number): Promise<void> {
  return doors.scheduled({ scheduledTime: at(minute), cron: "*/10 * * * *", noRetry() {} },
                         on);
}

const DISPATCHES = `https://api.github.com/repos/${DISPATCH.repository}/actions/workflows/${
  DISPATCH.workflow}/dispatches`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the canary's clock", () => {
  it("sends nothing without its token, and says so", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const requests = sent(() => new Response(null, { status: 204 }));
    await tick(DOORS, 0);
    expect(requests).toEqual([]);
    expect(log).toHaveBeenCalledWith(
      `the canary's clock has no ${DISPATCH.token}: nothing is dispatched`);
  });

  it("dispatches the canary's workflow on main with its token, once a tick", async () => {
    const requests = sent(() => new Response(null, { status: 204 }));
    await tick(PAGED, 10);
    expect(requests).toEqual([{
      method: "POST", url: DISPATCHES, body: JSON.stringify({ ref: "main" }),
      headers: expect.objectContaining({ authorization: "Bearer dispatch-token",
                                         accept: "application/vnd.github+json",
                                         "x-github-api-version": "2022-11-28" }) }]);
  });

  it("fails a tick whose dispatch fails, and pages only on the half-hour's ticks", async () => {
    const requests = sent((url) => url === DISPATCHES ? new Response("{}", { status: 401 })
      : new Response("{}", { status: 200 }));
    await expect(tick(PAGED, 10)).rejects.toThrow(
      `GitHub answered the dispatch of ${DISPATCH.workflow} 401`);
    expect(requests.map((request) => request.url)).toEqual([DISPATCHES]);
    await expect(tick(PAGED, 30)).rejects.toThrow("401");
    expect(requests.map((request) => request.url)).toEqual([DISPATCHES, DISPATCHES, PAGER.url]);
    const form = new URLSearchParams(requests[2]!.body);
    expect([form.get("user"), form.get("token"), form.get("priority")])
      .toEqual(["user-key", "app-token", "1"]);
    expect(form.get("message")).toMatch(/^GitHub answered the dispatch of .* 401\. /);
  });

  it("fails loudly with no pager, and names a page that failed too", async () => {
    sent((url) => url === DISPATCHES ? new TypeError("network down")
      : new Response("{}", { status: 500 }));
    await expect(tick(ARMED, 0)).rejects.toThrow(/reached no answer: network down$/);
    await expect(tick(PAGED, 0)).rejects.toThrow(/; the page failed too \(500\)$/);
  });
});

describe("the control record's watch", () => {
  const answered = () => sent((url) => new Response(null, { status: url === DISPATCHES ? 204
    : 200 }));
  const paged = (requests: { url: string; body: string }[]) => requests
    .filter((request) => request.url === PAGER.url)
    .map((request) => new URLSearchParams(request.body).get("message"));

  it("is quiet while the record reads whole, or is missing", async () => {
    const requests = answered();
    await writeControl(env.CONTROL, OPEN);
    await tick(PAGED, 0);
    await writeControl(env.CONTROL, null);
    await tick(PAGED, 0);
    expect(paged(requests)).toEqual([]);
  });

  it("fails each tick while the record reads malformed, paging on the half-hour's ticks",
     async () => {
    const requests = answered();
    await writeControl(env.CONTROL, { ...OPEN, tiers: { free: 5 } });
    const said = /^the control record in KV is malformed \(tiers unread\): every reader /;
    await expect(tick(PAGED, 10)).rejects.toThrow(said);
    expect(paged(requests)).toEqual([]);
    await expect(tick(PAGED, 30)).rejects.toThrow(said);
    expect(paged(requests)).toEqual([expect.stringMatching(said)]);
    // A text that is no record, with no copy kept: every gate is closed.
    await writeControl(env.CONTROL, null);
    await tick(PAGED, 10);
    await writeControl(env.CONTROL, "{outside");
    await expect(tick(PAGED, 10)).rejects.toThrow(
      /^the control record in KV is no record .* every gate is closed/);
  });

  it("pages a text that is no record, with a copy kept, as the copy's gates served as they " +
     "were, and how to kill", async () => {
    const requests = answered();
    await writeControl(env.CONTROL, OPEN);
    await tick(PAGED, 10);
    await writeControl(env.CONTROL, '{"outside": "off",');
    const said = new RegExp("^the control record in KV can't be read \\(not a JSON object, or " +
      "too long\\): every reader serves its last good copy whole, its gates as they were, " +
      "outside included, so a kill written in it has closed nothing.* mode control --replace " +
      ".* or the edge kill");
    await expect(tick(PAGED, 30)).rejects.toThrow(said);
    expect(paged(requests)).toEqual([expect.stringMatching(said)]);
  });

  it("names an outage, and the kill that needs no KV", async () => {
    answered();
    await writeControl(env.CONTROL, OPEN);
    await tick(PAGED, 10);
    const real = env.CONTROL;
    const down = { ...PAGED, CONTROL: {
      get: (name: string, options: never) => name === CONTROL_KEY
        ? Promise.reject(new Error("KV down")) : real.get(name, options),
    } as unknown as KVNamespace } as DoorsEnv;
    await expect(tick(down, 10)).rejects.toThrow(
      /^KV can't be read here: every reader serves its last good copy .* the edge kill/);
  });
});
