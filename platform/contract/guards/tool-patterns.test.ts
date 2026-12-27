/**
 * An owner's tool matcher (`TOOL_MATCHER`), as the CLI's own tool names it matches
 * (`toolPatterns`): matched by the one glob reading (`matchesTool`, `glob.ts`) in time no
 * stars grow, in the language its regular-expression reading held, and handed to a CLI's
 * hook as a regular expression taking at least those names (`hookAlternative`), which no
 * star makes backtrack (`tool-matcher-linear.md`).
 */
import { describe, expect, it } from "vitest";

import { served } from "../../sources/src/served";
import {
  type HookKind, hookAlternative, hookMatcher, matchesTool, toolPatterns, type ToolNames,
} from "../src/acts";

/** Each engine's names of its tools whose CLI has a decide hook, as its record has them. */
const ENGINES = [...served()].flatMap(([id, record]) => "unsupported" in record.cli.decide
  ? [] : [[id, record.cli.decide as ToolNames] as const]);
/** Names a kind may hold beside the records' own: a `.` and a `-`, each itself in a kind. */
const KINDS: ToolNames["kinds"] = { shell: ["Bash", "a.b-c"] };

/**
 * The regular-expression reading every place matched by before (`acts.ts` at `e59a6f55f`):
 * a kind's name itself, its `.` escaped; a part's `*` any run of characters, each character
 * but a letter, a digit or `_` any one, anchored whole.
 */
function read(names: ToolNames, kinds: readonly HookKind[], tools: readonly string[]):
    RegExp[] {
  const part = (glob: string) => [...glob].map((char) => char === "*" ? ".*"
    : /[A-Za-z0-9_]/.test(char) ? char : ".").join("");
  return [...kinds.flatMap((kind) => names.kinds[kind] ?? [])
    .map((name) => name.replaceAll(".", "\\.")),
          ...tools.map((matcher) => {
    const [, server, tool] = matcher.split(":") as [string, string, string];
    return `${names.mcp.prefix}${part(server)}${names.mcp.join}${part(tool)}`;
  })].map((pattern) => new RegExp(`^(?:${pattern})$`));
}

/** A seeded generator, so a difference names a pattern and a name that reproduce. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) % below);
  };
}

describe("a tool matcher", () => {
  it("matches as its regular-expression reading, and its hook's matcher takes those names",
     () => {
    const next = random(6171);
    const pick = (chars: string, most: number) =>
      Array.from({ length: next(most + 1) }, () => chars[next(chars.length)]).join("");
    const differ: string[] = [];
    const untaken: string[] = [];
    let compared = 0;
    let met = 0;
    const sets: (readonly [string, ToolNames])[] =
      [...ENGINES, ["kinds", { ...ENGINES[0]![1], kinds: KINDS }]];
    for (const [engine, names] of sets) {
      for (let n = 0; n < 1500; n += 1) {
        const server = pick("ab_-*", 5) || "*";
        const tool = pick("ab_.-*", 5) || "a";
        const matcher = `mcp:${server}:${tool}`;
        const patterns = toolPatterns(names, ["shell"], [matcher]);
        const theirs = read(names, ["shell"], [matcher]);
        // Names the pattern takes (each `*` and each any-one filled), and names near them.
        const fill = (glob: string) => [...glob].map((char) => char === "*" ? pick("ab_-.x", 4)
          : /[A-Za-z0-9_]/.test(char) ? char : pick("ab_-.x", 1) || "x").join("");
        const { prefix, join } = names.mcp;
        const ids = [...names.kinds.shell ?? [], "Bash.", "a_b-c", "aXb-c"];
        for (let k = 0; k < 30; k += 1) {
          ids.push(`${prefix}${fill(server)}${join}${fill(tool)}`,
                   `${prefix}${pick("ab_-.x", 6)}${join}${pick("ab_-.x", 6)}`,
                   `${pick("m_", 2)}${pick("ab_-.x", 8)}`);
        }
        for (const [index, pattern] of patterns.entries()) {
          const cli = new RegExp(hookMatcher([hookAlternative(pattern)]));
          for (const id of ids) {
            const ours = matchesTool([pattern], id);
            compared += 1;
            met += ours ? 1 : 0;
            if (ours !== theirs[index]!.test(id)) {
              differ.push(`${engine} ${matcher} ${pattern} ${id}`);
            }
            if (ours && !cli.test(id)) {
              untaken.push(`${engine} ${pattern} ${id}`);
            }
          }
        }
      }
    }
    expect(differ.slice(0, 10)).toEqual([]);
    expect(untaken.slice(0, 10)).toEqual([]);
    // The set reaches both answers, often.
    expect(compared).toBeGreaterThan(500_000);
    expect(met).toBeGreaterThan(compared / 10);
  });

  it("hands a CLI the matcher it read before, for a pattern of one star or none", () => {
    for (const [, names] of ENGINES) {
      const tools = ["mcp:gmail:send_*", "mcp:my-mail:post.v2", "mcp:*:read", "mcp:a:b"];
      const matcher = hookMatcher(toolPatterns(names, ["shell", "file_write"], tools)
        .map(hookAlternative));
      const before = read(names, ["shell", "file_write"], tools)
        .map((pattern) => pattern.source.slice(4, -2));
      expect(matcher).toBe(`^(?:${before.join("|")})$`);
      // Exactly the names its alternatives take, each whole.
      const kind = names.kinds.shell![0]!;
      const mcp = (server: string, tool: string) =>
        `${names.mcp.prefix}${server}${names.mcp.join}${tool}`;
      const taken = [kind, mcp("gmail", "send_mail"), mcp("x", "read"), mcp("my_mail", "post_v2")];
      const refused = [`x${kind}`, `${kind}ful`, mcp("gmail", "list"), `${mcp("a", "b")}c`];
      expect([...taken, ...refused].map((name) => new RegExp(matcher).test(name)))
        .toEqual([...taken.map(() => true), ...refused.map(() => false)]);
    }
  });

  it("is matched in time no star grows, by the door and by a CLI's hook", () => {
    // Its regular-expression reading took 10.6 s here on 8 stars against a name of 60
    // characters, each star about six times the last (`tool-matcher-linear.md`), so on 9 it
    // fails this test's class budget and then ends.
    const [, names] = ENGINES.find(([id]) => id === "claude-code")!;
    const name = `mcp__${"a".repeat(55)}`;
    for (const stars of [8, 9, 100]) {
      const [pattern] = toolPatterns(names, [], [`mcp:${"*a".repeat(stars)}:*`]);
      expect(matchesTool([pattern!], name)).toBe(false);
      expect(matchesTool([pattern!], `${name}__x`)).toBe(stars <= 55);
      // The CLI's matcher takes the name, and its door decides.
      expect(new RegExp(hookMatcher([hookAlternative(pattern!)])).test(name)).toBe(true);
    }
    // A part with an any-one character, nearly met at every place of the longest name the
    // door takes (256), and a pattern far wider than any name.
    const near = `mcp:*${"a".repeat(60)}-b*:*`;
    const [part] = toolPatterns(names, [], [near]);
    expect(matchesTool([part!], `mcp__${"a".repeat(245)}__x`)).toBe(false);
    const [wide] = toolPatterns(names, [], [`mcp:${"*a".repeat(100_000)}:*`]);
    expect(matchesTool([wide!], `mcp__${"a".repeat(245)}__x`)).toBe(false);
  });
});
