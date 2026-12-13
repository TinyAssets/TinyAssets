/**
 * The external tool table: one tool per outside-callable owner door, every hint explicit
 * and right, and never the model's own.
 *
 * A tool is its door's row of the owner's door table (`contract/doors.json`), so its
 * capability and its arguments are its door's by construction. Every tool is confined to the
 * owner's own account, so none is open world. That each tool's door is one an outside
 * client's call reaches, and each such door has a tool or is owed one, is the owner's guard
 * (`owner/guards/doors.test.ts`): who a door takes is its steps' (`owner/doors.json`).
 *
 * And the profiles (`profiles.json`): each lists exactly its tools, table tools in
 * the table's order; `code`, a generic executor, never in the directory's. What the doors
 * tell an agent of the tools is the doors' own guard (`doors/guards/definition.test.ts`).
 */
import { describe, expect, it } from "vitest";

import profiles from "../profiles.json" with { type: "json" };
import {
  CLIENT_PROFILES, DEFAULT_PROFILE, doorTable, profileNames, type Tool, toolNames, toolTable,
} from "../src/doors";
import { admittedMethods, methodsSaid, wakeKinds } from "../src/wake-records";

/**
 * The mailbox tools, which a run never holds: its mail is its input, and its
 * agent's mailbox holds every authority's mail; `inbox_digest`'s mail part is a mailbox read.
 */
const MAILBOX_TOOLS: readonly string[] = Object.freeze(["mailbox_read", "mailbox_ack",
                                                        "inbox_digest"]);
/** The run doors' tools. */
const RUN_TOOLS: readonly string[] = Object.freeze(["converse", "run_start", "run_status",
                                                    "run_cancel"]);
/**
 * What a run's own MCP door never serves: `converse`, since work between agents is mail
 * (ADR-034 decision 11), and `agent_register`, since a run files no agent card (the owner's
 * `own_card`). The other run tools it serves: an owner's agents may each do what any other
 * may (the founder, 2026-11-03), so a run launches, schedules, reads and cancels.
 */
const NEVER_RUN: readonly string[] = Object.freeze(["converse", "agent_register"]);
/** The file readers' tools: ChatGPT's search and fetch among them. */
const READERS: readonly string[] = Object.freeze(["file_read", "search", "fetch"]);
/** The file writers' tools: the additive write-back first. */
const WRITERS: readonly string[] = Object.freeze(["file_append", "file_write", "file_edit"]);
/** An engine's own tool names, its vendor's: never served as one of ours. */
const MODEL_TOOLS: readonly string[] = Object.freeze(["read", "write", "edit", "bash", "ta"]);
/** Fields that would make a tool an operation-selecting executor. */
const DISPATCH: readonly string[] = Object.freeze(["method", "operation", "tool", "target",
                                                   "action", "command"]);
/**
 * Writes that destroy or send nothing: an ack, a filed card, a proposal, a new directory,
 * text added after a file's bytes (never a byte already there changed), a package copied as a
 * new agent where nothing was. A post is no such
 * write: it cannot be taken back, and mail to one of the owner's own agents starts its run,
 * as a converse does, whose shell may change any of the owner's files.
 */
const ADDITIVE: readonly string[] = Object.freeze(["mailboxAck", "registerPropose",
                                                   "policyPropose", "fileMkdir", "fileAppend",
                                                   "packageCopy"]);
/**
 * Writes that repeat to the same end: an ack through a sequence, a directory made once, a
 * run's cancel (a second ends nothing), a message resent with its client's id (the same
 * message, or the same run), a clear, every change held to an etag (a second is a
 * conflict, which changes nothing), and a package's install (a second is refused `exists`).
 */
const IDEMPOTENT_WRITES: readonly string[] = Object.freeze(["mailboxAck", "fileMkdir",
  "agentCancel", "roomPost", "agentSubmit", "collectionWrite", "collectionDelete",
  "collectionClear", "fileWrite", "fileEdit", "fileRemove", "fileRename", "fileRestore",
  "packageCopy"]);
/**
 * The outside-callable reads with no scope of their own: an identity's own agents, and its
 * own runs' receipts.
 */
const UNSCOPED_READS: readonly string[] = Object.freeze(["outsideAgents", "agentStatus"]);

/** Each way the table breaks the rules, as `tool: what`. */
function toolProblems(tools: readonly Tool[]): string[] {
  const doors = new Set(doorTable().map((row) => row.door));
  const problems: string[] = [];
  const names = new Set<string>();
  const used = new Set<string>();
  for (const tool of tools) {
    const say = (what: string) => problems.push(`${tool.name}: ${what}`);
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(tool.name)) {
      say("a name of at most 64 lowercase characters");
    }
    if (names.has(tool.name)) {
      say("named twice");
    }
    names.add(tool.name);
    if (MODEL_TOOLS.includes(tool.name)) {
      say("names one of the model's own tools");
    }
    if (typeof tool.title !== "string" || tool.title.trim() === "") {
      say("no title");
    }
    if (typeof tool.description !== "string" || tool.description.trim() === "") {
      say("no description");
    }
    for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const) {
      if (typeof tool[hint] !== "boolean") {
        say(`${hint} is not an explicit boolean`);
      }
    }
    if (!doors.has(tool.door)) {
      say(`${tool.door} is not an OwnerDO door`);
      continue;
    }
    const capability = tool.capability;
    if (tool.openWorldHint) {
      say("open world, but confined to the owner's account");
    }
    if (used.has(tool.door)) {
      say(`${tool.door} has two tools`);
    }
    used.add(tool.door);
    const reads = capability === null ? UNSCOPED_READS.includes(tool.door)
                                      : capability.startsWith("read_");
    if (tool.readOnlyHint !== reads) {
      say(`readOnlyHint must be ${reads} for ${tool.door}`);
    }
    if (reads && (tool.destructiveHint || !tool.idempotentHint)) {
      say("a read is neither destructive nor other than idempotent");
    }
    if (!reads && tool.destructiveHint !== !ADDITIVE.includes(tool.door)) {
      say(`destructiveHint must be ${!ADDITIVE.includes(tool.door)} for ${tool.door}`);
    }
    if (!reads && tool.idempotentHint !== IDEMPOTENT_WRITES.includes(tool.door)) {
      say(`idempotentHint must be ${IDEMPOTENT_WRITES.includes(tool.door)} for ${tool.door}`);
    }
    const input = tool.input;
    const properties = (input["properties"] ?? {}) as Record<string, unknown>;
    const required = (input["required"] ?? []) as string[];
    if (input["type"] !== "object" || input["additionalProperties"] !== false) {
      say("arguments are not a closed object");
    }
    for (const field of DISPATCH) {
      if (field in properties) {
        say(`a ${field} field selects an operation`);
      }
    }
    if (!required.every((field) => field in properties)) {
      say("a required field the arguments do not hold");
    }
  }
  return problems;
}

/**
 * Each tool a description names that a profile serving the described tool does not serve,
 * as `tool in profile names name`. A name is a snake_case word in a tool's description or its
 * arguments' whose first part begins some tool's name (`collection_`, `mailbox_`), and that
 * is no argument's name (`room_id`, `body_offset`): a field an answer carries is neither.
 */
function unservedNames(tools: readonly Tool[]): string[] {
  const served = new Set(tools.map((tool) => tool.name));
  const families = new Set(tools.map((tool) => tool.name.split("_")[0]!));
  const fieldNames = new Set(tools.flatMap((tool) =>
    Object.keys((tool.input["properties"] ?? {}) as Record<string, unknown>)));
  const problems: string[] = [];
  for (const profile of Object.keys(profiles) as (keyof typeof profiles)[]) {
    const holds = new Set(profileNames(profile));
    for (const tool of tools.filter((each) => holds.has(each.name))) {
      const fields = Object.values((tool.input["properties"] ?? {}) as
        Record<string, { description?: string }>).map((field) => field.description ?? "");
      const words = [tool.description, ...fields].join(" ").match(/\b[a-z]+(?:_[a-z]+)+\b/g);
      for (const name of new Set(words ?? [])) {
        if (families.has(name.split("_")[0]!) && !fieldNames.has(name)
            && !(served.has(name) && holds.has(name))) {
          problems.push(`${tool.name} in ${profile} names ${name}`);
        }
      }
    }
  }
  return problems;
}

const base = toolTable()[0]!;

describe("tool table guard", () => {
  it("holds every tool to its door, its hints and its arguments", () => {
    expect(toolProblems(toolTable())).toEqual([]);
  });

  it.each([
    ["the model's bash", { name: "bash" }],
    ["the model's ta", { name: "ta" }],
    ["a long name", { name: "x".repeat(65) }],
    ["no title", { title: "" }],
    ["an omitted hint", { destructiveHint: undefined as unknown as boolean }],
    ["an open world", { openWorldHint: true }],
    ["a read that writes", { readOnlyHint: false }],
    ["a read that destroys", { destructiveHint: true }],
    ["a door that is not one", { door: "fetch" as Tool["door"] }],
    ["a dispatch field", { input: { type: "object", additionalProperties: false,
      properties: { limit: {}, operation: {} }, required: ["limit"] } }],
    ["an open object", { input: { type: "object", properties: { limit: {} },
                                  required: ["limit"] } }],
    ["a required field it does not hold", { input: { type: "object",
      additionalProperties: false, properties: { limit: {} }, required: ["limit", "after"] } }],
  ])("sees %s", (_what, change) => {
    expect(toolProblems([{ ...base, ...change }, ...toolTable().slice(1)])).not.toEqual([]);
  });

  it("serves the run tools, and a run's own profile all but converse", () => {
    expect(toolTable().filter((tool) => RUN_TOOLS.includes(tool.name)).map((tool) => tool.door))
      .toEqual(["agentSubmit", "agentRun", "agentStatus", "agentCancel"]);
    expect(profileNames("run").filter((name) => RUN_TOOLS.includes(name)))
      .toEqual(["run_start", "run_status", "run_cancel"]);
  });

  it("serves the file readers read-only, held to read_files, in every profile", () => {
    const named = (name: string) => toolTable().find((tool) => tool.name === name)!;
    expect(READERS.map((name) => named(name).door)).toEqual(["fileText", "fileSearch",
                                                             "fileFetch"]);
    for (const name of READERS) {
      expect(named(name)).toMatchObject({ capability: "read_files", readOnlyHint: true,
                                          destructiveHint: false, idempotentHint: true,
                                          openWorldHint: false });
      for (const profile of ["directory", "custom", "run"] as const) {
        expect(profileNames(profile)).toContain(name);
      }
    }
    // ChatGPT's two names, each taking its one argument (platform.openai.com/docs/mcp).
    expect((named("search").input["required"] as string[])).toEqual(["query"]);
    expect((named("fetch").input["required"] as string[])).toEqual(["id"]);
  });

  it("serves the file writers held to write_files in every profile, the append additive " +
     "and the replacements destructive and, held to an etag, idempotent", () => {
    const named = (name: string) => toolTable().find((tool) => tool.name === name)!;
    expect(WRITERS.map((name) => named(name).door)).toEqual(["fileAppend", "fileWrite",
                                                             "fileEdit"]);
    expect(named("file_append")).toMatchObject({ capability: "write_files", readOnlyHint: false,
                                                 destructiveHint: false, idempotentHint: false });
    for (const name of ["file_write", "file_edit"]) {
      expect(named(name)).toMatchObject({ capability: "write_files", readOnlyHint: false,
                                          destructiveHint: true, idempotentHint: true });
    }
    for (const profile of ["directory", "custom", "run"] as const) {
      for (const name of WRITERS) {
        expect(profileNames(profile)).toContain(name);
      }
    }
    // An append made destructive, or an edit made additive, is seen.
    const table = toolTable();
    for (const [name, destructiveHint] of [["file_append", true], ["file_edit", false]] as const) {
      expect(toolProblems(table.map((tool) => tool.name === name
        ? { ...tool, destructiveHint } : tool))).not.toEqual([]);
    }
  });

  it("lists exactly each profile's tools: the directory's all but code, a run's all but " +
     "converse, agent_register and the mailbox tools, custom's by default all", () => {
    const all = toolNames();
    expect(Object.keys(profiles).sort()).toEqual(["custom", "directory", "run"]);
    expect(profileNames("directory")).toEqual(all.filter((name) => name !== "code"));
    expect(profileNames("run")).toEqual(all.filter((name) => !NEVER_RUN.includes(name)
                                                    && !MAILBOX_TOOLS.includes(name)));
    expect(profileNames("custom")).toEqual(all);
    expect(profileNames("directory")).not.toContain("code");
    expect([...CLIENT_PROFILES]).toEqual(["directory", "custom"]);
    expect(DEFAULT_PROFILE).toBe("custom");
    // The directory profile cites the directories' rules it is held to.
    expect(profiles.directory.sources.join(" ")).toMatch(/openai\.com.*claude\.com/);
  });

  it("names in a description only tools of each profile that serves it", () => {
    expect(unservedNames(toolTable())).toEqual([]);
    expect(unservedNames(toolTable().map((tool) => tool.name === "board_digest"
      ? { ...tool, description: `${tool.description} Read on with collection_pull.` } : tool)))
      .toEqual(["board_digest in directory names collection_pull",
                "board_digest in custom names collection_pull",
                "board_digest in run names collection_pull"]);
    // A run serves no mailbox tool, so a tool it serves names none.
    expect(unservedNames(toolTable().map((tool) => tool.name === "board_digest"
      ? { ...tool, description: `${tool.description} Ack with mailbox_ack.` } : tool)))
      .toEqual(["board_digest in run names mailbox_ack"]);
  });

  it("serves a registering agent the delivery methods as the wake records make them", () => {
    const served = toolTable().find((tool) => tool.name === "agent_register")!;
    const field = (served.input["properties"] as
      Record<string, Record<string, unknown>>)["delivery_method"]!;
    expect(field["description"]).toBe(`How the agent is reached: ${methodsSaid()}`);
    const said = methodsSaid();
    for (const kind of wakeKinds().filter((each) => each.delivery_method !== null)) {
      expect(said.split(`${kind.delivery_method} (${kind.vendor})`).length).toBe(2);
    }
    expect(said.startsWith(`${admittedMethods()[0]} (it reads on its own schedule)`)).toBe(true);
    const copilot = wakeKinds().find((kind) => kind.id === "copilot_agent_task")!;
    expect(methodsSaid(wakeKinds().filter((kind) => kind.id !== copilot.id)))
      .not.toContain(copilot.delivery_method);
    expect(methodsSaid([])).toBe("pull (it reads on its own schedule)");
  });

  it("serves the digests and code mode, each with its door", () => {
    const named = (name: string) => toolTable().find((tool) => tool.name === name)!;
    expect(["inbox_digest", "board_digest", "code"].map((name) => named(name).door))
      .toEqual(["inboxDigest", "boardDigest", "codeRun"]);
    expect(named("code")).toMatchObject({ capability: null, readOnlyHint: false,
                                          destructiveHint: true, idempotentHint: false,
                                          openWorldHint: false });
    expect(toolTable().map((tool) => tool.door)).not.toContain("toolProfile");
  });

  it("serves a run no mailbox tool: its mail is its input", () => {
    expect(profileNames("run").filter((name) => MAILBOX_TOOLS.includes(name))).toEqual([]);
    expect(profileNames("run").length).toBe(toolTable().length - NEVER_RUN.length
                                            - MAILBOX_TOOLS.length);
  });

  it("sees an ack or a resent post marked other than idempotent, and an append marked " +
     "idempotent", () => {
    const table = toolTable();
    for (const [name, idempotentHint] of [["mailbox_ack", false], ["room_post", false],
                                          ["file_append", true]] as const) {
      expect(toolProblems(table.map((tool) => tool.name === name
        ? { ...tool, idempotentHint } : tool))).not.toEqual([]);
    }
  });

  it("sees a write marked non-destructive, and a door given two tools", () => {
    const table = toolTable();
    const post = table.find((tool) => tool.name === "room_post")!;
    expect(toolProblems(table.map((tool) => tool === post
      ? { ...tool, destructiveHint: false } : tool))).not.toEqual([]);
    expect(toolProblems([...table, { ...post, name: "room_post_again" }])).not.toEqual([]);
  });
});
