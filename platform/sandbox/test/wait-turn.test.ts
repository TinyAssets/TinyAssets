/** A turn buys a running sandbox, even if the job that asked for it never starts. */
import { env, runDurableObjectAlarm } from "cloudflare:test";
import { expect, it, onTestFinished, vi } from "vitest";

import { OPEN_GATES, writeControl } from "../../ci/fixtures";
import { closedNetwork, signinUrls, withEgressToken, withGeneration } from "../../contract/src/egress";
import { refusalOf } from "../../contract/src/refusal";
import type { SandboxSignin } from "../../contract/src/sandbox";
import { SLOTS } from "../src/slots";

const token = () => crypto.randomUUID().replace(/-/g, "");

function login(epoch: number): SandboxSignin {
  const id = `si_${token()}`;
  return {
    id, engine: "codex", mode: "in", authority: "owner", urls: signinUrls(id),
    lease: { lease_id: token(), epoch }, tokens: { sync_token: "sync", runner_token: "d".repeat(64) },
    network: { network: withEgressToken(withGeneration(closedNetwork([]), 1), "synthetic"),
               mode: "allowlist", unexpressed: [], boundary: false, note: "" },
    hosts: [], route: `v1.k1.${"s".repeat(16)}.${"s".repeat(43)}`,
  };
}

async function fake(path: string, body: object): Promise<void> {
  const response = await env.E2B.fetch(`https://fake.test/${path}`,
    { method: "POST", body: JSON.stringify(body) });
  expect(response.ok).toBe(true);
  await response.text();
}

async function boxes() {
  const response = await env.E2B.fetch("https://fake.test/state");
  const state = await response.json<{ sandboxes: { id: string; state: string }[] }>();
  return state.sandboxes;
}

async function pair() {
  // Keep the automatic retry alarm beyond the host clock.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 86_400_000 });
  const first = `user_${token()}`;
  const peer = `user_${token()}`;
  const line = env.SLOTS.getByName(SLOTS);
  onTestFinished(async () => {
    vi.useRealTimers();
    await line.leave(peer);
    await line.leave(first);
  });
  await fake("reset", { now: Date.now() });
  await writeControl(env.CONTROL, JSON.stringify({ ...OPEN_GATES, sandbox_runtime_ceiling_s: 3600,
    sandbox_renewal_window_s: 600, sandbox_concurrency_ceiling: 2 }));
  const head = env.SANDBOXES.getByName(first);
  const next = env.SANDBOXES.getByName(peer);
  return { first, peer, line, head, next };
}

const waiting = { started: false, code: "sandbox_waiting" };

it.each(["create", "resume", "network failure"])("passes the turn even when setup fails (%s)",
  async (action) => {
    const { head, next } = await pair();
    if (action !== "create") {
      await fake("script", { state: { live: 0, quiet: true } });
      const prior = login(1);
      expect(await head.signin(prior)).toEqual({ started: true });
      expect(await head.release({ lease_id: prior.lease.lease_id })).toEqual({ paused: true });
    }
    const ask = login(2);
    const other = login(1);
    await fake("script", { others: 2 });
    expect(await head.signin(ask)).toEqual(waiting);
    expect(await next.signin(other)).toEqual(waiting);
    const fault = action === "create" ? { down: 1 }
      : action === "resume" ? { broken: "prepare" } : { refuseNetwork: true };
    await fake("script", { others: 0, ...fault });
    expect(await head.signin(ask).catch(error => refusalOf(error)?.code)).toBe("sandbox_start_failed");
    expect(await boxes()).toMatchObject([{ state: "running" }]);
    await fake("script", { broken: null, refuseNetwork: false });
    expect(await next.signin(other)).toEqual({ started: true });
    expect(await head.signin(ask)).toEqual({ started: true });
    expect(await boxes()).toHaveLength(2);
  });

it("keeps another authority's turn when a background resume uses its own slot", async () => {
  const { first, peer, line, head, next } = await pair();
  await fake("script", { state: { live: 1, quiet: true } });
  expect(await head.signin(login(1))).toEqual({ started: true });
  const id = (await boxes())[0]!.id;
  await fake("script", { others: 1 });
  expect(await head.signin({ ...login(2), authority: "4".repeat(64) })).toEqual(waiting);
  expect(await next.signin(login(1))).toEqual(waiting);
  await fake("pause", { id });
  await runDurableObjectAlarm(head);
  expect(await boxes()).toMatchObject([{ id, state: "running" }]);
  expect((await line.turn(first)).turn).toBe(true);
  expect((await line.turn(peer)).turn).toBe(false);
});
