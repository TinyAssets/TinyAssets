/**
 * A paired device's run's calls at the owner's object (`device-egress.md`): its token is the
 * device's key's beside the run's own secret, and the object resolves the run at that device
 * under its own lease. The key alone reaches no run, the secret alone no run from a sandbox or
 * another device, and a revoke or the run's settle fences both. Its sync is its run's lease's.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { secretOf, sqlIn, until } from "../../ci/workerd";
import type { Binding, SandboxToken } from "../../contract/src/binding";
import { sha256Hex } from "../../contract/src/digest";
import type { SandboxStart } from "../../contract/src/sandbox";
import { SYNC_FENCED } from "../src/files";
import { NOT_DEVICE } from "../src/devices";
import { SANDBOX_ONLY } from "../src/owner-do";
import { RUN_ENDED } from "../src/runs";
import {
  attach, CLAUDE, lanePass, launched, type Link, paired, placedAt, report, submit,
} from "./device-support";
import { gated, type Gated } from "./gateway-support";
import { defineAgent, keyPin, later, ownerPlaces, ownerRun, OPEN_RECORD } from "./runs-support";
import { failure, inFiles } from "./support";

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

/** A sandbox lease's three token hashes, as the launcher mints them. */
const SANDBOX_TOKENS = Object.freeze({ egress: "1".repeat(64), sync: "2".repeat(64),
                                       runner: "3".repeat(64) });

describe("a sandbox's sync", () => {
  it("is fenced by its own lease alone, never by another live one it names", async () => {
    const r = await gated();
    const mine = await inFiles(r.stub, (files, unit) => unit(() =>
      files.leaseAcquire("owner", "sandbox-1", SANDBOX_TOKENS, 1)));
    const theirs = await inFiles(r.stub, (files, unit) => unit(() =>
      files.leaseAcquire("c".repeat(64), "sandbox-2", { egress: "4".repeat(64),
                                                        sync: "5".repeat(64),
                                                        runner: "6".repeat(64) }, 1)));
    const synced = asToken(r, { kind: "sync", token: SANDBOX_TOKENS.sync,
                                egress: SANDBOX_TOKENS.egress });
    expect(await r.stub.fileSyncCommit(synced, { lease_id: mine.lease_id, epoch: mine.epoch,
                                                 ops: [{ op: "mkdir", path: "/workspace/mine",
                                                         base: null }] }))
      .toMatchObject({ outcomes: [{ outcome: "committed" }] });
    expect((await failure(() => r.stub.fileSyncCommit(synced, {
      lease_id: theirs.lease_id, epoch: theirs.epoch,
      ops: [{ op: "mkdir", path: "/workspace/theirs", base: null }] }))).message)
      .toBe(SYNC_FENCED);
  });
});

describe("a device's run's sync", () => {
  it("reads the feed and commits under its run's own lease, at the epoch it names alone",
     async () => {
    const r = await gated();
    const { device, link, start, secret } = await deviceRun(r);
    const synced = asToken(r, token("device_sync", device, secret));
    const lease = { lease_id: start.lease.lease_id, epoch: start.lease.epoch };
    expect(await r.stub.fileChanges(synced, { after: 0, limit: 10 }))
      .toMatchObject({ cursor: expect.any(Number) });
    expect(await r.stub.fileSyncCommit(synced, { ...lease, ops: [
      { op: "mkdir", path: "/workspace/from-desk", base: null }] }))
      .toMatchObject({ outcomes: [{ path: "/workspace/from-desk", outcome: "committed" }] });
    for (const call of [
      () => r.stub.fileSyncCommit(synced, { ...lease, epoch: lease.epoch + 1, ops: [
        { op: "mkdir", path: "/workspace/late", base: null }] }),
      () => r.stub.fileSyncCommit(asToken(r, token("device_sync", device, "c".repeat(64))),
                                  { ...lease, ops: [] }),
      () => r.stub.fileChanges(asToken(r, token("device_sync", device, "c".repeat(64))),
                               { after: 0, limit: 10 })]) {
      expect((await failure(call)).message).toBe(SYNC_FENCED);
    }
    // Another live lease named, a second run's at the same device or the owner's sandbox's:
    // the sync is fenced by its caller's own lease alone, never by any lease that lives.
    const second = await placedAt(r, device, link, "desk");
    const sandbox = await inFiles(r.stub, (files, unit) => unit(() =>
      files.leaseAcquire("owner", "sandbox-1", SANDBOX_TOKENS, 1)));
    const [secondLease] = await sqlIn(r.stub, "SELECT lease_id, epoch FROM runs WHERE id = ?",
                                      second.run.run_id) as { lease_id: string; epoch: number }[];
    for (const named of [secondLease!,
                         { lease_id: sandbox.lease_id, epoch: sandbox.epoch }]) {
      for (const call of [
        () => r.stub.fileSyncCommit(synced, { ...named, ops: [
          { op: "mkdir", path: "/workspace/as-another", base: null }] }),
        // An upload begun or let go under another lease, as its writer: fenced the same way.
        () => r.stub.fileSyncUploadBegin(synced, { ...named, size: 8_000,
                                                   chunks: ["ef".repeat(32)] }),
        () => r.stub.fileSyncUploadChunks(synced, { ...named, intent_id: "a".repeat(32),
                                                    chunks: [] }),
        () => r.stub.fileSyncUploadAbort(synced, { ...named, intent_id: "a".repeat(32) })]) {
        expect((await failure(call)).message).toBe(SYNC_FENCED);
      }
    }
    // A device's run's token (`device`) at the sync doors is refused: each kind reaches its own.
    expect((await failure(() => r.stub.fileChanges(asToken(r, token("device", device, secret)),
                                                   { after: 0, limit: 10 }))).message)
      .toBe(SANDBOX_ONLY);
  });
});

describe("a device's refusal of its run", () => {
  for (const code of ["device_hooks_owed", "engine_not_installed", "agent_missing"]) {
    it(`repeats ${code} as the run's error, and tells the owner in a computer's words`,
       async () => {
      const r = await gated();
      const { device, start, secret } = await deviceRun(r);
      const binding = asRun(r, token("device", device, secret), start.run);
      await r.stub.runEvents(binding, { frames: [{ seq: 1, at: 1_800_000_000,
                                                   event: { type: "ta.refused", code } }],
                                        end: { exit_code: 1 } });
      expect(await r.stub.agentStatus(r.bind(), { run_id: start.run }))
        .toMatchObject({ state: "failed", error: code });
      const told = (await r.stub.noticeList(r.bind())).notices
        .filter((notice) => notice.type === "run_refused").map((notice) => notice.detail);
      expect(told).toEqual([`desk: a run on your computer was refused before its engine ` +
        `started (${code}): the computer could not run it as its report said. The run says why.`]);
    });
  }
});

describe("a device call while a sandbox lease opens", () => {
  it.each(["run", "sign-in"])("keeps the device call open for a sandbox %s", async (caller) => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const file = { engine: "pi", pin: keyPin(connection), scopes: [] };
    await defineAgent(r.stub, r.bind(), "desk", file);
    await defineAgent(r.stub, r.bind(), "box", file);
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { desk: { places: ["device"] }, box: { places: ["sandbox"] } },
    }));
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const run = await submit(r, "desk");
    expect(run.place).toBe(`device:${device}`);
    await until(() => launched(link).includes(run.run_id), "the device run's launch");
    const frame = link.frames.find((one) => one.type === "launch")!;
    const start = frame["start"] as SandboxStart;
    const binding = asToken(r, token("device", device, secretOf(start)));
    const call = await r.stub.egressOpen(binding, {
      run: run.run_id, connection, method: "POST", path: "/v1/messages", bytes_hint: 120,
    });
    if (!call.ok) throw new Error(call.code);
    if (caller === "run") {
      const { run: sandbox } = await ownerRun(r.stub, r.bind(), undefined, "box");
      expect(sandbox.place).toBe("sandbox");
    } else {
      await r.stub.signinStart(r.bind({ control: OPEN_RECORD }), { engine: "claude-code" });
    }
    expect(await r.sql("SELECT ended FROM egress_reservations WHERE id = ?", call.reservation))
      .toEqual([{ ended: null }]);
    expect(await r.stub.egressBeat(binding, { reservation: call.reservation })).toEqual({ beat: true });
    await r.stub.runEvents(asRun(r, token("device", device, secretOf(start)), run.run_id),
                           { frames: [], end: { exit_code: 0 } });
    expect(await r.sql("SELECT ended FROM egress_reservations WHERE id = ?", call.reservation))
      .toEqual([{ ended: "run" }]);
  });
});
