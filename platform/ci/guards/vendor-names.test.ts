/**
 * The vendor-name guard (Direction 2: no provider-specific code, engine differences are data):
 * no Worker or runner source spells a vendor's or an engine's id outside the records' data.
 *
 * - **The ids** are the source records' own (`sources/records/*.json`, read as files, as a
 *   ci guard reads what it guards): each record's id and display name, its provider, its
 *   CLI's binary and the providers its CLI takes a key of; and each host it names as its
 *   vendor's (`namesOf`), found where a spelling is that host, a host under it, or a dotted
 *   suffix of it of two labels or more (`api.x.ai`, `us-east-1.api.x.ai`, `.googleapis.com`;
 *   `hostId`). The guard finds only what the records name or hold: a branch on a vendor or
 *   model family no record names, or on a host merely beside a recorded one
 *   (`x.googleapis.com`), passes, and is the reviewer's to find. A record's API id
 *   (`apis[].api`, `anthropic-messages`) names a wire protocol, and the code that speaks a
 *   protocol is keyed by its API id, so it is taken out of a spelling before the ids are looked
 *   for, as is the name of each of pi's libraries the platform is built on (`LIBRARIES`).
 * - **The sources** are every Worker project's `src/` (`workerSources`) and the two runners
 *   (`sandbox/runner/`, `desktop/runner/`), their tests aside. In each, what code compares,
 *   sends or writes: every string, template and regular expression, a module specifier among
 *   them (so a vendor SDK's import is found), and every property's name. A comment about a
 *   vendor, or a binding's name, which the bundle erases, is neither.
 * - **A spelling** is a run of whole words, in any case, whose letters and digits are an id's,
 *   a word being a run of letters and digits split at its camel-case humps: so a hump may
 *   split an id anywhere (`claudeAiOauth`, `openRouterKey`, `OpenAIKey`), and any other
 *   character only where the id has one (`claude_code`, never `p-i`).
 * - **The homes** (`HOMES`) are the records' data, generated as code; a finding anywhere else is
 *   kept for good (`KEPT`, each with its reason), or owed by its workspace (its `OWED`, under
 *   the fix that removes it, `ci/kit/owed.ts`). A finding that is neither fails, naming its
 *   file, lines and id; so does an entry of either that no longer holds.
 */
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { type Found, type Owed, owedLists, ratchet, vendorBreak } from "../kit/owed";
import { KINDS, parse, treeFiles, workerSources } from "../kit/sources";
import { PLATFORM } from "../paths";
import { DECLARED_PROVIDER } from "../../contract/src/egress-scope";

/** The records' data generated as code, by path from the repository root, and why each is. */
const HOMES: ReadonlyMap<string, string> = new Map([
  ["platform/sources/src/records.ts",
   "the record files' list, written from `records/` by `npm run generate` (`write-records.ts`)"],
  ["platform/sources/src/locks.ts",
   "each engine's lock by its record's id, written from `locks/` by `npm run generate`"],
]);

/**
 * The libraries the platform is built on whose package names spell the pi engine's id, by
 * package name, and why each is no engine's code. Each name, with or without its scope, is
 * taken out of a spelling, so what follows it in a module specifier is still read
 * (`@earendil-works/pi-ai/providers/anthropic` spells `anthropic`).
 */
const LIBRARIES: ReadonlyMap<string, string> = new Map([
  ["@earendil-works/pi-ai",
   "the model library the Workers call every model source through, keyed by API id and provider"],
  ["@earendil-works/pi-codemode",
   "the codemode sandbox the owner and codemode Workers run model-written code in"],
]);

/** A finding kept for good, exactly as the guard finds it, and why. */
interface Kept {
  readonly file: string;
  readonly id: string;
  readonly count: number;
  readonly reason: string;
}

/** The permanent exceptions: one list, each with its reason. */
const KEPT: readonly Kept[] = Object.freeze([
  { file: "platform/contract/src/api-rules.ts", id: "anthropic", count: 4,
    reason: "the Messages API's own header names (`anthropic-version`, `anthropic-beta`), " +
            "and the provider its free token count and its absent `service_tier` default are " +
            "keyed by, each a row of the APIs' frozen table citing that provider's page, which " +
            "a sealed scope reads by its source's provider (`freeCall`, `meter.ts`)" },
  { file: "platform/contract/src/api-rules.ts", id: "claude-code", count: 2,
    reason: "the two rows' citations, each the page that says so, on `platform.claude.com`, " +
            "a host the Claude Code record names" },
  { file: "platform/contract/src/api-rules.ts", id: "claude", count: 1,
    reason: "the token-counting citation's page path (`build-with-claude`)" },
  { file: "platform/owner/src/schema.ts", id: "openrouter", count: 8,
    reason: "a deployed migration, pinned by its digest (`owner/migrations.json`), which " +
            "renames a retired source id in the owner's stored rows: history, never edited" },
  { file: "platform/sandbox/runner/egress-probe.ts", id: "google", count: 1,
    reason: "`metadata.google.internal`, a cloud's metadata name the egress probe proves " +
            "E2B's proxy never dials: an internal host, not a model source" },
]);

/** A source record's fields the guard reads ids and hosts from, as its file holds them. */
interface RecordFile {
  readonly id: string;
  readonly display_name: string;
  readonly provider?: string;
  readonly apis?: readonly { readonly api: string; readonly base_url: string }[];
  readonly endpoints?: readonly { readonly origin: string }[];
  readonly verify_url?: string;
  readonly help_url?: string;
  readonly cli?: { readonly install: { readonly bin: string };
                   readonly api_key_env?: Readonly<Record<string, unknown>>;
                   readonly hosts?: { readonly login?: readonly string[];
                                      readonly provider?: readonly string[] } };
}

/** Every source record, as its file in `sources/records/` holds it. */
function recordFiles(): RecordFile[] {
  const dir = join(PLATFORM, "sources", "records");
  return readdirSync(dir).filter((name) => name.endsWith(".json")).sort()
    .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as RecordFile);
}

/** The vendors' and engines' ids and hosts and the APIs' ids, each as the records spell it. */
interface Names {
  readonly ids: readonly string[];
  readonly apis: readonly string[];
  /** Each vendor's host, lower-cased, and the id of the first record that names it. */
  readonly hosts: ReadonlyMap<string, string>;
}

/**
 * The ids `records` name (each record's id, name, provider, binary and key providers), each
 * record's id first, so a finding names it where its display name shares its letters, but the
 * declared provider (`DECLARED_PROVIDER`): the platform's own name for an endpoint an owner
 * declares, which a CLI record takes a key of (pi's), and no vendor's; and
 * the hosts each names as its vendor's (its APIs', endpoints', key check's and key page's, and
 * its CLI's sign-in and provider hosts; not its CLI's registry, the package registry every CLI
 * installs from).
 */
function namesOf(records: readonly RecordFile[]): Names {
  const ids = records.flatMap((record) => [
    record.id, record.display_name, ...record.provider === undefined ? [] : [record.provider],
    ...record.cli === undefined ? [] : [record.cli.install.bin,
                                        ...Object.keys(record.cli.api_key_env ?? {})
                                          .filter((key) => key !== DECLARED_PROVIDER)]]);
  const apis = records.flatMap((record) => (record.apis ?? []).map((each) => each.api));
  const hosts = records.flatMap((record) => [
    ...[...(record.apis ?? []).map((each) => each.base_url),
        ...(record.endpoints ?? []).map((each) => each.origin),
        ...record.verify_url === undefined ? [] : [record.verify_url],
        ...record.help_url === undefined ? [] : [record.help_url]]
      .map((url) => new URL(url).hostname),
    ...record.cli?.hosts?.login ?? [], ...record.cli?.hosts?.provider ?? [],
  ].map((host) => [host, record.id] as const));
  for (const each of [...ids, ...apis, ...hosts.map(([host]) => host)]) {
    if (typeof each !== "string" || each === "") {
      throw new Error("a source record names an id or host that is no string: " +
                      JSON.stringify(each));
    }
  }
  const byHost = new Map<string, string>();
  for (const [host, id] of hosts) {
    const lower = host.toLowerCase();
    byHost.set(lower, byHost.get(lower) ?? id);
  }
  return { ids: [...new Set(ids)], apis: [...new Set(apis)].sort(), hosts: byHost };
}

/** Every Worker's and runner's source but its tests, by path from the repository root. */
function sources(): Map<string, string> {
  const runners = [...treeFiles(["platform/sandbox/runner", "platform/desktop/runner"])]
    .filter(([path]) => extname(path) in KINDS
                        && !/(?:^|\/)test\/|\.test\.[cm]?[jt]sx?$/.test(path));
  const workers = [...workerSources()].map(([path, text]) => [`platform/${path}`, text] as const);
  return new Map([...workers, ...runners]);
}

/** One spelling of an id: where, and which id, lower-cased. */
interface Hit {
  readonly file: string;
  readonly line: number;
  readonly id: string;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One word of a spelling: a run of letters and digits, split at its camel-case humps. */
interface Word {
  readonly word: string;
  /** Whether a character that is no letter or digit comes before it, not a hump. */
  readonly apart: boolean;
}

/** `text`'s words, lower-cased: `openRouterKey` is `open`, `router` and `key`, none apart. */
function words(text: string): Word[] {
  return [...text.matchAll(/[A-Za-z0-9]+/g)].flatMap((run) => run[0]
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .split(" ").map((word, i) => ({ word: word.toLowerCase(), apart: i === 0 })));
}

/** The ids that share their letters and digits: the first, and each one's separators. */
interface Spelled {
  readonly id: string;
  /** Each id's offsets, in its letters and digits, where it has a character that is neither. */
  readonly cuts: readonly ReadonlySet<number>[];
}

/** `ids` by their letters and digits, lower-cased and run together (`OpenAI`, `openai`). */
function byLetters(ids: readonly string[]): Map<string, Spelled> {
  const by = new Map<string, Spelled>();
  for (const id of ids) {
    const parts = id.toLowerCase().split(/[^a-z0-9]+/).filter((part) => part !== "");
    const letters = parts.join("");
    const cuts = new Set(parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("").length));
    const was = by.get(letters);
    by.set(letters, { id: was?.id ?? id.toLowerCase(), cuts: [...was?.cuts ?? [], cuts] });
  }
  return by;
}

/**
 * The ids `text` spells: each run of whole words whose letters are an id's, every word in it
 * that is apart from the one before falling where the id has a separator, the longest run
 * from the first word on, as a pattern's leftmost longest match is. So a hump splits an
 * id anywhere (`openRouterKey`, `OpenAIKey`, `xAIKey`), the id's own separator may be any or a
 * hump (`claude_code`, `claudeCode`), and no id is found inside a word (`pip`) or across a
 * separator it has not (`p i`).
 */
function spelledIds(text: string, ids: ReadonlyMap<string, Spelled>): Set<string> {
  const longest = Math.max(0, ...[...ids.keys()].map((letters) => letters.length));
  const all = words(text);
  const found = new Set<string>();
  let from = 0;
  while (from < all.length) {
    let letters = "";
    const apart: number[] = [];
    let longestHere: { id: string; next: number } | null = null;
    for (let to = from; to < all.length && letters.length < longest; to += 1) {
      if (to > from && all[to]!.apart) {
        apart.push(letters.length);
      }
      letters += all[to]!.word;
      const id = ids.get(letters);
      if (id !== undefined && id.cuts.some((cuts) => apart.every((at) => cuts.has(at)))) {
        longestHere = { id: id.id, next: to + 1 };
      }
    }
    if (longestHere !== null) {
      found.add(longestHere.id);
    }
    from = longestHere?.next ?? from + 1;
  }
  return found;
}

/** Whether the identifier `node` is a property's name, which code reads, sends or writes. */
function propertyName(node: ts.Identifier | ts.PrivateIdentifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)
      || ts.isShorthandPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)
      || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)
      || ts.isMethodSignature(parent) || ts.isGetAccessorDeclaration(parent)
      || ts.isSetAccessorDeclaration(parent) || ts.isEnumMember(parent)) {
    return parent.name === node;
  }
  return ts.isBindingElement(parent) && ts.isObjectBindingPattern(parent.parent)
    && (parent.propertyName ?? parent.name) === node;
}

/** What `node` spells that code compares, sends or writes, or null for anything else. */
function spelled(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node)
      || ts.isTemplateTail(node) || ts.isRegularExpressionLiteral(node)) {
    return node.text;
  }
  return (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) && propertyName(node)
    ? node.text : null;
}

/** A run of dotted labels, with or without a leading dot: a host or a suffix of one. */
const DOTTED = /[A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+/g;

/**
 * The id of the first record naming a host that `dotted` is, is a suffix of at a dot, or is
 * under (a host's subdomain is its vendor's by delegation), or null: so `api.x.ai`,
 * `.googleapis.com` and `us-east-1.api.x.ai` are found, and `x.googleapis.com`, a host no
 * record names or holds, is not. A suffix of one label (`.com`) is no vendor's.
 */
function hostId(dotted: string, hosts: ReadonlyMap<string, string>): string | null {
  const host = dotted.toLowerCase().replace(/^\./, "");
  if (!host.includes(".")) {
    return null;
  }
  return [...hosts].find(([each]) => each === host || each.endsWith(`.${host}`)
    || host.endsWith(`.${each}`))?.[1] ?? null;
}

/**
 * Every spelling of `names` in `files` but a home's, in file and line order: each host a
 * record names, taken out of the spelling as its record's id, then each id in what is left.
 */
function findings(files: ReadonlyMap<string, string>, names: Names): Hit[] {
  const ids = byLetters(names.ids);
  const libraries = [...LIBRARIES.keys()]
    .map((name) => escaped(name).replace(/^@[^/]+\//, "(?:$&)?"));
  const strip = new RegExp("(?<![A-Za-z0-9-])" +
                           `(?:${[...names.apis.map(escaped), ...libraries].join("|")})` +
                           "(?![A-Za-z0-9-])", "g");
  const hits: Hit[] = [];
  for (const [file, text] of files) {
    if (HOMES.has(file)) {
      continue;
    }
    const source = parse(file, text);
    const visit = (node: ts.Node): void => {
      const spelling = spelled(node);
      if (spelling !== null) {
        const found = new Set<string>();
        const left = spelling.replace(DOTTED, (dotted) => {
          const id = hostId(dotted, names.hosts);
          if (id === null) {
            return dotted;
          }
          found.add(id);
          return " ";
        });
        for (const id of spelledIds(left.replace(strip, " "), ids)) {
          found.add(id);
        }
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        hits.push(...[...found].map((id) => ({ file, line, id })));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return hits;
}

/** One file's spellings of one id. */
interface Finding extends Found {
  readonly lines: readonly string[];
}

/** `hits` by file and id: what each workspace owes, with where its spellings are. */
function grouped(hits: readonly Hit[]): Finding[] {
  const groups = new Map<string, Hit[]>();
  for (const hit of hits) {
    const key = `${hit.file}\n${hit.id}`;
    groups.set(key, [...groups.get(key) ?? [], hit]);
  }
  return [...groups.values()].map((each) => {
    const { file, id } = each[0]!;
    return { workspace: file.split("/")[1]!, what: vendorBreak(file, id, each.length),
             lines: each.map((hit) => `${hit.file}:${hit.line}: ${hit.id}`) };
  });
}

/**
 * What is left of `found` once the kept findings are taken out, and each kept entry that no
 * longer holds or is kept twice.
 */
function keep(found: readonly Finding[], kept: readonly Kept[]):
    { left: Finding[]; problems: string[] } {
  const whats = kept.map((each) => vendorBreak(each.file, each.id, each.count));
  const problems = whats.flatMap((what, i) => [
    ...whats.indexOf(what) === i ? [] : [`KEPT keeps "${what}" twice`],
    ...found.some((each) => each.what === what) ? []
      : [`KEPT keeps "${what}", which no longer holds: delete or correct the entry`]]);
  return { left: found.filter((each) => !whats.includes(each.what)), problems };
}

/**
 * Every way `files` and the lists disagree: the ratchet's problems, each finding no one owes
 * followed by its spellings, file, line and id.
 */
function problems(files: ReadonlyMap<string, string>, names: Names, kept: readonly Kept[],
                  owed: ReadonlyMap<string, readonly Owed[]>): string[] {
  const { left, problems: keptProblems } = keep(grouped(findings(files, names)), kept);
  return [...keptProblems, ...ratchet("vendor-names", left, owed).flatMap((problem) => [
    problem, ...left.find((each) => problem.startsWith(`${each.what}: owed by no one`))
      ?.lines ?? []])];
}

const NAMES = namesOf(recordFiles());

describe("the vendor-name guard", () => {
  it("finds a vendor's or engine's id in Worker or runner source only where it is kept or " +
     "owed", async () => {
    expect(problems(sources(), NAMES, KEPT, await owedLists())).toEqual([]);
  });

  it("reads every record's id, and its provider, binary, key providers, APIs and hosts", () => {
    const records = recordFiles();
    expect(records.every((record) => NAMES.ids.includes(record.id)
                                    && NAMES.ids.includes(record.display_name))).toBe(true);
    expect(["anthropic", "claude", "claude-code", "codex", "google", "openai", "pi"]
      .filter((id) => !NAMES.ids.includes(id))).toEqual([]);
    expect(NAMES.apis).toContain("anthropic-messages");
    expect(NAMES.ids).not.toContain("anthropic-messages");
    expect(["api.x.ai", "generativelanguage.googleapis.com", "oauth2.googleapis.com",
            "auth.openai.com", "console.x.ai", "registry.npmjs.org"]
      .map((host) => NAMES.hosts.get(host)))
      .toEqual(["xai", "google_ai_studio", "gemini", "codex", "xai", undefined]);
    const cli = { install: { bin: "v" },
                  hosts: { login: ["login.v.example"], provider: ["api.v.example"],
                           registry: ["registry.npmjs.org"] } };
    expect([...namesOf([{ id: "v", display_name: "V", cli }]).hosts])
      .toEqual([["login.v.example", "v"], ["api.v.example", "v"]]);
  });

  it("reads the Workers' and both runners' sources, and no test", () => {
    const files = [...sources().keys()];
    for (const each of ["platform/owner/src/", "platform/gateway/src/", "platform/contract/src/",
                        "platform/sandbox/runner/", "platform/desktop/runner/"]) {
      expect(files.some((file) => file.startsWith(each))).toBe(true);
    }
    expect(files.filter((file) => /\.test\.|\/test\//.test(file))).toEqual([]);
  });

  const names: Names = { ids: ["claude", "claude-code", "pi", "Claude", "anthropic",
                               "openrouter", "OpenRouter", "openai", "OpenAI API", "xai",
                               "google"],
                         apis: ["anthropic-messages"],
                         hosts: new Map([["api.x.ai", "xai"], ["oauth2.googleapis.com", "gemini"],
                                         ["platform.claude.com", "claude-code"]]) };

  it("finds each id or host a string, template, pattern, module specifier or property spells, " +
     "by file, line and id", () => {
    const files = new Map([
      ["platform/doors/src/a.ts", [
        'if (engine === "claude-code") { send("CLAUDE.md"); }',
        "const at = `${home}/.claude/${pi}`; const pattern = /^claude-/;",
        "const sign = { claudeAiOauth: token }; read(file.claudeAiOauth);",
        "const { claudeAiOauth } = file;",
        'const keys = { openRouterKey: key, xAIKey: key }; read(file.OpenAIKey, "claude_code");',
      ].join("\n")],
      ["platform/sandbox/runner/b.ts", 'const engines = ["pi"];'],
      ["platform/gateway/src/c.ts", [
        'import Anthropic from "@anthropic-ai/sdk"; export { OpenAI } from "openai";',
        'const genai = await import("@google/genai");',
        'import { stream } from "@earendil-works/pi-ai/providers/anthropic";',
      ].join("\n")],
      ["platform/sandbox/runner/core/d.ts", [
        'if (new URL(base).host.endsWith(".googleapis.com")) { send(); }',
        'if (host === "api.x.ai") { open("https://API.X.AI/v1"); }',
        'const cite = "https://platform.claude.com/docs";',
        'const regional = "https://us-east-1.api.x.ai/v1";',
      ].join("\n")],
    ]);
    expect(findings(files, names)).toEqual([
      { file: "platform/doors/src/a.ts", line: 1, id: "claude-code" },
      { file: "platform/doors/src/a.ts", line: 1, id: "claude" },
      { file: "platform/doors/src/a.ts", line: 2, id: "claude" },
      { file: "platform/doors/src/a.ts", line: 2, id: "claude" },
      { file: "platform/doors/src/a.ts", line: 3, id: "claude" },
      { file: "platform/doors/src/a.ts", line: 3, id: "claude" },
      { file: "platform/doors/src/a.ts", line: 4, id: "claude" },
      { file: "platform/doors/src/a.ts", line: 5, id: "openrouter" },
      { file: "platform/doors/src/a.ts", line: 5, id: "xai" },
      { file: "platform/doors/src/a.ts", line: 5, id: "openai" },
      { file: "platform/doors/src/a.ts", line: 5, id: "claude-code" },
      { file: "platform/sandbox/runner/b.ts", line: 1, id: "pi" },
      { file: "platform/gateway/src/c.ts", line: 1, id: "anthropic" },
      { file: "platform/gateway/src/c.ts", line: 1, id: "openai" },
      { file: "platform/gateway/src/c.ts", line: 2, id: "google" },
      { file: "platform/gateway/src/c.ts", line: 3, id: "anthropic" },
      { file: "platform/sandbox/runner/core/d.ts", line: 1, id: "gemini" },
      { file: "platform/sandbox/runner/core/d.ts", line: 2, id: "xai" },
      { file: "platform/sandbox/runner/core/d.ts", line: 2, id: "xai" },
      { file: "platform/sandbox/runner/core/d.ts", line: 3, id: "claude-code" },
      { file: "platform/sandbox/runner/core/d.ts", line: 4, id: "xai" },
    ]);
  });

  it("passes a comment, a binding's name, an API id, a library's name, a word an id is part " +
     "of, an id split by a separator it has not, a host no record names, and the homes", () => {
    const files = new Map([
      ["platform/gateway/src/a.ts", [
        "// The claude CLI and pi read this; /* Claude's */",
        'import { claudeApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";',
        'import { Sandbox } from "@earendil-works/pi-codemode/cloudflare"; fail("pi-ai ids");',
        'const claude = load(); const piece = "epic pie"; const api = "anthropic-messages";',
        'const x = { "anthropic-messages": claude, spin: "pip", at: "p-i" };',
        'const hosts = ["x.googleapis.com", "storage.googleapis.com", "x.ai.example.com", ".com"];',
      ].join("\n")],
      ...[...HOMES.keys()].map((home) => [home, 'const a = { claude: "claude-code" };'] as const),
    ]);
    expect(findings(files, names)).toEqual([]);
  });

  it("fails a finding no one owes with its lines, and a kept or owed entry that no longer " +
     "holds", () => {
    const files = new Map([
      ["platform/owner/src/a.ts", 'run("claude");\nrun("claude");\nrun("pi");'],
      ["platform/sandbox/runner/b.ts", 'run("pi");'],
    ]);
    const kept = [{ file: "platform/owner/src/a.ts", id: "pi", count: 1, reason: "a probe" },
                  { file: "platform/owner/src/z.ts", id: "pi", count: 1, reason: "a probe" }];
    const owes = (what: string) => ({ guard: "vendor-names", what, fix: "B2" });
    const owed = new Map([["sandbox", ["b", "c"].map((name) =>
      owes(vendorBreak(`platform/sandbox/runner/${name}.ts`, "pi", 1)))]]);
    expect(problems(files, names, kept, owed)).toEqual([
      `KEPT keeps "${vendorBreak("platform/owner/src/z.ts", "pi", 1)}", which no longer holds: ` +
        "delete or correct the entry",
      `platform/sandbox/guards/rules.ts owes "${vendorBreak("platform/sandbox/runner/c.ts", "pi",
                                                              1)}", which no longer holds: ` +
        "delete the entry",
      `${vendorBreak("platform/owner/src/a.ts", "claude", 2)}: owed by no one (fix it; ` +
        "platform/owner/guards/rules.ts's OWED lists only what the fix it names will remove)",
      "platform/owner/src/a.ts:1: claude",
      "platform/owner/src/a.ts:2: claude",
    ]);
  });
});
