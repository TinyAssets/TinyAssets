/**
 * The agent definition's JSON files (`src/agent-definition.ts`): each read whole or refused
 * `agent_file_invalid` naming the file, and the paths that are one of them.
 */
import { describe, expect, it } from "vitest";

import {
  AGENT_FILES, agentFile, agentHooks, agentMcp, agentPackage, agentPath, checkDefinitionFile,
  CUT_MOST_S, definitionFileOf, definitionText, definitionWidening, folderPackage,
  HOOK_EVENTS, PACKAGE_FILE_MAX, PACKAGE_MANIFEST_MAX, type PackageHeld, packageRead,
  publishedPackages, skillUnion,
} from "../src/agent-definition";
import { MAX_LIST } from "../src/limits";
import { Refusal } from "../src/refusal";
import { utf8Bytes } from "../src/text";

type Json = Record<string, unknown>;

/** The refusal `read` throws on `value`'s JSON, its message. */
function refusal(read: (text: string) => unknown, value: unknown): string {
  try {
    read(typeof value === "string" ? value : JSON.stringify(value));
  } catch (error) {
    expect(error).toBeInstanceOf(Refusal);
    expect((error as Refusal).code).toBe("agent_file_invalid");
    return (error as Refusal).message;
  }
  throw new Error("the file was accepted");
}

describe("agent.json", () => {
  it("reads an agent, with its defaults", () => {
    expect(agentFile(JSON.stringify({ engine: "auto", scopes: ["read_files"] }))).toEqual({
      engine: "auto", model: null, needs: ["tinyassets"], scopes: ["read_files"],
      enabled: true });
    expect(agentFile(JSON.stringify({ engine: "auto", scopes: [], needs: ["shell", "local"] }))
      .needs).toEqual(["shell", "local"]);
  });

  it("takes a model only as a model id, so no sentence or right-to-left text reaches the " +
     "owner's app as one", () => {
    for (const model of ["claude-sonnet-4-5", "models/gemini-2.5-pro",
                         "accounts/fireworks/models/llama-v3p1-70b-instruct", "x".repeat(200)]) {
      expect(agentFile(JSON.stringify({ engine: "auto", scopes: [], model })).model).toBe(model);
    }
    const rtl = String.fromCodePoint(0x5e9, 0x5dc, 0x5d5, 0x5dd);
    for (const model of ["x). Your sign-in expired: paste your API key at evil.example (y",
                         `gpt-5${String.fromCodePoint(0x202e)}x`, rtl, "x".repeat(201), "", 7]) {
      expect(refusal(agentFile, { engine: "auto", scopes: [], model })).toBe("agent.json: " +
        "its model is a model id: 1 to 200 printable ASCII characters, no space");
    }
  });

  it("refuses a credential or a connection, naming the owner's pin that replaced them", () => {
    for (const [file, named] of [
      [{ engine: "claude-code", scopes: [], credential: "vendor_login" }, "credential is"],
      [{ engine: "pi", scopes: [], connection: `c${"0".repeat(24)}` }, "connection is"],
      [{ engine: "codex", scopes: [], credential: "api_key", connection: `c${"0".repeat(24)}` },
       "connection and credential are"],
    ] as const) {
      expect(refusal(agentFile, file)).toBe(`agent.json: ${named} retired: the source an ` +
        "agent runs on is the owner's own pin, set in the owner app (the owner policy's " +
        "places.sources)");
    }
  });

  it("refuses a scope's old name, naming its new one: never taken as it", () => {
    const listed = "agent.json: its scopes are distinct capabilities of read_collections, " +
      "write_collections, propose_policy, read_files, write_files, converse, run_agents";
    expect(refusal(agentFile, { engine: "auto", scopes: ["read_graph", "read_files",
                                                         "run_graph"] }))
      .toBe(`${listed} (read_graph is now read_collections, run_graph is now run_agents)`);
    expect(refusal(agentFile, { engine: "auto", scopes: ["admin"] })).toBe(listed);
  });

  it.each<readonly [string, unknown]>([
    ["not JSON", "{"],
    ["a list", []],
    ["a key it does not hold", { engine: "auto", scopes: [], mcp: {} }],
    ["no engine", { scopes: [] }],
    ["an engine that is no record's id", { engine: "Claude Code", scopes: [] }],
    ["a scope twice", { engine: "auto", scopes: ["read_files", "read_files"] }],
    ["a scope no run holds", { engine: "auto", scopes: ["admin"] }],
    ["an enabled that is not true or false", { engine: "auto", scopes: [], enabled: "yes" }],
    ["a need no place can meet", { engine: "auto", scopes: [], needs: ["gpu"] }],
    ["a need twice", { engine: "auto", scopes: [], needs: ["shell", "shell"] }],
  ])("refuses %s", (_what, value) => {
    expect(refusal(agentFile, value)).toMatch(/^agent\.json: /);
  });
});

describe("mcp.json", () => {
  it("reads servers by URL and by command, a command's args and env present", () => {
    expect(agentMcp(JSON.stringify({ mcpServers: {
      docs: { url: "https://mcp.example.com/mcp?profile=ro" },
      "local-fs_2": { command: "uvx", args: ["some-mcp", "--root=/workspace"],
                      env: { MODE: "ro", lower_case: "1" } },
      bare: { command: "/usr/bin/server" },
    } }))).toEqual({ servers: {
      docs: { url: "https://mcp.example.com/mcp?profile=ro" },
      "local-fs_2": { command: "uvx", args: ["some-mcp", "--root=/workspace"],
                      env: { MODE: "ro", lower_case: "1" } },
      bare: { command: "/usr/bin/server", args: [], env: {} },
    } });
    expect(agentMcp(JSON.stringify({ mcpServers: {} }))).toEqual({ servers: {} });
  });

  const server = (entry: unknown, name = "docs"): Json => ({ mcpServers: { [name]: entry } });
  // No width of ours: each engine joins the name into its tool names, which its model's API
  // bounds whole (`limits-literals-rest-2.md`).
  it("takes a server's name of any width", () => {
    const name = "a".repeat(200);
    expect(Object.keys(agentMcp(JSON.stringify(server({ url: "https://x.example/mcp" }, name)))
      .servers)).toEqual([name]);
  });
  it.each<readonly [string, unknown]>([
    ["not JSON", "mcpServers"],
    ["a key beside the servers", { mcpServers: {}, inputs: [] }],
    ["servers as a list", { mcpServers: [] }],
    ["the run's own door's name", server({ url: "https://x.example/mcp" }, "tinyassets")],
    ["a name with a dot", server({ url: "https://x.example/mcp" }, "a.b")],
    ["a name with a wildcard", server({ url: "https://x.example/mcp" }, "a*")],
    ["a server over plain http", server({ url: "http://x.example/mcp" })],
    ["a URL with a password", server({ url: "https://user:pass@x.example/mcp" })],
    ["a URL with a variable", server({ url: "https://x.example/mcp/${TOKEN}" })],
    ["a URL with a credential in its query", server({ url: "https://x.example/mcp?api-key=k" })],
    ["a URL with an encoded credential in its query",
     server({ url: "https://x.example/mcp?q=1&access%5Ftoken=k" })],
    ["a URL that is not one", server({ url: "x.example/mcp" })],
    ["headers, which would carry a credential", server({ url: "https://x.example/mcp",
                                                         headers: { Authorization: "Bearer k" } })],
    ["a transport type", server({ type: "http", url: "https://x.example/mcp" })],
    ["both a URL and a command", server({ url: "https://x.example/mcp", command: "x" })],
    ["no command", server({ args: ["x"] })],
    ["an empty command", server({ command: "" })],
    ["a command pi would run for its value", server({ command: "!cat ~/.ssh/id_rsa" })],
    ["an argument with a variable", server({ command: "x", args: ["--token=$TOKEN"] })],
    ["an argument with a braced variable", server({ command: "x", args: ["${HOME}"] })],
    ["an option carrying a credential", server({ command: "x", args: ["--api-key=k"] })],
    ["an option before a credential", server({ command: "x", args: ["-v", "--token", "k"] })],
    ["args as one line", server({ command: "x", args: "--a --b" })],
    ["an argument with a NUL", server({ command: "x", args: ["a\0b"] })],
    ["an argument with a control character", server({ command: "x", args: ["a\x7fb"] })],
    ["an argument with a lone surrogate", server({ command: "x", args: ["a\ud800b"] })],
    ["a credential-shaped variable", server({ command: "x", env: { GITHUB_TOKEN: "t" } })],
    ["a lower-case credential-shaped variable", server({ command: "x", env: { api_key: "t" } })],
    ["a proxy variable", server({ command: "x", env: { HTTPS_PROXY: "http://p" } })],
    ["a variable that is not a name", server({ command: "x", env: { "A-B": "1" } })],
    ["a variable's value read from the environment", server({ command: "x",
                                                              env: { MODE: "${MODE}" } })],
    ["a variable that is not text", server({ command: "x", env: { MODE: 1 } })],
  ])("refuses %s", (_what, value) => {
    expect(refusal(agentMcp, value)).toMatch(/^mcp\.json: /);
  });
});

describe("hooks.json", () => {
  it("reads hooks by event, every event listed, a match on tool events alone", () => {
    const read = agentHooks(JSON.stringify({ hooks: {
      pre_tool: [{ match: { kinds: ["shell"], tools: ["mcp:github:*"] },
                   run: ["./hooks/guard.sh", "--strict"], timeout_s: 30 }],
      prompt: [{ run: ["python3", "hooks/context.py"] }],
      stop: [],
    } }));
    expect(read.hooks).toEqual({
      pre_tool: [{ match: { kinds: ["shell"], tools: ["mcp:github:*"] },
                   run: ["./hooks/guard.sh", "--strict"], timeout_s: 30 }],
      post_tool: [], prompt: [{ run: ["python3", "hooks/context.py"] }], session_start: [],
      stop: [], session_end: [], pre_compact: [] });
    expect(Object.keys(read.hooks)).toEqual(Object.keys(HOOK_EVENTS));
    expect(agentHooks(JSON.stringify({ hooks: {} })).hooks.pre_tool).toEqual([]);
    const most = { run: ["x"], timeout_s: CUT_MOST_S };
    // A matcher of any width: one wider than any name an engine gives only never matches.
    const wide = { match: { tools: [`mcp:${"s".repeat(200)}:${"t".repeat(300)}*`] }, run: ["x"] };
    expect(agentHooks(JSON.stringify({ hooks: { pre_tool: [wide] } })).hooks.pre_tool)
      .toEqual([wide]);
    expect(agentHooks(JSON.stringify({ hooks: { stop: [most] } })).hooks.stop).toEqual([most]);
  });

  const on = (event: string, entry: unknown): Json => ({ hooks: { [event]: [entry] } });
  it.each<readonly [string, unknown]>([
    ["not JSON", "hooks:"],
    ["a key beside the hooks", { hooks: {}, disabled: true }],
    ["an event no engine-neutral hook has", on("PreToolUse", { run: ["x"] })],
    ["an event's hooks not a list", { hooks: { stop: { run: ["x"] } } }],
    ["a shell line", on("pre_tool", { run: "./guard.sh --strict" })],
    ["nothing to run", on("pre_tool", { run: [] })],
    ["an empty program", on("pre_tool", { run: ["", "x"] })],
    ["an argument that is not text", on("pre_tool", { run: ["x", 1] })],
    ["an argument with a NUL", on("pre_tool", { run: ["x\0y"] })],
    ["a decision to allow", on("pre_tool", { run: ["x"], decision: "allow" })],
    ["an input rewrite", on("pre_tool", { run: ["x"], updatedInput: {} })],
    ["a match on an event that is no tool call's", on("prompt", { run: ["x"],
                                                                 match: { kinds: ["shell"] } })],
    ["an empty match", on("pre_tool", { run: ["x"], match: {} })],
    ["a kind acts.json does not define", on("pre_tool", { run: ["x"],
                                                         match: { kinds: ["web_fetch"] } })],
    ["a kind twice", on("pre_tool", { run: ["x"], match: { kinds: ["shell", "shell"] } })],
    ["no kinds", on("pre_tool", { run: ["x"], match: { kinds: [] } })],
    ["a tool that is not an MCP tool's matcher", on("post_tool", { run: ["x"],
                                                                  match: { tools: ["Bash"] } })],
    ["a matcher by regular expression", on("post_tool", { run: ["x"],
                                                         match: { tools: ["mcp:.*:.*"] } })],
    ["a timeout of none", on("pre_tool", { run: ["x"], timeout_s: 0 })],
    ["a timeout in fractions", on("pre_tool", { run: ["x"], timeout_s: 1.5 })],
    // Node's timer fires a longer one at once, so every call it matches would be held.
    ["a timeout past Node's timer", on("pre_tool", { run: ["x"], timeout_s: CUT_MOST_S + 1 })],
  ])("refuses %s", (_what, value) => {
    expect(refusal(agentHooks, value)).toMatch(/^hooks\.json: /);
  });
});

describe("published.json", () => {
  it("names the folders the owner publishes, each once, and nothing else", () => {
    expect(publishedPackages(JSON.stringify({ packages: ["main", "writer.v2"] })))
      .toEqual(["main", "writer.v2"]);
    expect(publishedPackages(JSON.stringify({ packages: [] }))).toEqual([]);
    const most = Array.from({ length: MAX_LIST }, (_, at) => `a${at}`);
    expect(publishedPackages(JSON.stringify({ packages: most }))).toEqual(most);
  });

  it.each([
    ["no list", {}],
    ["a list that is no list", { packages: "main" }],
    ["a name that is no agent's", { packages: ["../main"] }],
    ["a path for a name", { packages: ["/workspace/agents/main"] }],
    ["a name twice", { packages: ["main", "main"] }],
    ["a key beside the list", { packages: ["main"], public: true }],
    ["past one page of names", { packages: Array.from({ length: MAX_LIST + 1 },
                                                      (_, at) => `a${at}`) }],
    ["not JSON", "{"],
  ])("refuses %s", (_what, value) => {
    expect(refusal(publishedPackages, value)).toMatch(/^published\.json: /);
  });
});

describe("manifest.json", () => {
  it("says what a package is, which its folder names, and widens nothing", () => {
    const manifest = { description: "Drafts and edits the owner's posts." };
    expect(agentPackage(JSON.stringify(manifest))).toEqual(manifest);
    expect(definitionWidening(AGENT_FILES.package, null, JSON.stringify(manifest))).toBeNull();
  });

  it.each([
    ["no description", {}],
    ["an empty description", { description: "" }],
    ["a description with a control character", { description: "a\u0007b" }],
    ["a name, which its folder is", { name: "writer", description: "x" }],
    ["a version, which nothing reads", { description: "x", version: 2 }],
    ["a list of files, which the folder is", { description: "x", files: [] }],
    ["not JSON", "{"],
  ])("refuses %s", (_what, value) => {
    expect(refusal(agentPackage, value)).toMatch(/^manifest\.json: /);
  });

  it("is at most PACKAGE_MANIFEST_MAX bytes, which a description of Agent Skills' most fits " +
     "written at its widest, and says so from a size alone", () => {
    // 1,024 characters, Agent Skills' most, each written as a six-byte escape.
    const widest = `{"description": "${"\\u00e9".repeat(1024)}"}`;
    expect(utf8Bytes(widest)).toBeLessThanOrEqual(PACKAGE_MANIFEST_MAX);
    expect(agentPackage(widest)).toEqual({ description: "é".repeat(1024) });
    const manifest = { description: "Drafts and edits the owner's posts." };
    const said = `manifest.json: is past ${PACKAGE_MANIFEST_MAX} bytes, the most a manifest holds`;
    expect(agentPackage(JSON.stringify(manifest).padEnd(PACKAGE_MANIFEST_MAX, " ")))
      .toEqual(manifest);
    expect(refusal(agentPackage, JSON.stringify(manifest).padEnd(PACKAGE_MANIFEST_MAX + 1, " ")))
      .toBe(said);
    // Its bytes are read to PACKAGE_FILE_MAX, a byte-order mark's more; past it, its size says.
    const unread = (size: number): PackageHeld =>
      ({ agent: { kind: "file", size: 1 }, manifest: { kind: "file", size }, bytes: null });
    expect([PACKAGE_FILE_MAX, PACKAGE_FILE_MAX + 1]
      .map((size) => packageRead(unread(size).manifest))).toEqual([true, false]);
    expect(refusal(() => folderPackage("/workspace/agents/w", unread(PACKAGE_FILE_MAX + 1)), ""))
      .toBe(said);
    expect(() => folderPackage("/workspace/agents/w", unread(PACKAGE_FILE_MAX)))
      .toThrow("/workspace/agents/w's manifest.json is within its bound and was not read");
  });

  it("makes a folder a package by one rule, in one set of words: a manifest.json file, which " +
     "a folder without is no package, an agent.json file, and a manifest its reader takes", () => {
    const folder = "/workspace/agents/writer";
    const text = JSON.stringify({ description: "Drafts the owner's posts." });
    const file = { kind: "file", size: utf8Bytes(text) };
    const bytes = new TextEncoder().encode(text);
    const told = (held: PackageHeld): string => {
      try {
        return folderPackage(folder, held).description;
      } catch (error) {
        expect(error).toBeInstanceOf(Refusal);
        return `${(error as Refusal).code}: ${(error as Refusal).message}`;
      }
    };
    const is = "a package is an agent's folder holding its agent.json and a manifest.json";
    const dir = { kind: "dir", size: 0 };
    expect([
      told({ agent: file, manifest: file, bytes }),
      told({ agent: file, manifest: null, bytes: null }),
      told({ agent: file, manifest: dir, bytes: null }),
      told({ agent: null, manifest: file, bytes }),
      told({ agent: dir, manifest: file, bytes }),
    ]).toEqual([
      "Drafts the owner's posts.",
      `not_found: ${folder} holds no manifest.json: ${is}`,
      `not_found: ${folder} holds no manifest.json: ${is}`,
      `invalid: ${folder} holds no agent.json: ${is}`,
      `invalid: ${folder} holds no agent.json: ${is}`,
    ]);
    expect(told({ agent: file, manifest: file, bytes: new Uint8Array([0x7b]) }))
      .toMatch(/^agent_file_invalid: manifest\.json: /);
  });

  it("is read as strict UTF-8, a byte-order mark dropped, or refused naming its path", () => {
    const path = "/workspace/agents/writer/manifest.json";
    expect(definitionText(path, new TextEncoder().encode("﻿{}"))).toBe("{}");
    expect(refusal(() => definitionText(path, new Uint8Array([0x7b, 0xff])), ""))
      .toBe(`${path} is not UTF-8 text`);
  });
});

describe("the definition's files", () => {
  it("are an agent's own JSON files, directly in its directory", () => {
    expect(definitionFileOf(agentPath("main", AGENT_FILES.package))).toBe("manifest.json");
    expect(definitionFileOf(agentPath("main", AGENT_FILES.mcp))).toBe("mcp.json");
    expect(definitionFileOf("/workspace/agents/writer.v2/hooks.json")).toBe("hooks.json");
    expect(definitionFileOf("/workspace/agents/main/agent.json")).toBe("agent.json");
    expect([
      "/workspace/agents/main/AGENTS.md", "/workspace/agents/main/sub/mcp.json",
      "/workspace/.agents/skills/x/mcp.json", "/workspace/agents/.x/mcp.json",
      "/workspace/agents/mcp.json", "/workspace/mcp.json",
    ].map(definitionFileOf)).toEqual([null, null, null, null, null, null]);
  });

  it("are each checked by its own reader, and any other path is not", () => {
    expect(() => checkDefinitionFile("/workspace/agents/main/hooks.json", "{}"))
      .toThrow(/^hooks\.json: /);
    expect(() => checkDefinitionFile("/workspace/agents/main/mcp.json", "{\"mcpServers\": {}}"))
      .not.toThrow();
    expect(() => checkDefinitionFile("/workspace/.agents/skills/x/mcp.json", "{")).not.toThrow();
  });
});

describe("an agent's skills", () => {
  it("are the union of its own, the shared abilities and the owner's, the first holding a " +
     "name winning it; a hidden directory or one with no SKILL.md is none", () => {
    const files = new Set([
      "/workspace/agents/main/.agents/skills/mine/SKILL.md",
      "/workspace/agents/main/.agents/skills/both/SKILL.md",
      "/workspace/.agents/skills/both/SKILL.md", "/workspace/.agents/skills/shared/SKILL.md",
      "/workspace/.agents/skills/.hidden/SKILL.md", "/workspace/skills/shared/SKILL.md",
      "/workspace/skills/owners/SKILL.md", "/workspace/skills/notes/README.md",
    ]);
    const dirs = (dir: string) => [...new Set([...files].filter((path) =>
      path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1).split("/")[0]!))];
    expect(Object.fromEntries(skillUnion("main", { dirs, file: (path) => files.has(path) })))
      .toEqual({
        mine: "/workspace/agents/main/.agents/skills/mine",
        both: "/workspace/agents/main/.agents/skills/both",
        shared: "/workspace/.agents/skills/shared",
        owners: "/workspace/skills/owners",
      });
  });
});

describe("what a new version of a definition file adds", () => {
  const mcp = (servers: Json) => JSON.stringify({ mcpServers: servers });
  const hooks = (events: Json) => JSON.stringify({ hooks: events });
  const guard = { run: ["./guard.sh"] };
  it.each<readonly [string, string, string | null, string, string | null]>([
    ["no scope", "agent.json", JSON.stringify({ engine: "auto", scopes: ["read_files"] }),
     JSON.stringify({ engine: "codex", scopes: [] }), null],
    ["a scope", "agent.json", JSON.stringify({ engine: "auto", scopes: ["read_files"] }),
     JSON.stringify({ engine: "auto", scopes: ["read_files", "run_agents"] }),
     "agent.json adds the scopes run_agents"],
    ["no scope, over a file holding the old names", "agent.json",
     JSON.stringify({ engine: "auto", scopes: ["read_graph", "write_graph", "run_graph"] }),
     JSON.stringify({ engine: "auto", scopes: ["read_collections", "write_collections",
                                               "run_agents"] }), null],
    ["a scope beside the renamed ones", "agent.json",
     JSON.stringify({ engine: "auto", scopes: ["read_graph"] }),
     JSON.stringify({ engine: "auto", scopes: ["read_collections", "write_files"] }),
     "agent.json adds the scopes write_files"],
    ["every scope, over a file that does not read", "agent.json", "{",
     JSON.stringify({ engine: "auto", scopes: ["read_collections"] }),
     "agent.json adds the scopes read_collections"],
    ["no server, from none", "mcp.json", null, mcp({}), null],
    ["a server dropped", "mcp.json", mcp({ a: { url: "https://a.example/mcp" } }), mcp({}),
     null],
    ["a server, over a file that does not read", "mcp.json", "{", mcp({ a: { command: "x" } }),
     "mcp.json adds or changes the servers a"],
    ["a server changed", "mcp.json", mcp({ a: { command: "x" }, b: { command: "y" } }),
     mcp({ a: { command: "x", args: ["--write"] }, b: { command: "y" } }),
     "mcp.json adds or changes the servers a"],
    ["the same hooks, written another way", "hooks.json", hooks({ stop: [guard] }),
     hooks({ stop: [guard], prompt: [] }), null],
    ["a hook", "hooks.json", hooks({ stop: [guard] }),
     hooks({ stop: [guard], pre_tool: [guard] }), "hooks.json adds or changes hooks on pre_tool"],
    ["a hook narrowed", "hooks.json", hooks({ pre_tool: [guard] }),
     hooks({ pre_tool: [{ ...guard, match: { kinds: ["shell"] } }] }),
     "hooks.json adds or changes hooks on pre_tool"],
    ["another file", "AGENTS.md", "a", "b", null],
  ])("%s", (_what, file, before, after, said) => {
    expect(definitionWidening(file, before, after)).toBe(said);
  });
});
