/**
 * The owner object's door table (`contract/doors.json`, read by `src/doors.ts`): every row
 * whole and of known parts, so the doors' tool table and the object's runner read it alone.
 * A row with no argument schema, an unknown class or capability, a runner's step (the
 * owner's, `owner/doors.json`, held by `owner/guards/doors.test.ts`), a tool missing a hint,
 * a tool named twice, a door named twice, one named as RPC reserves, or a stop (`stop`) not
 * true or on a door that takes no binding or no request is refused when the object's class
 * loads, and here.
 *
 * And the door classes the spec names (`owner-object/spec.md`, admission): a billing
 * suspension refuses only `work`, an abuse suspension every door.
 */
import { describe, expect, it } from "vitest";

import raw from "../doors.json" with { type: "json" };
import {
  type Args, argsSchema, doorProblems, doorRow, doorTable, requestFields, requestFor, toolTable,
} from "../src/doors";
import * as LIMITS from "../src/limits";
import { CLIENT_WAIT_MS, RUN_WAIT_MS, SLOT_WAIT_MS } from "../src/limits";
import { methodsSaid } from "../src/wake-records";

/** What `act` threw: a refusal, or a test failure when it threw nothing. */
function refusalOf(act: () => unknown): Error & { code?: string } {
  try {
    act();
  } catch (error) {
    return error as Error & { code?: string };
  }
  throw new Error("nothing was refused");
}

const row = (name: string): Record<string, unknown> =>
  ({ ...(raw.doors.find((each) => each.door === name) as Record<string, unknown>) });
const changed = (name: string, change: Record<string, unknown>) =>
  raw.doors.map((each) => each.door === name ? { ...row(name), ...change } : each);
const without = (name: string, key: string) =>
  raw.doors.map((each) => {
    if (each.door !== name) {
      return each;
    }
    const { [key]: _gone, ...rest } = row(name);
    return rest;
  });

describe("the door table", () => {
  it("holds every row whole", () => {
    expect(doorProblems(raw.doors)).toEqual([]);
    expect(doorTable().length).toBe(raw.doors.length);
    expect(doorTable().length).toBeGreaterThan(100);
    // Frozen whole: no module can change a row for the isolate.
    const fileStat = doorRow("fileStat");
    expect([Object.isFrozen(doorTable()), Object.isFrozen(fileStat),
            Object.isFrozen(fileStat.tool), Object.isFrozen(fileStat.args)])
      .toEqual([true, true, true, true]);
  });

  it.each([
    ["a row without an argument schema", without("fileStat", "args")],
    ["a field that is not a schema", changed("fileStat", { args: {
      refused: "invalid file request", required: { path: "a path" }, optional: {} } })],
    ["arguments with no refusal", changed("fileStat", { args: { required: {}, optional: {} } })],
    ["a field both required and optional", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "string" } },
      optional: { path: { type: "string" } } } })],
    ["no capability", without("fileStat", "capability")],
    ["an unknown capability", changed("fileStat", { capability: "read_everything" })],
    ["a door a name RPC reserves", changed("fileStat", { door: "alarm" })],
    ["a door class past the five", changed("fileStat", { class: "write" })],
    ["a door of no class that binds", changed("keyList", { class: null })],
    ["a class on a door that takes no binding", changed("sandboxRung", { class: "work" })],
    ["a tool missing a hint", changed("fileStat", { tool: { name: "file_stat", title: "x",
      description: "x", readOnlyHint: true, destructiveHint: false, idempotentHint: true } })],
    ["a tool on a loose door", changed("egressReserve", { tool: { name: "egress",
      title: "x", description: "x", readOnlyHint: false, destructiveHint: true,
      idempotentHint: false, openWorldHint: false } })],
    ["a tool named twice", changed("fileUsage", { tool: { ...(row("fileStat")["tool"] as object) } })],
    ["a door named twice", [...raw.doors, row("fileStat")]],
    ["a key of no part", changed("fileStat", { owner: "alice" })],
    ["a runner's step, the owner's", changed("fileStat", { gate: "door" })],
    ["a stop that is not true", changed("codeRun", { stop: false })],
    ["a stop on a door that takes no binding", changed("sandboxRung", { stop: true })],
    ["a stop on a door that takes no request", changed("keyList", { stop: true })],
    ["a dropped door with its tool", changed("fileStat", { dropped: true })],
    ["a dropped door marked other than true", changed("keyList", { dropped: false })],
    ["a dropped field it still lists", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "string" } }, optional: {}, dropped: ["path"] } })],
    ["dropped fields not a list", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "string" } }, optional: {}, dropped: "etag" } })],
    ["a field's schema past its type", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "string", enum: ["/a"] } }, optional: {} } })],
    ["a field's type no field type", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "text" } }, optional: {} } })],
    ["a field whose schema names no type", changed("fileStat", { args: {
      refused: "x", required: { path: {} }, optional: {} } })],
    ["a tool's field of bytes", changed("fileStat", { args: {
      refused: "x", required: { path: { type: ["string", "bytes"] } }, optional: {} } })],
    ["a tool's outside field of bytes", changed("fileWrite", { args: {
      owner: (row("fileWrite")["args"] as Record<string, unknown>)["owner"],
      outside: { refused: "x", required: { content: { type: "bytes" } }, optional: {} } } })],
    ["a dropped type its schema names", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "string" } }, optional: {},
      droppedTypes: { path: ["string"] } } })],
    ["a dropped type of a field it lists not", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "string" } }, optional: {},
      droppedTypes: { etag: ["integer"] } } })],
    ["a tool's field of a stream", changed("fileStat", { args: {
      refused: "x", required: { path: { type: "stream" } }, optional: {} } })],
    ["an answer with no field list", changed("tierRead", { answer: { required: {} } })],
    ["an answer of no field", changed("tierRead", { answer: { required: {}, optional: {} } })],
    ["an answer key of no part", changed("tierRead", { answer: {
      required: { tier: { type: "string" } }, optional: {}, always: ["tier"] } })],
    ["an answer field whose schema names no type", changed("tierRead", { answer: {
      required: { tier: {} }, optional: {} } })],
    ["an answer field's schema past its type", changed("tierRead", { answer: {
      required: { tier: { type: "string", enum: ["free"] } }, optional: {} } })],
    ["an answer field both required and optional", changed("tierRead", { answer: {
      required: { tier: { type: "string" } }, optional: { tier: { type: "string" } } } })],
    ["an answer's nullable other than true", changed("tierRead", { answer: {
      required: { tier: { type: "string" } }, optional: {}, nullable: false } })],
    ["an unread answer field it answers not", changed("tierRead", { answer: {
      required: { tier: { type: "string" } }, optional: {}, unread: ["plan"] } })],
  ])("refuses %s", (_what, rows) => {
    expect(doorProblems(rows)).not.toEqual([]);
  });

  it("takes a dropped door, and a dropped field, which it takes and leaves out", () => {
    expect(doorProblems(changed("keyList", { dropped: true }))).toEqual([]);
    const args = { refused: "invalid file request", required: { path: { type: "string" } },
                   optional: {}, dropped: ["etag"] } as const;
    expect(doorProblems(changed("fileStat", { args }))).toEqual([]);
    expect(requestFields(args, { path: "/a", etag: "e1" })).toEqual({ path: "/a" });
    expect(requestFields(args, { path: "/a" })).toEqual({ path: "/a" });
    expect(() => requestFields(args, { path: "/a", other: 1 })).toThrow("invalid file request");
    // Its tool lists it no more.
    expect(argsSchema(args)).toEqual({ type: "object", properties: { path: { type: "string" } },
                                       required: ["path"], additionalProperties: false });
    // A dropped type, which the owner takes and its tool serves no more.
    const typed = { refused: "invalid file request", required: { path: { type: "string" } },
                    optional: {}, droppedTypes: { path: ["integer", "null"] } } as const;
    expect(doorProblems(changed("fileStat", { args: typed }))).toEqual([]);
    expect(argsSchema(typed)["properties"]).toEqual({ path: { type: "string" } });
  });

  it("takes an answer as the doors read it: its fields, null, and the ones they read no more",
     () => {
    const answer = { required: { tier: { type: "string" } }, optional: {
      ended: { type: "stream" }, inline: { type: ["bytes", "null"] } } };
    expect(doorProblems(changed("tierRead", { answer }))).toEqual([]);
    expect(doorProblems(changed("tierRead", { answer: { ...answer, nullable: true,
                                                        unread: ["tier"] } }))).toEqual([]);
    expect(doorRow("tierRead").answer).toEqual(
      { required: { tier: { type: "string" } }, optional: {} });
  });

  it("takes each field only as a type its schema names, or its dropped types", () => {
    const args = {
      refused: "invalid file request",
      required: { path: { type: "string" }, at: { type: "number" } },
      optional: { etag: { type: ["string", "null"] }, body: { type: "bytes" },
                  more: { type: "object" }, list: { type: "array" } },
      droppedTypes: { path: ["integer"] },
    } as const;
    const taken = { path: "/a", at: 2, etag: null, body: new Uint8Array([1]), more: {}, list: [] };
    expect(requestFields(args, taken)).toEqual(taken);
    // A whole number is a number; a type it dropped is still taken.
    expect(requestFields(args, { path: 7, at: 2.5 })).toEqual({ path: 7, at: 2.5 });
    for (const [field, value] of [["path", true], ["path", 1.5], ["at", "2"], ["at", Infinity],
                                  ["etag", 1], ["body", "AQ=="], ["more", []],
                                  ["more", new Date(0)], ["list", {}]] as const) {
      expect(() => requestFields(args, { path: "/a", at: 1, [field]: value }), field)
        .toThrow(field === "path" ? "invalid file request: path is a string"
          : field === "etag" ? "etag is a string or null" : `invalid file request: ${field} is`);
    }
    // An undefined field, where its row takes one, is its module's to read.
    expect(requestFields({ ...args, undefinedAllowed: true }, { path: "/a", at: 1,
                                                                 etag: undefined }))
      .toEqual({ path: "/a", at: 1, etag: undefined });
  });

  it("reads a cursor field by one rule: none as left out, a string the door's, any other " +
     "value refused by name with what to send", () => {
    const args = { refused: "invalid ledger request", required: { limit: { type: "integer" } },
                   optional: { after: { type: "string" } }, cursors: ["after"] } as const;
    expect(doorProblems(changed("inboxDigest", { args }))).toEqual([]);
    // What a client holding the tool's schema from before its cursor was opaque sends first
    // (an integer, 0 at first), and what a model sends for none: each read from the start.
    for (const none of [0, "0", "", null]) {
      expect(requestFields(args, { limit: 5, after: none }), String(none)).toEqual({ limit: 5 });
    }
    expect(requestFields(args, { limit: 5, after: "c0ffee" })).toEqual({ limit: 5,
                                                                        after: "c0ffee" });
    for (const value of [7, -1, 0.5, true, {}, []]) {
      expect(refusalOf(() => requestFields(args, { limit: 5, after: value })), String(value))
        .toMatchObject({ code: "cursor_invalid", message: "cursor_invalid: after is not a " +
          "cursor an answer gave. Leave after out to read from the start, then pass back, as " +
          "it was, the cursor the last answer gave" });
    }
    // Its tool serves the string alone: none is never offered.
    expect(argsSchema(args)["properties"]).toEqual({ limit: { type: "integer" },
                                                     after: { type: "string" } });
    for (const cursors of [[], ["limit"], ["before"], ["after", "after"], "after"]) {
      expect(doorProblems(changed("inboxDigest", { args: { ...args, cursors } })),
             JSON.stringify(cursors)).toEqual(["inboxDigest: cursors that are not a list of " +
                                              "its optional string fields"]);
    }
    expect(doorProblems(changed("inboxDigest", { args: { ...args, optional: {
      after: { type: ["string", "null"] } } } }))).not.toEqual([]);
  });

  it("names the field a request is refused for, and the fields it takes", () => {
    const args = { refused: "invalid collection request",
                   required: { collection: { type: "string" }, row_id: { type: "string" } },
                   optional: { before: { type: "string" } } } as const;
    const takes = "; its fields are collection, row_id, before";
    for (const [request, fault] of [
      [{ collection: "board", row_id: "r", before_revision: 3 },
       "before_revision is not one of its fields"],
      [{ collection: "board" }, "row_id is required"],
      [{ collection: "board", row_id: "r", before: undefined },
       "before is undefined: send a value, or leave it out"],
      [[], "the arguments are an object"],
    ] as const) {
      expect(refusalOf(() => requestFields(args, request)), fault).toMatchObject({
        code: "invalid", message: `invalid collection request: ${fault}${takes}` });
    }
    expect(refusalOf(() => requestFields({ refused: "invalid key request", required: {},
                                           optional: {} }, { key: 1 })).message)
      .toBe("invalid key request: key is not one of its fields; it takes no fields");
  });

  it("hands a door that takes no request nothing, and refuses a field sent to it", () => {
    const usage = doorRow("fileUsage");
    for (const none of [undefined, null, {}]) {
      expect(requestFor(usage, none), String(none)).toBeUndefined();
    }
    for (const [request, fault] of [[{ path: "/workspace/a" }, "path is not one of its fields"],
                                    [["/workspace/a"], "the arguments are an object"]] as const) {
      expect(refusalOf(() => requestFor(usage, request))).toMatchObject({ code: "invalid",
        message: `invalid request: ${fault}; it takes no fields` });
    }
    const stat = doorRow("fileStat");
    expect(requestFor(stat, { path: "/a", x: 1 })).toEqual({ path: "/a", x: 1 });
  });

  it("serves a tool by who asks the outside fields, the owner's its own", () => {
    const write = doorRow("fileWrite");
    const args = write.args as { owner: Args; outside: Args };
    expect(argsSchema(write.args)).toEqual(argsSchema(args.outside));
    expect(() => requestFields(args.outside, { path: "/a", expected_etag: null, content: "" }))
      .toThrow("invalid file request: expected_etag is a string");
    expect(requestFields(args.owner, { path: "/a", expected_etag: null,
                                       content: new Uint8Array([1]) }))
      .toHaveProperty("expected_etag", null);
  });

  it("serves each tool its door's tool, capability and arguments, each name it spells filled",
     () => {
    // The row as written, each `{NAME}` in it the contract limit of that name, or the delivery
    // methods as the wake records say them.
    const texts: Readonly<Record<string, unknown>> = { ...LIMITS,
                                                       DELIVERY_METHODS: methodsSaid() };
    const filled = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(
      /\{([A-Z][A-Z0-9_]*)\}/g, (_, name: string) => String(texts[name])));
    for (const { door: name, capability, input, ...tool } of toolTable()) {
      const door = doorRow(name);
      expect(capability).toBe(door.capability);
      expect(input).toEqual(filled(argsSchema(door.args)));
      expect(tool).toEqual(filled(door.tool));
      expect(JSON.stringify({ input, tool })).not.toMatch(/\{[A-Z][A-Z0-9_]*\}/);
    }
  });

  it("tells clients the run wait the owner holds a run door to", () => {
    const converse = toolTable().find((tool) => tool.door === "agentSubmit")!;
    const fields = converse.input["properties"] as Record<string, { description: string }>;
    expect(fields["wait_ms"]!.description).toMatch(new RegExp(`at most ${RUN_WAIT_MS}$`));
  });

  it("answers a run door's longest hold while the shortest client still waits", () => {
    // A call may wait for its pool units, then for its run; a third of the client's wait is
    // left for the doors' own path and the network.
    expect(SLOT_WAIT_MS + RUN_WAIT_MS).toBeLessThanOrEqual(CLIENT_WAIT_MS * 2 / 3);
  });

  it("refuses a row naming a limit the contract has not", () => {
    const tool = { ...row("agentSubmit")["tool"] as Record<string, unknown>,
                   description: "Waits at most {NO_SUCH_LIMIT} ms" };
    expect(doorProblems(changed("agentSubmit", { tool })))
      .toEqual(["agentSubmit: a {NO_SUCH_LIMIT}, which names no limit of the contract's nor " +
                "a text the records make"]);
  });

  it("classes each door as admission reads it", () => {
    const classOf = (name: string) => doorRow(name).class;
    // The work a billing suspension refuses, and some of what it leaves.
    for (const door of ["fileWrite", "fileUploadBegin", "collectionWrite", "policyWrite",
                        "roomPost", "agentSubmit", "agentRun"]) {
      expect(classOf(door), door).toBe("work");
    }
    for (const door of ["fileRead", "policyRead", "sessionOpen", "mailboxRead", "agentStatus",
                        "socketTicket"]) {
      expect(classOf(door), door).toBe("read");
    }
    // A cancel, a revoke and the runner's report reduce: a settle lowers what runs.
    for (const door of ["grantRevoke", "fileRemove", "deleteAgent", "agentCancel", "runEvents",
                        "socketsEnd"]) {
      expect(classOf(door), door).toBe("reduce");
    }
  });
});
