/**
 * The door probe (`door-probe.ts`), as the template's checks run it: the probes' plan (the
 * built bundle's `plan`) runs it first in the sandbox that makes no model call, on a network
 * whose door transform sets a value that is no egress token, so E2B re-signs its TLS; it
 * passes on the door's refusal of that value alone, and names a TLS or HTTP failure.
 */
import { execFileSync } from "node:child_process";

import { describe, expect, it } from "vitest";

import { ALL_TRAFFIC, EGRESS_ORIGIN, egressDoor, egressTokenOf, generationOf }
  from "../../contract/src/egress";
import type { NetworkDocument } from "../../contract/src/sandbox";

import type { SendInit } from "./core/send";
import { doorProbe } from "./door-probe";
import { probesBundle } from "./test/harness";

/** The probes' plan, as the template's checks read it. */
const PLAN = JSON.parse(execFileSync(process.execPath, [probesBundle(), "plan"],
                                     { encoding: "utf8" })) as {
  sandboxes: { name: string; steps: { check: string; argv: string[];
                                      network: NetworkDocument | null }[] }[] };

/** The probe, its one send answered by `answer`: its result and what it sent. */
async function probed(answer: () => Promise<Response>) {
  const sent: { url: string; init: SendInit }[] = [];
  const result = await doorProbe(async (url, init) => {
    sent.push({ url, init });
    return answer();
  });
  return { result, sent };
}

const refusal = (status: number, code: string) => async () =>
  new Response(JSON.stringify({ error: { code, message: code } }), { status });

describe("the door probe", () => {
  it("runs first where no model is called, through E2B's transform setting no token", () => {
    const steps = PLAN.sandboxes.flatMap((each) => each.steps.map((step) => ({ ...step,
                                                                                 at: each })));
    const door = steps.filter((step) => step.check === "door");
    expect(door).toHaveLength(1);
    const [step] = door;
    expect(step!.argv).toEqual(["door-probe"]);
    expect(step!.at.steps[0]!.check).toBe("door");
    expect(step!.at.steps.some((each) => each.check === "route")).toBe(false);
    // E2B re-signs only a host it transforms: the door's transform sets a token, and a
    // generation as an owner's network does.
    const network = step!.network!;
    expect(egressTokenOf(network)).not.toBeNull();
    expect(generationOf(network)).toBe(1);
    expect(network.allowOut).toEqual([new URL(EGRESS_ORIGIN).hostname]);
    expect(network.denyOut).toEqual([ALL_TRAFFIC]);
  });

  it("posts one heartbeat to a run's event door on the egress host, with no credential",
     async () => {
    const { sent } = await probed(refusal(401, "egress_token_unknown"));
    expect(sent).toHaveLength(1);
    const url = new URL(sent[0]!.url);
    expect(url.origin).toBe(EGRESS_ORIGIN);
    expect(egressDoor(url.pathname)?.door).toBe("events");
    expect(sent[0]!.init.method).toBe("POST");
    expect(JSON.parse(sent[0]!.init.body)).toEqual({ frames: [] });
    expect(Object.keys(sent[0]!.init.headers)).toEqual(["content-type"]);
  });

  it("passes on the door's refusal of an unknown token alone, its round trip measured",
     async () => {
    const { result } = await probed(refusal(401, "egress_token_unknown"));
    expect(result).toMatchObject({ ok: true, reason: null });
    expect(result.ms).toBeGreaterThanOrEqual(0);
  });

  it("fails on any other answer, naming it", async () => {
    // No transform applied on the door's path: the door finds no token.
    expect((await probed(refusal(401, "egress_token_missing"))).result)
      .toMatchObject({ ok: false, reason: expect.stringContaining("401 egress_token_missing") });
    expect((await probed(refusal(404, "not_found"))).result)
      .toMatchObject({ ok: false, reason: expect.stringContaining("404 not_found") });
    expect((await probed(async () => new Response("<html>", { status: 200 }))).result)
      .toMatchObject({ ok: false, reason: expect.stringContaining("200 (no code)") });
  });

  it("fails when the post reaches no door, naming the TLS or network error by its code",
     async () => {
    for (const code of ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ENOTFOUND"]) {
      const { result } = await probed(async () => {
        throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
      });
      expect(result).toMatchObject({ ok: false, reason: expect.stringContaining(code) });
    }
  });
});
