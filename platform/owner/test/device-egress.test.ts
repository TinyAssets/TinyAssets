/**
 * A paired device's run's calls at the owner's object (`device-egress.md`): its token is the
 * device's key's beside the run's own secret, and the object resolves the run at that device
 * under its own lease. The key alone reaches no run, the secret alone no run from a sandbox or
 * another device, and a revoke or the run's settle fences both. Its sync is its run's lease's.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { secretOf } from "../../ci/workerd";
import type { Binding, SandboxToken } from "../../contract/src/binding";
import { sha256Hex } from "../../contract/src/digest";
import type { SandboxStart } from "../../contract/src/sandbox";
import { SYNC_FENCED } from "../src/files";
import { NOT_DEVICE } from "../src/devices";
import { SANDBOX_ONLY } from "../src/owner-do";
import { RUN_ENDED } from "../src/runs";
import { attach, CLAUDE, lanePass, type Link, paired, placedAt, report } from "./device-support";
import { gated, type Gated } from "./gateway-support";
import { defineAgent, later, ownerPlaces } from "./runs-support";
import { failure } from "./support";

afterEach(() => {
  vi.useRealTimers();
});

/** What the doors' directory holds of the device's key: its secret's SHA-256, any 64 hex. */
const KEY_HASH = "b".repeat(64);

/** A run of `desk` placed at a paired, reported device: its start, as its launch carried it. */
async function deviceRun(r: Gated): Promise<{ device: string; link: Link; start: SandboxStart;
                                             secret: string }> {
  await defineAgent(r.stub, r.bind(), "desk", { ...CLAUDE, scopes: ["read_files"] });
  await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
                                                     agents: { desk: { places: ["device"] } } }));
  const device = await paired(r);
  const link = await attach(r, device);
  await report(r, device, link);
  const { run } = await placedAt(r, device, link, "desk");
  const start = link.frames.find((frame) => frame.type === "launch"
    && (frame["start"] as SandboxStart).run === run.run_id)!["start"] as SandboxStart;
  return { device, link, start, secret: secretOf(start) };
}

/** A device's run's token of `kind`, as the doors make it from its key and its secret. */
function token(kind: "device" | "device_sync", device: string, secret: string): SandboxToken {
  return { kind, device, token: KEY_HASH, secret: sha256Hex(secret) } as SandboxToken;
}

function owned(r: Gated): Pick<Binding, "owner" | "caller" | "origin"> {
  const { owner } = r.bind();
  return { owner, caller: owner, origin: null };
}

/** A run's call at its own doors (MCP, events, decide) by `sandbox`. */
function asRun(r: Gated, sandbox: SandboxToken, run: string): Binding {
  return { ...owned(r), sandbox, run } as Binding;
}

/** A call at the sync doors, or the egress doors, by `sandbox`. */
function asToken(r: Gated, sandbox: SandboxToken): Binding {
  return { ...owned(r), sandbox } as Binding;
}

describe("a device's run's calls", () => {
  it("reach its own doors by the device's key beside its secret, held to its grant", async () => {
    const r = await gated();
    const { device, start, secret } = await deviceRun(r);
    const binding = asRun(r, token("device", device, secret), start.run);
    expect(await r.stub.fileStat(binding, { path: "/workspace" }))
      .toMatchObject({ entry: { path: "/workspace" } });
    // Held to its grant: its agent reads files and writes none.
    expect((await failure(() => r.stub.fileMkdir(binding, { path: "/workspace/x",
                                                             expected_etag: null })))
      .message).toContain("not granted");
    // Its events renew it, and an away one's bring it back.
    later();
    await lanePass(r);
    expect((await r.stub.agentStatus(r.bind(), { run_id: start.run }))).toMatchObject({
      state: "away" });
    await r.stub.runEvents(binding, { frames: [] });
    expect((await r.stub.agentStatus(r.bind(), { run_id: start.run }))).toMatchObject({
      state: "running" });
    await r.stub.runEvents(binding, { frames: [], end: { exit_code: 0 } });
    expect((await r.stub.agentStatus(r.bind(), { run_id: start.run }))).toMatchObject({
      state: "succeeded" });
    // Settled, its grant is gone: the key and the secret together reach nothing.
    expect((await failure(() => r.stub.fileStat(binding, { path: "/workspace" }))).message)
      .toBe(RUN_ENDED);
  });

  it("reach nothing by the key with another run's secret, the secret at another device or " +
     "from a sandbox, or after the device's revoke", async () => {
    const r = await gated();
    const { device, start, secret } = await deviceRun(r);
    const other = await paired(r, "Other");
    for (const binding of [
      asRun(r, token("device", device, "c".repeat(64)), start.run),
      asRun(r, token("device", other, secret), start.run),
      asRun(r, { kind: "egress", token: "d".repeat(64), generation: 1,
                 secret: sha256Hex(secret) }, start.run),
    ]) {
      expect((await failure(() => r.stub.fileStat(binding, { path: "/workspace" }))).message)
        .toBe(RUN_ENDED);
    }
    // The key alone is no token at all: every device's token carries a run's secret.
    expect((await failure(() => r.stub.fileStat(
      { ...owned(r), sandbox: { kind: "device", device, token: KEY_HASH }, run: start.run } as
        Binding, { path: "/workspace" }))).message).toBe("invalid sandbox binding");
    await r.stub.deviceRevoke(r.bind(), { device_id: device });
    expect((await failure(() => r.stub.fileStat(asRun(r, token("device", device, secret),
                                                      start.run), { path: "/workspace" })))
      .message).toBe(NOT_DEVICE);
  });
});

describe("a device's run's sync", () => {
  it("reads the feed and commits under its run's own lease, at the epoch it names alone",
     async () => {
    const r = await gated();
    const { device, start, secret } = await deviceRun(r);
    const synced = asToken(r, token("device_sync", device, secret));
    const lease = { lease_id: start.lease.lease_id, epoch: start.lease.epoch };
    expect(await r.stub.fileChanges(synced, { after: 0, limit: 10 }))
      .toMatchObject({ cursor: expect.any(Number) });
    expect(await r.stub.fileSyncCommit(synced, { ...lease, ops: [
      { op: "mkdir", path: "/workspace/from-desk", base: null }] }))
      .toMatchObject({ outcomes: [{ path: "/workspace/from-desk", outcome: "committed" }] });
    for (const call of [
      () => r.stub.fileSyncCommit(synced, { ...lease, epoch: lease.epoch + 1, ops: [] }),
      () => r.stub.fileSyncCommit(asToken(r, token("device_sync", device, "c".repeat(64))),
                                  { ...lease, ops: [] }),
      () => r.stub.fileChanges(asToken(r, token("device_sync", device, "c".repeat(64))),
                               { after: 0, limit: 10 })]) {
      expect((await failure(call)).message).toBe(SYNC_FENCED);
    }
    // A device's run's token (`device`) at the sync doors is refused: each kind reaches its own.
    expect((await failure(() => r.stub.fileChanges(asToken(r, token("device", device, secret)),
                                                   { after: 0, limit: 10 }))).message)
      .toBe(SANDBOX_ONLY);
  });
});
