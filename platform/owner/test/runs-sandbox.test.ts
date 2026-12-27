/**
 * What the sandbox Worker answers changes in the owner's object, in workerd with the
 * fake sandbox Worker behind `SANDBOX` (`ci/fake-sandbox.ts`):
 *
 * - a start the sandbox has no room for (`sandbox_waiting`: E2B runs as many sandboxes as
 *   its plan allows) puts the run back to `waiting`, never refused, its lease given back and
 *   its grant gone; nothing polls it: the platform's line rings the owner (`sandboxRung`)
 *   and the `runs` lane starts it again, admitted whole; rung with none waiting, the owner
 *   leaves the line;
 * - a lease that ends (its last live run settled) is released to the sandbox Worker, which
 *   pauses that sandbox (zero idle tail).
 */
import { evictDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { SANDBOX_WAITING } from "../../contract/src/sandbox";
import { gated } from "./gateway-support";
import {
  defineAgent, keyPin, ownerRun, recorder, released, runnerBinding, scripted, startOf,
} from "./runs-support";
import { drainDue } from "./support";

const SIGNED_IN = Object.freeze({ engine: "claude-code",
                                  scopes: [] });

describe("a run the sandbox has no room for", () => {
  it("waits, never refused and never polled, and starts again when the line rings",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await scripted(r.stub, { answer: [{ started: false, code: SANDBOX_WAITING },
                                      { started: true }] });
    const run = await r.stub.agentSubmit(r.bind(),
                                         { message: "the input", client_send_id: "w-1" });
    expect(run).toMatchObject({ state: "waiting", code: SANDBOX_WAITING });
    // It holds no lease and no grant; its input is kept for its turn.
    expect(await r.sql("SELECT lease_id FROM sandbox_leases")).toEqual([]);
    expect(await r.sql("SELECT run FROM run_grants")).toEqual([]);
    expect(await r.sql("SELECT prompt FROM run_inputs WHERE run = ?", run.run_id))
      .toEqual([{ prompt: "the input" }]);
    expect(await r.sql("SELECT held FROM runs WHERE id = ?", run.run_id))
      .toEqual([{ held: "line" }]);
    // Nothing rings: the lane leaves it, however often it runs.
    await r.stub.fileMkdir(r.bind(), { path: "/workspace/poke", expected_etag: null });
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts).toHaveLength(1);
    // The line rings: the same run, its input, a fresh lease.
    expect(await r.stub.sandboxRung()).toEqual({ waiting: 1 });
    await drainDue(r.stub);
    const starts = (await recorder(r.stub)).starts;
    expect(starts).toHaveLength(2);
    expect(starts[1]).toMatchObject({ run: run.run_id, prompt: "the input" });
    expect(starts[1]!.tokens).not.toBeNull();
    expect(await r.stub.agentStatus(r.bind(), { run_id: run.run_id }))
      .toMatchObject({ state: "running", code: null });
    expect((await recorder(r.stub)).unwaits).toEqual([]);
  });

  it("readmits the remaining runs in order on one ring after eviction", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const wait = { started: false, code: SANDBOX_WAITING } as const;
    await scripted(r.stub, { answer: [wait, wait, wait, { started: true }] });
    const submit = async (message: string) => {
      const run = await r.stub.agentSubmit(r.bind(), { message, client_send_id: `send-${message}` });
      expect(run).toMatchObject({ state: "waiting", code: SANDBOX_WAITING });
      return run.run_id;
    };
    const first = await submit("first");
    const middle = await submit("middle");
    const last = await submit("last");

    await evictDurableObject(r.stub);
    expect(await r.stub.agentCancel(r.bind(), { run_id: middle }))
      .toMatchObject({ state: "failed", code: "cancelled" });
    expect(await r.stub.sandboxRung()).toEqual({ waiting: 2 });
    await drainDue(r.stub);
    for (const run_id of [first, last]) {
      expect(await r.stub.agentStatus(r.bind(), { run_id }))
        .toMatchObject({ state: "running", code: null });
    }
    const { starts, unwaits } = await recorder(r.stub);
    expect(starts.map(({ run, prompt }) => [run, prompt])).toEqual([
      [first, "first"], [middle, "middle"], [last, "last"], [first, "first"], [last, "last"],
    ]);
    expect(unwaits).toEqual([]);
  });

  it("leaves the line when rung with no run waiting", async () => {
    const r = await gated();
    expect(await r.stub.sandboxRung()).toEqual({ waiting: 0 });
    expect((await recorder(r.stub)).unwaits).toHaveLength(1);
  });
});

describe("a lease that ends", () => {
  it("is released to the sandbox Worker once its last run settles", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const run = await r.stub.agentSubmit(r.bind(),
                                         { message: "x", client_send_id: "l-1" });
    const start = await startOf(r.stub, run.run_id);
    // Not before: a release is sent only for a lease given back in the same unit, and while
    // its run lives the lease stands.
    expect(await r.sql("SELECT lease_id FROM sandbox_leases"))
      .toEqual([{ lease_id: start.lease.lease_id }]);
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    // A second run on a lease of its own, ended: the two releases waited for are the two
    // ends' alone, so one sent while either run lived would stand in for an end's.
    const again = await r.stub.agentSubmit(r.bind(),
                                           { message: "y", client_send_id: "l-2" });
    const next = await startOf(r.stub, again.run_id);
    await r.stub.runEvents(runnerBinding(r, next), { frames: [], end: { exit_code: 0 } });
    await released(r.stub, 2);
    expect((await recorder(r.stub)).releases).toEqual([{ lease_id: start.lease.lease_id },
                                                       { lease_id: next.lease.lease_id }]);
  });
});

describe("the vendor hosts a job hands the sandbox Worker", () => {
  it("are its engine's sign-in and model hosts on the vendor's sign-in, none on a key",
     async () => {
    const r = await gated();
    const signedIn = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    expect(signedIn.start.hosts).toEqual(["claude.ai", "platform.claude.com",
                                          "console.anthropic.com", "api.anthropic.com",
                                          "claude.com"]);
    const connection = await r.connect("sk-good");
    const keyed = await ownerRun(r.stub, r.bind(), { engine: "claude-code",
                                                     pin: keyPin(connection),
                                                     scopes: [] });
    expect(keyed.start.hosts).toEqual([]);
  });

  it("are a sign-in's engine's alone", async () => {
    const r = await gated();
    await r.stub.signinStart(r.bind(), { engine: "codex" });
    expect((await recorder(r.stub)).signins.at(-1)!.hosts)
      .toEqual(["auth.openai.com", "chatgpt.com"]);
  });
});
