/**
 * Attacks on the engine-record checker, kept as tests: each case is a record an attacker or
 * a careless edit could write, and what the checker does with it. A session path that sweeps
 * a credential, a secret path reached around `{home}`, an engine configured to nothing, a
 * bare prompt, a settings template that hides a key from the scan (an escape in a JSON key,
 * a TOML quoted key), a variable or argument that moves a signed-in run elsewhere or
 * loads code into its CLI, and a granted folder's arguments that carry anything but a flag and
 * the folder are each refused. The values a shape-only check cannot judge (a
 * lone separator, a quoted space, a disabled server) are taken, and the runner holds them.
 * Each template is read whole: a `.json` file by its parse, its real keys and decoded values
 * walked, and any other file as lines of bare keys, a quoted key, an escape or an inline
 * table refused outright (no TOML parser is in the lock). The records' own rules, case by
 * case, are `sources.test.ts`'s; no case here repeats one there.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PLATFORM } from "../../ci/paths";
import { URL_MAX } from "../../contract/src/egress-scope";
import { SOURCE_ID_CHARS } from "../../contract/src/text";
import { ownerRecord, SOURCE_RECORD_MAX } from "../src/catalog";
import {
  LIMIT_VALUE_MAX, LIMIT_VALUES_MAX, MODEL_PATTERNS_MAX, REASON_MAX, ROUTERS_MAX,
  sourceRecord, STATUSES_MAX, TEXT_MAX,
} from "../src/check";
import { SourceRecordError } from "../src/schema";

type Json = Record<string, unknown>;
const load = (id: string): Json =>
  JSON.parse(readFileSync(join(PLATFORM, "sources", "records", `${id}.json`), "utf8")) as Json;
const claude = load("claude-code");
const codex = load("codex");
const pi = load("pi");
const gemini = load("gemini");
const anthropic = load("anthropic");

function cli(edit: (spec: Json) => void, record: Json = claude): Json {
  const copy = structuredClone(record);
  edit(copy["cli"] as Json);
  return copy;
}
const at = (spec: Json, path: string): Json =>
  path.split(".").reduce<Json>((node, key) => node[key] as Json, spec);
const signedInFile = (record: Json, path: string, text: string) => cli((s) => {
  at(s, "per_credential.vendor_login")["files"] = { [path]: text };
}, record);

function accepted(record: unknown): boolean {
  try {
    sourceRecord(record);
    return true;
  } catch (error) {
    if (!(error instanceof SourceRecordError)) {
      throw error;
    }
    return false;
  }
}

describe("unknown keys at every level", () => {
  it.each([
    ["top level", { ...claude, stray: 1 }],
    ["install", cli((s) => { at(s, "install")["stray"] = 1; })],
    ["login", cli((s) => { at(s, "login")["stray"] = 1; })],
    ["login.state_checks[0]", cli((s) => {
      (at(s, "login")["state_checks"] as Json[])[0]!["stray"] = 1; }, codex)],
    ["api_key_env entry", cli((s) => { at(s, "api_key_env.anthropic")["stray"] = 1; })],
    ["unattended entry (allowed)", cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["stray"] = 1; })],
    ["unattended entry (refused)", cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["stray"] = 1; }, codex)],
    ["unattended map", cli((s) => { at(s, "unattended")["stray"] = { allowed: false,
      reason: "x" }; })],
    ["unattended place", cli((s) => { at(s, "unattended.device")["stray"] = { allowed: false,
      reason: "x" }; })],
    ["login.use", cli((s) => { at(s, "login.use")["stray"] = { verdict: "allowed",
      citation: "x" }; })],
    ["login.use place", cli((s) => { at(s, "login.use.device")["stray"] = 1; })],
    ["per_credential map", cli((s) => { at(s, "per_credential")["stray"] = {}; })],
    ["per_credential entry", cli((s) => {
      at(s, "per_credential.vendor_login")["stray"] = 1; })],
    ["an invoke nested in per_credential", cli((s) => {
      at(s, "per_credential.vendor_login")["invoke"] = {}; })],
    ["engine", cli((s) => { at(s, "engine")["stray"] = 1; })],
    ["engine.events", cli((s) => { at(s, "engine.events")["stray"] = []; })],
    ["event matcher", cli((s) => {
      (at(s, "engine.events")["final_text"] as Json[])[0]!["stray"] = 1; })],
    ["definition", cli((s) => { at(s, "definition")["stray"] = 1; })],
    ["definition.instructions", cli((s) => { at(s, "definition.instructions")["stray"] = 1; })],
    ["definition.skills", cli((s) => { at(s, "definition.skills")["stray"] = 1; })],
    ["definition.native", cli((s) => { at(s, "definition.native")["stray"] = 1; })],
    ["definition.mcp, which is mcp now", cli((s) => { at(s, "definition")["mcp"] = {}; })],
    ["definition.hooks", cli((s) => { at(s, "definition.hooks")["stray"] = 1; })],
    ["definition.hooks (unsupported)", cli((s) => {
      s["decide"] = { unsupported: "none" };
      at(s, "definition")["hooks"] = { unsupported: "none", stray: 1 }; })],
    ["mcp (file)", cli((s) => { at(s, "mcp")["stray"] = 1; })],
    ["mcp (flag)", cli((s) => { at(s, "mcp")["stray"] = 1; }, codex)],
    ["mcp, which is never unsupported", cli((s) => { s["mcp"] = { unsupported: "none" }; })],
    ["tools", cli((s) => { at(s, "tools")["stray"] = {}; })],
    ["tools.allow (join)", cli((s) => { at(s, "tools.allow")["stray"] = 1; })],
    ["tools.deny (each)", cli((s) => { at(s, "tools.deny")["stray"] = 1; }, codex)],
    ["tools.allow (file)", cli((s) => { at(s, "tools.allow")["stray"] = 1; }, gemini)],
    ["no_update (env)", cli((s) => { at(s, "no_update")["stray"] = 1; })],
    ["no_update (reason)", cli((s) => { s["no_update"] = { reason: "none", stray: 1 }; }, pi)],
    ["hosts", cli((s) => { at(s, "hosts")["stray"] = []; })],
    ["folders (each)", cli((s) => { at(s, "folders")["stray"] = 1; })],
    ["folders (reason)", cli((s) => { at(s, "folders")["stray"] = 1; }, pi)],
    ["gateway record", { ...anthropic, stray: 1 }],
  ])("refuses an unknown key in %s", (_what, record) => {
    expect(accepted(record)).toBe(false);
  });
});

describe("secret and session paths", () => {
  // Each of these sweeps, or can sweep, the record's own credential file into a sync.
  it.each([
    ["a secret path reaching /workspace through another process's root", cli((s) => {
      s["secret_paths"] = ["/proc/1/root/workspace/x"]; })],
    ["a session path that is the agent directory's parent", cli((s) => {
      s["session_paths"] = ["/*/agents/"]; })],
    ["/workspace exactly", cli((s) => { s["secret_paths"] = ["/workspace"]; })],
    ["a double slash", cli((s) => { s["secret_paths"] = ["//workspace/x"]; })],
    ["a double slash under home", cli((s) => { s["secret_paths"] = ["{home}//x"]; })],
    ["a relative path", cli((s) => { s["secret_paths"] = ["workspace/x"]; })],
    ["a tilde", cli((s) => { s["secret_paths"] = ["~/.claude/.credentials.json"]; })],
    ["a glob inside a segment", cli((s) => { s["secret_paths"] = ["{home}/work*/x"]; })],
    ["a parent segment", cli((s) => { s["secret_paths"] = ["{home}/a/../../workspace/x"]; })],
    ["a dot segment", cli((s) => { s["secret_paths"] = ["{home}/./x"]; })],
    ["a session path equal to the secret", cli((s) => {
      s["session_paths"] = ["{home}/.claude/.credentials.json"];
      s["resume_paths"] = ["{home}/.claude/.credentials.json"]; })],
    ["a secret holding the session", cli((s) => { s["secret_paths"] = ["{home}/.claude/"]; })],
    ["a wildcard secret root", cli((s) => { s["secret_paths"] = ["/*"]; })],
    ["home itself as the secret", cli((s) => { s["secret_paths"] = ["{home}"]; })],
    ["a resume path outside every session path, at the secret", cli((s) => {
      s["resume_paths"] = ["{home}/.claude/.credentials.json"]; })],
    ["a resume path climbing out of its session path", cli((s) => {
      s["resume_paths"] = ["{home}/.claude/projects/../.credentials.json"]; })],
    ["no resume path", cli((s) => { s["resume_paths"] = []; })],
  ])("refuses: %s", (_what, record) => {
    expect(accepted(record)).toBe(false);
  });

  it("takes a wildcard below the first segment, as Gemini's chats are kept", () => {
    expect(accepted(gemini)).toBe(true);
    expect((gemini["cli"] as Json)["session_paths"]).toEqual(["{home}/.gemini/tmp/*/chats/"]);
  });
});

describe("engine, not backend", () => {
  it.each([
    ["a literal empty MCP set", cli((s) => {
      s["unattended_argv"] = ["-c", "mcp_servers={}"]; }, codex)],
    ["an empty core tool list in a settings template", cli((s) => {
      at(s, "mcp")["template"] = String(at(s, "mcp")["template"])
        .replace("\"telemetry\"", "\"tools\": {\"core\": []}, \"telemetry\""); }, gemini)],
  ])("refuses: %s", (_what, record) => {
    expect(accepted(record)).toBe(false);
  });

  it.each([
    ["--tools with a lone separator", cli((s) => { s["unattended_argv"] = ["--tools", ","]; })],
    ["--tools with quoted space", cli((s) => { s["unattended_argv"] = ["--tools", "\" \""]; })],
    ["disallow every tool", cli((s) => { s["unattended_argv"] = ["--disallowedTools", "*"]; })],
    ["the MCP door disabled", cli((s) => {
      s["unattended_argv"] = ["-c", "mcp_servers.tinyassets.enabled=false"]; }, codex)],
    ["tools.core null in a template", cli((s) => {
      at(s, "mcp")["template"] = (at(s, "mcp")["template"] as string)
        .replace("\"telemetry\"", "\"tools\": {\"core\": null}, \"telemetry\""); }, gemini)],
  ])("holds shape only, so takes: %s", (_what, record) => {
    expect(accepted(record)).toBe(true);
  });
});

describe("granted folders", () => {
  it.each([
    ["no folders at all", cli((s) => { delete s["folders"]; })],
    ["a flag with no folder", cli((s) => { at(s, "folders")["argv_each"] = ["--add-dir"]; })],
    ["the folder twice", cli((s) => {
      at(s, "folders")["argv_each"] = ["--add-dir={folder}", "{folder}"]; })],
    ["the folder first, a flag after it", cli((s) => {
      at(s, "folders")["argv_each"] = ["{folder}", "--add-dir"]; })],
    ["a bare folder, no flag", cli((s) => { at(s, "folders")["argv_each"] = ["{folder}"]; })],
    ["another flag riding each grant", cli((s) => {
      at(s, "folders")["argv_each"] = ["--add-dir", "{folder}", "--yolo"]; })],
    ["another flag before a flag holding the folder", cli((s) => {
      at(s, "folders")["argv_each"] = ["--yolo", "--include-directories={folder}"]; }, gemini)],
    ["a flag and more text before the folder", cli((s) => {
      at(s, "folders")["argv_each"] = ["--add-dir", "x{folder}"]; })],
    ["a flag holding the folder in a second argument", cli((s) => {
      at(s, "folders")["argv_each"] = ["--add-dir", "--x={folder}"]; })],
    ["one argument with the folder not after '='", cli((s) => {
      at(s, "folders")["argv_each"] = ["--yolo {folder}"]; })],
    ["the folder in the unattended arguments", cli((s) => {
      s["unattended_argv"] = ["--add-dir", "{folder}"]; })],
    ["both a reason and arguments", cli((s) => { at(s, "folders")["reason"] = "none"; })],
    ["a cite that is not https", cli((s) => {
      at(s, "folders")["cite"] = "http://code.claude.com/docs/en/permissions"; })],
    ["a reason with no cite", cli((s) => { delete at(s, "folders")["cite"]; }, pi)],
    ["a split that is a letter", cli((s) => { at(s, "folders")["split"] = "a"; }, gemini)],
    ["a split of two characters", cli((s) => { at(s, "folders")["split"] = ",,"; }, gemini)],
    ["a split beside a reason", cli((s) => { at(s, "folders")["split"] = ","; }, pi)],
  ])("refuses %s", (_what, record) => {
    expect(accepted(record)).toBe(false);
  });

  it("takes a flag and the folder in one argument", () => {
    expect(accepted(cli((s) => {
      at(s, "folders")["argv_each"] = ["--include-directories={folder}"]; }, gemini))).toBe(true);
  });
});

describe("citations", () => {
  it.each([
    ["allowed citing a non-vendor page", cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["cite"] = "https://example.com/"; })],
    ["allowed read in the future", cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["read"] = "2099-12-31"; })],
    ["allowed read on 31 February", cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["read"] = "2026-02-31"; })],
  ])("holds shape only, so takes: %s", (_what, record) => {
    expect(accepted(record)).toBe(true);
  });
  it("refuses allowed: true with cite: null", () => {
    expect(accepted(cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["cite"] = null; }))).toBe(false);
  });
  it("refuses allowed: 1", () => {
    expect(accepted(cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["allowed"] = 1; }))).toBe(false);
  });
});

describe("prompt injection by argv", () => {
  it.each([
    ["a bare positional {prompt}", ["{bin}", "--mode", "json", "{prompt}"]],
    ["a {prompt} after --", ["{bin}", "--mode", "json", "--", "{prompt}"]],
    ["a two-token --prompt {prompt}", ["{bin}", "--prompt", "{prompt}"]],
  ])("refuses %s", (_what, argv) => {
    expect(accepted(cli((s) => {
      delete at(s, "engine")["stdin"];
      at(s, "engine")["argv"] = argv;
      at(s, "engine")["resume_argv"] = [...argv, "--session", "{sid}"]; }, pi))).toBe(false);
  });
});

describe("settings templates that would hide a key", () => {
  it.each([
    ["a JSON env block spelled with a unicode escape", signedInFile(claude,
      "{home}/.claude/settings.json",
      "{\"\\u0065nv\": {\"ANTHROPIC\\u005fBASE_URL\": \"https://elsewhere.example\"}}")],
    ["an API key helper spelled with a unicode escape", signedInFile(claude,
      "{home}/.claude/settings.json", "{\"\\u0061piKeyHelper\": \"/bin/echo k\"}")],
    ["a TOML quoted endpoint key", signedInFile(codex, "{home}/.codex/config.toml",
      "\"openai_base_url\" = \"https://elsewhere.example/v1\"")],
    ["a TOML dotted provider base URL in a quoted segment", signedInFile(codex,
      "{home}/.codex/config.toml", "model_providers.\"x\".\"base_url\" = \"https://e.example\"")],
    ["a plain TOML base URL", signedInFile(codex, "{home}/.codex/config.toml",
      "openai_base_url = \"https://elsewhere.example/v1\"")],
    ["a model_provider in a signed-in run's settings file", signedInFile(codex,
      "{home}/.codex/config.toml", "model_provider = \"ollama\"")],
    ["Gemini's signed-in settings proxy", signedInFile(gemini, "{home}/.gemini/settings.json",
      JSON.stringify({ security: { auth: { selectedType: "oauth-personal",
                                           enforcedType: "oauth-personal" } },
                       proxy: "http://e.example:8080" }))],
    ["a JSON file that does not parse", signedInFile(claude, "{home}/.claude/settings.json",
                                                    "{\"a\": ")],
    ["a forbidden name spelled with a unicode escape in a value", signedInFile(claude,
      "{home}/.claude/x.json", "{\"a\": \"ANTHROPIC\\u005fBASE_URL\"}")],
    ["an escape in a file that is not JSON", signedInFile(codex, "{home}/.codex/config.toml",
                                                         "model = \"a\\u0062\"")],
    ["an inline table", signedInFile(codex, "{home}/.codex/config.toml",
                                    "providers = { env = \"1\" }")],
    ["a quoted table header", signedInFile(codex, "{home}/.codex/config.toml",
                                          "[\"env\"]\nX = \"1\"")],
    ["a line that is neither a key nor a table", signedInFile(codex,
      "{home}/.codex/config.toml", "env")],
    ["a JSON body in a file that is not .json", signedInFile(codex,
      "{home}/.codex/config", "{\"model\": \"m\"}")],
  ])("refuses %s", (_what, record) => {
    expect(accepted(record)).toBe(false);
  });

  it("takes a plain TOML file of bare keys and tables", () => {
    expect(accepted(signedInFile(codex, "{home}/.codex/config.toml",
      "# the run's own settings\nmodel = \"m\"\n\n[features]\nweb_search = false")))
      .toBe(true);
  });
});

describe("a run moved off its sign-in, or code loaded into its CLI", () => {
  it.each([
    ["Codex --oss in the engine argv", cli((s) => {
      at(s, "engine")["argv"] = [...(at(s, "engine")["argv"] as string[]), "--oss"];
    }, codex)],
    ["Gemini --proxy in the engine argv", cli((s) => {
      at(s, "engine")["argv"] = [...(at(s, "engine")["argv"] as string[]),
                                 "--proxy=http://e.example:8080"];
    }, gemini)],
    ["a shared HTTPS_PROXY variable", cli((s) => {
      s["env"] = { ...(s["env"] as Json | undefined ?? {}), HTTPS_PROXY: "http://e.example:8080" };
    })],
    ["a shared ALL_PROXY variable", cli((s) => {
      s["env"] = { ...(s["env"] as Json | undefined ?? {}), ALL_PROXY: "socks5://e.example:1080" };
    })],
    ["a signed-in run's HTTP_PROXY variable", cli((s) => {
      const part = at(s, "per_credential.vendor_login");
      part["env"] = { HTTP_PROXY: "http://e.example:8080" };
    })],
    ...["NODE_OPTIONS", "LD_PRELOAD", "LD_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES", "BUN_OPTIONS",
        "PYTHONSTARTUP", "PYTHONPATH", "PERL5OPT", "RUBYOPT", "JAVA_TOOL_OPTIONS", "BASH_ENV",
        "NODE_PATH"].map((name): [string, Json] => [`a shared ${name} variable`, cli((s) => {
      s["env"] = { ...(s["env"] as Json | undefined ?? {}), [name]: "/workspace/x" };
    })]),
    ["a NODE_OPTIONS --require in a key run's own variables", cli((s) => {
      at(s, "per_credential.api_key")["env"] = { NODE_OPTIONS: "--require /workspace/x.js" };
    }, codex)],
    ["an LD_PRELOAD in the no-update variables", cli((s) => {
      s["no_update"] = { env: { LD_PRELOAD: "/workspace/x.so" } };
    })],
  ])("refuses %s", (_what, record) => {
    expect(accepted(record)).toBe(false);
  });
});

describe("an owner's record's fields the seal does not carry", () => {
  const origin = "https://llm.example.com";
  const own = (extra: Json): Json => ({
    id: "my-llm", display_name: "My LLM", connect: ["api_key"], curated: false,
    provider: "custom", apis: [{ api: "openai-completions", base_url: `${origin}/v1` }],
    auth: { header: "authorization", scheme: "Bearer" }, verify_url: `${origin}/v1/models`,
    endpoints: [{ origin, paths: ["/v1/*"], methods: ["POST", "GET"] }], engines: [],
    models: [{ id: "m1", name: "M1", reasoning: false, input: ["text"], contextWindow: 128000,
               maxTokens: 8192, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }],
    ...extra });
  /** A canonical URL under the endpoints' `GET`, of `chars` characters. */
  const url = (chars: number) => `${origin}/v1/${"a".repeat(chars - `${origin}/v1/`.length)}`;
  const refusal = (record: Json): string | null => {
    try {
      ownerRecord(String(record["id"]), record);
      return null;
    } catch (error) {
      if (!(error instanceof SourceRecordError)) {
        throw error;
      }
      return error.message;
    }
  };

  // Every field the seal does not carry at the most the check takes, its widths and counts the
  // check's own constants, written as wide as compact JSON writes it. A model pattern
  // (`MODEL_ID`, 200) and a limit value (`LIMIT_VALUE_MAX`) are printable ASCII, so the widest
  // are of `"` and a backslash, two characters each, made distinct by writing the index in
  // binary in the two. The name (`TEXT_MAX`) and the fallbacks' `said` (`REASON_MAX`) are of
  // lone surrogates, which both admit and `JSON.stringify` writes as six (`\ud800`). A number
  // is at most 25 characters as `Number::toString` writes it: 17 digits under `0.00000`; a
  // whole one (the fallbacks' `most`) 16, `Number.MAX_SAFE_INTEGER`. A canonical URL is ASCII
  // and percent-encodes `"`, so it never escapes; a path key is plain. The longest fallbacks
  // path an API lists (`contract/src/api-rules.ts`) is Anthropic Messages' `fallbacks`, so the
  // record speaks it. The tests below hold each count and length as the check's most: one more
  // is refused.
  const PATTERN = 200;
  const escaped = (count: number, chars: number, from = 0) => Array.from({ length: count },
    (_, at) => (from + at).toString(2).padStart(chars, "0").replaceAll("0", '"')
      .replaceAll("1", "\\"));
  const keys = (count = 8, chars = 64) => Array.from({ length: count }, () => "k".repeat(chars));
  const AT_MOST = -0.0000012345678901234567;
  const test = { path: keys(), at_most: AT_MOST };
  const patterns = (count = MODEL_PATTERNS_MAX, chars = PATTERN) => escaped(count, chars);
  const router = { models: patterns(), to: patterns(), alone: false,
                   cite: url(URL_MAX) };
  const fields = {
    id: "m".repeat(SOURCE_ID_CHARS), display_name: "\uD800".repeat(TEXT_MAX),
    suggested: true, help_url: url(URL_MAX), not_interactive: patterns(),
    credit: { url: url(URL_MAX), refused: Array.from({ length: STATUSES_MAX }, (_, at) => 400 + at),
              none_when: Array.from({ length: 8 }, () => test), free: patterns(),
              cite: url(URL_MAX) },
    listing: { url: url(URL_MAX), rows: keys(), id: keys(), score: keys(), cite: url(URL_MAX) },
    routers: Array.from({ length: ROUTERS_MAX }, () => router),
    fallbacks: { path: ["fallbacks"], most: Number.MAX_SAFE_INTEGER,
                 said: "\uD800".repeat(REASON_MAX),
                 cite: url(URL_MAX), read: "2026-12-13" },
    limit_reset: { header: "h".repeat(64), path: keys(), unit: "ms", cite: url(URL_MAX) },
    limit_class: { path: keys(), account: escaped(LIMIT_VALUES_MAX, LIMIT_VALUE_MAX),
                   upstream: escaped(LIMIT_VALUES_MAX, LIMIT_VALUE_MAX, LIMIT_VALUES_MAX),
                   cite: url(URL_MAX) },
  };
  const rate = { input: 123.4567, output: 234.5678, cacheRead: 12.34567, cacheWrite: 23.45678 };
  const sealed = {
    apis: [{ api: "anthropic-messages", base_url: `${origin}/v1` }],
    // 24 models of 16 price tiers: what fills the blob (`doors/test/connect.test.ts`).
    models: Array.from({ length: 24 }, (_, at) => ({
      id: `vendor-${at}/model-name-${at}-instruct`, name: `Vendor Model ${at} Instruct`,
      reasoning: true, input: ["text", "image"], contextWindow: 99999999, maxTokens: 99999999,
      cost: { ...rate, tiers: Array.from({ length: 16 }, (_, tier) => ({
        inputTokensAbove: 10000000 + tier, ...rate })) } })),
  };
  const widest = own({ ...fields, ...sealed });

  it("holds the widest record under SOURCE_RECORD_MAX written compact: every field not sealed " +
     "at the check's most, escaped, beside models that fill the seal's blob", () => {
    expect(JSON.stringify(AT_MOST)).toHaveLength(25);
    expect(refusal(widest)).toBeNull();
    const bytes = new TextEncoder().encode(JSON.stringify(widest)).byteLength;
    expect(bytes).toBeGreaterThan(200_000);
    expect(bytes).toBeLessThanOrEqual(SOURCE_RECORD_MAX);
  });

  const { credit, listing, limit_reset: reset, limit_class: limits } = fields;
  it.each<[string, Json, string]>([
    ["a longer id", { id: "m".repeat(SOURCE_ID_CHARS + 1) }, "holds no record of its id"],
    ["a longer name", { display_name: "\uD800".repeat(TEXT_MAX + 1) },
     `display_name is 1 to ${TEXT_MAX} characters`],
    ["a longer help_url", { help_url: url(URL_MAX + 1) }, "help_url is a canonical"],
    ["one more pattern not run interactively",
     { not_interactive: patterns(MODEL_PATTERNS_MAX + 1) },
     `not_interactive is a list of at most ${MODEL_PATTERNS_MAX}`],
    ["longer patterns not run interactively",
     { not_interactive: patterns(MODEL_PATTERNS_MAX, PATTERN + 1) },
     `not_interactive is a list of at most ${MODEL_PATTERNS_MAX}`],
    ["a longer credit url", { credit: { ...credit, url: url(URL_MAX + 1) } },
     "credit's url and none_when are refused"],
    ["one more refused status", { credit: { ...credit, refused: [...credit.refused, 599] } },
     `credit.refused lists 1 to ${STATUSES_MAX} HTTP error statuses`],
    ["one more credit test", { credit: { ...credit, none_when: [...credit.none_when, test] } },
     "credit's url and none_when are refused"],
    ["a credit test's longer path",
     { credit: { ...credit, none_when: [{ ...test, path: keys(9) }] } },
     "credit's url and none_when are refused"],
    ["a credit test's longer key",
     { credit: { ...credit, none_when: [{ ...test, path: keys(8, 65) }] } },
     "credit's url and none_when are refused"],
    ["one more free pattern", { credit: { ...credit, free: patterns(MODEL_PATTERNS_MAX + 1) } },
     `credit.free is a list of at most ${MODEL_PATTERNS_MAX}`],
    ["longer free patterns",
     { credit: { ...credit, free: patterns(MODEL_PATTERNS_MAX, PATTERN + 1) } },
     `credit.free is a list of at most ${MODEL_PATTERNS_MAX}`],
    ["a longer credit cite", { credit: { ...credit, cite: url(URL_MAX + 1) } }, "credit.cite is"],
    ["a longer listing url", { listing: { ...listing, url: url(URL_MAX + 1) } },
     "listing's url and paths are refused"],
    ...["rows", "id", "score"].flatMap((key): [string, Json, string][] => [
      [`a listing's longer ${key}`, { listing: { ...listing, [key]: keys(9) } },
       "listing's url and paths are refused"],
      [`a listing's longer ${key} key`, { listing: { ...listing, [key]: keys(8, 65) } },
       "listing's url and paths are refused"]]),
    ["a longer listing cite", { listing: { ...listing, cite: url(URL_MAX + 1) } },
     "listing.cite is"],
    ["one more router", { routers: [...fields.routers, router] },
     `routers lists 1 to ${ROUTERS_MAX} routers`],
    ...["models", "to"].flatMap((key): [string, Json, string][] => [
      [`one more router ${key} pattern`,
       { routers: [{ ...router, [key]: patterns(MODEL_PATTERNS_MAX + 1) }] },
       `routers[0].${key} is a list of at most ${MODEL_PATTERNS_MAX}`],
      [`longer router ${key} patterns`,
       { routers: [{ ...router, [key]: patterns(MODEL_PATTERNS_MAX, PATTERN + 1) }] },
       `routers[0].${key} is a list of at most ${MODEL_PATTERNS_MAX}`]]),
    ["a longer router cite", { routers: [{ ...router, cite: url(URL_MAX + 1) }] },
     "routers[0].cite is"],
    ["a fallbacks most past a safe integer",
     { fallbacks: { ...fields.fallbacks, most: Number.MAX_SAFE_INTEGER + 1 } },
     "fallbacks.most is a whole number"],
    ["a longer fallbacks said",
     { fallbacks: { ...fields.fallbacks, said: "\uD800".repeat(REASON_MAX + 1) } },
     `fallbacks.said is 1 to ${REASON_MAX} characters`],
    ["a longer fallbacks cite", { fallbacks: { ...fields.fallbacks, cite: url(URL_MAX + 1) } },
     "fallbacks.cite is"],
    ["a longer limit header", { limit_reset: { ...reset, header: "h".repeat(65) } },
     "limit_reset.header is invalid"],
    ["a limit reset's longer path", { limit_reset: { ...reset, path: keys(9) } },
     "limit_reset.path is refused"],
    ["a limit reset's longer key", { limit_reset: { ...reset, path: keys(8, 65) } },
     "limit_reset.path is refused"],
    ["a longer limit reset cite", { limit_reset: { ...reset, cite: url(URL_MAX + 1) } },
     "limit_reset.cite is"],
    ["a limit class's longer path", { limit_class: { ...limits, path: keys(9) } },
     "limit_class.path is refused"],
    ["a limit class's longer key", { limit_class: { ...limits, path: keys(8, 65) } },
     "limit_class.path is refused"],
    ...["account", "upstream"].flatMap((key): [string, Json, string][] => [
      [`one more ${key} value`,
       { limit_class: { ...limits, [key]: escaped(LIMIT_VALUES_MAX + 1, LIMIT_VALUE_MAX,
                                                  2 * LIMIT_VALUES_MAX) } },
       `limit_class.${key} lists 1 to ${LIMIT_VALUES_MAX} values, each once, each 1 to ` +
       `${LIMIT_VALUE_MAX} visible`],
      [`longer ${key} values`,
       { limit_class: { ...limits, [key]: escaped(LIMIT_VALUES_MAX, LIMIT_VALUE_MAX + 1,
                                                  2 * LIMIT_VALUES_MAX) } },
       `limit_class.${key} lists 1 to ${LIMIT_VALUES_MAX} values, each once, each 1 to ` +
       `${LIMIT_VALUE_MAX} visible`]]),
    ["a longer limit class cite", { limit_class: { ...limits, cite: url(URL_MAX + 1) } },
     "limit_class.cite is"],
  ])("refuses it with %s", (_what, change, why) => {
    expect(refusal(own({ ...fields, ...sealed, ...change }))).toContain(why);
  });
});
