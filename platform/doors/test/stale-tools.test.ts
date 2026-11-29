/**
 * A client holding an older tool list than the doors serve (claude.ai and ChatGPT keep the
 * list they read, per connector or per conversation: `docs/decisions/untangle-2026-11/
 * stage-batch-4.md`), over `/mcp` as the founder's stage chat met it. The basic steps take any
 * shape a list the doors once served gave it: a cursor a schema from before #5822 sent as the
 * integer 0 reads from the start, as do the empty values a model sends for none. A cursor no
 * answer gave is refused saying what to send, and no refusal says it is final.
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  answerOf, connect, legacyTool, OPEN, registerAgent, registerClient, setControl,
} from "./support";

function owner(): string {
  return `user_${crypto.randomUUID().replace(/-/g, "")}`;
}

/** A digest's or a list's page. */
interface Page {
  readonly cursor: string;
  readonly rows: unknown[];
}

/** What follows a refusal of a call to correct: never that it is final. */
const CORRECT = "Correct the call as this says, then make it again: the same call is refused " +
  "again.";

beforeEach(async () => {
  await setControl(OPEN);
});

describe("a client holding an older tool list", () => {
  it("reads its inbox, the board and a collection from the start with the cursor an older " +
     "schema sent, then on from the cursor an answer gave", async () => {
    const alice = owner();
    const tokens = await connect(await registerClient(), { owner: alice });
    await registerAgent(tokens, alice, "pull");
    const token = tokens.access_token;
    // Each tool's page: its rows, and the cursor an answer gave (minted afresh each read).
    const rooms = (answer: Record<string, unknown>) => answer["rooms"] as Page;
    const own = (answer: Record<string, unknown>) => answer as unknown as Page;
    for (const [tool, args, page] of [
      ["inbox_digest", { limit: 10 }, rooms],
      ["board_digest", { limit: 10 }, own],
      ["collection_list", { collection: "board", limit: 10 }, own],
    ] as const) {
      const fresh = page(answerOf(await legacyTool(token, tool, args)));
      for (const none of [0, "0", "", null]) {
        const read = await legacyTool(token, tool, { ...args, after: none });
        expect(read.isError, `${tool} after ${String(none)}`).toBeFalsy();
        expect(page(answerOf(read)).rows).toEqual(fresh.rows);
      }
      const on = await legacyTool(token, tool, { ...args, after: fresh.cursor });
      expect(on.isError, tool).toBeFalsy();
      for (const made of [7, "17", "0".repeat(64)]) {
        const refused = await legacyTool(token, tool, { ...args, after: made });
        expect(refused, `${tool} after ${String(made)}`).toEqual({ isError: true, content: [{
          type: "text", text: "cursor_invalid: after is not a cursor an answer gave. Leave " +
            "after out to read from the start, then pass back, as it was, the cursor the last " +
            `answer gave\n${CORRECT}` }] });
      }
    }
  });

  it("is told the field a call is refused for and the fields it takes, and to correct it",
     async () => {
    const alice = owner();
    const tokens = await connect(await registerClient(), { owner: alice });
    await registerAgent(tokens, alice, "pull");
    // A collection_history paged as its list before #5822 paged it, by before_revision.
    const refused = await legacyTool(tokens.access_token, "collection_history", {
      collection: "board", row_id: "t1", before_revision: 3 });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toMatch(new RegExp("^invalid collection request: " +
      "before_revision is not one of its fields; its fields are collection, row_id, [^\\n]*" +
      `before[^\\n]*\\n${CORRECT.replace(/[.:]/g, "\\$&")}$`));
  });

  it("is refused a field sent to a tool that takes none, never answered as if it took one",
     async () => {
    const tokens = await connect(await registerClient(), { owner: owner() });
    for (const none of [{}, undefined]) {
      expect((await legacyTool(tokens.access_token, "file_usage", none)).isError,
             String(none)).toBeFalsy();
    }
    // A path would read as one file's usage; the tool answers only the whole account's.
    for (const args of [{ path: "/workspace/a" }, { path: "/workspace/a", dir: "/" }]) {
      expect(await legacyTool(tokens.access_token, "file_usage", args), JSON.stringify(args))
        .toEqual({ isError: true, content: [{ type: "text", text: "invalid request: path is " +
          `not one of its fields; it takes no fields\n${CORRECT}` }] });
    }
  });
});
