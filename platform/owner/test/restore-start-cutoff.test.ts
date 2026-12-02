import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { generate, replay } from "./generation-support";
import { gated } from "./gateway-support";
import { defineAgent, OPEN_RECORD, recorder } from "./runs-support";
import { gateFor } from "./support";

it.each(["before", "after"] as const)(
  "seals the admitted run and conversation while start is held %s sandbox delivery", async (hold) => {
    const owner = await gated();
    await defineAgent(owner.stub, owner.bind(), "main", { engine: "claude-code", scopes: [] });
    const gate = gateFor(env.SANDBOX_GATE, owner.name);
    await gate.arm("start", { hold });
    const answer = owner.stub.agentSubmit(owner.bind({ control: OPEN_RECORD }), {
      agent_id: "main", client_send_id: "cutoff", message: "one task",
    });
    await gate.held("start");
    let captured: string;
    try {
      const saved = replay((await generate(owner.stub)).lines);
      const runs = Object.values(saved.runs!).map(line => JSON.parse(line));
      expect(runs).toHaveLength(1);
      const run = runs[0];
      expect(run).toMatchObject({ state: "queued", started_at: null });
      expect(run.request).toMatch(/^[0-9a-f]{64}$/);
      captured = run.id;
      const conversation = JSON.parse(saved.conversations![JSON.stringify([run.conversation])]!);
      expect(conversation.last_run).toBe(captured);
      const delivered = (await recorder(owner.stub)).starts.map(start => start.run);
      expect(delivered).toEqual(hold === "before" ? [] : [captured]);
    } finally {
      await gate.release("start");
    }
    expect(await answer).toMatchObject({ run_id: captured, state: "running" });
    expect((await recorder(owner.stub)).starts.map(start => start.run)).toEqual([captured]);
  });
