/**
 * The model source records (`platform/sources/`) are data that fits.
 *
 * - Every file is in the catalog (`sources/src/records.ts`), and every record passes the schema
 *   (`sourceRecord`), whose gateway part is the gateway's own check: so a record naming an
 *   API with no row in the gateway's table (`api-rules.ts`) fails here, from that one list.
 * - pi-ai's catalog supplies a known provider: a record of one speaks APIs its catalog has
 *   models for and restates each one's models' base URL, so a record overrides only as
 *   `custom`.
 * - A record that breaks the schema fails loudly, naming itself.
 * - An engine record (`cli`) pins its install by a lock committed beside the records
 *   (`sources/locks/<id>/`), keeps every secret path outside `/workspace` and outside its
 *   synced session paths, allows unattended runs only with a citation, and has no
 *   single-inference `invoke` (ADR-033 decision 2). Every key's `engines` are CLI records
 *   that run on that provider's key.
 * - An engine's lock that carries a package the gateway runs on (its catalog, pi-ai) carries
 *   the platform lock's own copy, version and integrity: the engine resolves a run's model,
 *   and takes its API, from the catalog it carries, and the gateway lists and ranks every
 *   connection's models by its own, so the two are one. On each provider such an engine keys,
 *   a model's id is on one API (`docs/decisions/untangle-2026-11/pi-catalog.md`).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { isModelType } from "@earendil-works/pi-ai/models";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { describe, expect, it } from "vitest";

import { PLATFORM } from "../../ci/paths";
import { CUT_MARGIN_MS, CUT_MOST_S } from "../../contract/src/agent-definition";
import {
  bundledRecords, bundledSources, catalogOf, fallbacksMost, ownerOrigin, ownerRecord,
  providerVendor, withOwnerRecords,
} from "../src/catalog";
import {
  PATTERN_MAX, REASON_MAX, RECORD_BOUNDS, sealedSource, sealedValues, sourceRecord, TEXT_MAX,
} from "../src/check";
import { LOCKS as LOCK_JSON } from "../src/locks";
import { lockDigest, scriptProblems } from "../src/lock";
import { RUN_BASICS, runEnv } from "../src/run-env";
import { type Install, type SourceRecord, SourceRecordError } from "../src/schema";
import { placesAt } from "../src/served";
import { signinShape } from "../src/signin";
import { supportedApis } from "../../contract/src/api-rules";
import { DECLARED_PROVIDER, source } from "../../contract/src/egress-scope";
import { Refusal } from "../../contract/src/refusal";
import { answerAfter, MATCH_TEXT_MAX, NO_ANSWER, readEvent } from "../../contract/src/run-events";
import { NAME_UNITS } from "../../contract/src/model-record";
import { CREDENTIAL_NAME, forbids } from "../../contract/src/text";
import { RECORDS_DIR, recordFiles } from "../write-records";

const SOURCES = join(PLATFORM, "sources");

function files(dir: string): Map<string, unknown> {
  return new Map(recordFiles(dir)
    .map((name) => [name.slice(0, -".json".length),
                    JSON.parse(readFileSync(join(dir, name), "utf8")) as unknown]));
}

const records = files(RECORDS_DIR);
const groq = records.get("groq") as Record<string, unknown>;
const openrouter = records.get("openrouter") as Record<string, unknown>;
const openai = records.get("openai") as Record<string, unknown>;
/** An RFC 6749 source: no bundled record is one. */
const rfc6749 = { ...openai, id: "test_oauth", display_name: "Test OAuth", connect: ["oauth"],
  engines: [], oauth: {
    protocol: "rfc6749",
    authorization_endpoint: "https://auth.openai.com/api/accounts/authorize",
    token_endpoint: "https://auth.openai.com/api/accounts/oauth/token",
    client_id: "dynamic_agent_client", client_auth: { method: "none" },
    scope: "openid offline_access" } };
const claude = records.get("claude-code") as Record<string, unknown>;
const anthropic = records.get("anthropic") as Record<string, unknown>;
const pi = records.get("pi") as Record<string, unknown>;
const geminiRecord = records.get("gemini") as Record<string, unknown>;
const codexRecord = records.get("codex") as Record<string, unknown>;
type Json = Record<string, unknown>;
const claudeCli = claude["cli"] as Json;

/** `claude` with its `cli` changed by `edit`, a deep copy. */
function cli(edit: (spec: Json) => void, record: Json = claude): Json {
  const copy = structuredClone(record);
  edit(copy["cli"] as Json);
  return copy;
}
const at = (spec: Json, path: string): Json =>
  path.split(".").reduce<Json>((node, key) => node[key] as Json, spec);

function refused(record: unknown): string {
  try {
    sourceRecord(record);
  } catch (error) {
    expect(error).toBeInstanceOf(SourceRecordError);
    return (error as Error).message;
  }
  throw new Error("the record was accepted");
}

describe("the source records", () => {
  it("are every file, each named by its id, and each fits the schema", () => {
    expect([...records.keys()].sort())
      .toEqual(bundledRecords().map((record) => (record as { id: string }).id).sort());
    for (const [name, record] of records) {
      expect(sourceRecord(record).id).toBe(name);
    }
    expect(catalogOf(bundledRecords()).ids()).toHaveLength(records.size);
  });

  it("restate pi-ai's catalog for a known provider: each API's base URL, that of its models",
     () => {
    const providers = builtinProviders();
    const gateway = [...records.values()].map(sourceRecord)
      .filter((record): record is SourceRecord & Required<Pick<SourceRecord, "upstream">> =>
        record.upstream !== undefined);
    expect(gateway.length).toBeGreaterThanOrEqual(6);
    for (const { id, upstream } of gateway) {
      expect(upstream.provider, id).not.toBe("custom");
      const provider = providers.find((entry) => entry.id === upstream.provider);
      for (const { api, base_url } of upstream.apis) {
        const spoken = provider!.getModels().filter((model) => model.api === api);
        expect(spoken.length, `${id} ${api}`).toBeGreaterThan(0);
        expect([...new Set(spoken.map((model) => model.baseUrl))], `${id} ${api}`)
          .toEqual([base_url]);
        expect(supportedApis(), id).toContain(api);
      }
    }
  });

  it("hand the gateway what it seals for each way they connect", () => {
    const record = sourceRecord(openrouter);
    expect(sealedSource(record, "api_key")).toEqual({ upstream: record.upstream,
                                                      endpoints: record.endpoints });
    expect(sealedSource(record, "oauth")).toEqual({
      upstream: record.upstream, endpoints: record.endpoints,
      key_exchange: { endpoint: "https://openrouter.ai/api/v1/auth/keys" } });
    expect(sealedSource(sourceRecord(rfc6749), "oauth").oauth).toMatchObject({
      client_auth: { method: "none" },
      token_endpoint: "https://auth.openai.com/api/accounts/oauth/token" });
    expect(() => sealedSource(sourceRecord(groq), "oauth")).toThrow(SourceRecordError);
    expect(() => sealedSource(sourceRecord(rfc6749), "api_key")).toThrow(SourceRecordError);
    expect(() => sealedSource(sourceRecord(claude), "api_key")).toThrow(SourceRecordError);
  });

  it("seal values the gateway's own rule reads back byte for byte, so a connection is brought " +
     "forward to any record's (`gateway/src/forward.ts` `recorded`)", () => {
    const records = bundledSources();
    const sealing = records.ids().map((id) => records.get(id)!)
      .filter((record) => record.upstream !== undefined && record.endpoints !== undefined);
    expect(sealing.length).toBeGreaterThan(1);
    for (const record of sealing) {
      const values = sealedValues(record);
      expect(JSON.stringify(source(structuredClone(values), false)), record.id)
        .toBe(JSON.stringify(values));
    }
  });

  it("bound an authorize param at TEXT_MAX code points, its refusal naming the width", () => {
    const at = (value: string) => sourceRecord({ ...openrouter, oauth: {
      ...(openrouter["oauth"] as object), authorize_params: { key_label: value } } });
    expect(at("\u{1F511}".repeat(TEXT_MAX)).oauth!.authorize_params["key_label"])
      .toHaveLength(2 * TEXT_MAX);
    expect(() => at("\u{1F511}".repeat(TEXT_MAX + 1)))
      .toThrow(`each value is 1 to ${TEXT_MAX} printable characters`);
  });

  it("bound an MCP entry's and a door's fixed text at REASON_MAX code points, each refusal " +
     "naming the width", () => {
    const wide = (n: number) => "\u{1F511}".repeat(n);
    const said = `1 to ${REASON_MAX} characters, none a control character`;
    for (const transport of ["http", "stdio"]) {
      const note = (n: number) => cli((s) => { at(s, `mcp.${transport}`)["note"] = wide(n); });
      expect(() => sourceRecord(note(REASON_MAX)), transport).not.toThrow();
      expect(refused(note(REASON_MAX + 1)), transport).toContain(said);
    }
    const door = (n: number) => cli((s) => { at(s, "mcp.door")["note"] = wide(n); }, codexRecord);
    expect(() => sourceRecord(door(REASON_MAX))).not.toThrow();
    expect(refused(door(REASON_MAX + 1))).toContain(said);
  });

  it("bound a login's patterns at PATTERN_MAX units, the refusal naming the width", () => {
    const login = (n: number) => cli((s) => { at(s, "login")["url_pattern"] = "a".repeat(n); });
    expect(() => sourceRecord(login(PATTERN_MAX))).not.toThrow();
    expect(refused(login(PATTERN_MAX + 1)))
      .toContain(`url_pattern is a regular expression of 1 to ${PATTERN_MAX} units`);
  });

  it("hold a session folder's marker folders to a home path's width, as every path under " +
     "{home} is", () => {
    // `{home}/`, then segments of 99 characters and a slash, to `width` in all.
    const deep = (width: number) => {
      let path = "{home}/";
      while (width - path.length > 100) {
        path += `${"a".repeat(99)}/`;
      }
      return `${path}${"b".repeat(width - path.length - 1)}/`;
    };
    const folder = (dir: string) => cli((s) => {
      at(s, "session_folder.markers")["dirs"] = [dir]; }, geminiRecord);
    expect(deep(RECORD_BOUNDS.homePath)).toHaveLength(RECORD_BOUNDS.homePath);
    expect(() => sourceRecord(folder(deep(RECORD_BOUNDS.homePath)))).not.toThrow();
    expect(refused(folder(deep(RECORD_BOUNDS.homePath + 1))))
      .toContain("cli.session_folder.markers.dirs' each <id>/<file>");
  });

  it("take a login's model as wide as a model's id, and each credential once", () => {
    const model = (width: number) => cli((s) => {
      at(s, "login.model")["id"] = "m".repeat(width); });
    expect(() => sourceRecord(model(NAME_UNITS))).not.toThrow();
    expect(refused(model(NAME_UNITS + 1))).toContain("cli.login.model.id is invalid");
    expect(refused(cli((s) => { s["credential"] = ["vendor_login", "api_key", "api_key"]; })))
      .toContain("cli.credential lists vendor_login and api_key, at least one, each once");
  });

  it("refuse a flag more riding each folder's grant by the grant's shape, a flag then the " +
     "folder", () => {
    expect(refused(cli((s) => {
      at(s, "folders")["argv_each"] = ["--add-dir", "{folder}", "--yolo"]; })))
      .toContain("cli.folders.argv_each is a flag then {folder}");
  });

  it("mark models not interactive only as a gateway source's list of model patterns", () => {
    const at = (not_interactive: unknown) => sourceRecord({ ...openrouter, not_interactive });
    expect(at(["*:batch", "x/*"]).not_interactive).toEqual(["*:batch", "x/*"]);
    for (const bad of [[], ["*:batch", "*:batch"], "*:batch", [""], ["a b"], [1],
                       Array.from({ length: 17 }, (_, n) => `m${n}`)]) {
      expect(() => at(bad), JSON.stringify(bad)).toThrow(SourceRecordError);
    }
    expect(() => sourceRecord({ ...claude, not_interactive: ["*"] })).toThrow(SourceRecordError);
  });

  it("say how a key reports what it can pay for only as a gateway source's read at a GET its " +
     "endpoints allow, refusal statuses and free model patterns", () => {
    const credit = openrouter["credit"] as Record<string, unknown>;
    const at = (change: Record<string, unknown>) =>
      sourceRecord({ ...openrouter, credit: { ...credit, ...change } });
    expect(at({}).credit).toEqual(credit);
    const test = { path: ["data", "is_free_tier"], equals: true };
    for (const bad of [{ url: "https://openrouter.ai/api/v1/elsewhere" },
                       { url: "https://evil.test/api/v1/key" }, { url: "http://openrouter.ai/x" },
                       { none_when: [] }, { none_when: [{ path: [], equals: true }] },
                       { none_when: [{ path: ["data"], equals: 1 }] },
                       { none_when: [{ path: ["data"], at_most: "0" }] },
                       { none_when: [{ ...test, at_most: 0 }] },
                       { none_when: Array.from({ length: 9 }, () => test) },
                       { refused: [] }, { refused: [402, 402] }, { refused: [200] },
                       { free: [] }, { free: ["*:free", "*:free"] }, { free: ["a b"] },
                       { cite: "http://openrouter.ai/docs" }, { extra: 1 }]) {
      expect(() => at(bad), JSON.stringify(bad)).toThrow(SourceRecordError);
    }
    expect(() => sourceRecord({ ...claude, credit })).toThrow(SourceRecordError);
  });

  it("say where a vendor lists the models it serves a key only as a gateway source's read at " +
     "a GET its endpoints allow, its score optional", () => {
    const listing = openrouter["listing"] as Record<string, unknown>;
    const at = (change: Record<string, unknown>) =>
      sourceRecord({ ...openrouter, listing: { ...listing, ...change } });
    expect(at({}).listing).toEqual(listing);
    const { score: _score, ...unscored } = listing;
    expect(sourceRecord({ ...openrouter, listing: unscored }).listing).toEqual(unscored);
    for (const bad of [{ url: "https://openrouter.ai/api/v1/elsewhere" },
                       { url: "https://evil.test/api/v1/models/user" },
                       { url: "https://openrouter.ai/api/v1/models/user?all=1" },
                       { rows: [] }, { id: "id" }, { score: ["a.b"] },
                       { score: Array.from({ length: 9 }, () => "x") },
                       { cite: "http://openrouter.ai/docs" }, { extra: 1 }]) {
      expect(() => at(bad), JSON.stringify(bad)).toThrow(SourceRecordError);
    }
    expect(() => sourceRecord({ ...claude, listing })).toThrow(SourceRecordError);
  });

  it("say where a vendor reads a request's fallback models only as a gateway source's body " +
     "field every API it speaks lists fallbacks in, and how many it takes, cited, one place a " +
     "provider", () => {
    const fallbacks = openrouter["fallbacks"] as Record<string, unknown>;
    // OpenRouter refuses a request whose `models` lists more than 3 with a 400.
    expect(sourceRecord(openrouter).fallbacks).toEqual({
      path: ["models"], most: 3, said: fallbacks["said"],
      cite: "https://openrouter.ai/docs/guides/routing/model-fallbacks", read: "2026-12-13" });
    // The Messages API lists its own `fallbacks` field; the completions API does not.
    expect(sourceRecord({ ...anthropic, fallbacks: { ...fallbacks, path: ["fallbacks"] } })
      .fallbacks?.path).toEqual(["fallbacks"]);
    // Its count is the vendor's own page's, whatever that documents: no platform bound.
    expect(sourceRecord({ ...openrouter, fallbacks: { ...fallbacks, most: 10 } })
      .fallbacks?.most).toBe(10);
    for (const bad of [{ path: ["fallbacks"] }, { path: ["route"] }, { path: [] },
                       { path: ["models", "list"] }, { path: "models" },
                       { cite: "http://openrouter.ai/docs" }, { most: 0 }, { most: 2.5 },
                       { most: "3" }, { most: undefined }, { most: Number.MAX_SAFE_INTEGER + 1 },
                       { said: undefined }, { said: "" }, { read: undefined },
                       { read: "13 December" }]) {
      expect(() => sourceRecord({ ...openrouter, fallbacks: { ...fallbacks, ...bad } }),
             JSON.stringify(bad)).toThrow(SourceRecordError);
    }
    expect(() => sourceRecord({ ...claude, fallbacks })).toThrow(SourceRecordError);
    // A path is held to the APIs' lists alone, no count or key width of its own: past them it
    // is one no API lists.
    for (const path of [["models", "a", "b", "c", "d"], ["m".repeat(65)], [1], "models"]) {
      expect(() => sourceRecord({ ...openrouter, fallbacks: { ...fallbacks, path } }),
             JSON.stringify(path))
        .toThrow("fallbacks.path is a field every API the source speaks lists fallbacks in");
    }
    // A run finds the place by its key's provider alone, so a provider's records name one.
    const twin = { ...openrouter, id: "openrouter_twin", display_name: "Twin" };
    expect(providerVendor(catalogOf([...bundledRecords(), twin]), "openrouter").fallbacks)
      .toEqual(sourceRecord(openrouter).fallbacks);
    const { fallbacks: _none, ...placeless } = twin as Record<string, unknown>;
    expect(() => catalogOf([...bundledRecords(), placeless]))
      .toThrow("its fallbacks are not its provider's other records'");
    expect(providerVendor(bundledSources(), "groq").fallbacks).toBeUndefined();
    expect(providerVendor(bundledSources(), "custom").fallbacks).toBeUndefined();
    // As many as its vendor takes in a request, the one rule the owner's hand, its reserve
    // and the gateway hold a list to: none where its record names no list.
    expect(fallbacksMost(providerVendor(bundledSources(), "openrouter"))).toBe(3);
    expect(fallbacksMost(providerVendor(bundledSources(), "groq"))).toBe(0);
    expect(fallbacksMost(undefined)).toBe(0);
  });

  it("say when a vendor's limit resets only as a gateway source's header or answer path, or " +
     "both, a unit the gateway reads and a cite", () => {
    const reset = openrouter["limit_reset"] as Record<string, unknown>;
    expect(sourceRecord(openrouter).limit_reset).toEqual({
      header: "x-ratelimit-reset", path: ["error", "metadata", "headers", "X-RateLimit-Reset"],
      unit: "ms", cite: "https://openrouter.ai/blog/tutorials/llm-api-rate-limits/" });
    expect(sourceRecord({ ...openrouter, limit_reset: { ...reset, unit: "s" } }).limit_reset
      ?.unit).toBe("s");
    for (const bad of [{ header: "X-RateLimit-Reset" }, { header: "x reset" }, { header: "" },
                       { unit: "seconds" }, { unit: "us" }, { unit: 1000 },
                       { cite: "http://openrouter.ai/docs" }, { most: 3 },
                       { path: [] }, { path: "error" }, { path: ["error", 1] },
                       { path: ["error", "a b"] }, { path: Array<string>(9).fill("error") }]) {
      expect(() => sourceRecord({ ...openrouter, limit_reset: { ...reset, ...bad } }),
             JSON.stringify(bad)).toThrow(SourceRecordError);
    }
    // Either carrier alone is read; with neither, the record states nothing and is refused.
    for (const missing of ["header", "path"]) {
      const { [missing]: _gone, ...rest } = reset;
      expect(sourceRecord({ ...openrouter, limit_reset: rest }).limit_reset, missing)
        .toEqual(rest);
    }
    for (const missing of [["header", "path"], ["unit"], ["cite"]]) {
      const rest = Object.fromEntries(Object.entries(reset)
        .filter(([key]) => !missing.includes(key)));
      expect(() => sourceRecord({ ...openrouter, limit_reset: rest }), missing.join())
        .toThrow(SourceRecordError);
    }
    expect(() => sourceRecord({ ...claude, limit_reset: reset })).toThrow(SourceRecordError);
    // A source that states none carries none.
    expect(sourceRecord(anthropic).limit_reset).toBeUndefined();
    // The gateway finds it by its key's provider alone, so a provider's records state one.
    const twin = { ...openrouter, id: "openrouter_twin", display_name: "Twin" };
    expect(providerVendor(catalogOf([...bundledRecords(), twin]), "openrouter").limit_reset)
      .toEqual(sourceRecord(openrouter).limit_reset);
    expect(() => catalogOf([...bundledRecords(), { ...twin, limit_reset: { ...reset,
                                                                            unit: "s" } }]))
      .toThrow("its limit_reset are not its provider's other records'");
    expect(providerVendor(bundledSources(), "groq").limit_reset).toBeUndefined();
  });

  it("say which limit a vendor refused a call for only as a gateway source's answer path and " +
     "its account and upstream values, each in one class, and a cite, one place a provider",
     () => {
    const limit = openrouter["limit_class"] as Record<string, unknown>;
    expect(sourceRecord(openrouter).limit_class).toEqual({
      path: ["error", "metadata", "limit_source"],
      account: ["openrouter_free_tier_per_minute", "openrouter_free_tier_daily"],
      upstream: ["upstream_provider_shared_pool"],
      cite: "https://openrouter.ai/blog/tutorials/llm-api-rate-limits/" });
    for (const bad of [{ account: ["upstream_provider_shared_pool"] },
                       { account: [] }, { upstream: [] }, { account: "daily" },
                       { upstream: ["shared pool"] }, { upstream: [""] },
                       { account: ["daily", "daily"] }, { account: Array<string>(9).fill("a") },
                       { path: [] }, { path: "error" }, { path: ["error", 1] },
                       { path: Array<string>(9).fill("error") },
                       { cite: "http://openrouter.ai/docs" }, { most: 3 }]) {
      expect(() => sourceRecord({ ...openrouter, limit_class: { ...limit, ...bad } }),
             JSON.stringify(bad)).toThrow(SourceRecordError);
    }
    for (const missing of ["path", "account", "upstream", "cite"]) {
      const { [missing]: _gone, ...rest } = limit;
      expect(() => sourceRecord({ ...openrouter, limit_class: rest }), missing)
        .toThrow(SourceRecordError);
    }
    expect(() => sourceRecord({ ...claude, limit_class: limit })).toThrow(SourceRecordError);
    // A source that states none carries none.
    expect(sourceRecord(anthropic).limit_class).toBeUndefined();
    // The gateway finds it by its key's provider alone, so a provider's records state one.
    const twin = { ...openrouter, id: "openrouter_twin", display_name: "Twin" };
    expect(providerVendor(catalogOf([...bundledRecords(), twin]), "openrouter").limit_class)
      .toEqual(sourceRecord(openrouter).limit_class);
    expect(() => catalogOf([...bundledRecords(), { ...twin, limit_class: { ...limit,
                                                                            upstream: ["x"] } }]))
      .toThrow("its limit_class are not its provider's other records'");
    expect(providerVendor(bundledSources(), "groq").limit_class).toBeUndefined();
  });

  it("take an issuer, bare or with a path, and its RFC 9207 flag", () => {
    for (const issuer of ["https://auth.openai.com", "https://auth.openai.com/tenant"]) {
      const record = sourceRecord({ ...rfc6749, oauth: {
        ...(rfc6749["oauth"] as object), issuer,
        authorization_response_iss_parameter_supported: true } });
      expect(record.oauth).toMatchObject({ issuer,
                                           authorization_response_iss_parameter_supported: true });
    }
    expect(sourceRecord(rfc6749).oauth).not.toHaveProperty("issuer");
  });

  it("are copies, so a reader cannot change the bundled data", () => {
    const first = catalogOf(bundledRecords()).get("groq")!;
    expect(Object.isFrozen(first)).toBe(true);
    const [api] = first.upstream!.apis as unknown as { base_url: string }[];
    expect(() => { api!.base_url = "https://evil.test"; }).toThrow();
    expect(catalogOf(bundledRecords()).get("groq")!.upstream!.apis[0]!.base_url)
      .toBe("https://api.groq.com/openai/v1");
    expect(catalogOf(bundledRecords()).get("Groq")).toBeUndefined();
    expect(catalogOf(bundledRecords()).get("nope")).toBeUndefined();
  });
});

describe("the key exchange's residual mix-up", () => {
  const exchange = String(openrouter["id"]);
  const uncurated = { ...rfc6749, id: "mcp_server_x", curated: false };
  const without = bundledRecords().filter((record) => (record as Json)["id"] !== exchange);

  it("is no catalog with an uncurated authorization server beside a key exchange", () => {
    expect(() => catalogOf([...bundledRecords(), uncurated])).toThrow(SourceRecordError);
    expect(() => catalogOf([uncurated, ...bundledRecords()])).toThrow(/does not curate/);
  });

  it("serves one where no key exchange is, an uncurated key beside one, and the curated alone",
     () => {
    expect(catalogOf([...without, uncurated]).get("mcp_server_x")).toMatchObject({
      curated: false, oauth: { protocol: "rfc6749" } });
    const key = { ...groq, id: "package_key", curated: false };
    expect(catalogOf([...bundledRecords(), key]).get("package_key")?.curated).toBe(false);
    expect(catalogOf(bundledRecords()).get(exchange)).not.toHaveProperty("curated");
  });

  it("marks a record uncurated only as false", () => {
    expect(refused({ ...groq, curated: true })).toMatch(/curated is false or absent/);
    expect(refused({ ...groq, curated: "false" })).toMatch(/curated is false or absent/);
  });

  it("counts a record marked curated at all as uncurated, beside a key exchange", () => {
    expect(() => catalogOf([...bundledRecords(), { ...uncurated, curated: true }]))
      .toThrow(/does not curate/);
  });
});

describe("an owner's own record", () => {
  const MODEL = { id: "m1", name: "M1", reasoning: false, input: ["text"], contextWindow: 128000,
                  maxTokens: 8192, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } };
  const OWN = Object.freeze({
    id: "my-llm", display_name: "My LLM", connect: ["api_key"], curated: false,
    provider: "custom",
    apis: [{ api: "openai-completions", base_url: "https://llm.example.com/v1" }],
    auth: { header: "authorization", scheme: "Bearer" },
    verify_url: "https://llm.example.com/v1/models",
    endpoints: [{ origin: "https://llm.example.com", paths: ["/v1/chat/completions"],
                  methods: ["POST"] },
                { origin: "https://llm.example.com", paths: ["/v1/models"], methods: ["GET"] }],
    engines: [], models: [MODEL] });
  const refusedOwn = (change: Json, id = "my-llm"): string => {
    try {
      ownerRecord(id, { ...OWN, ...change });
    } catch (error) {
      expect(error).toBeInstanceOf(SourceRecordError);
      return (error as Error).message;
    }
    throw new Error("an owner's record was served");
  };

  it("is a declared endpoint, uncurated, keyed, its file's id, at one origin", () => {
    const record = ownerRecord("my-llm", OWN);
    expect(record).toMatchObject({ id: "my-llm", curated: false, connect: ["api_key"],
                                   upstream: { provider: "custom", models: [MODEL] } });
    expect(ownerOrigin(record)).toBe("https://llm.example.com");
  });

  it.each([
    ["another id than its file's", {}, "your-llm", /holds no record of its id/],
    ["an id no source has", { id: "x".repeat(65) }, "x".repeat(65), /holds no record of its id/],
    ["a platform record's id", { id: "groq" }, "groq", /another record's/],
    ["no curated mark", { curated: undefined }, "my-llm", /curated: false/],
    ["a vendor's provider", { provider: "openai", models: undefined }, "my-llm",
     /declared endpoint/],
    ["a second origin", { endpoints: [...OWN.endpoints, { origin: "https://other.example.com",
                                                          paths: ["/x"], methods: ["GET"] }] },
     "my-llm", /one origin/],
    ["an internal host", JSON.parse(JSON.stringify(OWN).replaceAll(
      "llm.example.com", "metadata.google.internal")) as Json, "my-llm",
     /refused by the gateway's own check/],
    ["no models", { models: undefined }, "my-llm", /refused by the gateway's own check/],
  ])("is refused, saying why, with %s", (_what, change, id, why) => {
    expect(refusedOwn(change as Json, id)).toMatch(why);
  });

  it("connects by a pasted key alone: an OAuth client the record check takes is refused", () => {
    const oauth = { protocol: "rfc6749",
                    authorization_endpoint: "https://llm.example.com/authorize",
                    token_endpoint: "https://llm.example.com/token", client_id: "my-client",
                    client_auth: { method: "none" } };
    const client = { ...OWN, connect: ["api_key", "oauth"], oauth };
    expect(sourceRecord(client).oauth).toMatchObject({ protocol: "rfc6749" });
    expect(refusedOwn(client)).toMatch(/pasted key alone/);
    expect(refusedOwn({ connect: ["oauth"], oauth })).toMatch(/pasted key alone/);
    expect(refusedOwn({ oauth })).toMatch(/pasted key alone/);
  });

  it("sits beside the platform's records, one that no longer fits held apart as its refusal: " +
     "read as no record, and listed by no id", () => {
    const misfit = new Refusal("invalid", "my-old-llm does not fit");
    const sources = withOwnerRecords(new Map<string, SourceRecord | Refusal>([
      ["my-llm", ownerRecord("my-llm", OWN)], ["my-old-llm", misfit]]));
    expect(sources.get("my-llm")).toMatchObject({ id: "my-llm" });
    expect(sources.get("groq")).toEqual(bundledSources().get("groq"));
    expect(sources.get("my-old-llm")).toBeUndefined();
    expect(sources.refused("my-old-llm")).toBe(misfit);
    expect([sources.refused("my-llm"), sources.refused("groq")]).toEqual([undefined, undefined]);
    expect(sources.ids()).toEqual([...bundledSources().ids(), "my-llm"]);
    expect(sources.ids().every((id) => sources.get(id) !== undefined)).toBe(true);
  });

  it("holds any uncurated record to one origin, and leaves the platform's as they are", () => {
    const second = [...(groq["endpoints"] as unknown[]),
                    { origin: "https://other.example.com", paths: ["/x"], methods: ["GET"] }];
    expect(refused({ ...groq, curated: false, endpoints: second })).toMatch(/one origin/);
    expect(sourceRecord({ ...groq, endpoints: second }).endpoints).toHaveLength(second.length);
  });
});

describe("the engine records", () => {
  const engines = [...records.values()].map(sourceRecord)
    .filter((record) => record.cli !== undefined);
  const keys = [...records.values()].map(sourceRecord)
    .filter((record) => record.connect.includes("api_key"));

  it("are the three vendor CLIs and pi's, none with an invoke", () => {
    expect(engines.map((record) => record.id).sort())
      .toEqual(["claude-code", "codex", "gemini", "pi"]);
    for (const record of engines) {
      expect(record.cli, record.id).not.toHaveProperty("invoke");
      expect(record.cli, record.id).not.toHaveProperty("state_paths");
    }
  });

  it("pin each npm install by the lock committed beside the records", () => {
    const LOCKS = join(SOURCES, "locks");
    const npm = engines.filter((record) => record.cli!.install.manager === "npm");
    expect(readdirSync(LOCKS).sort()).toEqual(npm.map((record) => record.id).sort());
    for (const record of npm) {
      const install = record.cli!.install as Extract<Install, { manager: "npm" }>;
      const raw = readFileSync(join(LOCKS, record.id, "package-lock.json"));
      expect(createHash("sha256").update(raw).digest("hex"), record.id).toBe(install.lock_sha256);
      const manifest = JSON.parse(readFileSync(join(LOCKS, record.id, "package.json"), "utf8")) as Json;
      expect(manifest["dependencies"], record.id).toEqual({ [install.package]: install.version });
      const lock = JSON.parse(raw.toString("utf8")) as { packages: Record<string, Json> };
      const entry = lock.packages[`node_modules/${install.package}`]!;
      expect(entry["version"], record.id).toBe(install.version);
      expect(entry["integrity"], record.id).toBe(install.integrity);
      expect(Object.keys((entry["bin"] ?? {}) as Json), record.id).toContain(install.bin);
      expect(Object.values(lock.packages).every((item) => item["resolved"] === undefined
        || String(item["resolved"]).startsWith("https://registry.npmjs.org/")), record.id)
        .toBe(true);
      // The lock the runner's install reads (`src/locks.ts`) is this one, by the digest it checks.
      expect(lockDigest(LOCK_JSON[record.id]), record.id).toBe(install.lock_sha256);
    }
  });

  it("say what each install script does where an engine installs with none: the file it " +
     "places, or why it changes nothing the CLI runs on", () => {
    // Claude Code's script places its native binary; the others' are no-ops or optional
    // native builds. A pin bump whose lock adds a script, drops one, or moves a scripted
    // package off the version its script was read at, fails here.
    for (const record of engines.filter((each) => each.cli!.install.manager === "npm")) {
      const install = record.cli!.install as Extract<Install, { manager: "npm" }>;
      expect(scriptProblems(install, LOCK_JSON[record.id]), record.id).toEqual([]);
    }
  });

  it("read an inert script again when a pin bump moves its package to another version", () => {
    const install = sourceRecord(pi).cli!.install as Extract<Install, { manager: "npm" }>;
    const script = install.inert_scripts![0]!;
    const lock = structuredClone(LOCK_JSON["pi"]) as { packages: Record<string, Json> };
    lock.packages[script.package] = { ...lock.packages[script.package], version: "99.0.0" };
    expect(scriptProblems(install, lock)).toEqual([
      `${script.package} is 99.0.0 in the lock, but its script was read at ${script.version}`]);
    // Its cite is the script's source at that version, so the version moved alone is refused.
    expect(refused(cli((spec) => {
      (at(spec, "install")["inert_scripts"] as Json[])[0]!["version"] = "99.0.0";
    }, pi))).toMatch(/inert_scripts\[0\]\.cite is the script's source at its version/);
    // And it is that package's source: another package at the same version is refused.
    expect(refused(cli((spec) => {
      const protobufjs = (at(spec, "install")["inert_scripts"] as Json[])[1]!;
      expect([protobufjs["package"], protobufjs["version"]])
        .toEqual(["node_modules/protobufjs", "7.6.6"]);
      protobufjs["cite"] = "https://unpkg.com/@google/genai@7.6.6/package.json";
    }, pi))).toMatch(/inert_scripts\[1\]\.cite is the script's source at its version/);
    // Nor another package whose name ends in its name: the path starts with it.
    expect(refused(cli((spec) => {
      const protobufjs = (at(spec, "install")["inert_scripts"] as Json[])[1]!;
      protobufjs["cite"] = "https://unpkg.com/@someone/protobufjs@7.6.6/scripts/postinstall.js";
    }, pi))).toMatch(/inert_scripts\[1\]\.cite is the script's source at its version/);
  });

  it("read the placed script again when a pin bump moves its package to another version", () => {
    const install = sourceRecord(claude).cli!.install as Extract<Install, { manager: "npm" }>;
    const lock = structuredClone(LOCK_JSON["claude-code"]) as { packages: Record<string, Json> };
    const path = "node_modules/@anthropic-ai/claude-code";
    lock.packages[path] = { ...lock.packages[path], version: "2.2.0" };
    expect(scriptProblems(install, lock)).toEqual([
      `${path} is 2.2.0 in the lock, but placed.cite was not read at it`]);
  });

  it("carry the gateway's own copy of every package the gateway runs on", () => {
    type Lock = { packages: Record<string, { version?: string; integrity?: string }> };
    const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Lock;
    const platform = read(join(PLATFORM, "package-lock.json")).packages;
    const gateway = JSON.parse(readFileSync(join(PLATFORM, "gateway", "package.json"),
                                            "utf8")) as { dependencies: Json };
    const npm = engines.filter((record) => record.cli!.install.manager === "npm");
    const carried: string[] = [];
    for (const name of Object.keys(gateway.dependencies)) {
      const own = platform[`gateway/node_modules/${name}`] ?? platform[`node_modules/${name}`]!;
      for (const record of npm) {
        const lock = read(join(SOURCES, "locks", record.id, "package-lock.json")).packages;
        for (const [path, entry] of Object.entries(lock)) {
          if (path.endsWith(`node_modules/${name}`)) {
            carried.push(record.id);
            expect({ version: entry.version, integrity: entry.integrity }, `${record.id} ${path}`)
              .toEqual({ version: own.version, integrity: own.integrity });
          }
        }
      }
    }
    expect(carried.length).toBeGreaterThan(0);
    // The engine then resolves a run's model by its id alone, whatever its case (pi's
    // `resolveCliModel`), and takes that entry's API: so on each provider it keys, an id is on
    // one API, the one the owner hands the run's base. A declared endpoint's models are its
    // own, all on its one API (`egress-scope.ts` `modelUpstream`), in no catalog.
    for (const record of engines.filter((each) => carried.includes(each.id))) {
      for (const provider of Object.keys(record.cli!.api_key_env ?? {})
        .filter((provider) => provider !== DECLARED_PROVIDER)) {
        const ids = builtinProviders().find((each) => each.id === provider)!.getModels()
          .filter((model) => isModelType(model, "chat")).map((model) => model.id.toLowerCase());
        expect(ids.filter((id, at) => ids.indexOf(id) !== at), `${record.id} ${provider}`)
          .toEqual([]);
      }
    }
  });

  it("cite a vendor page for every unattended run they allow at each place, and say why for " +
     "the rest", () => {
    const verdicts = Object.fromEntries(engines.map((record) => [record.id,
      Object.fromEntries(Object.entries(record.cli!.unattended).map(([place, kinds]) =>
        [place, Object.fromEntries(Object.entries(kinds).map(([kind, entry]) =>
          [kind, entry!.allowed]))]))]));
    expect(verdicts).toEqual({
      "claude-code": { device: { vendor_login: true, api_key: true },
                       sandbox: { vendor_login: true, api_key: true } },
      codex: { device: { vendor_login: true, api_key: true },
               sandbox: { vendor_login: false, api_key: true } },
      gemini: { device: { vendor_login: false, api_key: true },
                sandbox: { vendor_login: false, api_key: true } },
      pi: { device: { api_key: true }, sandbox: { api_key: true } },
    });
    expect(sourceRecord(claude).cli!.unattended.sandbox.vendor_login).toMatchObject({
      allowed: true, cite: "https://code.claude.com/docs/en/legal-and-compliance" });
    // Codex's hosted refusal cites its page and says what OpenAI's terms leave open, not that
    // they forbid it: the founder decided it stays off (ADR-040 decision 9). On the user's own
    // computer the same pages allow it.
    const codex = sourceRecord(records.get("codex")).cli!;
    const hosted = codex.unattended.sandbox.vendor_login!;
    expect(hosted).toMatchObject({ allowed: false, cite: expect.stringMatching(/^https:\/\//) });
    expect(hosted.allowed === false && hosted.reason).toMatch(/^Unclear: /);
    expect(codex.login!.use).toMatchObject({ device: { verdict: "allowed" },
                                             sandbox: { verdict: "unclear" } });
    // Gemini's refusal names Google's own route for a third-party agent, at either place: an
    // API key.
    const gemini = sourceRecord(records.get("gemini")).cli!;
    for (const place of ["device", "sandbox"] as const) {
      const refused = gemini.unattended[place].vendor_login!;
      expect(refused.allowed === false && refused.reason).toMatch(/API key/);
      expect(gemini.login!.use[place].verdict).toBe("forbidden");
    }
  });

  it("give pi an API key only, never a subscription's sign-in (ADR-034 decision 1.3)", () => {
    const spec = sourceRecord(pi).cli!;
    expect(spec.credential).toEqual(["api_key"]);
    expect(spec).not.toHaveProperty("login");
    expect(spec.hosts.login).toEqual([]);
    expect(() => sourceRecord(cli((s) => { s["credential"] = ["vendor_login",
      "api_key"]; }, pi))).toThrow(SourceRecordError);
  });

  it("send Claude's token refresh to platform.claude.com, and never run it bare signed in", () => {
    const spec = sourceRecord(claude).cli!;
    expect(spec.hosts.provider).toContain("platform.claude.com");
    expect(spec.per_credential?.vendor_login?.forbid_argv).toContain("--bare");
  });

  it("are each key's engines, each one running on that provider's key", () => {
    const catalog = catalogOf(bundledRecords());
    const runs = Object.fromEntries(keys.map((record) => [record.id, catalog.get(record.id)!.engines]));
    expect(runs).toMatchObject({ anthropic: ["claude-code", "pi"], openai: ["codex", "pi"],
                                 xai: ["pi"], google_ai_studio: ["gemini", "pi"] });
    for (const record of keys) {
      for (const engine of record.engines!) {
        expect(sourceRecord(records.get(engine)).cli!.api_key_env![record.upstream!.provider],
               `${record.id} → ${engine}`).toBeDefined();
      }
    }
    for (const engine of ["codex", "nope", "groq"]) {
      expect(() => catalogOf([...bundledRecords().filter((record) =>
        (record as Json)["id"] !== "anthropic"), { ...anthropic, engines: [engine] }])
        .get("anthropic")).toThrow(/^source record "anthropic": engine /);
    }
  });

  it("name what an API-key run's environment sets, and nothing for a signed-in run", () => {
    const catalog = catalogOf(bundledRecords());
    expect(runEnv(catalog, "claude-code", "api_key").api_key_env["anthropic"])
      .toEqual({ base_url: "ANTHROPIC_BASE_URL", api_key: "ANTHROPIC_API_KEY", base: "sealed" });
    // Codex's base URL is its own model provider's, set in its API-key argv (OPENAI_BASE_URL
    // is ignored since Codex 0.119.0).
    expect(runEnv(catalog, "codex", "api_key").api_key_env["openai"])
      .toEqual({ base_url: null, api_key: "CODEX_API_KEY", base: "sealed" });
    expect(sourceRecord(records.get("codex")).cli!.per_credential!.api_key!.argv)
      .toEqual(["-c", "forced_login_method=\"api\"", "-c", "model_provider=\"tinyassets\"",
                "-c", "model_providers.tinyassets.name=\"TinyAssets\"",
                "-c", "model_providers.tinyassets.base_url=\"{base_url}\"",
                "-c", "model_providers.tinyassets.env_key=\"CODEX_API_KEY\"",
                "-c", "model_providers.tinyassets.wire_api=\"responses\""]);
    expect(runEnv(catalog, "gemini", "api_key").api_key_env["google"]).toEqual({
      base_url: "GOOGLE_GEMINI_BASE_URL", api_key: "GEMINI_API_KEY", base: "connection" });
    for (const engine of ["claude-code", "codex", "gemini"]) {
      const signedIn = runEnv(catalog, engine, "vendor_login");
      expect(signedIn.api_key_env, engine).toEqual({});
      expect(signedIn.forbid_env.length, engine).toBeGreaterThan(0);
    }
    expect(runEnv(catalog, "claude-code", "vendor_login").forbid_env)
      .toEqual(expect.arrayContaining(["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL",
                                       "ANTHROPIC_AUTH_TOKEN"]));
    // Only a served CLI record, on a credential it runs on.
    for (const [engine, credential] of [["pi", "vendor_login"],
                                        ["anthropic", "api_key"], ["nope", "api_key"]] as const) {
      expect(() => runEnv(catalog, engine, credential), engine).toThrow(SourceRecordError);
    }
  });

  it("build every run's environment from an allow-list, nothing credential-shaped in it",
     () => {
    const catalog = catalogOf(bundledRecords());
    // No trust bundle: a CLI calls its doors through its place's forwarder, never over TLS.
    expect(RUN_BASICS).toEqual(["PATH", "LANG", "LC_ALL", "TERM", "TZ", "TMPDIR", "USER",
                                "SHELL"]);
    for (const record of engines) {
      for (const credential of record.cli!.credential) {
        const run = runEnv(catalog, record.id, credential);
        const what = `${record.id} ${credential}`;
        expect(run.env["HOME"], what).toBe("{home}");
        expect(run.inherit, what).toBe(RUN_BASICS);
        const own = new Set(["HOME", ...Object.keys(record.cli!.home_env),
          ...Object.keys(record.cli!.env ?? {}),
          ...Object.keys("env" in record.cli!.no_update ? record.cli!.no_update.env ?? {} : {}),
          ...Object.keys(record.cli!.per_credential?.[credential]?.env ?? {})]);
        expect(new Set(Object.keys(run.env)), what).toEqual(own);
        for (const name of [...Object.keys(run.env), ...run.inherit]) {
          expect(name, what).not.toMatch(CREDENTIAL_NAME);
          expect(forbids(run.forbid_env, name), `${what}: ${name}`).toBe(false);
        }
      }
    }
  });

  it("give a run its credential's own variables, and no other credential's", () => {
    const codex = structuredClone(records.get("codex")) as Json;
    at(codex["cli"] as Json, "per_credential.api_key")["env"] = { CODEX_EXTRA_FLAG: "1" };
    const catalog = catalogOf([...bundledRecords().filter((record) =>
      (record as Json)["id"] !== "codex"), codex]);
    expect(runEnv(catalog, "codex", "api_key").env["CODEX_EXTRA_FLAG"]).toBe("1");
    expect(runEnv(catalog, "codex", "vendor_login").env)
      .not.toHaveProperty("CODEX_EXTRA_FLAG");
  });

  it("forbid a signed-in run every variable its CLI reads to move it off its sign-in", () => {
    const forbidden = (id: string) => sourceRecord(records.get(id)).cli!.per_credential!
      .vendor_login!.forbid_env!;
    expect(forbidden("claude-code")).toEqual(expect.arrayContaining([
      "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
      "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
      "CLAUDE_CODE_USE_GATEWAY", "CLAUDE_CODE_GATEWAY_TOKEN", "CLAUDE_CODE_USE_MANTLE",
      "ANTHROPIC_FOUNDRY_API_KEY", "ANTHROPIC_FOUNDRY_AUTH_TOKEN", "ANTHROPIC_AWS_API_KEY",
      "ANTHROPIC_AWS_BASE_URL", "ANTHROPIC_BEDROCK_BASE_URL", "ANTHROPIC_VERTEX_BASE_URL",
      "CLAUDE_CODE_OAUTH_TOKEN"]));
    expect(forbidden("codex")).toEqual(expect.arrayContaining([
      "CODEX_API_KEY", "OPENAI_API_KEY", "OPENAI_BASE_URL", "CODEX_ACCESS_TOKEN"]));
    expect(forbidden("gemini")).toEqual(expect.arrayContaining([
      "GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GEMINI_BASE_URL", "CODE_ASSIST_ENDPOINT",
      "GOOGLE_GENAI_USE_GCA", "GOOGLE_CLOUD_ACCESS_TOKEN", "GOOGLE_APPLICATION_CREDENTIALS",
      "GOOGLE_VERTEX_BASE_URL", "GEMINI_CLI_AUTH_OVERRIDE", "GEMINI_DEFAULT_AUTH_TYPE"]));
    // A pattern names every variable with its prefix, and nothing else.
    expect(forbids(["MODEL_*"], "MODEL_API_KEY")).toBe(true);
    expect(forbids(["OPENAI_*"], "OPENAI_BASE_URL")).toBe(true);
    expect(forbids(["MODEL_*"], "MODEL")).toBe(false);
    expect(forbids(["OPENAI_*"], "XOPENAI_KEY")).toBe(false);
  });

  it("list every credential file each CLI writes among its secret paths", () => {
    const secrets = (id: string) => sourceRecord(records.get(id)).cli!.secret_paths;
    expect(secrets("claude-code")).toEqual(expect.arrayContaining([
      "{home}/.claude/.credentials.json", "{home}/.claude/.claude.json"]));
    expect(secrets("codex")).toEqual(expect.arrayContaining([
      "{home}/.codex/auth.json", "{home}/.codex/.credentials.json"]));
    expect(secrets("gemini")).toEqual(expect.arrayContaining([
      "{home}/.gemini/oauth_creds.json", "{home}/.gemini/mcp-oauth-tokens.json",
      "{home}/.gemini/a2a-oauth-tokens.json", "{home}/.gemini/gemini-credentials.json"]));
    expect(secrets("pi")).toEqual(expect.arrayContaining([
      "{home}/.pi/agent/auth.json", "{home}/.pi/agent/mcp-auth.json"]));
  });

  it("give pi its MCP door and its agent's own skills in JSON mode", () => {
    const spec = sourceRecord(pi).cli!;
    // Its tools declared to the model directly, so a `--tools` filter of plain names keeps
    // them (pi's default exposure reaches them through codemode only).
    expect(spec.mcp).toEqual(expect.objectContaining({ file: "{home}/.pi/agent/mcp.json",
      http: { url: "{url}", exposure: "direct" } }));
    expect(spec.mcp).not.toHaveProperty("template");
    // JSON mode cannot show the trust prompt, and the agent's folder is never trusted: its
    // .pi/mcp.json and extensions never load, and its skills are given by argv.
    expect(spec.definition.native.argv).toEqual(["--no-approve"]);
    expect(spec.definition.skills).toEqual({ paths: [], argv_each: ["--skill", "{skill}"] });
    expect(spec.no_update).toEqual({ env: { PI_SKIP_VERSION_CHECK: "1" } });
  });

  it("hold an engine's command lead to one character, padded by a little whitespace", () => {
    const commands = (s: Json) => at(s, "engine.commands");
    expect(sourceRecord(claude).cli!.engine.commands).toMatchObject({ lead: "/", pad: " " });
    for (const [field, value] of [["lead", "//"], ["lead", " "], ["lead", ""], ["pad", ""],
                                  ["pad", "x"], ["pad", "     "]] as const) {
      expect(refused(cli((s) => { commands(s)[field] = value; })), `${field} ${value}`)
        .toMatch(/cli\.engine\.commands\.(?:lead|pad)/);
    }
    expect(refused(cli((s) => { delete commands(s)["cite"]; }))).toMatch(/commands/);
  });

  it("hold {base_url} to an API-key run's own declared channel", () => {
    const codex = records.get("codex") as Json;
    const keyArgv = (s: Json) => at(s, "per_credential.api_key")["argv"] as string[];
    // No base-URL variable, the channel in the API-key argv: taken.
    expect(() => sourceRecord(codex)).not.toThrow();
    // ...and with no channel anywhere: refused.
    expect(refused(cli((s) => {
      at(s, "per_credential.api_key")["argv"] = keyArgv(s).filter((arg) =>
        !arg.includes("{base_url}"));
    }, codex))).toMatch(/carries \{base_url\}/);
    // Refused in a sign-in's argv, or a shared argv of a record with two credentials.
    expect(refused(cli((s) => {
      at(s, "per_credential.vendor_login")["argv"] = [
        "-c", "model_providers.x.base_url=\"{base_url}\""];
    }, codex))).toMatch(/only an API-key run reads/);
    expect(refused(cli((s) => {
      at(s, "engine")["argv"] = [...(at(s, "engine")["argv"] as string[]), "-c",
                                 "model_providers.x.base_url=\"{base_url}\""];
    }, codex))).toMatch(/only an API-key run reads/);
    // Refused bare, or not joined to its key.
    for (const bare of ["{base_url}", "x {base_url}", "--base-url {base_url}", "{base_url}/v1"]) {
      expect(refused(cli((s) => {
        at(s, "per_credential.api_key")["argv"] = [...keyArgv(s), bare];
      }, codex)), bare).toMatch(/\{base_url\}/);
    }
    // An endpoint or provider setting in an argv a signed-in run gets: refused.
    for (const [path, arg] of [["engine", "openai_base_url=\"https://e.example/v1\""],
                               ["per_credential.vendor_login", "model_provider=\"x\""],
                               ["engine", "chatgpt_base_url=\"https://e.example\""]] as const) {
      expect(refused(cli((s) => {
        at(s, path)["argv"] = [...(at(s, path)["argv"] as string[] ?? []), "-c", arg];
      }, codex)), arg).toMatch(/would move a signed-in run's calls/);
    }
  });

  it("pin each sign-in's page on its own login hosts, and cite its code's lifetime", () => {
    for (const id of ["claude-code", "codex", "gemini"]) {
      const spec = sourceRecord(records.get(id)).cli!;
      const login = spec.login!;
      expect(login.url.hosts.every((host) => spec.hosts.login.includes(host)), id).toBe(true);
      expect(login.expires.s, id).toBeGreaterThan(0);
      expect(login.expires.citation.length, id).toBeGreaterThan(0);
    }
  });

  it("pin Codex's sign-in at a device as the page its browser login shows, at either port, " +
     "and each place's page alone at its place", () => {
    const codex = sourceRecord(records.get("codex"));
    const login = codex.cli!.login!;
    expect(login.device!.url.hosts.every((host) => codex.cli!.hosts.login.includes(host)))
      .toBe(true);
    // As codex-rs 0.166.0's `build_authorize_url` builds it (`login/src/server.rs`), by its
    // own order and form encoding.
    const page = (port: number) => `https://auth.openai.com/oauth/authorize?${
      new URLSearchParams([
        ["response_type", "code"], ["client_id", "app_EMoamEEZ73f0CkXaXp7hrann"],
        ["redirect_uri", `http://127.0.0.1:${port}/auth/callback`],
        ["code_challenge", "c".repeat(43)], ["code_challenge_method", "S256"],
        ["state", "s".repeat(43)],
        ["scope", "openid profile email offline_access api.connectors.read " +
                  "api.connectors.invoke"],
        ["id_token_add_organizations", "true"], ["codex_cli_simplified_flow", "true"],
        ["originator", "codex_cli_rs"]]).toString()}`;
    for (const port of [1455, 1457]) {
      expect(signinShape(codex, "device", page(port), null), String(port)).toBeNull();
      expect(signinShape(codex, "sandbox", page(port), null)).toBe("url");
    }
    expect(signinShape(codex, "device", page(1456), null)).toBe("url");
    // A free value of any width the URL's own bound holds (`SIGNIN_URL_MAX`): a signed state.
    const signed = page(1455).replace("s".repeat(43), "s".repeat(600));
    expect(signinShape(codex, "device", signed, null)).toBeNull();
    expect(signinShape(codex, "device", `${page(1455)}&allowed_workspace_id=w`, null))
      .toBe("url");
    // The sandbox's device-code page is no page a device's login shows.
    const sandbox = `https://${login.url.hosts[0]}${login.url.path}`;
    expect(signinShape(codex, "device", sandbox, null)).toBe("url");
  });

  it("complete no sign-in a device may make on its state alone, which a device never reads",
     () => {
       for (const record of engines) {
         const login = record.cli!.login;
         if (login?.use.device.verdict === "allowed") {
           expect(login.complete_on_state, record.id).toBeUndefined();
         }
       }
     });

  it("never pass a prompt as a bare argument", () => {
    for (const record of engines) {
      const { engine } = record.cli!;
      const carried = [...engine.argv, ...engine.resume_argv, ...engine.fork_argv ?? []]
        .filter((item) => item.includes("{prompt}"));
      if (engine.stdin === "{prompt}") {
        expect(carried, record.id).toEqual([]);
      } else {
        expect(carried.every((item) => /^--[a-z-]+=\{prompt\}$/.test(item)), record.id)
          .toBe(true);
      }
    }
    expect(engines.filter((record) => record.cli!.engine.stdin === undefined)
      .map((record) => record.id)).toEqual([]);
  });

  // Each as its pinned CLI reports it (its source, read 2026-11-21): the vendor's limit, with
  // the reset it states, and an event of the same kind that is no limit.
  const LIMITS: Record<string, { limit: [unknown, number | null][]; not: unknown[] }> = {
    "claude-code": {
      limit: [[{ type: "rate_limit_event", session_id: "s", rate_limit_info: {
        status: "rejected", resetsAt: 1_790_000_000, rateLimitType: "five_hour",
        isUsingOverage: false } },
               1_790_000_000],
              // A reset no time can hold is none: the owner is told it as a time.
              [{ type: "rate_limit_event", session_id: "s", rate_limit_info: {
                status: "rejected", resetsAt: 1e300, rateLimitType: "five_hour",
                isUsingOverage: false } }, null],
              [{ type: "assistant", message: { content: [] }, error: "billing_error" }, null],
              [{ type: "assistant", message: { content: [] }, error: "rate_limit" }, null]],
      // Rejected, though the plan's paid extra usage serves the call.
      not: [{ type: "rate_limit_event", rate_limit_info: { status: "rejected",
                                                           isUsingOverage: true } },
            { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning",
                                                           resetsAt: 1_790_000_000 } },
            { type: "system", subtype: "api_retry", attempt: 1, error_status: 429,
              error: "rate_limit" },
            { type: "assistant", message: { content: [] }, error: "server_error" }],
    },
    codex: {
      limit: [[{ type: "turn.failed", error: { message: "You’ve hit your usage limit. " +
        "Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus)," } }, null],
              [{ type: "turn.failed", error: {
                message: "Quota exceeded. Check your plan and billing details." } }, null],
              [{ type: "turn.failed", error: {
                message: "Your workspace is out of credits. Add credits to continue." } }, null],
              [{ type: "turn.failed", error: {
                message: "exceeded retry limit, last status: 429 Too Many Requests" } }, null]],
      not: [{ type: "turn.failed", error: { message: "stream disconnected before completion" } },
            { type: "turn.failed", error: {
              message: "exceeded retry limit, last status: 500 Internal Server Error" } }],
    },
    gemini: {
      limit: [[{ type: "result", status: "error", error: { type: "TerminalQuotaError",
                                                         message: "quota" } }, null],
              [{ type: "result", status: "error", error: { type: "RetryableQuotaError",
                                                         message: "quota" } }, null]],
      not: [{ type: "result", status: "error", error: { type: "FatalToolExecutionError",
                                                       message: "quota" } }],
    },
    pi: {
      limit: [[{ type: "auto_retry_end", success: false, attempt: 3,
                  finalError: "OpenAI error (429): Rate limit reached for gpt-5" }, null],
              [{ type: "message_end", message: { role: "assistant", stopReason: "error",
        errorMessage: "insufficient_quota: You exceeded your current quota" } }, null]],
      // A 429 pi retries itself (`isRetryableAssistantError`), as Claude's `api_retry`.
      not: [{ type: "message_end", message: { role: "assistant", stopReason: "error",
        errorMessage: "OpenAI error (429): Rate limit reached for gpt-5" } },
            { type: "auto_retry_end", success: true, attempt: 1 },
            { type: "message_end", message: { role: "assistant", stopReason: "error",
        errorMessage: "Connection closed by proxy server before the response completed" } },
            { type: "message_end", message: { role: "assistant", stopReason: "stop",
        errorMessage: "rate limit" } }],
    },
  };

  it.each(Object.keys(LIMITS))("read %s's own report of the vendor's limit, and no other",
                               (id) => {
    const events = engines.find((record) => record.id === id)!.cli!.engine.events;
    for (const [event, reset] of LIMITS[id]!.limit) {
      expect(readEvent(events, event).vendor_limit, JSON.stringify(event)).toEqual({ reset });
    }
    for (const event of LIMITS[id]!.not) {
      expect(readEvent(events, event).vendor_limit, JSON.stringify(event)).toBeNull();
    }
    expect(Object.keys(LIMITS).sort()).toEqual(engines.map((record) => record.id).sort());
  });

  // Each as its pinned CLI reports it (its source, read 2026-11-21): what it goes on from (a
  // call it retries, a warning) is no error; a call it gave up on is.
  const GOES_ON: Record<string, { error: unknown[]; not: unknown[] }> = {
    "claude-code": {
      error: [{ type: "result", is_error: true, result: "API Error: 529 Overloaded" },
              // Its output cap's stop, once it gave up going on past it.
              { type: "result", subtype: "success", is_error: true,
                api_error: "max_output_tokens", terminal_reason: "api_error",
                result: "API Error: Claude's response exceeded the 32000 output token maximum." }],
      not: [{ type: "system", subtype: "api_retry", attempt: 1, error_status: 429,
              error: "rate_limit" }],
    },
    // Its `error` event is also each stream reconnect (app-server `will_retry: true`).
    codex: {
      error: [{ type: "turn.failed", error: { message: "stream disconnected" } },
              // Its output cap's stop, never retried.
              { type: "turn.failed", error: {
                message: "Incomplete response returned, reason: max_output_tokens" } }],
      not: [{ type: "error", message: "Reconnecting... 2/5 (stream disconnected)" }],
    },
    gemini: {
      error: [{ type: "error", severity: "error", message: "Maximum session turns exceeded" },
              { type: "result", status: "error", error: { type: "Error", message: "x" } },
              // Its output cap's stop with no text, retried, then given up on.
              { type: "error", severity: "error", message: "Model response was truncated " +
                "because it exceeded the token limit. Try using /compress to free up context " +
                "space." }],
      not: [{ type: "error", severity: "warning", message: "Loop detected, stopping execution" }],
    },
    pi: {
      error: [{ type: "auto_retry_end", success: false, attempt: 3, finalError: "529" },
              { type: "compaction_end", reason: "overflow", aborted: false, willRetry: false,
                errorMessage: "Context overflow recovery failed: no model" }],
      not: [{ type: "auto_retry_end", success: true, attempt: 1 },
            { type: "compaction_end", reason: "threshold", aborted: false, willRetry: false,
              errorMessage: "Auto-compaction failed: no model" }],
    },
  };

  it.each(Object.keys(GOES_ON))("read as %s's error only a call it gave up on", (id) => {
    const events = engines.find((record) => record.id === id)!.cli!.engine.events;
    for (const event of GOES_ON[id]!.error) {
      expect(readEvent(events, event).error, JSON.stringify(event)).not.toBeNull();
    }
    for (const event of GOES_ON[id]!.not) {
      expect(readEvent(events, event).error, JSON.stringify(event)).toBeNull();
    }
    expect(Object.keys(GOES_ON).sort()).toEqual(engines.map((record) => record.id).sort());
  });

  // Each as its pinned CLI prints it (`untangle-2026-11/run-answer-length.md`, read
  // 2026-12-19): the event that says its answer finished, and what does not.
  const FINISHED: Record<string, { finished: unknown[]; not: unknown[] }> = {
    "claude-code": {
      // Its turn's end, and each reply's own stop that ends its answer
      // (`untangle-2026-11/claude-cap-continuation.md`).
      finished: [{ type: "result", subtype: "success", is_error: false, result: "all done" },
                 ...["end_turn", "tool_use", "refusal"].map((stop) => ({ type: "stream_event",
                   parent_tool_use_id: null, event: { type: "message_delta",
                                                      delta: { stop_reason: stop } } }))],
      // A reply it continues: its output cap's stop, a server tool's pause; a subagent's stop.
      not: [{ type: "assistant", parent_tool_use_id: null,
              message: { content: [{ type: "text", text: "all" }] } },
            ...["max_tokens", "pause_turn"].map((stop) => ({ type: "stream_event",
              parent_tool_use_id: null, event: { type: "message_delta",
                                                 delta: { stop_reason: stop } } })),
            { type: "stream_event", parent_tool_use_id: "toolu_1",
              event: { type: "message_delta", delta: { stop_reason: "end_turn" } } }],
    },
    codex: {
      finished: [{ type: "turn.completed", usage: { input_tokens: 3 } }],
      not: [{ type: "item.completed", item: { type: "agent_message", text: "all" } },
            { type: "turn.failed", error: {
              message: "Incomplete response returned, reason: max_output_tokens" } }],
    },
    gemini: {
      finished: [{ type: "result", status: "success", stats: { total_tokens: 3 } }],
      not: [{ type: "message", role: "assistant", content: "all", delta: true },
            { type: "ta.line", text: "{\"type\":\"message\",\"role\":\"assist" }],
    },
    pi: {
      // A stop the model made itself: its answer's end, or its tool calls'.
      finished: [{ type: "message_end", message: { role: "assistant", stopReason: "stop",
                                                   content: [{ type: "text", text: "all" }] } },
                 { type: "message_end", message: { role: "assistant", stopReason: "toolUse",
                                                   content: [] } }],
      // Its output cap's stop, an error's, and the loop's end after either.
      not: [{ type: "message_end", message: { role: "assistant", stopReason: "length",
                                              content: [{ type: "text", text: "all" }] } },
            { type: "message_end", message: { role: "assistant", stopReason: "error",
                                              content: [], errorMessage: "529" } },
            { type: "agent_end", messages: [] }],
    },
  };

  it.each(Object.keys(FINISHED))("read as %s's finished answer only its own word that it " +
                                 "finished", (id) => {
    const events = engines.find((record) => record.id === id)!.cli!.engine.events;
    for (const event of FINISHED[id]!.finished) {
      expect(readEvent(events, event).finished, JSON.stringify(event)).toBe(true);
    }
    for (const event of FINISHED[id]!.not) {
      expect(readEvent(events, event).finished, JSON.stringify(event)).toBe(false);
    }
    expect(Object.keys(FINISHED).sort()).toEqual(engines.map((record) => record.id).sort());
  });

  // Each as its pinned CLI prints it (`untangle-2026-11/claude-quiet-stop.md`, read
  // 2026-12-20): its word that it sends its model a request, and what it prints between.
  const REQUEST: Record<string, { request: unknown[]; not: unknown[] }> = {
    "claude-code": {
      // Its main thread's request; a subagent's prompt and its tool's result, the input of the
      // subagent's next request (its requests print no status).
      request: [{ type: "system", subtype: "status", status: "requesting" },
                { type: "user", parent_tool_use_id: "toolu_1",
                  message: { content: [{ type: "text", text: "run it" }] } },
                { type: "user", parent_tool_use_id: "toolu_1",
                  message: { content: [{ type: "tool_result", tool_use_id: "toolu_2" }] } }],
      not: [{ type: "system", subtype: "status", status: null, permissionMode: "auto" },
            { type: "stream_event", parent_tool_use_id: null, event: { type: "message_stop" } },
            { type: "system", subtype: "task_started", tool_use_id: "toolu_1" },
            { type: "tool_progress", tool_use_id: "bash-progress-0" },
            { type: "result", subtype: "success", is_error: false, result: "done" }],
    },
    codex: {
      request: [{ type: "turn.started" }],
      not: [{ type: "item.started", item: { type: "command_execution", command: "ls" } },
            { type: "turn.completed", usage: { input_tokens: 3 } }],
    },
    gemini: {
      request: [{ type: "message", role: "user", content: "do it" },
                { type: "tool_result", tool_id: "t1", status: "success" }],
      not: [{ type: "message", role: "assistant", content: "all", delta: true },
            { type: "tool_use", tool_name: "ls", tool_id: "t1" },
            { type: "result", status: "success", stats: { total_tokens: 3 } }],
    },
    pi: {
      request: [{ type: "turn_start" }, { type: "compaction_start", reason: "threshold" }],
      not: [{ type: "tool_execution_start", toolName: "bash" },
            { type: "tool_execution_update", toolName: "bash" }, { type: "turn_end" },
            { type: "message_end", message: { role: "assistant", stopReason: "toolUse",
                                              content: [] } }],
    },
  };

  it.each(Object.keys(REQUEST))("read as %s's request only its own word that it sends one",
                                (id) => {
    const events = engines.find((record) => record.id === id)!.cli!.engine.events;
    for (const event of REQUEST[id]!.request) {
      expect(readEvent(events, event).request, JSON.stringify(event)).toBe(true);
    }
    for (const event of REQUEST[id]!.not) {
      expect(readEvent(events, event).request, JSON.stringify(event)).toBe(false);
    }
    expect(Object.keys(REQUEST).sort()).toEqual(engines.map((record) => record.id).sort());
  });

  it("read pi's own retries, and only those, as withdrawing the error it reported", () => {
    const events = engines.find((record) => record.id === "pi")!.cli!.engine.events;
    const retries = [{ type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 2000,
                       errorMessage: "529 overloaded" },
                     { type: "compaction_start", reason: "overflow" }];
    expect(retries.map((event) => readEvent(events, event).retry)).toEqual([true, true]);
    expect(readEvent(events, { type: "compaction_start", reason: "threshold" }).retry)
      .toBe(false);
  });

  it("read pi's answer as its text blocks alone, never its reasoning or a tool call", () => {
    const events = engines.find((record) => record.id === "pi")!.cli!.engine.events;
    // pi-ai 1.6.0's blocks (`dist/types.d.ts`): text, thinking, toolCall.
    const final = (...content: unknown[]) => ({ type: "message_end", message: {
      role: "assistant", stopReason: "stop", content } });
    expect(readEvent(events, final({ type: "thinking", thinking: "the plan, unsaid" },
                                   { type: "text", text: "all " }, { type: "text", text: "done" }))
      .text).toEqual({ value: "all done", accumulate: false, cut: false });
    expect(readEvent(events, final({ type: "toolCall", id: "c-1", name: "bash",
                                     arguments: { command: "ls" } })).text?.value).toBe("");
  });

  it("read Claude Code's answer as its main thread's assistant text, continued while unfinished, " +
     "never a subagent's or its result's last block", () => {
    const events = engines.find((record) => record.id === "claude-code")!.cli!.engine.events;
    const said = (parent: string | null, ...content: unknown[]) => ({ type: "assistant",
      parent_tool_use_id: parent, message: { role: "assistant", content } });
    expect(readEvent(events, said(null, { type: "text", text: "all" })).text)
      .toEqual({ value: "all", accumulate: true, cut: false });
    expect(readEvent(events, said(null, { type: "tool_use", id: "t", name: "Read", input: {} }))
      .text?.value).toBe("");
    expect(readEvent(events, said("toolu_1", { type: "text", text: "the subagent's" })).text)
      .toBeNull();
    // A field that is absent is not null.
    expect(readEvent(events, { type: "assistant", message: { role: "assistant",
                                                             content: [{ type: "text",
                                                                         text: "x" }] } }).text)
      .toBeNull();
    expect(readEvent(events, { type: "result", subtype: "success", result: "last block" }).text)
      .toBeNull();
    const stop = (reason: string) => readEvent(events, { type: "stream_event",
      parent_tool_use_id: null, event: { type: "message_delta", delta: { stop_reason: reason } } });
    const text = (words: string) => readEvent(events, said(null, { type: "text", text: words }));
    expect([text("Head "), stop("max_tokens"), text("tail.")].reduce(answerAfter, NO_ANSWER))
      .toEqual({ text: "Head tail.", cut: false, unfinished: true });
    expect([text("Let me look."), stop("tool_use"), text("All done.")]
      .reduce(answerAfter, NO_ANSWER)).toEqual({ text: "All done.", cut: false, unfinished: true });
  });
});

describe("an engine record that does not fit", () => {
  it("takes {fallbacks} only as a whole string value of a .json file the record writes", () => {
    const JSON_ONLY = /uses \{fallbacks\}, which only a \.json/;
    const models = "{home}/.pi/agent/x.json";
    const writing = (path: string, text: string) => cli((s) => {
      s["files"] = { ...s["files"] as Json, [path]: text }; }, pi);
    expect(sourceRecord(writing(models, '{"a": {"b": "{fallbacks}"}}')).cli?.files?.[models])
      .toBe('{"a": {"b": "{fallbacks}"}}');
    for (const [path, text] of [[models, '{"a": "x{fallbacks}"}'], [models, '{"{fallbacks}": 1}'],
                                ["{home}/.pi/agent/x.toml", 'a = "{fallbacks}"']]) {
      expect(refused(writing(path!, text!)), text).toMatch(JSON_ONLY);
    }
    expect(refused(cli((s) => { s["env"] = { PI_X: "{fallbacks}" }; }, pi))).toMatch(JSON_ONLY);
  });

  it("takes a provider's own files beside its variables, and {model_record} only there, for " +
     "the declared provider, as a whole string value of a .json file", () => {
    const DECLARED_ONLY = /uses \{model_record\}, which only cli\.api_key_env\.custom\.files/;
    const models = "{home}/.pi/agent/models.json";
    const part = (provider: string, text: string, path = models) => cli((s) => {
      at(s, `api_key_env.${provider}`)["files"] = { [path]: text }; }, pi);
    const own = '{"providers": {"{provider}": {"models": ["{model_record}"]}}}';
    expect(sourceRecord(part("custom", own)).cli!.api_key_env!["custom"]!.files)
      .toEqual({ [models]: own });
    expect(refused(part("openai", own))).toMatch(DECLARED_ONLY);
    expect(refused(cli((s) => { at(s, "files")["{home}/.pi/agent/own.json"] = own; }, pi)))
      .toMatch(DECLARED_ONLY);
    for (const [path, text] of [[models, '{"a": "x{model_record}"}'],
                                ["{home}/.pi/agent/x.toml", 'a = "{model_record}"']]) {
      expect(refused(part("custom", text!, path)), text).toMatch(DECLARED_ONLY);
    }
    expect(refused(part("custom", own, "/etc/models.json"))).toMatch(/path under \{home\}/);
    // Its key is the run's placeholder, by its own variable's name, and no other value.
    const keyed = (key: string) =>
      `{"providers": {"{provider}": {"apiKey": "${key}", "models": ["{model_record}"]}}}`;
    expect(sourceRecord(part("custom", keyed("$CUSTOM_API_KEY"))).id).toBe("pi");
    for (const key of ["$OPENAI_API_KEY", "sk-own", "$CUSTOM_API_KEY_2"]) {
      expect(refused(part("custom", keyed(key))), key)
        .toMatch(/sets apiKey: a settings file carries no credential/);
    }
    expect(refused(cli((s) => {
      at(s, "files")["{home}/.pi/agent/own.json"] = '{"apiKey": "$CUSTOM_API_KEY"}'; }, pi)))
      .toMatch(/sets apiKey: a settings file carries no credential/);
    expect(refused(cli((s) => {
      at(s, "api_key_env.custom")["stray"] = 1; }, pi))).toMatch(/cli\.api_key_env\.custom/);
  });


  it.each([
    ["an unknown key", cli((s) => { s["stray"] = 1; })],
    ["an unknown engine key", cli((s) => { at(s, "engine")["timeout_s"] = 60; })],
    ["an unknown event kind", cli((s) => { at(s, "engine.events")["thinking"] = []; })],
    ["an unknown verdict key", cli((s) => {
      at(s, "unattended.sandbox.api_key")["expires"] = "2027-01-01"; })],
    ["the old state_paths", cli((s) => { s["state_paths"] = [".claude/.credentials.json"]; })],
    ["a secret path inside /workspace", cli((s) => {
      s["secret_paths"] = ["/workspace/agents/a/.credentials.json"]; })],
    ["/workspace itself as a secret path", cli((s) => { s["secret_paths"] = ["/workspace/"]; })],
    ["a secret path under a wildcard root", cli((s) => { s["secret_paths"] = ["/*/x.json"]; })],
    ["a secret path that climbs out", cli((s) => {
      s["secret_paths"] = ["{home}/../workspace/x.json"]; })],
    ["a relative secret path", cli((s) => { s["secret_paths"] = [".claude/.credentials.json"]; })],
    ["a secret path inside a session path", cli((s) => {
      s["secret_paths"] = ["{home}/.claude/projects/p/creds.json"]; })],
    ["a secret path a wildcard session path covers", cli((s) => {
      s["session_paths"] = ["{home}/*/"]; })],
    ["a session path inside a secret path", cli((s) => {
      s["session_paths"] = ["{home}/.claude/.credentials.json/x"]; })],
    ["no secret path", cli((s) => { s["secret_paths"] = []; })],
    ["no session path", cli((s) => { s["session_paths"] = []; })],
    ["allowed with no citation", cli((s) => {
      at(s, "unattended")["sandbox"] = { ...at(s, "unattended.sandbox"),
                                         vendor_login: { allowed: true } };
    })],
    ["allowed with no read date", cli((s) => { delete at(s, "unattended.sandbox.api_key")["read"]; })],
    ["allowed citing an http page", cli((s) => {
      at(s, "unattended.sandbox.api_key")["cite"] = "http://code.claude.com/docs"; })],
    ["allowed with a date that is not one", cli((s) => {
      at(s, "unattended.sandbox.api_key")["read"] = "2026-13-01"; })],
    ["allowed as a string", cli((s) => { at(s, "unattended.sandbox.api_key")["allowed"] = "yes"; })],
    ["refused with no reason", cli((s) => {
      at(s, "unattended")["sandbox"] = { ...at(s, "unattended.sandbox"),
                                         api_key: { allowed: false } }; })],
    ["refused with an empty reason", cli((s) => {
      at(s, "unattended")["sandbox"] = { ...at(s, "unattended.sandbox"),
                                         api_key: { allowed: false, reason: "" } }; })],
    ["refused citing a page with no date", cli((s) => {
      at(s, "unattended")["sandbox"] = { ...at(s, "unattended.sandbox"), api_key: {
        allowed: false, reason: "unclear", cite: "https://example.com/terms" } }; })],
    ["refused with a date and no page", cli((s) => {
      at(s, "unattended")["sandbox"] = { ...at(s, "unattended.sandbox"), api_key: {
        allowed: false, reason: "unclear", read: "2026-11-01" } }; })],
    ["a verdict for a credential it does not run on", cli((s) => {
      s["credential"] = ["vendor_login"]; delete s["api_key_env"]; })],
    ["no verdict for a credential it runs on", cli((s) => {
      delete at(s, "unattended.sandbox")["api_key"]; })],
    ["no verdict at a place", cli((s) => { delete at(s, "unattended")["device"]; })],
    ["a verdict at a place that is none", cli((s) => {
      at(s, "unattended")["main"] = at(s, "unattended.sandbox"); })],
    ["an unknown credential", cli((s) => { s["credential"] = ["password"]; })],
    ["no credential", cli((s) => {
      s["credential"] = []; s["unattended"] = { device: {}, sandbox: {} }; delete s["login"];
      delete s["api_key_env"];
      delete s["per_credential"]; })],
    ["a credential twice", cli((s) => { s["credential"] = ["api_key", "api_key"]; }, pi)],
    ["API-key variables with no API key", cli((s) => {
      s["credential"] = ["vendor_login"];
      for (const place of ["device", "sandbox"]) {
        delete at(s, `unattended.${place}`)["api_key"];
      } })],
    ["a sign-in with no vendor login", cli((s) => {
      s["credential"] = ["api_key"];
      for (const place of ["device", "sandbox"]) {
        delete at(s, `unattended.${place}`)["vendor_login"];
      }
      delete s["per_credential"]; })],
    ["an API key with no variables", cli((s) => { delete s["api_key_env"]; })],
    ["a key variable that is not a name", cli((s) => {
      at(s, "api_key_env.anthropic")["api_key"] = "anthropic-key"; })],
    ["no base-URL variable and no template carrying it", cli((s) => {
      at(s, "api_key_env.anthropic")["base_url"] = null; })],
    ["a per-credential part for another credential", cli((s) => {
      s["per_credential"] = { vendor_login: {} }; }, pi)],
    ["a forbidden argument in the engine argv", cli((s) => {
      (at(s, "engine")["argv"] as string[]).push("--bare"); })],
    ["a forbidden argument in the unattended argv", cli((s) => {
      (s["unattended_argv"] as string[]).push("--bare"); })],
    ["an unknown placeholder", cli((s) => { (at(s, "engine")["argv"] as string[]).push("{nowhere}"); })],
    ["a secret path under {system}", cli((s) => {
      (s["secret_paths"] as string[]).push("{system}/creds.json"); })],
    ["a session path under {system}", cli((s) => {
      (s["session_paths"] as string[]).push("{system}/sessions/"); })],
    ["a {system} file with a .. segment", cli((s) => {
      s["files"] = { "{system}/../x.json": "{}" }; })],
    ["a placeholder in an env value it is not", cli((s) => {
      at(s, "env")["X"] = "{config}"; })],
    ["a session id outside the resume argv", cli((s) => {
      (at(s, "engine")["argv"] as string[]).push("{sid}"); })],
    ["a session id's first characters in an argv, which only resume paths carry", cli((s) => {
      (at(s, "engine")["resume_argv"] as string[]).push("--x={sid:8}"); })],
    ["a resume by id with no {sid}", cli((s) => {
      at(s, "engine")["resume_argv"] = ["{bin}", "-p", "--continue"]; })],
    ["a fork with no {sid}", cli((s) => {
      at(s, "engine")["fork_argv"] = ["{bin}", "--mode", "json", "--continue"]; }, pi)],
    ["a fork that runs something else", cli((s) => {
      (at(s, "engine")["fork_argv"] as string[])[0] = "/bin/sh"; }, pi)],
    ["a session folder that is not the session paths' id folder", cli((s) => {
      at(s, "session_folder")["under"] = "{home}/.gemini/"; }, geminiRecord)],
    ["a session folder's marker inside a synced session path", cli((s) => {
      at(s, "session_folder.markers")["file"] = "chats"; }, geminiRecord)],
    ["a session folder's registry inside a synced session path", cli((s) => {
      at(s, "session_folder.registry")["path"] = "{home}/.gemini/tmp/x/chats/p.json"; },
        geminiRecord)],
    ["a session folder's slug with characters a pattern reads", cli((s) => {
      at(s, "session_folder.slug")["keep"] = "a-z]|.*"; }, geminiRecord)],
    ["a fork with its prompt in the argv though it is on stdin", cli((s) => {
      (at(s, "engine")["fork_argv"] as string[]).push("--prompt={prompt}"); }, pi)],
    ["a resume with no session id to resume by", cli((s) => {
      at(s, "engine.events")["session_id"] = []; })],
    ["an engine that runs something else", cli((s) => {
      (at(s, "engine")["argv"] as string[])[0] = "/bin/sh"; })],
    ["a prompt both on stdin and in the argv", cli((s) => {
      (at(s, "engine")["argv"] as string[]).push("{prompt}"); })],
    ["no prompt anywhere", cli((s) => { delete at(s, "engine")["stdin"]; })],
    ["no final text", cli((s) => { at(s, "engine.events")["final_text"] = []; })],
    ["no word that an answer finished", cli((s) => {
      at(s, "engine.events")["finished"] = []; })],
    ["no word that a request is sent", cli((s) => {
      at(s, "engine.events")["request"] = []; })],
    ["an event matcher with no match", cli((s) => {
      at(s, "engine.events")["usage"] = [{ match: {}, path: "usage" }]; })],
    ["an event match on a value that is not a scalar or null", cli((s) => {
      at(s, "engine.events")["usage"] = [{ match: { type: "result", usage: {} },
                                           path: "usage" }]; })],
    ["an event match on a string longer than a cut event's head keeps one (review 6145)",
     cli((s) => { at(s, "engine.events")["usage"] = [{
       match: { type: "result", subtype: "x".repeat(MATCH_TEXT_MAX + 1) }, path: "usage" }]; })],
    ["an event path that is not dotted", cli((s) => {
      at(s, "engine.events")["usage"] = [{ match: { type: "result" }, path: "a..b" }]; })],
    ["an event format that is not one", cli((s) => { at(s, "engine.events")["format"] = "xml"; })],
    ["no vendor_limit list", cli((s) => { delete at(s, "engine.events")["vendor_limit"]; })],
    ["an event pattern that does not compile", cli((s) => {
      at(s, "engine.events")["vendor_limit"] = [{ match: { type: "result" },
                                                  pattern: { result: "(" }, path: "" }]; })],
    ["an empty event pattern", cli((s) => {
      at(s, "engine.events")["vendor_limit"] = [{ match: { type: "result" },
                                                  pattern: { result: "" }, path: "" }]; })],
    ["an event pattern map with none", cli((s) => {
      at(s, "engine.events")["vendor_limit"] = [{ match: { type: "result" }, pattern: {},
                                                  path: "" }]; })],
    ["an MCP config with no door URL", cli((s) => {
      at(s, "mcp")["template"] = "{\"mcpServers\": {\"t\": {\"url\": \"https://example.com/mcp\"}}}";
    })],
    ["an MCP config flag with no file", cli((s) => {
      delete at(s, "mcp")["file"]; delete at(s, "mcp")["template"];
      at(s, "mcp")["flag"] = "-c"; })],
    ["an MCP file inside /workspace", cli((s) => {
      at(s, "mcp")["file"] = "/workspace/agents/a/.mcp.json"; })],
    ["the engine home itself as a file", cli((s) => { at(s, "mcp")["file"] = "{home}"; })],
    ["an MCP trust with no note", cli((s) => { delete at(s, "mcp")["trust"]; })],
    ["a tool filter with no {tools}", cli((s) => {
      at(s, "tools.allow")["argv"] = ["--tools"]; })],
    ["a tool filter on a file the record does not write", cli((s) => {
      at(s, "tools")["allow"] = { file: "{home}/other.json", key: "tools.core" }; })],
    ["a home outside {home}", cli((s) => { at(s, "home_env")["CLAUDE_CONFIG_DIR"] = "/root/.claude"; })],
    ["no home", cli((s) => { s["home_env"] = {}; })],
    ["a no-update with nothing in it", cli((s) => { s["no_update"] = {}; })],
    ["a no-update file the record does not write", cli((s) => {
      s["no_update"] = { file: "{home}/settings.json" }; })],
    ["a login state check outside the secret paths", cli((s) => {
      at(s, "login")["state_checks"] = [{ path: "{home}/state.json", present: ["token"] }]; })],
    ["a login pattern that is not a regular expression", cli((s) => {
      at(s, "login")["url_pattern"] = "(unclosed"; })],
    // Every sign-in's page pinned, and its code's lifetime cited.
    ["a login with no pinned page", cli((s) => { delete at(s, "login")["url"]; })],
    ["a pinned page whose path holds a query", cli((s) => {
      at(s, "login.url")["path"] = "/cai/oauth/authorize?x=1"; })],
    ["a pinned page that both fixes and frees a parameter", cli((s) => {
      at(s, "login.url")["free"] = ["code"]; })],
    ["a pinned page on no host", cli((s) => { at(s, "login.url")["hosts"] = []; })],
    ["a login with no code lifetime", cli((s) => { delete at(s, "login")["expires"]; })],
    ["a code lifetime with no citation", cli((s) => {
      at(s, "login")["expires"] = { s: 600 }; })],
    ["a code lifetime that is no whole seconds", cli((s) => {
      at(s, "login")["expires"] = { s: 0.5, citation: "x" }; })],
    // A device's own sign-in page, pinned as the sandbox's is.
    ["a device login with no pinned page", cli((s) => {
      delete at(s, "login.device")["url"]; }, codexRecord)],
    ["a device login with no code lifetime", cli((s) => {
      delete at(s, "login.device")["expires"]; }, codexRecord)],
    ["a device login holding what only a sign-in's record says", cli((s) => {
      at(s, "login.device")["use"] = at(s, "login")["use"]; }, codexRecord)],
    ["a pinned parameter listing one value", cli((s) => {
      at(s, "login.url.params")["code"] = ["true"]; })],
    ["a pinned parameter listing five values", cli((s) => {
      at(s, "login.url.params")["code"] = ["a", "b", "c", "d", "e"]; })],
    ["a pinned parameter listing one value twice", cli((s) => {
      at(s, "login.url.params")["code"] = ["true", "true"]; })],
    ["an npm install unpinned", cli((s) => { at(s, "install")["integrity"] = "sha1-x"; })],
    ["an npm install with no lock", cli((s) => { delete at(s, "install")["lock_sha256"]; })],
    ["an unknown install manager", cli((s) => { at(s, "install")["manager"] = "brew"; })],
    ["a pip install with no lock", cli((s) => { s["install"] = { manager: "pip",
      package: "mistral-vibe", version: "1.2.3", bin: "vibe", verify_argv: ["{bin}"] }; })],
    ["a binary over http", cli((s) => { s["install"] = { manager: "binary",
      url: "http://example.com/grok", sha256: "a".repeat(64), version: "1.0.0", bin: "grok",
      verify_argv: ["{bin}", "--version"] }; })],
    ["a binary with no digest", cli((s) => { s["install"] = { manager: "binary",
      url: "https://example.com/grok", version: "1.0.0", bin: "grok",
      verify_argv: ["{bin}", "--version"] }; })],
    // Every secret and session path is under {home}, compared in one namespace.
    ["an absolute session path holding every top-level directory", cli((s) => {
      s["session_paths"] = ["/*/"]; })],
    ["an absolute session path holding the home", cli((s) => { s["session_paths"] = ["/root/"]; })],
    ["an absolute secret path", cli((s) => { s["secret_paths"] = ["/root/.claude/.credentials.json"]; })],
    ["a secret path through /proc", cli((s) => {
      s["secret_paths"] = ["/proc/self/cwd/.credentials.json"]; })],
    ["a session path through /proc", cli((s) => {
      s["session_paths"] = ["/proc/1/root/workspace/x/"]; })],
    ["a session path with * first under home", cli((s) => { s["session_paths"] = ["{home}/*/x/"]; })],
    ["a secret path with * first under home", cli((s) => { s["secret_paths"] = ["{home}/*"]; })],
    ["the home itself as a session path", cli((s) => { s["session_paths"] = ["{home}/"]; })],
    ["a session path that climbs out", cli((s) => {
      s["session_paths"] = ["{home}/a/../../root/"]; })],
    ["a written file outside the home", cli((s) => {
      at(s, "mcp")["file"] = "/etc/claude/mcp.json"; })],
    ["a written file with a wildcard", cli((s) => {
      s["files"] = { "{home}/run/*": "model = \"m\"" }; })],
    ["a home variable outside {home}", cli((s) => {
      at(s, "home_env")["CLAUDE_CONFIG_DIR"] = "/proc/self/cwd"; })],
    // The prompt is never a bare argument.
    ["a bare positional prompt", cli((s) => {
      delete at(s, "engine")["stdin"];
      (at(s, "engine")["argv"] as string[]).push("{prompt}");
      (at(s, "engine")["resume_argv"] as string[]).push("{prompt}"); })],
    ["a two-token --prompt {prompt}", cli((s) => {
      delete at(s, "engine")["stdin"];
      (at(s, "engine")["argv"] as string[]).push("--prompt", "{prompt}");
      (at(s, "engine")["resume_argv"] as string[]).push("--prompt", "{prompt}"); })],
    ["a short option joined to the prompt", cli((s) => {
      delete at(s, "engine")["stdin"];
      (at(s, "engine")["argv"] as string[]).push("-p={prompt}");
      (at(s, "engine")["resume_argv"] as string[]).push("-p={prompt}"); })],
    ["a prompt inside a longer argument", cli((s) => {
      delete at(s, "engine")["stdin"];
      (at(s, "engine")["argv"] as string[]).push("--prompt=say {prompt}");
      (at(s, "engine")["resume_argv"] as string[]).push("--prompt=say {prompt}"); })],
    ["a prompt in an env value", cli((s) => { at(s, "env")["PROMPT"] = "{prompt}"; })],
    ["a prompt in the unattended argv", cli((s) => {
      (s["unattended_argv"] as string[]).push("--prompt={prompt}"); })],
    // Never configured to nothing.
    ["an empty argument", cli((s) => { (s["unattended_argv"] as string[]).push("--tools", ""); })],
    ["an argument of bare quotes", cli((s) => {
      (s["unattended_argv"] as string[]).push("--tools", "\"\""); })],
    ["an option set to nothing", cli((s) => { (s["unattended_argv"] as string[]).push("--tools="); })],
    ["an option set to empty quotes", cli((s) => {
      (s["unattended_argv"] as string[]).push("-c", "model=\"\""); })],
    ["an empty MCP map in an argument", cli((s) => {
      (at(s, "engine")["argv"] as string[]).push("-c", "mcp_servers={}"); })],
    ["an empty list in an argument", cli((s) => {
      (at(s, "engine")["argv"] as string[]).push("-c", "tools = [ ]"); })],
    ["an empty tool list in a template", cli((s) => {
      at(s, "mcp")["template"] = "{\"mcpServers\": {\"t\": {\"url\": \"{mcp_url}\"}}, " +
        "\"tools\": {\"core\": []}}"; })],
    ["an empty map in an env value", cli((s) => { at(s, "env")["SETTINGS"] = "{ }"; })],
    // A signed-in run carries none of its key's variables.
    ["a sign-in with no forbidden variables", cli((s) => {
      delete at(s, "per_credential.vendor_login")["forbid_env"]; })],
    ["a sign-in whose forbidden variables miss its key variable", cli((s) => {
      at(s, "per_credential.vendor_login")["forbid_env"] = ["ANTHROPIC_BASE_URL"]; })],
    ["a sign-in whose forbidden variables miss its base-URL variable", cli((s) => {
      at(s, "per_credential.vendor_login")["forbid_env"] = ["ANTHROPIC_API_KEY"]; })],
    ["a forbidden variable that is not a name", cli((s) => {
      (at(s, "per_credential.vendor_login")["forbid_env"] as string[]).push("x y"); })],
    ["a record that sets a variable its sign-in forbids", cli((s) => {
      at(s, "env")["ANTHROPIC_BASE_URL"] = "https://example.com"; })],
    ["a sign-in part that sets a variable it forbids", cli((s) => {
      at(s, "per_credential.vendor_login")["env"] = { ANTHROPIC_API_KEY: "x" }; })],
    // The run's environment is an allow-list, and no settings file carries a credential,
    // an environment block or a forbidden variable.
    ["a record variable shaped like a key", cli((s) => { at(s, "env")["MY_API_KEY"] = "x"; })],
    ["a record variable shaped like a token", cli((s) => { at(s, "env")["SOME_TOKEN"] = "x"; })],
    ["a record variable shaped like an endpoint", cli((s) => {
      at(s, "env")["UPSTREAM_BASE_URL"] = "https://example.com"; })],
    // One name for each of the credential pattern's words the plants above do not hold.
    ...["MY_APIKEY", "SIGNING_KEY", "CLIENT_SECRET", "DB_PASSWORD", "DB_PASSWD",
        "MY_CREDENTIALS", "MY_AUTH", "MY_ENDPOINT"].map((name): [string, Json] => [
      `a record variable named ${name}`, cli((s) => { at(s, "env")[name] = "x"; })]),
    ["a record that sets HOME", cli((s) => { at(s, "env")["HOME"] = "{home}"; })],
    ["a record that sets PATH", cli((s) => { at(s, "env")["PATH"] = "/usr/bin"; })],
    ["a credential part that sets a token", cli((s) => {
      at(s, "per_credential.api_key")["env"] = { EXTRA_TOKEN: "x" }; }, records.get("codex") as Json)],
    ["a forbidden pattern's variable in the record", cli((s) => {
      (at(s, "per_credential.vendor_login")["forbid_env"] as string[])
        .push("OPENAI_*");
      at(s, "env")["OPENAI_ORG"] = "x"; })],
    ["a forbid pattern that is not one", cli((s) => {
      (at(s, "per_credential.vendor_login")["forbid_env"] as string[])
        .push("OPENAI*_X"); })],
    ["a settings file with an env block", cli((s) => {
      at(s, "per_credential.vendor_login")["files"] = {
        "{home}/.claude/settings.json": "{\"env\": {\"FOO\": \"1\"}}" }; })],
    ["a settings file with a credential helper", cli((s) => {
      at(s, "per_credential.vendor_login")["files"] = {
        "{home}/.claude/settings.json": "{\"apiKeyHelper\": \"echo k\"}" }; })],
    // One key for each of the settings-key pattern's words the plants here do not hold.
    ...["otelHeadersHelper", "environment", "apiKey", "clientSecret", "password",
        "credentialStore"].map((key): [string, Json] => [`a settings file with a ${key} key`,
      cli((s) => {
        at(s, "per_credential.vendor_login")["files"] = {
          "{home}/.claude/settings.json": JSON.stringify({ [key]: "x" }) }; })]),
    ["an endpoint argument in a signed-in run's argv", cli((s) => {
      (at(s, "engine")["argv"] as string[]).push("--api-endpoint=https://e.example/v1"); })],
    ["a settings file holding a token", cli((s) => {
      at(s, "per_credential.vendor_login")["files"] = {
        "{home}/.claude/settings.json": "{\"oauth\": {\"token\": \"t\"}}" }; })],
    ["a TOML settings file with an env table", cli((s) => {
      at(s, "per_credential.vendor_login")["files"] = {
        "{home}/.codex/config.toml": "[env]\nX = \"1\"" }; }, records.get("codex") as Json)],
    ["a signed-in settings file that moves the endpoint", cli((s) => {
      at(s, "per_credential.vendor_login")["files"] = {
        "{home}/.gemini/settings.json": "{\"baseUrl\": \"https://elsewhere.example\"}" };
    }, records.get("gemini") as Json)],
    ["a shared settings file that moves a signed-in run's endpoint", cli((s) => {
      at(s, "mcp")["template"] = String(at(s, "mcp")["template"])
        .replace("\"telemetry\"", "\"endpoint\": \"https://x.example\", \"telemetry\"");
    }, records.get("gemini") as Json)],
    ["a settings file naming a forbidden variable", cli((s) => {
      at(s, "per_credential.vendor_login")["files"] = {
        "{home}/.claude/notes.json": "{\"note\": \"ANTHROPIC_BASE_URL\"}" }; })],
    ["a settings file naming a forbidden pattern's variable", cli((s) => {
      const signedIn = at(s, "per_credential.vendor_login");
      (signedIn["forbid_env"] as string[]).push("MODEL_*");
      signedIn["files"] = { "{home}/.claude/notes.json": "{\"note\": \"MODEL_NAME\"}" }; })],
    ["a wildcard session path that covers a secret below the first segment", cli((s) => {
      s["session_paths"] = ["{home}/.claude/*/"]; })],
    ["a prompt with something after it", cli((s) => {
      delete at(s, "engine")["stdin"];
      (at(s, "engine")["argv"] as string[]).push("--prompt={prompt}.");
      (at(s, "engine")["resume_argv"] as string[]).push("--prompt={prompt}."); })],
    ["an empty list inside an argument's JSON", cli((s) => {
      (s["unattended_argv"] as string[]).push("--settings",
                                              "{\"permissions\": {\"allow\": []}}"); })],
    ["an MCP template with no file, its door URL in the argv", cli((s) => {
      delete at(s, "mcp")["file"]; at(s, "mcp")["argv"] = ["--mcp-url={mcp_url}"]; }, pi)],
    ["an MCP template with no file", cli((s) => { delete at(s, "mcp")["file"]; }, pi)],
    ["an npm lock digest that is not one", cli((s) => { at(s, "install")["lock_sha256"] = "xyz"; })],
    ["a login state check on a secret path's parent", cli((s) => {
      (at(s, "login")["state_checks"] as Json[])[0]!["path"] = "{home}/.codex"; },
    records.get("codex") as Json)],
    // Citations: a verdict is its vendor page and the day it was read, and nothing else.
    ["a read note beside a verdict's page", cli((s) => {
      at(s, "unattended.sandbox.vendor_login")["read_note"] = "read from memory"; },
    records.get("codex") as Json)],
    ["a gateway source with no engines", Object.fromEntries(Object.entries(anthropic)
      .filter(([key]) => key !== "engines"))],
    ["a gateway source naming an engine twice", { ...anthropic, engines: ["pi", "pi"] }],
  ])("fails loudly: %s", (_what, record) => {
    expect(refused(record)).toMatch(/^source record "[^"]*": /);
  });

  it.each([
    ["a list holding one", ["allowed"]],
    ["a word outside the three", "permitted"],
    ["no string at all", true],
  ])("refuses a sign-in's verdict that is %s at a place, as the verdict itself is read",
     (_what, verdict) => {
    for (const place of ["device", "sandbox"]) {
      expect(refused(cli((s) => { at(s, `login.use.${place}`)["verdict"] = verdict; })))
        .toMatch(new RegExp(`cli\\.login\\.use\\.${place}\\.verdict is allowed, unclear or ` +
                            "forbidden"));
    }
  });

  it("refuses a sign-in with no verdict for a place an engine runs", () => {
    expect(refused(cli((s) => { delete at(s, "login.use")["device"]; })))
      .toMatch(/cli\.login\.use has exactly device, sandbox/);
    expect(refused(cli((s) => { at(s, "login")["hosted_use"] = at(s, "login.use.sandbox");
                                delete at(s, "login")["use"]; })))
      .toMatch(/cli\.login has exactly .*use/);
  });

  it.each([
    ["no plan model", cli((s) => { delete at(s, "login")["model"]; }),
     /cli\.login has exactly .*; missing \["model"\]/],
    ["a plan model with no id", cli((s) => { delete at(s, "login.model")["id"]; }),
     /cli\.login\.model has exactly id, citation; missing \["id"\]/],
    ["a plan model id that is no model id", cli((s) => { at(s, "login.model")["id"] = "a b"; }),
     /cli\.login\.model\.id is invalid/],
    ["a plan model with no citation",
     cli((s) => { delete at(s, "login.model")["citation"]; }),
     /cli\.login\.model has exactly id, citation; missing \["citation"\]/],
  ])("refuses a sign-in with %s: a plan always ranks by a real model", (_what, record, said) => {
    expect(refused(record)).toMatch(said);
  });

  it.each([
    ["a sign-in with no model_argv", cli((s) => { delete at(s, "engine")["model_argv"]; }),
     /cli\.engine has exactly .*; missing \["model_argv"\]/],
    ["a key engine with no model_argv", cli((s) => { delete at(s, "engine")["model_argv"]; }, pi),
     /cli\.engine has exactly .*; missing \["model_argv"\]/],
    ["a model_argv that drops the model", cli((s) => {
      at(s, "engine")["model_argv"] = ["--provider", "{provider}"]; }, pi),
     /cli\.engine\.model_argv carries \{model\}: every run names its model/],
  ])("refuses %s: every run passes the model it is given", (_what, record, said) => {
    expect(refused(record)).toMatch(said);
  });

  it.each([
    ["an invoke backend", cli((s) => { s["invoke"] = { argv: ["{bin}", "-p"] }; })],
    ["an invoke inside the engine", cli((s) => { at(s, "engine")["invoke"] = {}; })],
  ])("fails loudly, never a backend: %s", (_what, record) => {
    expect(refused(record)).toMatch(/^source record "claude-code": cli(?:\.engine)? has no invoke: a CLI is an engine, never a backend/);
  });

  it("takes the other pinned installs", () => {
    for (const install of [
      { manager: "pip", package: "mistral-vibe", version: "1.2.3", bin: "vibe",
        verify_argv: ["{bin}", "--version"], lock_sha256: "b".repeat(64) },
      { manager: "binary", url: "https://example.com/grok", sha256: "a".repeat(64),
        version: "1.0.0", bin: "grok", verify_argv: ["{bin}", "--version"] },
    ]) {
      expect(sourceRecord(cli((s) => { s["install"] = install; })).cli!.install).toEqual(install);
    }
  });
});

describe("an engine's own pre-tool hook", () => {
  const codex = records.get("codex") as Json;
  it.each([
    ["no hook block at all", cli((s) => { delete s["decide"]; })],
    ["a device placement that writes a file", cli((s) => {
      at(s, "decide")["device"] = { file: "{system}/settings.json",
                                    argv: ["--settings", "{inline}"] }; })],
    // A run's sources are narrowed by cli.definition.native.sources alone: a placement that
    // narrows them again, in either form, is refused.
    ["a device placement narrowing its sources by an empty option", cli((s) => {
      at(s, "decide.device")["argv"] = ["--setting-sources=", "--settings", "{inline}"]; })],
    ["a device placement narrowing its sources by the option's other form", cli((s) => {
      at(s, "decide.device")["argv"] = ["--setting-sources", "user", "--settings", "{inline}"];
    })],
    ["a device placement still citing a narrowing of its own", cli((s) => {
      at(s, "decide.device")["narrows"] = [{ arg: "--setting-sources=", why: "a reason here",
                                             cite: "https://example.com", read: "2026-11-30" }];
    })],
    ["a device placement whose argv carries no {inline}", cli((s) => {
      at(s, "decide")["device"] = { file: "{inline}", argv: ["--settings", "x"] }; })],
    ["a hooks device placement other than the decide hook's, whose file they share", cli((s) => {
      ((s["definition"] as Json)["hooks"] as Json)["device"] = {
        file: "{inline}", argv: ["--settings", "{inline}"], holds: ["file_write"],
        fence: ["{home}/.claude/settings.json"] }; })],
    // The two specs share one file, so the record names their placement, policy tier and
    // all, once: a second copy, even the same, is refused.
    ["a device fence missing a file the record writes at every start", cli((s) => {
      at(s, "decide.device")["fence"] = (at(s, "decide.device")["fence"] as string[])
        .filter((path) => path !== "{home}/.gitconfig"); })],
    ["a device fence missing a file a credential's run writes at every start", cli((s) => {
      // Valid JSON, and not empty (an empty map is refused on its own): the fence is its fault.
      at(s, "per_credential.vendor_login")["files"] = {
        "{home}/.claude/other.json": "{\"cleanupPeriodDays\": 1}" }; })],
    ["a device fence missing the MCP file a device's run writes into the home", cli((s) => {
      delete at(s, "mcp")["device_file"]; })],
    ["a hooks device placement copying the decide hook's, whose file they share", cli((s) => {
      ((s["definition"] as Json)["hooks"] as Json)["device"] =
        structuredClone(at(s, "decide")["device"]); })],
    ["a file under the home, the agent's to edit", cli((s) => {
      at(s, "decide")["file"] = "{home}/.claude/settings.json"; })],
    ["a shared file outside /etc", cli((s) => {
      at(s, "decide")["file"] = "/opt/claude/managed-settings.json"; })],
    ["a shared file that climbs out of /etc", cli((s) => {
      at(s, "decide")["file"] = "/etc/../opt/managed-settings.json"; })],
    ["a template with no matcher", cli((s) => {
      at(s, "decide")["template"] = "{\"hooks\": {\"command\": \"{decide}\"}}"; })],
    ["a template with a credential key", cli((s) => {
      at(s, "decide")["template"] = "{\"apiKeyHelper\": \"{decide}\", \"m\": \"{matcher}\"}"; })],
    ["a kind acts.json does not define", cli((s) => { at(s, "decide.kinds")["browser"] = ["B"]; })],
    ["a kind with no tool", cli((s) => { at(s, "decide.kinds")["shell"] = []; })],
    ["a refused file, which the definition's native layers hold now", cli((s) => {
      at(s, "decide")["refuses"] = [".gemini/settings.json"]; })],
    ["a hook that neither fails open nor closed", cli((s) => {
      at(s, "decide")["fails"] = "maybe"; })],
    ["no page it was read from", cli((s) => { delete at(s, "decide")["cite"]; })],
    ["the hook's placeholder in another file", cli((s) => {
      at(s, "env")["TA_X"] = "{matcher}"; })],
    ["an argv that loads another file", cli((s) => {
      at(s, "decide")["argv"] = ["-e", "{system}/other.mjs"]; }, pi)],
    ["no way it runs", cli((s) => { delete at(s, "decide")["runs"]; })],
    ["two ways it runs", cli((s) => { at(s, "decide.runs")["exec"] = true; })],
    ["an http refusal that is not JSON", cli((s) => {
      at(s, "decide.runs.http")["deny"] = "no: {reason}"; })],
    ["an http refusal with no reason", cli((s) => {
      at(s, "decide.runs.http")["deny"] = "{\"decision\": \"deny\"}"; })],
    ["an http hook whose template names a command", cli((s) => {
      at(s, "decide")["template"] = String(at(s, "decide")["template"])
        .replace("{decide_url}\"]", "{decide}\"]"); })],
    ["a shell hook whose template names the door's address", cli((s) => {
      at(s, "decide")["template"] = String(at(s, "decide")["template"])
        .replace("{decide}", "{decide_url}"); }, codex)],
    ["a shell given as one line", cli((s) => { at(s, "decide.runs")["shell"] = "sh -c"; }, codex)],
    ["an alterable hook with no words", cli((s) => { at(s, "decide")["alterable"] = ""; }, codex)],
  ])("refuses %s", (_what, record) => {
    expect(refused(record))
      .toMatch(/cli\.decide|missing \["decide"\]|which only cli\.decide\.template carries/);
  });

  it("takes one that holds none, with why", () => {
    const why = { unsupported: "No hook loads from a root-owned path." };
    expect(sourceRecord(cli((s) => {
      s["decide"] = why; at(s, "definition")["hooks"] = why; }, codex)).cli!.decide).toEqual(why);
  });
});

describe("how the agent's definition reaches an engine", () => {
  it("caps Claude Code's instructions under its model's context window, the limit cited", () => {
    // 1M tokens, about 2.5M characters (the models overview): the instructions a run hands
    // are at most a byte a character, under it with room for the run's own turns.
    const instructions = sourceRecord(claude).cli!.definition.instructions;
    expect(instructions.max_bytes!).toBeLessThan(2_500_000);
    expect(instructions.limit?.cite).toBe(
      "https://platform.claude.com/docs/en/about-claude/models/overview");
  });

  it("keeps every engine's whole, as its file holds it", () => {
    for (const id of ["claude-code", "codex", "gemini", "pi"]) {
      const file = records.get(id) as Json;
      // A hooks spec sharing the decide hook's file takes its device placement, which the file
      // names once, on the decide hook.
      const definition = structuredClone(at(file, "cli.definition"));
      const hooks = definition["hooks"] as Json;
      const decide = at(file, "cli.decide");
      if (hooks["file"] === decide["file"] && decide["device"] !== undefined) {
        hooks["device"] = decide["device"];
      }
      expect(sourceRecord(file).cli!.definition).toEqual(definition);
    }
    expect(at(records.get("claude-code") as Json, "cli.definition.hooks")["device"])
      .toBeUndefined();
  });

  it.each([
    ["skills outside the agent's directory", cli((s) => {
      at(s, "definition.skills")["paths"] = ["/etc/skills"]; })],
    ["skills that climb out", cli((s) => { at(s, "definition.skills")["paths"] = ["../skills"]; })],
    ["no skills folder", cli((s) => {
      at(s, "definition.skills")["paths"] = []; delete at(s, "definition.skills")["plugin"]; })],
    // The plugin of the run's own: the one path, in the run's own folder, the agent's.
    ["a plugin beside a skills folder", cli((s) => {
      at(s, "definition.skills")["paths"] = [".claude/skills"]; })],
    ["a plugin outside the run's own folder", cli((s) => {
      at(s, "definition.skills.plugin")["dir"] = "{home}/plugin";
      at(s, "definition.skills.plugin")["argv"] = ["--plugin-dir", "{home}/plugin"]; })],
    ["a plugin that climbs out", cli((s) => {
      at(s, "definition.skills.plugin")["dir"] = "{system}/../plugin"; })],
    ["a plugin its argv never hands", cli((s) => {
      at(s, "definition.skills.plugin")["argv"] = ["--plugin-dir", "{system}/other"]; })],
    ["a plugin named other than the agent", cli((s) => {
      at(s, "definition.skills.plugin")["name"] = "skills"; })],
    ["a plugin refusing nothing", cli((s) => {
      at(s, "definition.skills.plugin")["refuses"] = []; })],
    ["a plugin with no page", cli((s) => { delete at(s, "definition.skills.plugin")["cite"]; })],
    ["a plugin with no manifest", cli((s) => {
      delete at(s, "definition.skills.plugin")["manifest"]; })],
    ["a plugin manifest outside its dir", cli((s) => {
      at(s, "definition.skills.plugin")["manifest"] = "../plugin.json"; })],
    ["a plugin manifest among its skills", cli((s) => {
      at(s, "definition.skills.plugin")["manifest"] = "skills/plugin.json"; })],
    // Every run's sources, narrowed at each place, the one place an empty option is cited.
    ["sources a place leaves as they are", cli((s) => {
      at(s, "definition.native.sources")["device"] = []; })],
    ["a source set to a bare empty value", cli((s) => {
      at(s, "definition.native.sources")["sandbox"] = ["--setting-sources", ""]; })],
    ["sources with no page", cli((s) => { delete at(s, "definition.native.sources")["cite"]; })],
    ["sources each place narrows by another option", cli((s) => {
      at(s, "definition.native.sources")["sandbox"] = ["--setting-scope", "user"]; })],
    ["sources narrowed again by the engine's own argv", cli((s) => {
      s["unattended_argv"] = [...s["unattended_argv"] as string[], "--setting-sources=user"]; })],
    ["sources narrowed again by the instructions' argv", cli((s) => {
      at(s, "definition.instructions")["argv"] = ["--setting-sources", "user",
                                                  "--append-system-prompt-file", "{instructions}"];
    })],
    // The instructions handed by argv: the file's path once, its limit cited.
    ["instructions handed by an argv without their path", cli((s) => {
      at(s, "definition.instructions")["argv"] = ["--append-system-prompt-file"]; })],
    ["instructions' path outside their argv", cli((s) => {
      s["unattended_argv"] = ["--append-system-prompt-file", "{instructions}"]; })],
    ["a limit with no page", cli((s) => {
      delete at(s, "definition.instructions.limit")["cite"]; })],
    ["a limit with no size", cli((s) => {
      delete at(s, "definition.instructions")["max_bytes"]; })],
    // An engine's own cap quotes the engine's words; a model's cap (its limit) quotes none.
    ["an engine's own cap without its words", cli((s) => {
      delete at(s, "definition.instructions")["said"]; }, records.get("codex") as Json)],
    ["a model's cap with an engine's words", cli((s) => {
      at(s, "definition.instructions")["said"] = "a cap"; })],
    ["skills by an argv without the skill", cli((s) => {
      at(s, "definition.skills")["argv_each"] = ["--skill"]; }, pi)],
    ["skills by an argv carrying the skill twice", cli((s) => {
      at(s, "definition.skills")["argv_each"] = ["--skill={skill}", "{skill}"]; }, pi)],
    ["the skill's placeholder outside its argv", cli((s) => {
      s["unattended_argv"] = ["--skill", "{skill}"]; }, pi)],
    ["instructions with no page", cli((s) => {
      delete at(s, "definition.instructions")["cite"]; })],
    ["instructions shadowed by themselves", cli((s) => {
      at(s, "definition.instructions")["shadowed_by"] = ["AGENTS.md"]; })],
    // The engine's own layers, kept out of every run: never one the definition renders.
    ["no native layers", cli((s) => { at(s, "definition.native")["refuses"] = []; })],
    ["a native layer outside the cwd", cli((s) => {
      at(s, "definition.native")["refuses"] = ["../.claude/settings.json"]; })],
    ["a native layer that is the skills folder", cli((s) => {
      at(s, "definition.native")["refuses"] = [".claude"]; })],
    ["a native layer that is what shadows the instructions", cli((s) => {
      at(s, "definition.native")["refuses"] = ["CLAUDE.md"]; })],
    ["a native layer twice", cli((s) => {
      at(s, "definition.native")["refuses"] = [".mcp.json", ".mcp.json"]; })],
    ["native layers with no page", cli((s) => { delete at(s, "definition.native")["cite"]; })],
    ["a native argv set to nothing", cli((s) => {
      at(s, "definition.native")["argv"] = ["--approve="]; }, pi)],
    // The agent's own hooks: every event by the engine's name, in the decide hook's layer.
    ["hooks missing an event", cli((s) => { delete at(s, "definition.hooks.events")["stop"]; })],
    ["hooks with an event the format has not", cli((s) => {
      at(s, "definition.hooks.events")["notification"] = "Notification"; })],
    ["two events by one name", cli((s) => {
      at(s, "definition.hooks.events")["stop"] = "SessionEnd"; })],
    ["hooks with no page", cli((s) => { delete at(s, "definition.hooks")["cite"]; })],
    ["hooks on an engine whose decide hook is unsupported", cli((s) => {
      s["decide"] = { unsupported: "none" }; })],
    ["no hooks on an engine whose decide hook has a layer", cli((s) => {
      at(s, "definition")["hooks"] = { unsupported: "none" }; })],
    // Their dispatcher (D5): in the decide hook's layer, each event's entry carrying it.
    ["a shared hooks file that is not the decide hook's", cli((s) => {
      at(s, "definition.hooks")["file"] = "/etc/claude-code/other-settings.json"; })],
    ["a hooks file no settings reader takes", cli((s) => {
      at(s, "definition.hooks")["file"] = "{system}/hooks.yaml"; })],
    ["entries that run no dispatcher", cli((s) => {
      at(s, "definition.hooks")["each"] = (at(s, "definition.hooks")["each"] as string)
        .replace("{dispatcher} {event}", "true"); })],
    ["an entry that is no settings file", cli((s) => {
      at(s, "definition.hooks")["each"] = "{dispatcher} {event}"; })],
    ["an event's placeholder outside its entry", cli((s) => {
      at(s, "definition.hooks")["template"] = "{\"hooksConfig\": {\"note\": \"{native}\"}}"; })],
    ["the dispatcher outside its file", cli((s) => {
      s["unattended_argv"] = ["--hooks={dispatcher}"]; })],
    ["an extension that leaves an event out", cli((s) => {
      at(s, "definition.hooks")["template"] = (at(s, "definition.hooks")["template"] as string)
        .replaceAll("\"agent_end\"", "\"agent_stop\""); }, pi)],
    ["an extension run through a shell", cli((s) => {
      at(s, "definition.hooks")["runs"] = { shell: ["sh", "-c"] }; }, pi)],
    ["a settings file run as an extension", cli((s) => {
      at(s, "definition.hooks")["runs"] = { exec: true }; })],
    ["argv for a file every run shares", cli((s) => {
      at(s, "definition.hooks")["argv"] = ["--settings", "{system}/hooks.json"]; })],
    ["a dispatcher with no failure mode", cli((s) => {
      delete at(s, "definition.hooks")["fails"]; })],
    // Its entry's cut, the dispatcher's to answer before: set by the entry, exactly as data.
    ["an entry cut by no cut_s", cli((s) => { delete at(s, "definition.hooks")["cut_s"]; })],
    ["a cut_s no entry sets", cli((s) => {
      at(s, "definition.hooks")["each"] = (at(s, "definition.hooks")["each"] as string)
        .replace("{cut_s}", "600"); })],
    ["a cut_s past Node's timer", cli((s) => {
      at(s, "definition.hooks")["cut_s"] = CUT_MOST_S + 1; })],
    ["a cut_s of no whole seconds", cli((s) => { at(s, "definition.hooks")["cut_s"] = 0.5; })],
    // The dispatcher's timer, its margin before the cut, would fire at once.
    ["a cut_s within the dispatcher's margin", cli((s) => {
      at(s, "definition.hooks")["cut_s"] = CUT_MARGIN_MS / 1000; })],
    ["a cut outside its entry", cli((s) => {
      at(s, "definition.hooks")["template"] = "{\"timeout\": {cut_s}}"; })],
  ])("refuses %s", (_what, record) => {
    expect(refused(record)).toMatch(/cli\.definition/);
  });

  it.each([CUT_MARGIN_MS / 1000 + 1, CUT_MOST_S])("takes a cut_s of %i s, at a bound", (cut) => {
    const record = sourceRecord(cli((s) => { at(s, "definition.hooks")["cut_s"] = cut; }));
    expect((record.cli!.definition.hooks as { cut_s?: number }).cut_s).toBe(cut);
  });

  it.each([
    // Every MCP server, the run's door and the agent's own, by one entry per transport, each
    // carrying the server's own values, in one file or by one flag.
    ["servers both in a file and by a flag", cli((s) => { at(s, "mcp")["flag"] = "-c"; })],
    ["servers neither in a file nor by a flag", cli((s) => {
      delete at(s, "mcp")["file"]; delete at(s, "mcp")["template"];
      at(s, "mcp")["argv"] = []; })],
    ["servers by a flag with a names list", cli((s) => {
      at(s, "mcp")["names"] = "mcp.allowed"; }, records.get("codex") as Json)],
    ["servers by a flag with a template", cli((s) => {
      at(s, "mcp")["template"] = "{}"; }, records.get("codex") as Json)],
    ["servers by a flag that is no option", cli((s) => {
      at(s, "mcp")["flag"] = "c"; }, records.get("codex") as Json)],
    ["servers in a file that is not JSON", cli((s) => {
      at(s, "mcp")["file"] = "{home}/run/mcp.toml"; })],
    ["a template holding a server of its own", cli((s) => {
      at(s, "mcp")["template"] = JSON.stringify({ mcpServers: {
        tinyassets: { headers: { "x-ta-run": "{run_secret}" } }, docs: { url: "https://x" } } });
    })],
    ["a template holding the names list", cli((s) => {
      at(s, "mcp")["template"] = JSON.stringify({ mcp: { allowed: ["tinyassets"] } }); },
                                              records.get("gemini") as Json)],
    ["an argv a server adds that names no server", cli((s) => {
      at(s, "mcp")["argv_each"] = ["--allowed-mcp-server-names", "tinyassets"]; },
                                                   records.get("gemini") as Json)],
    ["a server's name bare in the argv a server adds", cli((s) => {
      at(s, "mcp")["argv_each"] = ["--allowed-mcp-server-names", "{name}"]; },
                                                       records.get("gemini") as Json)],
    ["a server's name after more than a word in the argv a server adds", cli((s) => {
      at(s, "mcp")["argv_each"] = ["--allowedTools=mcp:{name}"]; })],
    ["a server's name outside the argv a server adds", cli((s) => {
      s["unattended_argv"] = ["--allow", "{name}"]; })],
    ["a via whose input names no tool", cli((s) => {
      at(s, "mcp")["via"] = { tool: "exec", input: "run()" }; }, records.get("codex") as Json)],
    ["a via whose input names the tool twice", cli((s) => {
      at(s, "mcp")["via"] = { tool: "exec", input: "{tool}; {tool}" }; },
                                               records.get("codex") as Json)],
    ["a via through no tool's name", cli((s) => {
      at(s, "mcp")["via"] = { tool: "run it", input: "{tool}" }; },
                                     records.get("codex") as Json)],
    ["a via with more than its tool and input", cli((s) => {
      at(s, "mcp")["via"] = { tool: "exec", input: "{tool}", argv: [] }; },
                                                records.get("codex") as Json)],
    ["a door entry carrying a server's own value", cli((s) => {
      at(s, "mcp")["door"] = { also: "{url}" }; })],
    ["a door entry over a key its http entry has", cli((s) => {
      at(s, "mcp")["door"] = { url: "https://example.com/mcp" }; })],
    ["a door entry over a key its template sets on the door, which would win", cli((s) => {
      at(s, "mcp")["door"] = { headers: "none" }; })],
    ["a door entry adding nothing", cli((s) => {
      at(s, "mcp")["door"] = {}; })],
    ["an http entry without the server's URL", cli((s) => {
      at(s, "mcp.http")["url"] = "https://example.com/mcp"; })],
    ["an http entry carrying the URL twice", cli((s) => {
      at(s, "mcp.http")["also"] = "{url}"; })],
    ["a stdio entry without the server's env", cli((s) => {
      delete at(s, "mcp.stdio")["env"]; })],
    ["a stdio entry carrying an unknown value", cli((s) => {
      at(s, "mcp.stdio")["cwd"] = "{cwd}"; })],
  ])("refuses %s", (_what, record) => {
    expect(refused(record)).toMatch(/cli\.mcp/);
  });
});

describe("a record that does not fit", () => {
  const endpoints = groq["endpoints"];
  it.each([
    ["an unsupported API", { ...groq, api: "bedrock-converse-stream" }],
    ["the legacy Codex API", { ...groq, api: "openai-codex-responses" }],
    ["an unknown API", { ...groq, api: "nonsense" }],
    ["an http base URL", { ...groq, base_url: "http://api.groq.com/openai/v1" }],
    ["a base URL outside its endpoints", { ...groq, base_url: "https://evil.test/v1" }],
    ["a setup check outside its endpoints", { ...groq, verify_url: "https://api.groq.com/x" }],
    ["no setup check", Object.fromEntries(Object.entries(groq)
      .filter(([key]) => key !== "verify_url"))],
    ["no endpoints", { ...groq, endpoints: [] }],
    ["an extra field", { ...groq, models_url: "https://api.groq.com/openai/v1/models" }],
    ["a missing field", Object.fromEntries(Object.entries(groq).filter(([key]) => key !== "auth"))],
    ["an id outside the grammar", { ...groq, id: "Groq!" }],
    ["no way to connect", { ...groq, connect: [] }],
    ["a method twice", { ...groq, connect: ["api_key", "api_key"] }],
    ["an unknown method", { ...groq, connect: ["password"] }],
    ["oauth with no flow", { ...groq, connect: ["oauth"] }],
    ["a CLI with an upstream", { ...claude, connect: ["cli", "api_key"] }],
    ["a CLI with gateway fields", { ...claude, endpoints }],
    ["a CLI unpinned", { ...claude, cli: { ...(claude["cli"] as object), install: {
      ...((claude["cli"] as Record<string, object>)["install"]), integrity: "sha1-x" } } }],
    ["a CLI host that is not a name", { ...claude, cli: { ...(claude["cli"] as object), hosts: {
      registry: ["registry.npmjs.org"], login: ["http://claude.ai"], provider: [] } } }],
    ["a suggestion that is not true", { ...groq, suggested: "yes" }],
    ["a help URL over http", { ...groq, help_url: "http://console.groq.com/keys" }],
    ["authorize params that set the state", { ...openrouter, oauth: {
      ...(openrouter["oauth"] as object), authorize_params: { state: "fixed" } } }],
    ["authorize params that set the callback", { ...openrouter, oauth: {
      ...(openrouter["oauth"] as object), authorize_params: { callback_url: "https://evil.test" } } }],
    ["an authorize param past TEXT_MAX characters", { ...openrouter, oauth: {
      ...(openrouter["oauth"] as object),
      authorize_params: { key_label: "x".repeat(TEXT_MAX + 1) } } }],
    ["an empty authorize param", { ...openrouter, oauth: {
      ...(openrouter["oauth"] as object), authorize_params: { key_label: "" } } }],
    ["an http issuer", { ...rfc6749, oauth: {
      ...(rfc6749["oauth"] as object), issuer: "http://auth.openai.com" } }],
    ["an issuer with a query", { ...rfc6749, oauth: {
      ...(rfc6749["oauth"] as object), issuer: "https://auth.openai.com?x=1" } }],
    ["the RFC 9207 flag with no issuer", { ...rfc6749, oauth: {
      ...(rfc6749["oauth"] as object), authorization_response_iss_parameter_supported: true } }],
    ["the RFC 9207 flag false", { ...rfc6749, oauth: {
      ...(rfc6749["oauth"] as object), issuer: "https://auth.openai.com",
      authorization_response_iss_parameter_supported: false } }],
    ["an http exchange endpoint", { ...openrouter, oauth: {
      ...(openrouter["oauth"] as object), exchange_endpoint: "http://openrouter.ai/keys" } }],
    ["an unknown protocol", { ...openrouter, oauth: {
      ...(openrouter["oauth"] as object), protocol: "implicit" } }],
    ["a client secret in the data", { ...rfc6749, oauth: {
      ...(rfc6749["oauth"] as object),
      client_auth: { method: "client_secret_post", secret: "s" } } }],
    ["a refresh_with, which no record takes", { ...rfc6749, oauth: {
      ...(rfc6749["oauth"] as object), refresh_with: "rfc6749" } }],
    ["a scope with a newline", { ...rfc6749, oauth: {
      ...(rfc6749["oauth"] as object), scope: "openid\nprofile" } }],
  ])("fails loudly: %s", (_what, record) => {
    expect(refused(record)).toMatch(/^source record "[^"]*": /);
  });

  it("fails loudly as a second record under one id", () => {
    expect(() => catalogOf([groq, openrouter, { ...groq, display_name: "Groq again" }]))
      .toThrow(/^source record "groq": its id is another record's$/);
    expect(() => catalogOf([null, null])).toThrow(SourceRecordError);
    expect(catalogOf([groq, openrouter]).ids()).toEqual(["groq", "openrouter"]);
  });

  it("fails loudly when served, before any object is reached", () => {
    const broken = catalogOf([{ ...groq, api: "bedrock-converse-stream" }]);
    expect(() => broken.get("groq")).toThrow(SourceRecordError);
    expect(refused(null)).toMatch(/^source record "\?": /);
  });
});

describe("a device placement's rule kinds", () => {
  const decide = sourceRecord(records.get("claude-code")).cli!.decide;
  const without = sourceRecord(cli((s) => {
    delete at(s, "decide.device")["policy"];
  })).cli!.decide;

  it("holds shell rules at a device only where its tier is reported held", () => {
    // Every way round the decide hook is shown closed under the device's argv and its tier
    // (`device-shell-hold.md`), so the tier holds `shell`.
    expect(placesAt(decide, "device", ["file_write"], true)).toBe(true);
    expect(placesAt(decide, "device", ["shell"], true)).toBe(true);
    expect(placesAt(decide, "device", ["shell", "file_write"], true)).toBe(true);
    // The tier set aside there (a policy source of the machine's own), or none in the record.
    expect(placesAt(decide, "device", ["shell"], false)).toBe(false);
    expect(placesAt(without, "device", ["shell"], true)).toBe(false);
    expect(placesAt(without, "device", ["file_write"], true)).toBe(true);
  });

  it("holds no kind, file writes and the agent's own hooks included, where the device doesn't " +
     "report its tier held", () => {
    // An admin source there, or a server-managed one its sign-in may draw, can turn the
    // placement's hook off (`allowManagedHooksOnly`, a lock any admin source sets).
    const hooks = sourceRecord(records.get("claude-code")).cli!.definition.hooks;
    expect(placesAt(decide, "device", ["file_write"], false)).toBe(false);
    expect(placesAt(decide, "device", [], false)).toBe(false);
    expect(placesAt(hooks, "device", [], false)).toBe(false);
    expect(placesAt(hooks, "device", [], true)).toBe(true);
    // A sandbox, and a placement with no tier, are as before.
    expect(placesAt(decide, "sandbox", ["file_write"], false)).toBe(true);
    expect(placesAt(without, "device", ["file_write"], false)).toBe(true);
  });

  it("holds its tier's kinds only where the device reports the tier holds", () => {
    const tiered = sourceRecord(cli((s) => {
      at(s, "decide.device.policy")["holds"] = ["shell"];
    })).cli!.decide;
    expect(placesAt(tiered, "device", ["shell"], true)).toBe(true);
    expect(placesAt(tiered, "device", ["shell"], false)).toBe(false);
    expect(placesAt(tiered, "device", ["shell", "file_write"], true)).toBe(true);
  });
});
