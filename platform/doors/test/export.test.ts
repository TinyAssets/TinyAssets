/**
 * The owner export at the owner surface (`app.ts`, `owner/src/export.ts`):
 * newline-delimited JSON for the owner's own app in its session, and no outside credential
 * reaches it.
 */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { headerLine } from "../../contract/src/export-header";
import { OUTSIDE_CREDENTIAL } from "../src/app";
import { readExport } from "./export-stream";
import { mintKeyFor } from "./keys";
import {
  appPost, connect, crossed, OPEN, registerClient, serveFirstPartyDocument, setControl, signInApp,
} from "./support";

function owner(): string {
  return `user_${crypto.randomUUID().replace(/-/g, "")}`;
}

let restore = () => {};
beforeEach(async () => {
  await setControl(OPEN);
  restore();
  restore = serveFirstPartyDocument();
});

describe("the owner export door", () => {
  it("streams the owner's whole export, header to end, in its session", async () => {
    const who = owner();
    const app = await signInApp({ owner: who });
    const { header, lines } = await readExport(app.access_token, app.session);
    expect(header.owner).toBe(who);
    expect(lines).toContainEqual({
      t: "row", table: "object_owner", row: { only: 1, owner: who },
    });
    expect(lines.at(-1)).toMatchObject({ t: "end" });
    expect(lines.some((line) => line.t === "row" && line.table === "owner_sessions")).toBe(false);
  });

  it("the export reader refuses an error response as completion", async () => {
    const app = await signInApp({ owner: owner() });
    await expect(readExport(app.access_token, null)).rejects.toThrow("export: 403");
  });

  it("the export reader rejects a stream ending on a header", async () => {
    const who = owner();
    const app = await signInApp({ owner: who });
    await env.OWNER_GATE.arm({ method: "ownerExport", name: who, answer: {
      lines: [JSON.stringify(headerLine({
        schema: 1, owner: who, at: 1, gen: "ab".repeat(8), s: 5,
      }))], next: null, export_id: "ab".repeat(16) } });
    await expect(readExport(app.access_token, app.session)).rejects.toThrow("end");
  });

  it("the export reader rejects an end without a header", async () => {
    const who = owner();
    const app = await signInApp({ owner: who });
    await env.OWNER_GATE.arm({ method: "ownerExport", name: who, answer: {
      lines: [JSON.stringify({ t: "end", at: Date.now(), seq: 0 })],
      next: null, export_id: "ab".repeat(16) } });
    await expect(readExport(app.access_token, app.session)).rejects.toThrow("header");
  });

  const gone = (seq: number) => ({
    t: "gone", table: "file_chunks", key: [String(seq).repeat(64)], seq,
  });
  const chunk = { t: "chunk", sha256: "ab".repeat(32), size: 1 };
  const empty = { at: 2, seq: 4 };
  // A segment keeps the last change per key, so earlier seqs can be absent.
  it.each([
    ["missing log", [], { at: 2, seq: 5 }, false],
    ["short log", [gone(7)], { at: 2, seq: 8 }, false],
    ["reversal", [gone(7), gone(6)], { at: 2, seq: 6 }, false],
    ["duplicate", [gone(5), gone(5)], { at: 2, seq: 5 }, false],
    ["before start", [gone(4)], empty, false],
    ["chunk as change", [{ ...chunk, seq: 5 }], { at: 2, seq: 5 }, false],
    ["unsequenced deletion", [{ ...gone(5), seq: undefined }], empty, false],
    ["missing time", [], { seq: 4 }, false],
    ["fractional time", [], { ...empty, at: 2.5 }, false],
    ["empty log", [chunk], empty, true],
    ["first change", [gone(5)], { at: 2, seq: 5 }, true],
    ["compacted log", [gone(7)], { at: 2, seq: 7 }, true],
  ] as const)("checks the export cutoff: %s", async (_name, changes, end, complete) => {
    const who = owner();
    const app = await signInApp({ owner: who });
    const lines = [JSON.stringify(headerLine({
      schema: 1, owner: who, at: 1, gen: "ab".repeat(8), s: 5,
    }))];
    for (const line of changes) {
      lines.push(JSON.stringify(line));
    }
    lines.push(JSON.stringify({ t: "end", ...end }));
    await env.OWNER_GATE.arm({ method: "ownerExport", name: who, answer: {
      lines, next: null, export_id: "cd".repeat(16) } });
    const reading = readExport(app.access_token, app.session);
    if (complete) {
      expect((await reading).lines.at(-1)).toEqual({ t: "end", ...end });
    } else {
      await expect(reading).rejects.toThrow("cutoff");
    }
  });

  it.each([false, true])("resumes pending pages on one export (switched=%s)", async (switched) => {
    const who = owner();
    const app = await signInApp({ owner: who });
    const id = "ab".repeat(16);
    const header = headerLine({ schema: 1, owner: who, at: 1, gen: "ab".repeat(8), s: 5 });
    const row = { t: "row", table: "object_owner", row: { only: 1, owner: who } };
    const end = { t: "end", at: 2, seq: 7 };
    const page = (lines: unknown[], next: string | null, export_id = id) =>
      env.OWNER_GATE.arm({ method: "ownerExport", name: who, answer: {
        lines: lines.map((line) => JSON.stringify(line)), next, pending: !lines.length, export_id,
      } });
    await page([header, row], "second");
    await page([chunk], "log");
    await page([], "log");
    await page([gone(7)], "last", switched ? "cd".repeat(16) : id);
    await page([], "last");
    await page([end], null);
    const reading = readExport(app.access_token, app.session);
    if (switched) {
      await expect(reading).rejects.toThrow("export ID");
      return;
    }
    expect((await reading).lines).toEqual([header, row, chunk, gone(7), end]);
    expect((await crossed(who, "ownerExport")).map((call) => call.request)).toEqual([
      {}, ...["second", "log", "log", "last", "last"].map((cursor) => ({ cursor, export_id: id })),
    ]);
  });

  it.each(["header", "end"])("rejects an extra %s across a pending export", async (extra) => {
    const who = owner();
    const app = await signInApp({ owner: who });
    const header = JSON.stringify(headerLine({
      schema: 1, owner: who, at: 1, gen: "ab".repeat(8), s: 1,
    }));
    const end = JSON.stringify({ t: "end", at: 2, seq: 0 });
    const page = (lines: string[], next: string | null, pending = false) =>
      env.OWNER_GATE.arm({ method: "ownerExport", name: who, answer: {
        lines, next, pending, export_id: "cd".repeat(16) } });
    await page([header], "next");
    await page([], "next", true);
    await page([extra === "header" ? header : end, end], null);
    await expect(readExport(app.access_token, app.session)).rejects.toThrow(extra);
  });

  it("refuses a request without the owner's session, and any outside credential", async () => {
    const who = owner();
    const app = await signInApp({ owner: who });
    expect((await appPost("export", app.access_token, null, {})).status).toBe(403);
    expect((await appPost("export", app.access_token, app.session, { cursor: null, more: 1 }))
      .status).toBe(400);
    const { key } = await mintKeyFor(who);
    const keyed = await appPost("export", key, null, {});
    expect([keyed.status, await keyed.json()]).toEqual([403, { error: OUTSIDE_CREDENTIAL }]);
    const mcp = await connect(await registerClient(), { owner: who });
    const client = await appPost("export", mcp.access_token, null, {});
    expect([client.status, await client.json()]).toEqual([403, { error: OUTSIDE_CREDENTIAL }]);
  });

  it("answers the owner's storage, used and left, at the owner surface", async () => {
    const app = await signInApp({ owner: owner() });
    const response = await appPost("storage", app.access_token, app.session, {});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      used_bytes: 0, breakdown: { files: 0, messages: 0, collections: 0 } });
  });
});
