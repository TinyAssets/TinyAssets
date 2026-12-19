/**
 * The check holds the site's own builders' output to the tree. It reads each text through
 * script escapes, CSS escapes and the references `ENTITY` reads (`spellings`), and refuses what
 * markup holds that it does not read (another reference, script form or encoding) rather than
 * decoding it. The site links into this repository only with the strings `lib/site.ts` makes,
 * and each of those names a path of main the tree holds (`git ls-files --cached`).
 *
 * The builder: every string of `SITE` that names the repository is allowed, and only those. Each
 * is the repository's URL (or that URL without its scheme), after nothing or `git clone `,
 * followed by nothing, `.git`, `/pull/<n>`, `/releases/download/<tag>/<asset>`, or a route that
 * names a path (`TREE`) on main and a plain path the index holds (`AFTER`), and names the
 * repository once in every spelling. A link's part after the URL is allowed too, as a bundle
 * holds it apart (`"".concat(d, "/tree/main/x")`).
 *
 * The export: every file is its raw text, as a browser decodes it (`textOf`: a kind the check
 * reads, in UTF-8, no text holding a NUL). An allowed string counts only where it stands exactly
 * between a pair that ends it in any context (`PAIRS`): a quote with the same run of backslashes
 * before it on both sides; a tag's `>` and `<`; and in a plain text file, a line's start or a
 * space and a line feed, a space or the file's end. Each opener stands right before the string,
 * so where it delimits nothing, the value starts with it and does not reach GitHub. Whatever is
 * left must not name the repository, a GitHub host or a route that names a path in any of the
 * spellings the check reads (`spellings`: script escapes, CSS escapes and the references `ENTITY`
 * reads, decoded in any order in each region no decoding reads across, for up to `ROUNDS`
 * rounds per region, in which the depths of parts read by different decodings add up, past
 * which the text fails as too deeply encoded; `&#46` with no `;` and `&period;` are not read): it
 * fails as a string the builder did not make. So the check reads no URL: it knows the builder's
 * strings and refuses any other. A script's literal naming one that the script joins more onto
 * (`joinedAfter`, as a classic script and as a module) fails as built in the browser, and a
 * script that does not parse, or holds `<!--` as code, fails. In markup, a character reference
 * other than the five React writes (`UNREAD`) fails, as does a script in any form but those the
 * site's build writes (`SCRIPT`: in a page, with Next's attributes each once, its `src` a `.js`
 * file the export holds, its body opening no reference, tag or comment: `OPENER`), and markup
 * that runs, rebases or embeds a link (`MOVES`: a `<base>`, `xml:base`, an `on…` handler, an
 * `srcdoc` attribute, an XML stylesheet, a `javascript:` or a `data:` URL), as the export has
 * none. What stays outside the rule: `site-spec-links.md` decision 3's "Where the rule ends".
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
 * handler's attribute (`on` and letters, then `=`, with no letter, digit, `_` or `-` before), an
 * `<iframe>`'s `srcdoc` attribute (a whole document, which the check does not read as one), an XML
 * stylesheet (`<?xml-stylesheet`, which transforms the document), a `javascript:` URL or a
 * `data:` URL (a whole document, in any type and encoding), looked for in the text and its
 * spellings, which are lowercased. The export's markup has none, so each fails outright rather
 * than being read.
 */
const MOVES = new RegExp(String.raw`<base(?![\w-])|xml:base|(?<![\w-])(?:on[a-z]+|srcdoc)\s*=|` +
  String.raw`<\?xml-stylesheet|javascript:|data:`, "g");
/** What the check makes of markup that runs, rebases or embeds its links. */
const MOVED = "it runs, rebases or embeds a link in markup (a <base>, xml:base, an on… " +
  "handler, srcdoc, an XML stylesheet, javascript: or data:), which the check does not read";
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
  const names = (text) => spellings(text, `lib/site.ts: ${text}`)
    .map((each) => each.split(repository).length - 1);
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
 * character `spellings` does not decode. A script's body may hold no `&` at all (`OPENER`), so no
 * reference reaches a script either. Its cost: hand-written markup cannot use another reference;
 * the export has none.
 */
const UNREAD = new RegExp(`&(?!(?:${WRITTEN.join("|")});)`, "g");
/**
 * The attributes the site's build writes on a script in a page, each with the values it may
 * hold: Next's `src` (held to the export by `scan`), `async`, `id` and `noModule`, and `type`
 * only as `layout.tsx`'s JSON-LD writes it (so no type is read two ways: that script is data,
 * and every other is read as a script).
 */
const SCRIPT_ATTRIBUTES = { src: '[^"<>&]*', async: '[^"<>&]*', id: '[^"<>&]*',
                            noModule: '[^"<>&]*', type: String.raw`application/ld\+json` };
/** HTML's whitespace, which alone parts a tag's attributes. */
const SPACE = "[\t\n\f\r ]";
/** A script tag's attribute: its name and its value. */
const ATTRIBUTE = new RegExp(String.raw`${SPACE}([\w-]+)="([^"]*)"`, "g");
/**
 * A script as the site's build writes it in a page, the only form a script in markup may take:
 * `<script`, then `SCRIPT_ATTRIBUTES`, each double-quoted with a value it may hold (`markupScripts`
 * takes each attribute once), then `>`, a body, and the first `</script>`, exactly so.
 */
const SCRIPT = new RegExp(String.raw`<script((?:${SPACE}(?:${Object.entries(SCRIPT_ATTRIBUTES)
  .map(([name, value]) => `${name}="${value}"`).join("|")}))*)>([\s\S]*?)<\/script>`, "g");
/** A script's attributes' names, lowercased as the browser reads them. */
const namesOf = (attributes) => [...attributes.matchAll(ATTRIBUTE)]
  .map(([, name]) => name.toLowerCase());
/** The value of a script's attribute `name`, if it has one. */
const valueOf = (attributes, name) => [...attributes.matchAll(ATTRIBUTE)]
  .find(([, each]) => each.toLowerCase() === name)?.[2];
/**
 * Whether a script's attributes name one twice. The browser keeps the first and drops the rest,
 * so each is taken once and read only one way.
 */
const repeats = (attributes) => new Set(namesOf(attributes)).size < namesOf(attributes).length;
/** A script's tag in markup, open or close, with any prefix and in any case. */
const SCRIPT_TAG = /<\/?[\w.-]*:?script(?![\w-])/gi;
/**
 * What starts a reference, a tag or a comment in a page's data: `&`, or `<` before `!`, `/`, `?`
 * or an ASCII letter. A script's body holding none reads the same as HTML's script data and as an
 * SVG script's text, so it needs no context: inside `<svg>` or out, the browser runs it raw.
 */
const OPENER = /&|<[!/?A-Za-z]/;
/** What the check makes of a script in markup that the site's build does not write. */
const UNSCRIPTED = "it writes a script the site's build does not (only <script>, with Next's " +
  "attributes each once and its src a .js file of the export, in a page, its body holding no & " +
  "and no < before !, /, ? or a letter)";
/** What the check makes of a reference React does not write. */
const UNWRITTEN = "it writes a character reference React does not (only &amp; &lt; &gt; &quot; " +
  "and &#x27; may stand in markup)";
/**
 * The references `spellings` decodes: `WRITTEN`'s, `&apos;` and every `;`-closed numeric one,
 * more than markup may hold, since decoding more only finds more.
 */
const ENTITY = /&(?:#(\d+)|#x([\da-fA-F]+)|(amp|lt|gt|quot|apos));/g;
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** The character a code point names, or U+FFFD past the last, as a browser reads it. */
const character = (point) => (point <= 0x10ffff ? String.fromCodePoint(point) : "\ufffd");
const entity = (_, decimal, hex, name) => (name ? NAMED[name]
  : character(decimal ? Number(decimal) : Number.parseInt(hex, 16)));
/**
 * A script's or JSON's escape, every one a string may hold, read as the script reads it: of a
 * code point, one of the six controls or NUL, a line continuation (nothing), or any other
 * character, which is that character (`\h` is `h`). A legacy octal escape does not parse.
 */
const ESCAPE = new RegExp(String.raw`\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|` +
  String.raw`([0bfnrtv])|(\r\n|[\n\r\u2028\u2029])|([\s\S]))`, "g");
const CONTROLS = { 0: "\0", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };
const escape = (_, braced, unicode, hex, control, continued, other) => other
  ?? (continued !== undefined ? "" : control ? CONTROLS[control]
    : character(Number.parseInt(braced ?? unicode ?? hex, 16)));
/**
 * CSS's escape, which a stylesheet reads (`\67 ` is `g`), unlike a script's: of up to six hex
 * digits and one whitespace after, a line continuation, or any other character.
 */
const CSS_ESCAPE = /\\(?:([\da-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|(\r\n|[\n\r\f])|([\s\S]))/g;
const cssEscape = (_, hex, continued, other) => other
  ?? (continued !== undefined ? "" : character(Number.parseInt(hex, 16) || 0xfffd));
/** `text` with its `%xx` decoded, or as it is where they do not decode. */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
/** One level of each encoding `spellings` reads: a script's escapes, CSS's and references. */
const DECODINGS = [(text) => text.replace(ESCAPE, escape),
                   (text) => text.replace(CSS_ESCAPE, cssEscape),
                   (text) => text.replace(ENTITY, entity)];
/**
 * Where a text parts into regions that no decoding reads across: after a quote, a backtick, a
 * bracket, a comma, `+`, `!` or `|`. None starts or continues an escape, a reference or `%xx`,
 * each is itself after a backslash, and no needle, `MOVES` or `SCRIPT_TAG` holds one. So every
 * decoding of a text is its regions' decodings side by side, and a needle in it lies in one
 * region's. Whitespace parts nothing: a needle is read across a dropped tab, CR or LF.
 */
const REGION = /(?<=["'`()[\],+!|])/;
/**
 * The most rounds of decoding `spellings` reads one region through, a bound on its work: a region
 * still decoding to new text after them fails as too deeply encoded rather than being read in
 * part. Today's export's deepest region takes 2 rounds, and a page showing a Windows path as JSON
 * in a code block 4 (decision 3).
 */
const ROUNDS = 8;
/** A region and every text `DECODINGS` makes of it, round by round, until none is new. */
function decodings(region, where) {
  const texts = new Set([region]);
  let frontier = [region];
  for (let round = 1; ; round += 1) {
    frontier = frontier.flatMap((each) => DECODINGS.map((decode) => decode(each)))
      .filter((each) => !texts.has(each) && texts.add(each));
    if (frontier.length === 0) {
      return texts;
    }
    if (round > ROUNDS) {
      throw new Error(`${where}: it is too deeply encoded for the check to read: …` +
                      `${region.slice(0, 60)}… still decodes after ${ROUNDS} rounds`);
    }
  }
}
/**
 * `text` (named `where` in a failure) as the check reads a name, host or route in it: each of its
 * regions (`REGION`) and every text one of `DECODINGS` makes of one already read, until none
 * makes a new one (`ROUNDS` at most). So the three decodings are read in any order, up to
 * `ROUNDS` rounds per region (where different decodings' depths add up), as a script, a
 * stylesheet and a parser read one another's text (a style a bundle sets, `\\72 aw`, is a
 * script's string and then CSS; markup a script writes, `&amp;#46;`, is parsed twice in an
 * `srcdoc`), and parts of a file encoded apart do not multiply.
 * Each then with tabs, CRs and LFs dropped (the URL standard drops them anywhere), `%xx` decoded,
 * NFKC-normalized, the default-ignorable characters UTS 46 maps to nothing dropped, the
 * ideographic full stops it maps to `.` made dots, and lowercased. References are only those
 * `ENTITY` reads: a numeric one with no `;` (`&#46`) and any other named one (`&period;`) is not
 * decoded; markup may hold none (`UNREAD`), and one a script writes is outside the rule
 * (decision 3).
 */
export function spellings(text, where) {
  const texts = text.split(REGION).flatMap((region) => [...decodings(region, where)]);
  return [...new Set(texts.map((each) => each.replace(/[\t\r\n]/g, "")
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
/** The assignments whose value is their right operand, when they assign it. */
const ASSIGNS = new Set([SyntaxKind.EqualsToken, SyntaxKind.BarBarEqualsToken,
                         SyntaxKind.AmpersandAmpersandEqualsToken,
                         SyntaxKind.QuestionQuestionEqualsToken]);
/** Whether `node` is the callee of a `.concat(` call: `x.concat` or `x?.concat`. */
const isConcat = (node) => ts.isPropertyAccessExpression(node) && node.name.text === "concat";

/**
 * Whether a script joins more after the text of `literal`: a string literal, a template with no
 * substitution, or a template's head, middle or tail. A head or middle is followed by its `${`.
 * Otherwise the literal's value (a tail's template's) is followed up through what passes it on:
 * parentheses, `await`, a `?:` branch, an operand of `||`, `&&` or `??`, the comma's last operand
 * and an assignment's right operand (`=`, `||=`, `&&=`, `??=`). More is joined after it when it
 * is the left operand of `+` or `+=`, the object of a `.concat(` call with arguments, a
 * `.concat(` argument other than the last, a template's substitution with text or another
 * substitution after it, or the object of any other property read (`"…".replace(…)`, which may
 * build on it). As the right operand of `+` or `+=`, the last argument of `.concat(`, the object
 * of a `.concat()` with none, or a template's last substitution, the join's own value is followed
 * in turn. Any other parent takes the value as it is (a call's argument, an array's element, a
 * property's value, a variable's), so the text is whole.
 */
export function joinedAfter(literal) {
  if (ts.isTemplateHead(literal) || ts.isTemplateMiddle(literal)) {
    return true;
  }
  let node = ts.isTemplateTail(literal) ? literal.parent.parent : literal;
  for (let up = node.parent; up !== undefined; node = up, up = up.parent) {
    if (ts.isParenthesizedExpression(up) || ts.isAwaitExpression(up)
        || (ts.isConditionalExpression(up) && up.condition !== node)) {
      continue;
    }
    if (ts.isBinaryExpression(up)) {
      const operator = up.operatorToken.kind;
      if (JOINS.has(operator) && up.left === node) {
        return true;
      }
      if (JOINS.has(operator) || PASSES.has(operator)
          || ((operator === SyntaxKind.CommaToken || ASSIGNS.has(operator)) && up.right === node)) {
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
    if ((ts.isPropertyAccessExpression(up) || ts.isElementAccessExpression(up))
        && up.expression === node) {
      return true;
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
 * Where a script holds `<!--` as code, if it does: the one place TypeScript and a browser read a
 * script that parses differently. A classic script's `<!--` opens a comment to the line's end
 * (Annex B), which TypeScript reads as `<`, `!` and `--` (`"…"<!--x` LF `+"/x"` joins in the
 * browser alone). Its other comment, `-->` at a line's start, never parses in TypeScript.
 */
function htmlComment(source) {
  let found;
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.LessThanToken
        && source.text.startsWith("!--", node.operatorToken.end)) {
      found ??= node.operatorToken.getStart();
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * A script's string literals and template texts, parsed by the site's own TypeScript both ways a
 * browser may run it: as a classic script and as a module (`import()` runs any file as one), which
 * read `await` apart (a call, or an operator). It fails loudly on a script that does not parse as
 * a classic one, which the check could not read, and on one holding `<!--` as code
 * (`htmlComment`), which a browser reads otherwise.
 */
function literalsOf(code, file) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const module = ts.createSourceFile(file, code, {
    languageVersion: ts.ScriptTarget.Latest, impliedNodeFormat: ts.ModuleKind.ESNext,
    setExternalModuleIndicator: (each) => { each.externalModuleIndicator = true; },
  }, true, ts.ScriptKind.JS);
  const host = ts.createCompilerHost({});
  host.getSourceFile = (name) => (name === file ? source : undefined);
  const program = ts.createProgram({ rootNames: [file], host,
                                     options: { allowJs: true, noLib: true, noResolve: true } });
  const [error] = program.getSyntacticDiagnostics(source);
  const at = (start) => {
    const { line, character: column } = source.getLineAndCharacterOfPosition(start);
    return `${file}:${line + 1}:${column + 1}`;
  };
  if (error !== undefined) {
    throw new Error(`${at(error.start ?? 0)}: the script does not parse: ` +
                    ts.flattenDiagnosticMessageText(error.messageText, " "));
  }
  const opened = htmlComment(source);
  if (opened !== undefined) {
    throw new Error(`${at(opened)}: the script holds <!--, which a browser reads as a comment ` +
                    "to the line's end and TypeScript as <, ! and --");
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
  visit(module);
  return texts;
}

/**
 * Markup's scripts, only in the form the site's build writes them: in a page, each `SCRIPT` whose
 * body holds no `OPENER`, which the browser runs as its raw text wherever it stands, and whose
 * `src`, if it has one, is `/` and a file of `bundles` (the export's `.js` files). Every other
 * script tag fails (`unread`, a snippet of each): one in an SVG or XML file, a `SCRIPT` whose
 * body holds an `OPENER`, one fetching anything else (a folder, whose `index.html` the host
 * serves and, sending no `nosniff`, the browser runs as a script; a stylesheet, a payload, a
 * missing file, another spelling of a bundle's path), and any script tag `SCRIPT` does not read
 * (a prefix, another case or attribute, `</script >`), in the text or any spelling. Today's
 * export writes none.
 */
function markupScripts(file, code, bundles) {
  const scripts = [];
  const unread = [];
  const page = extname(file) === ".html";
  let rest = code;
  if (page) {
    rest = code.replace(SCRIPT, (whole, attributes, body, at) => {
      const src = valueOf(attributes, "src");
      if (OPENER.test(body) || repeats(attributes)
          || (src !== undefined && !(src.startsWith("/") && bundles.has(src.slice(1))))) {
        unread.push(code.slice(at, at + 40));
      } else {
        scripts.push([attributes, body]);
      }
      return " ";
    });
  }
  for (const text of [rest, ...spellings(rest, file)]) {
    for (const match of text.matchAll(SCRIPT_TAG)) {
      unread.push(text.slice(match.index, match.index + 40));
    }
  }
  return { scripts, unread };
}

/**
 * A file's scripts: a bundle (`.js`, `.mjs`) whole, and markup's (`markupScripts`) but the one
 * with a `type`, which `SCRIPT` holds to the JSON-LD's: data, not a script.
 */
function scriptsOf(file, code, bundles) {
  if ([".js", ".mjs"].includes(extname(file))) {
    return [[code, file]];
  }
  if (!MARKUP.includes(extname(file))) {
    return [];
  }
  return markupScripts(file, code, bundles).scripts
    .filter(([attributes]) => !namesOf(attributes).includes("type"))
    .map(([, body], at) => [body, `${file} script ${at + 1}`]);
}

/**
 * How the export's file `file`, holding `code`, fails: each text naming the repository, GitHub
 * or a tree route outside every allowed string between a pair, each script literal naming one
 * that the script joins more onto, and, in markup, each reference React does not write
 * (`UNREAD`), each script the build does not write (`markupScripts`, which holds a `src` to
 * `bundles`, the export's `.js` files) and each of `MOVES` in its text or any spelling.
 * Also how many allowed strings it holds between a pair.
 */
export function scan(file, code, allowed, repository, bundles) {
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
  for (const unseen of spellings(left, file)) {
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
    for (const near of markupScripts(file, code, bundles).unread) {
      found.add(`${file}: …${near}…: ${UNSCRIPTED}`);
    }
  }
  // The first of the text and its spellings that holds one of `MOVES`, so each is named once.
  const moved = MARKUP.includes(extname(file))
    ? [code, ...spellings(code, file)].find((text) => text.search(MOVES) >= 0) : undefined;
  for (const match of moved?.matchAll(MOVES) ?? []) {
    found.add(`${file}: …${moved.slice(Math.max(0, match.index - 20), match.index + 40)}…: ` +
              MOVED);
  }
  const names = (text) => spellings(text, file).some((each) => each.search(named) >= 0);
  for (const [script, name] of scriptsOf(file, code, bundles)) {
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
  const bundles = new Set(files.map(([file]) => file).filter((file) => extname(file) === ".js"));
  const found = [];
  let held = 0;
  for (const [file, text] of files) {
    const each = scan(file, text, allowed, repository, bundles);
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

/**
 * The kinds of file the export holds, each of which the check reads as a browser reads it:
 * markup, scripts, stylesheets, text and payloads, the web manifest's JSON, images, and files
 * with no extension, which the host serves to be saved, not shown.
 */
const IMAGES = [".png", ".ico"];
const KINDS = [...MARKUP, ".js", ".mjs", ".css", ".txt", ".webmanifest", ...IMAGES, ""];
/**
 * A file's text as a browser reads it, which fails for a file a browser could read otherwise: one
 * of a kind outside `KINDS` (an `.xhtml` page would be markup the check reads as prose), one with
 * a UTF-16 byte order mark, which overrides the UTF-8 the host names for every text it serves but
 * SVG and XML, a text (any kind but `IMAGES`) holding a NUL byte, and markup that names another
 * encoding itself (`<?xml … encoding=`). A NUL is how UTF-16 or UTF-32 with no byte order mark
 * spells every ASCII character, and an SVG's or XML's sniffing reads such bytes in that encoding
 * (`3C 00 3F 00` as UTF-16LE); no text the build writes holds one.
 */
export function textOf(file, bytes) {
  const text = bytes.toString("utf8");
  const declared = /^\uFEFF?<\?xml[^>]*?\sencoding\s*=\s*["']([^"']*)/.exec(text)?.[1];
  if (!KINDS.includes(extname(file))) {
    throw new Error(`${file}: the check does not read a ${extname(file)} file as a browser does`);
  }
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe)
      || (!IMAGES.includes(extname(file)) && bytes.includes(0))
      || (MARKUP.includes(extname(file)) && declared !== undefined
          && declared.toLowerCase() !== "utf-8")) {
    throw new Error(`${file}: a browser reads it in an encoding other than UTF-8`);
  }
  return text;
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
  const files = filesBelow(out).map((file) => [relative(out, file),
                                                textOf(file, readFileSync(file))]);
  found.push(...problems(files, allowed, repository));
  if (found.length > 0) {
    process.stderr.write(`${found.join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write(`${files.length} files of the export: every text naming ${repository} ` +
                       `is one of the ${allowed.length} allowed strings, each held\n`);
}
