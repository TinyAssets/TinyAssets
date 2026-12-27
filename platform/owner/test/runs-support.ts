/**
 * Starting runs in the tests as the owner's app does: an agent's `agent.json` written by
 * the owner's file doors, then the run door with the control record's tier numbers in the
 * binding, as the binder hands them, and the start the fake sandbox Worker saw
 * (`ci/fake-sandbox.ts`, bound by config behind its gate).
 */
import { createHash } from "node:crypto";

import { env } from "cloudflare:workers";
import { expect, vi } from "vitest";

import { verifyToken } from "../../contract/src/routing-mac";
import { egressTokenOf } from "../../contract/src/egress";
import { polled, secretOf, until } from "../../ci/workerd";

import type { OwnerDO } from "../src/owner-do";
import type { Binding } from "../../contract/src/binding";
import type { RunReceipt } from "../src/runs";
import { LEASE_TTL_S } from "../../contract/src/lease";
import type { Recorded, Script } from "../../ci/fake-sandbox";

import { clockAt, gateFor, OPEN_RECORD, openRecord, TIERS } from "./support";
import type { SandboxStart } from "../../contract/src/sandbox";
import type { PlacesPolicy, SourcePin } from "../../contract/src/policy-document";

export { OPEN_RECORD, openRecord, TIERS };

/**
 * The object's clock moved on `seconds` (a lease's life and one, by default: every sandbox
 * lease lapses, as when its runner stops beating), by a fake `Date`, which the object reads
 * as the test does; the test makes the clock real again after it (`vi.useRealTimers`).
 */
export function later(seconds = LEASE_TTL_S + 1): void {
  clockAt(Date.now() / 1000 + seconds);
}

/** Every scope a run can hold. */
export const ALL_SCOPES = Object.freeze(["read_collections", "write_collections", "propose_policy",
                                         "read_files", "write_files", "converse",
                                         "run_agents"]);

const bytes = (text: string) => new TextEncoder().encode(text);

/**
 * The owner's binding in a live session: an agent's files are a widening, as the owner's app
 * writes them in its session. A binding with a session is kept as it is.
 */
export async function inSession(stub: DurableObjectStub<OwnerDO>, binding: Binding):
    Promise<Binding> {
  if (binding.session !== undefined || binding.origin !== null) {
    return binding;
  }
  const { session } = await stub.sessionOpen({
    ...binding, authenticated_at: Math.floor(Date.now() / 1000) - 5 });
  return { ...binding, session };
}

/** `agent`'s `agent.json` written as `file`, by the owner (`owner`, origin null). */
export async function defineAgent(stub: DurableObjectStub<OwnerDO>, owner: Binding,
                                  agent: string, file: Record<string, unknown>):
    Promise<void> {
  const binding = await inSession(stub, owner);
  for (const path of ["/workspace/agents", `/workspace/agents/${agent}`]) {
    if ((await stub.fileStat(binding, { path })).entry === null) {
      await stub.fileMkdir(binding, { path, expected_etag: null });
    }
  }
  const { pin, ...agentJson } = file;
  if (pin !== undefined) {
    await pinSource(stub, binding, agent, pin as SourcePin);
  }
  await ownerFile(stub, binding, `/workspace/agents/${agent}/agent.json`,
                  JSON.stringify(agentJson));
}

/**
 * The owner's pin of a key for an agent, as a test's agent fixture names it beside its
 * `agent.json` (`pin`, which `defineAgent` writes as the owner's policy): its connection,
 * and the source it is of.
 */
export function keyPin(connection: string, source = "anthropic"): SourcePin {
  return { source, connection };
}

/** The owner's policy written with `agent`'s source pinned (`places.sources`), in its session. */
export async function pinSource(stub: DurableObjectStub<OwnerDO>, owner: Binding,
                                agent: string, pin: SourcePin): Promise<void> {
  const binding = await inSession(stub, owner);
  const { generation, policy } = await stub.policyRead(binding);
  const places = policy.places ?? {};
  const held = places.sources?.[agent];
  if (held?.source === pin.source && held.connection === pin.connection) {
    return;  // a write would end the sandbox's egress streams for nothing
  }
  await stub.policyWrite(binding, { expected_generation: generation, policy: {
    ...policy, places: { ...places, sources: { ...places.sources, [agent]: pin } } } as never });
}

/**
 * The owner's places table changed as the owner's app writes it, in its session: `change` the
 * table as it should be after (ADR-040 decision 3), merged over what it holds.
 */
export async function ownerPlaces(stub: DurableObjectStub<OwnerDO>, owner: Binding,
                                  change: (places: PlacesPolicy) => PlacesPolicy):
    Promise<void> {
  const binding = await inSession(stub, owner);
  const { generation, policy } = await stub.policyRead(binding);
  await stub.policyWrite(binding, { expected_generation: generation, policy: {
    ...policy, places: change(policy.places ?? {}) } as never });
}

/**
 * The owner's own choice that a key runs any agent whenever no plan can take its run
 * (`places.metered.fallback`): a key is never run without the owner's choice.
 */
export function meteredFallback(stub: DurableObjectStub<OwnerDO>, owner: Binding):
    Promise<void> {
  return ownerPlaces(stub, owner, (places) => ({ ...places, metered: { ...places.metered,
                                                                         fallback: true } }));
}

/**
 * A run of `agent` asked of the owner that no place can take now: its receipt, waiting and
 * unplaced, and the sandbox saw no start of it.
 */
export async function ownerWaits(stub: DurableObjectStub<OwnerDO>, binding: Binding,
                                  agent = "main"): Promise<RunReceipt> {
  const run = await stub.agentSubmit({ ...binding, control: binding.control ?? OPEN_RECORD }, {
    message: "do the thing", client_send_id: `send-${++sent}`, agent_id: agent });
  if (run.state !== "waiting" || (await recorder(stub)).starts.some((start) =>
    start.run === run.run_id)) {
    throw new Error(`run ${run.run_id} did not wait: ${run.state}`);
  }
  return run;
}

/** The owner's file at `path` written as `text`, or removed (null), by the owner. */
export async function ownerFile(stub: DurableObjectStub<OwnerDO>, owner: Binding, path: string,
                                text: string | null): Promise<void> {
  const binding = await inSession(stub, owner);
  const { entry } = await stub.fileStat(binding, { path });
  const etag = entry?.etag ?? null;
  if (text === null) {
    await stub.fileRemove(binding, { path, expected_etag: etag, recursive: false });
    return;
  }
  const written = await stub.fileWrite(binding, { path, expected_etag: etag,
                                                  content: bytes(text) });
  if (!("entry" in written)) {
    throw new Error(`${path} was not written`);
  }
}

/** The owner `stub` is named by. */
function ownerOf(stub: DurableObjectStub<OwnerDO>): string {
  if (stub.name === undefined) {
    throw new Error("the fake sandbox keeps its record by owner: reach the object by its name");
  }
  return stub.name;
}

/** What `stub`'s object asked of the sandbox so far: its starts, cancels, sign-ins and more. */
export async function recorder(stub: DurableObjectStub<OwnerDO>): Promise<Recorded> {
  return await env.SANDBOX_LOG.recorded(ownerOf(stub)) as Recorded;
}

/**
 * A job's stop is sent after the call that ended the job is over (`Launcher.stopAfter`), so
 * that call's answer can come before the stop lands: what `pick` reads of `stub`'s record once
 * it holds at least `count`, or past the poll's bound (`polled`) what it holds, for the
 * assertion to name.
 */
function stops<T>(stub: DurableObjectStub<OwnerDO>, count: number,
                  pick: (recorded: Recorded) => T[]): Promise<T[]> {
  return polled(async () => pick(await recorder(stub)), (got) => got.length >= count);
}

/** The runs `stub`'s object had cancelled in the sandbox (only `run`'s, if named) (`stops`). */
export function cancelled(stub: DurableObjectStub<OwnerDO>, count: number,
                          run?: string): Promise<string[]> {
  return stops(stub, count, (recorded) => recorded.cancels.map((cancel) => cancel.run)
    .filter((one) => run === undefined || one === run));
}

/** The sign-ins `stub`'s object had cancelled in the sandbox (`stops`). */
export function signinsCancelled(stub: DurableObjectStub<OwnerDO>, count: number):
    Promise<Recorded["signinCancels"]> {
  return stops(stub, count, (recorded) => recorded.signinCancels);
}

/**
 * Once `stub`'s object's sandbox holds `count` releases. A lease's release is sent only once
 * the jobs' stops out when it was due have answered (`Launcher.stopAfter`), so every stop sent
 * before it, wanted or stray, is in the record by then: "no further stop" is read after one.
 */
export function released(stub: DurableObjectStub<OwnerDO>, count: number): Promise<void> {
  return until(async () => (await recorder(stub)).releases.length >= count,
               `${count} release(s)`);
}

/** How the sandbox answers `stub`'s object from now on: what `script` names, the rest kept. */
export async function scripted(stub: DurableObjectStub<OwnerDO>, script: Partial<Script>):
    Promise<void> {
  await env.SANDBOX_LOG.script(ownerOf(stub), script);
}

/**
 * `call`, with `act` done while `owner`'s next call of the sandbox's `method` is out: the
 * sandbox has taken it (its record holds it) and its answer is held at the gate until `act`
 * is done, as a sandbox answers late. What `call` answered.
 */
export async function whileOut<R>(owner: string, method: "start" | "signin" | "network" | "waitTicket",
                                  call: () => Promise<R>, act: () => Promise<void>):
    Promise<R> {
  const sandbox = gateFor(env.SANDBOX_GATE, owner);
  await sandbox.arm(method, { hold: "after" });
  const answered = call();
  await sandbox.held(method);
  try {
    await act();
  } finally {
    await sandbox.release(method);
  }
  return answered;
}

/** The SHA-256 the binder hands the object of a secret its call presented. */
export function hashed(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/** Each lease's tokens, as the start that opened it got them. */
const LEASE_TOKENS = new Map<string, { egress: string; sync: string; runner: string }>();

/** The tokens of `start`'s lease (recorded from the start that opened it). */
export function leaseTokens(start: SandboxStart): { egress: string; sync: string;
                                                    runner: string } {
  if (start.tokens !== null) {
    LEASE_TOKENS.set(start.lease.lease_id, { egress: egressTokenOf(start.network!.network)!,
                                             sync: start.tokens.sync_token,
                                             runner: start.tokens.runner_token });
  }
  return LEASE_TOKENS.get(start.lease.lease_id)!;
}

/** What makes a binding: the test rig's `bind`. */
type Binder = { readonly bind: (extra?: Partial<Binding>) => Binding };

/**
 * The sandbox's binding on the egress host, as the binder builds it (`bindSandbox`), with
 * what the call presents: a run's own secret's hash, or the runner's.
 */
export function sandboxOf(r: Binder, start: SandboxStart,
                          presented: { secret?: string; runner?: string } = {},
                          run?: string): Binding {
  const token = verifyToken(env.ROUTING_KEYRING, "egress", leaseTokens(start).egress)!.hash;
  return r.bind({ sandbox: { kind: "egress", token, generation: 1, ...presented },
                  ...(run === undefined ? {} : { run }) });
}

/** The runner's own secret's hash, as its event and sign-in posts present it. */
export function runnerOf(start: SandboxStart): { runner: string } {
  return { runner: hashed(leaseTokens(start).runner) };
}

/**
 * Claude Code's assistant event as its CLI prints it (2.1.309,
 * `untangle-2026-11/claude-cap-continuation.md`): one content block, a text, of the main
 * thread's (`parent` null) or a subagent's.
 */
export function claudeSaid(text: string, parent: string | null = null): unknown {
  return { type: "assistant", parent_tool_use_id: parent,
           message: { role: "assistant", stop_reason: null, content: [{ type: "text", text }] } };
}

/**
 * Claude Code's answer as its CLI prints it: its main thread's assistant text, then its turn's
 * `result`, which ends it (its own `result`, the last block's text, is not the answer).
 */
export function claudeAnswer(text: string): unknown[] {
  return [claudeSaid(text), { type: "result", subtype: "success", is_error: false, result: text,
                              usage: { output_tokens: 3 } }];
}

/** `events` as one batch of a runner's frames, from `seq` on. */
export function framed(events: readonly unknown[], seq = 1):
    { seq: number; at: number; event: unknown }[] {
  return events.map((event, i) => ({ seq: seq + i, at: 1_800_000_000 + seq + i, event }));
}

/**
 * A run's end with its answer, from `seq`: each engine's last message as its CLI prints it, and
 * its word that it finished (its record's `final_text` and `finished`: Claude Code's assistant
 * text and `result`, pi's own stop, Codex's turn's end, Gemini's `result`), so it is what a run
 * that served its asker posts, whatever its engine. An end with none fails `no_answer`; with no
 * finish, `unfinished`.
 */
export function answeredEnd(seq = 1): { frames: { seq: number; at: number; event: unknown }[];
                                        end: { exit_code: number } } {
  const events = [
    ...claudeAnswer("done"),
    { type: "message_end", message: { role: "assistant", stopReason: "stop",
                                      content: [{ type: "text", text: "done" }] } },
    { type: "item.completed", item: { type: "agent_message", text: "done" } },
    { type: "turn.completed", usage: { input_tokens: 1 } },
    { type: "message", role: "assistant", content: "done" },
    { type: "result", status: "success" }];
  return { frames: framed(events, seq), end: { exit_code: 0 } };
}

/** The run's own MCP binding on the egress host, by its own secret (`bindRun`). */
export function runBinding(r: Binder, start: SandboxStart): Binding {
  return sandboxOf(r, start, { secret: hashed(secretOf(start)) }, start.run);
}

/** The runner's event door for the run, by the runner's secret (`bindRun`). */
export function runnerBinding(r: Binder, start: SandboxStart): Binding {
  return sandboxOf(r, start, runnerOf(start), start.run);
}

/** The runner's sign-in report door, by its secret (`bindSandbox`). */
export function runnerSandbox(r: Binder, start: SandboxStart): Binding {
  return sandboxOf(r, start, runnerOf(start));
}

/**
 * Event `id` from an app bound to the owner's `agent` by a capability URL the owner makes
 * (`hooks/create`), at the object's door as the doors hand it (`inboundAccept`).
 */
export async function inboundEvent(r: Binder & { readonly stub: DurableObjectStub<OwnerDO>;
                                                 readonly session: () => Binding },
                                   agent: string, id: string): Promise<void> {
  const { binding_id: binding } = await r.stub.inboundCreate(r.session(), {
    kind: "capability", agent, route: `h:${"e".repeat(64)}` });
  expect(await r.stub.inboundAccept({ ...r.bind(), control: OPEN_RECORD,
                                      inbound: { binding, revision: 1 } },
                                    { event_id: id, event_at: Math.floor(Date.now() / 1000),
                                      body: new TextEncoder().encode("{}"), headers: {} }))
    .toMatchObject({ state: "admitted" });
}

/** The sandbox's sync agent's binding, by its lease's sync token. */
export function syncOf(r: Binder, start: SandboxStart): Binding {
  return r.bind({ sandbox: { kind: "sync",
                             token: verifyToken(env.ROUTING_KEYRING, "sync",
                                                leaseTokens(start).sync)!.hash,
                             egress: verifyToken(env.ROUTING_KEYRING, "egress",
                                                 leaseTokens(start).egress)!.hash } });
}

/** The recorded start of `run`. */
export async function startOf(stub: DurableObjectStub<OwnerDO>, run: string):
    Promise<SandboxStart> {
  const starts = (await recorder(stub)).starts;
  for (const start of starts) {
    leaseTokens(start);  // each lease's tokens, from the start that opened it
  }
  const found = starts.find((start) => start.run === run);
  if (found === undefined) {
    throw new Error(`the sandbox saw no start of ${run}`);
  }
  return found;
}

let sent = 0;

/**
 * A run of `agent` (its `agent.json` written as `file` first, when given) by the owner, on
 * the binding's control record (`OPEN`'s, the founder's tiers, when it hands none); its
 * receipt and its recorded start.
 */
export async function ownerRun(stub: DurableObjectStub<OwnerDO>, binding: Binding,
                               file?: Record<string, unknown>, agent = "main",
                               extra: Record<string, unknown> = {}):
    Promise<{ run: RunReceipt; start: SandboxStart }> {
  if (file !== undefined) {
    await defineAgent(stub, binding, agent, file);
  }
  const run = await stub.agentSubmit({ ...binding, control: binding.control ?? OPEN_RECORD }, {
    message: "do the thing", client_send_id: `send-${++sent}`, agent_id: agent, ...extra });
  return { run, start: await startOf(stub, run.run_id) };
}
