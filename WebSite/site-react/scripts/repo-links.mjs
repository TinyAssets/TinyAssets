/**
 * The check holds the site's own builders' output to the tree, and refuses every encoding React
 * does not write rather than decoding it. The site links into this repository only with the
 * strings `lib/site.ts` makes, and each of those names a path of main the tree holds
 * (`git ls-files --cached`).
 *
 * The builder: every string of `SITE` that names the repository is allowed, and only those. Each
 * is the repository's URL (or that URL without its scheme), after nothing or `git clone `,
 * followed by nothing, `.git`, `/pull/<n>`, `/releases/download/<tag>/<asset>`, or a route that
 * names a path (`TREE`) on main and a plain path the index holds (`AFTER`), and names the
 * repository once in every spelling. A link's part after the URL is allowed too, as a bundle
 * holds it apart (`"".concat(d, "/tree/main/x")`).
 *
 * The export: every file is its raw text. An allowed string counts only where it stands exactly
 * between a pair that ends it in any context (`PAIRS`): a quote with the same run of backslashes
 * before it on both sides; a tag's `>` and `<`; and in a plain text file, a line's start or a
 * space and a line feed, a space or the file's end. Each opener stands right before the string,
 * so where it delimits nothing, the value starts with it and does not reach GitHub. Whatever is
 * left must not name the repository, a GitHub host or a route that names a path in any of the
 * spellings the check reads (`spellings`): it fails as a string the builder did not make. So the
 * check reads no URL: it knows the builder's strings and refuses any other. A script's literal
 * naming one that the script joins more onto (`joinedAfter`) fails as built in the browser, and a
 * script that does not parse fails. In markup, a character reference other than the five React
 * writes (`UNREAD`) fails, as does a script in any form but those the site's build writes
 * (`SCRIPT`: in a page, outside `<svg>`, with Next's attributes and a body holding no `&`), and
 * markup that runs, rebases or embeds a link (`MOVES`: a `<base>`, `xml:base`, an `on…` handler,
 * a `javascript:` or a `data:` URL), as the export has none. What stays outside the rule:
 * `site-spec-links.md` decision 3's "Where the rule ends".
 *
 *   npm run check:links    (after `npm run build`)
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, "..");

/** A repository's routes that name a ref, then a path of the tree at it. */
const TREE = ["blob", "tree", "raw", "edit", "commits", "blame"];
/**
 * What may follow the repository's URL in a string the builder makes, to the string's end:
 * nothing, `.git`, a pull request, a release's asset, or a route of `TREE` on main and a plain
 * path (letters, digits and `-._~`, segment after segment, none of them `.` or `..`).
 */
const SEGMENT = String.raw`(?!\.\.?(?:/|$))[\w.~-]+`;
const AFTER = new RegExp(String.raw`^(?:|\.git|/pull/\d+|/releases/download/[\w.~-]+/[\w.~-]+` +
                         String.raw`|/(?:${TREE.join("|")})/main/((?:${SEGMENT}/)*${SEGMENT}))$`);
/**
 * Where an allowed string counts besides between quotes (`quote`): the character right before it
 * (`before`) and right after it (`after`), of markup's element text (`tag`), in any file, and of
 * prose (`plain`), in a `.txt` file other than a payload (`index.txt`), whose start and end count
 * too.
 */
export const PAIRS = { quote: '"', tag: { before: ">", after: "<" },
                       plain: { before: " \n", after: " \n" } };
/**
 * Two GitHub links of a package the export bundles (core-js, in Next's polyfills), allowed
 * exactly, between the same pairs. Its next version fails until its links are written here.
 */
const THIRD_PARTY = ["https://github.com/zloirock/core-js/blob/v3.38.1/LICENSE",
                     "https://github.com/zloirock/core-js"];

/** `text` as a regular expression's source that matches it literally. */
const literal = (text) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, String.raw`\$&`);
/** A GitHub host of a repository and its tree, standing as a host: no letter, `.` or `-` beside. */
const HOST = String.raw`(?<![\w.-])(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)(?![\w-])`;
/**
 * What a text outside the allowed strings must not name, in any of its spellings: the repository
 * (`owner/name`), a GitHub host, or a route that names a path, a route word with a `/` or `\`
 * after it and no letter, digit, `_` or `-` before it (`"/./tree/x"`, `"tree/main/x"`).
 */
const needles = (repository) => new RegExp(`${literal(repository.toLowerCase())}|${HOST}|` +
                                           String.raw`(?<![\w-])(?:${TREE.join("|")})[/\\]`, "g");
/**
 * What the check makes of a text that names the repository outside the builder's strings, and
 * where a bundled package's own GitHub link goes.
 */
const UNMADE = "it names the repository, GitHub or a tree route outside lib/site.ts's strings " +
  "(a bundled package's own link goes in repo-links.mjs's THIRD_PARTY)";
/** The files read as markup, for their inline scripts and `MOVES`. */
const MARKUP = [".html", ".svg", ".xml"];
/**
 * Markup that runs, rebases or embeds its links: a `<base>` element, `xml:base`, an event
 * handler's attribute (`on` and letters, then `=`, with no letter, digit, `_` or `-` before), a
 * `javascript:` URL or a `data:` URL (a whole document, in any type and encoding), looked for in
 * the text and its spellings, which are lowercased. The export's markup has none, so each fails
 * outright rather than being read.
 */
const MOVES = /<base(?![\w-])|xml:base|(?<![\w-])on[a-z]+\s*=|javascript:|data:/g;
/** What the check makes of markup that runs, rebases or embeds its links. */
const MOVED = "it runs, rebases or embeds a link in markup (a <base>, xml:base, an on… " +
  "handler, javascript: or data:), which the check does not read";
/** What the check makes of a script's literal that the script joins more onto. */
const BUILT = "it goes on with a part built in the browser";

/** The owner and name of a GitHub repository's URL. */
export function repositoryOf(url) {
  const named = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/.exec(url ?? "")?.[1];
  if (named === undefined) {
    throw new Error(`platform_repo is not a GitHub repository's URL: ${url}`);
  }
  return named;
}

/**
 * Every string `SITE` holds, at any depth, as `site.ts` in the folder `lib` makes it (the site's
 * `lib/`, or a test's probe). The site's own TypeScript transpiles it, and each module of `lib`
 * it imports, to run here; a JSON module is read as it is. An import from outside fails loudly.
 */
export function builderStrings(lib) {
  const loaded = new Map();
  const load = (name) => {
    const file = join(lib, name);
    if (!name.startsWith("./") || relative(lib, file).includes("/")) {
      throw new Error(`lib/site.ts imports ${name}, outside lib/: the check cannot load it`);
    }
    if (!loaded.has(file)) {
      if (name.endsWith(".json")) {
        loaded.set(file, JSON.parse(readFileSync(file, "utf8")));
      } else {
        const module = { exports: {} };
        loaded.set(file, module.exports);
        const { outputText } = ts.transpileModule(readFileSync(`${file}.ts`, "utf8"), {
          compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
                             esModuleInterop: true } });
        new Function("exports", "require", "module", outputText)(module.exports, load, module);
        loaded.set(file, module.exports);
      }
    }
    return loaded.get(file);
  };
  const strings = (value) => (typeof value === "string" ? [value]
    : value !== null && typeof value === "object" ? Object.values(value).flatMap(strings) : []);
  return strings(load("./site").SITE);
}

/**
 * The strings the export may hold that name the repository at `url`: each of `strings` that names
 * it in any spelling, each link's part after the URL, and `THIRD_PARTY`'s. Each of `strings` is
 * held to the URL after nothing or `git clone `, then `AFTER`, naming the repository once in
 * every spelling, and its path to the tree (`held`); what does not hold is in `found`.
 */
export function allowedOf(strings, url, held) {
  const bare = url.replace(/^https:\/\//, "");
  const repository = repositoryOf(url).toLowerCase();
  const found = [];
  const allowed = new Set(THIRD_PARTY);
  const names = (text) => spellings(text).map((each) => each.split(repository).length - 1);
  for (const each of strings.filter((text) => names(text).some((count) => count > 0))) {
    const at = new RegExp(String.raw`^(?:git clone )?(?:https://)?${literal(bare)}(.*)$`, "s")
      .exec(each);
    const after = at === null ? null : AFTER.exec(at[1]);
    if (after === null || names(each).some((count) => count !== 1)) {
      found.push(`lib/site.ts: ${each}: the check cannot read it: it is not the repository's ` +
                 "URL and a route the check reads");
      continue;
    }
    if (after[1] !== undefined && !held(after[1])) {
      found.push(`lib/site.ts: ${each}: main holds no ${after[1]}`);
    }
    allowed.add(each);
    if (each.startsWith(url) && at[1] !== "") {
      allowed.add(at[1]);
    }
  }
  return { allowed: [...allowed], found };
}

/** Whether the allowed string at `[at, end)` of `text` stands between a pair (`PAIRS`). */
function paired(text, at, end, plain) {
  let open = at - 1;
  if (open >= 0 && text[open] === PAIRS.quote) {
    while (open > 0 && text[open - 1] === "\\") open -= 1;
    return text.startsWith(text.slice(open, at), end);
  }
  /** Whether `text[index]` is one of `chars`; before the text's start or past its end, `edge`. */
  const side = (chars, index, edge) => (index >= 0 && index < text.length
    ? chars.includes(text[index]) : edge);
  return (side(PAIRS.tag.before, at - 1, false) && side(PAIRS.tag.after, end, false))
    || (plain && side(PAIRS.plain.before, at - 1, true) && side(PAIRS.plain.after, end, true));
}

/**
 * The character references markup may hold: exactly the five React writes, in text and in
 * attributes alike (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#x27;`). Today's export holds `&amp;`,
 * `&quot;` and `&#x27;`, and nothing else writes any other.
 */
const WRITTEN = ["amp", "lt", "gt", "quot", "#x27"];
/**
 * In markup, an `&` that starts no reference of `WRITTEN`: any other named one (`&period;`,
 * `&colon;`, `&Tab;`, `&apos;`), any other numeric one (`&#92;`, `&#46;`, `&#x2e;`), one with no
 * `;`, any other case, or a bare `&`, which React escapes. So no reference in markup spells a
 * character `spellings` does not decode. A script's body may hold no `&` at all (`SCRIPT`), so no
 * reference reaches a script either. Its cost: hand-written markup cannot use another reference;
 * the export has none.
 */
const UNREAD = new RegExp(`&(?!(?:${WRITTEN.join("|")});)`, "g");
/**
 * The attributes the site's build writes on a script in a page: Next's `src`, `async`, `id` and
 * `noModule`, and `type` on `layout.tsx`'s JSON-LD.
 */
const SCRIPT_ATTRIBUTES = ["src", "async", "id", "noModule", "type"];
/**
 * A script as the site's build writes it in a page, the only form a script in markup may take:
 * `<script`, then any of `SCRIPT_ATTRIBUTES`, each with a double-quoted value holding no `"`, `<`,
 * `>` or `&`, then `>`, a body, and the first `</script>`, exactly so.
 */
const SCRIPT = new RegExp(String.raw`<script((?:\s(?:${SCRIPT_ATTRIBUTES.join("|")})="[^"<>&]*")*)>`
  + String.raw`([\s\S]*?)<\/script>`, "g");
/** A script's tag in markup, open or close, with any prefix and in any case. */
const SCRIPT_TAG = /<\/?[\w.-]*:?script(?![\w-])/gi;
/** An SVG element's start or end tag in a page, and whether it closes itself. */
const SVG_TAG = /<(\/?)svg(?![\w-])[^>]*?(\/?)>/gi;
/** What the check makes of a script in markup that the site's build does not write. */
const UNSCRIPTED = "it writes a script the site's build does not (only <script>, with Next's " +
  "attributes, in a page and outside <svg>, its body holding no & and no script tag)";
/** What the check makes of a reference React does not write. */
const UNWRITTEN = "it writes a character reference React does not (only &amp; &lt; &gt; &quot; " +
  "and &#x27; may stand in markup)";
/**
 * The references `spellings` decodes: `WRITTEN`'s, `&apos;` and every `;`-closed numeric one,
 * more than markup may hold, since decoding more only finds more.
 */
const ENTITY = /&(?:#(\d+)|#x([\da-fA-F]+)|(amp|lt|gt|quot|apos));/g;
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const entity = (_, decimal, hex, name) => (name ? NAMED[name]
  : String.fromCodePoint(decimal ? Number(decimal) : Number.parseInt(hex, 16)));
/** A script's or JSON's escape: of a code point, a line feed, tab or CR, or a mark. */
const ESCAPE = /\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|([ntr])|([\\/"'`]))/gi;
const CONTROLS = { n: "\n", t: "\t", r: "\r" };
const escape = (_, braced, unicode, hex, control, mark) => mark
  ?? (control ? CONTROLS[control.toLowerCase()]
    : String.fromCodePoint(Number.parseInt(braced ?? unicode ?? hex, 16)));
/** `text` with its `%xx` decoded, or as it is where they do not decode. */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
/**
 * `text` as the check reads a name, host or route in it. It starts from the text and from the
 * text with `ENTITY`'s references decoded, as an SVG script's parser decodes them before the
 * script reads its escapes. From each, once for each depth of script and JSON escapes it holds
 * (none decoded, one level, an escape escaped decoded twice, and on while any is left), since a
 * text may be read at any of them: each with `ENTITY`'s references decoded, tabs, CRs and LFs
 * dropped (the URL standard drops them anywhere), `%xx` decoded, NFKC-normalized, the
 * default-ignorable characters UTS 46 maps to nothing dropped, the ideographic full stops it maps
 * to `.` made dots, and lowercased. These are the spellings the check reads, not every one a
 * browser may: what markup could encode otherwise fails (`UNREAD`, `MOVES`).
 */
export function spellings(text) {
  const depths = new Set();
  for (const start of [text, text.replace(ENTITY, entity)]) {
    for (let each = start; !depths.has(each); each = each.replace(ESCAPE, escape)) {
      depths.add(each);
    }
  }
  return [...new Set([...depths].map((each) => each.replace(ENTITY, entity).replace(/[\t\r\n]/g, "")
    .replace(/(?:%[\da-f]{2})+/gi, decoded)
    .normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .replace(/[。｡]/g, ".").toLowerCase()))];
}

const { SyntaxKind } = ts;
/** The operators that join more onto their left operand. */
const JOINS = new Set([SyntaxKind.PlusToken, SyntaxKind.PlusEqualsToken]);
/** The operators whose value is one of their operands, which they pass on. */
const PASSES = new Set([SyntaxKind.BarBarToken, SyntaxKind.AmpersandAmpersandToken,
                        SyntaxKind.QuestionQuestionToken]);
/** Whether `node` is the callee of a `.concat(` call: `x.concat` or `x?.concat`. */
const isConcat = (node) => ts.isPropertyAccessExpression(node) && node.name.text === "concat";

/**
 * Whether a script joins more after the text of `literal`: a string literal, a template with no
 * substitution, or a template's head, middle or tail. A head or middle is followed by its `${`.
 * Otherwise the literal's value (a tail's template's) is followed up through what passes it on:
 * parentheses, a `?:` branch, an operand of `||`, `&&` or `??`, and the comma's last operand.
 * More is joined after it when it is the left operand of `+` or `+=`, the object of a `.concat(`
 * call with arguments, a `.concat(` argument other than the last, or a template's substitution
 * with text or another substitution after it. As the right operand of `+` or `+=`, the last
 * argument of `.concat(`, the object of a `.concat()` with none, or a template's last
 * substitution, the join's own value is followed in turn. Any other parent takes the value as
 * it is (a call's argument, an array's element, a property's value, a variable's), so the text
 * is whole.
 */
export function joinedAfter(literal) {
  if (ts.isTemplateHead(literal) || ts.isTemplateMiddle(literal)) {
    return true;
  }
  let node = ts.isTemplateTail(literal) ? literal.parent.parent : literal;
  for (let up = node.parent; up !== undefined; node = up, up = up.parent) {
    if (ts.isParenthesizedExpression(up)
        || (ts.isConditionalExpression(up) && up.condition !== node)) {
      continue;
    }
    if (ts.isBinaryExpression(up)) {
      const operator = up.operatorToken.kind;
      if (JOINS.has(operator) && up.left === node) {
        return true;
      }
      if (JOINS.has(operator) || PASSES.has(operator)
          || (operator === SyntaxKind.CommaToken && up.right === node)) {
        continue;
      }
      return false;
    }
    if (isConcat(up) && up.expression === node && ts.isCallExpression(up.parent)
        && up.parent.expression === up) {
      if (up.parent.arguments.length > 0) {
        return true;
      }
      up = up.parent;
      continue;
    }
    if (ts.isCallExpression(up) && isConcat(up.expression) && up.arguments.includes(node)) {
      if (up.arguments.at(-1) !== node) {
        return true;
      }
      continue;
    }
    if (ts.isTemplateSpan(up) && up.expression === node) {
      if (up.literal.text !== "" || up.parent.templateSpans.at(-1) !== up) {
        return true;
      }
      up = up.parent;
      continue;
    }
    return false;
  }
  return false;
}

/**
 * A script's string literals and template texts, parsed by the site's own TypeScript. It fails
 * loudly on a script that does not parse, which the check could not read.
 */
function literalsOf(code, file) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const host = ts.createCompilerHost({});
  host.getSourceFile = (name) => (name === file ? source : undefined);
  const program = ts.createProgram({ rootNames: [file], host,
                                     options: { allowJs: true, noLib: true, noResolve: true } });
  const [error] = program.getSyntacticDiagnostics(source);
  if (error !== undefined) {
    const { line, character } = source.getLineAndCharacterOfPosition(error.start ?? 0);
    throw new Error(`${file}:${line + 1}:${character + 1}: the script does not parse: ` +
                    ts.flattenDiagnosticMessageText(error.messageText, " "));
  }
  const texts = [];
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
        || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      texts.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return texts;
}

/**
 * Markup's scripts, as the browser reads them only where the site's build writes them: in a page,
 * each `SCRIPT` outside an `<svg>` (whose script the parser decodes before it runs) whose body
 * holds no `&` and no script tag, so the browser runs its raw text. Every other script tag fails
 * (`unread`, a snippet of each): one in an SVG or XML file, one inside `<svg>`, a `SCRIPT` whose
 * body holds an `&` or a script tag, and any script tag `SCRIPT` does not read (a prefix, another
 * case or attribute, `</script >`), in the text or any spelling. Today's export writes none.
 */
function markupScripts(file, code) {
  const scripts = [];
  const unread = [];
  const page = extname(file) === ".html";
  let rest = code;
  if (page) {
    let depth = 0;
    let from = 0;
    const tags = [...code.matchAll(SVG_TAG)];
    rest = code.replace(SCRIPT, (whole, attributes, body, at) => {
      for (; from < tags.length && tags[from].index < at; from += 1) {
        depth = Math.max(0, depth + (tags[from][1] ? -1 : tags[from][2] ? 0 : 1));
      }
      if (depth > 0 || body.includes("&") || body.search(SCRIPT_TAG) >= 0) {
        unread.push(code.slice(at, at + 40));
      } else {
        scripts.push([attributes, body]);
      }
      return " ";
    });
  }
  for (const text of [rest, ...spellings(rest)]) {
    for (const match of text.matchAll(SCRIPT_TAG)) {
      unread.push(text.slice(match.index, match.index + 40));
    }
  }
  return { scripts, unread };
}

/** A file's scripts: a bundle (`.js`, `.mjs`) whole, and markup's (`markupScripts`) but JSON. */
function scriptsOf(file, code) {
  if ([".js", ".mjs"].includes(extname(file))) {
    return [[code, file]];
  }
  if (!MARKUP.includes(extname(file))) {
    return [];
  }
  return markupScripts(file, code).scripts
    .filter(([attributes]) => !/\btype="[^"]*json/.test(attributes))
    .map(([, body], at) => [body, `${file} script ${at + 1}`]);
}

/**
 * How the export's file `file`, holding `code`, fails: each text naming the repository, GitHub
 * or a tree route outside every allowed string between a pair, each script literal naming one
 * that the script joins more onto, and, in markup, each reference React does not write
 * (`UNREAD`) and each of `MOVES` in its text or any spelling.
 * Also how many allowed strings it holds between a pair.
 */
export function scan(file, code, allowed, repository) {
  const plain = extname(file) === ".txt" && !file.endsWith("index.txt");
  const covered = [];
  for (const each of allowed) {
    for (let at = code.indexOf(each); at >= 0; at = code.indexOf(each, at + 1)) {
      if (paired(code, at, at + each.length, plain)) {
        covered.push([at, at + each.length]);
      }
    }
  }
  covered.sort(([a], [b]) => a - b);
  let left = "";
  let from = 0;
  for (const [at, end] of covered) {
    left += `${code.slice(from, Math.max(from, at))} `;
    from = Math.max(from, end);
  }
  left += code.slice(from);
  const named = needles(repository);
  const found = new Set();
  for (const unseen of spellings(left)) {
    for (const match of unseen.matchAll(named)) {
      const near = unseen.slice(Math.max(0, match.index - 20), match.index + 40);
      found.add(`${file}: …${near}…: ${UNMADE}`);
    }
  }
  if (MARKUP.includes(extname(file))) {
    for (const match of code.matchAll(UNREAD)) {
      found.add(`${file}: …${code.slice(Math.max(0, match.index - 20), match.index + 40)}…: ` +
                UNWRITTEN);
    }
    for (const near of markupScripts(file, code).unread) {
      found.add(`${file}: …${near}…: ${UNSCRIPTED}`);
    }
  }
  // The first of the text and its spellings that holds one of `MOVES`, so each is named once.
  const moved = MARKUP.includes(extname(file))
    ? [code, ...spellings(code)].find((text) => text.search(MOVES) >= 0) : undefined;
  for (const match of moved?.matchAll(MOVES) ?? []) {
    found.add(`${file}: …${moved.slice(Math.max(0, match.index - 20), match.index + 40)}…: ` +
              MOVED);
  }
  const names = (text) => spellings(text).some((each) => each.search(named) >= 0);
  for (const [script, name] of scriptsOf(file, code)) {
    for (const each of literalsOf(script, name)) {
      if (names(each.text) && joinedAfter(each)) {
        found.add(`${file}: ${each.text.slice(0, 100)}: ${BUILT}`);
      }
    }
  }
  return { found: [...found], held: covered.length };
}

/**
 * How `files` (path, text) fail the check, given the allowed strings. Throws when no file holds
 * an allowed string between a pair, which an export that lost its pages would pass.
 */
export function problems(files, allowed, repository) {
  const found = [];
  let held = 0;
  for (const [file, text] of files) {
    const each = scan(file, text, allowed, repository);
    found.push(...each.found);
    held += each.held;
  }
  if (held === 0) {
    throw new Error(`no file links ${repository}: is this the site's export?`);
  }
  return found;
}

/** Whether git's index holds `path`, a file or a folder, from the repository's root. */
export function indexHolds(root) {
  const files = execFileSync("git", ["ls-files", "--cached", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0").filter(Boolean);
  const held = new Set([""]);
  for (const file of files) {
    for (let at = file.length; at > 0; at = file.lastIndexOf("/", at - 1)) {
      held.add(file.slice(0, at));
    }
  }
  return (path) => held.has(path);
}

function filesBelow(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(path) : [path];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = resolve(siteRoot, process.argv[2] ?? "out");
  if (!existsSync(join(out, "index.html"))) {
    throw new Error(`${out} holds no export: run npm run build first`);
  }
  const url = JSON.parse(readFileSync(join(siteRoot, "lib", "legal-info.json"), "utf8"))
    .platform_repo;
  const repository = repositoryOf(url);
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: siteRoot,
                                                                       encoding: "utf8" }).trim();
  const strings = builderStrings(join(siteRoot, "lib"));
  const { allowed, found } = allowedOf(strings, url, indexHolds(root));
  const files = filesBelow(out).map((file) => [relative(out, file), readFileSync(file, "utf8")]);
  found.push(...problems(files, allowed, repository));
  if (found.length > 0) {
    process.stderr.write(`${found.join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write(`${files.length} files of the export: every text naming ${repository} ` +
                       `is one of the ${allowed.length} allowed strings, each held\n`);
}
