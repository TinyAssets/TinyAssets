/**
 * The links the site's static export (`out/`) makes into this repository each name a path of main
 * the tree holds (`git ls-files --cached`). It reads what ships, not how the source spells it: the
 * export prerenders every page, so a page's links are in its HTML and its payload as full URLs
 * however the source built them, and a client bundle holds the parts of a link a page builds in
 * the browser.
 *
 * Each file is decoded by the reader its extension names (`READERS`), the one place a file's kind
 * is decided: a page's or an SVG's markup, raw, with its scripts' literals, JSON-LD and payload
 * rows as values; a bundle's literals; a payload's rows; a JSON file's strings; a plain file as it
 * is. A value holding a JSON text is read as its strings. A file no reader names fails where it
 * names GitHub or the repository, and so does a file that does not decode.
 *
 * Links are found broadly: any authority after `//`, or a GitHub host with no scheme, in any case,
 * and a route of the repository standing apart from the host, as a bundle joins one
 * (`"tree/main/x"`). One strict rule holds every GitHub link, whatever repository it names: it
 * holds only letters, digits and `CHARACTERS.LINK`, and ends exactly at an end of its kind of text
 * (`CHARACTERS.ENDS`) or at its text's end. A link that stops anywhere else fails as unreadable
 * (`ENDLESS`): the check reads what is plain and refuses the rest, rather than model how a browser
 * reads on. A script's literal whose link runs to its end, where the script joins more after it
 * (`joinedAfter`), fails as built in the browser. A link that holds is read where the URL
 * standard's parser takes it (`reached`): GitHub's host, `.` and `..` resolved, no query or
 * fragment, and the repository it names is the first two segments of that path. A link into this
 * repository fails that names no ref, a ref other than main, a route other than `TREE`'s and
 * `ELSEWHERE`'s, or a path main does not hold; one written as this repository's that the parser
 * takes elsewhere leaves it; another repository named outside a script's literal fails. A
 * backstop fails whatever names GitHub or the repository outside every GitHub link's path,
 * spelled as the browser and GitHub may read it (`spelled`).
 *
 *   npm run check:links    (after `npm run build`)
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, "..");

/** A repository's routes that name a ref, then a path of the tree at it. */
const TREE = ["blob", "tree", "raw", "edit", "commits", "blame"];
/** Its routes that name no path of the tree, which the check leaves alone. */
const ELSEWHERE = [/^\/pull\/\d+$/, /^\/releases\/download\/[^/]+\/[^/]+$/];
/**
 * GitHub's routes of a repository, the segment after `owner/name`. A text that starts with one
 * beside a `/` is read as a route of the repository, so the site names none of its own pages
 * so.
 */
const ROUTES = [...TREE, "pull", "pulls", "releases", "wiki", "issues", "actions", "compare",
                "commit", "discussions", "projects", "security", "pulse", "graphs", "network",
                "settings", "tags", "branches", "archive", "labels", "milestones", "find",
                "search", "forks", "stargazers", "watchers", "deployments", "packages",
                "activity", "contributors"];
/**
 * The characters the check reads a link by. `LINK`: the only characters a GitHub link may hold
 * besides ASCII letters and digits: the URL standard's other unreserved characters (`-._~`), the
 * path's `/`, and `?`, `#` and `=` for a query or fragment (`?plain=1`, `#readme`), which the
 * parser drops from the path. Out are `%` (no `%xx`), `&` (every entity, in raw markup), `\`, `:`
 * and `@` past the scheme (a port, a user), every other mark, whitespace, control and non-ASCII
 * character. `ENDS`: the only characters a GitHub link may end at short of its text's end, per
 * kind of text (`textsOf`): in markup, a link a `"` opens is an attribute's value, which an HTML
 * parser ends only at its closing `"` (`quoted`), and any other is an element's text, which ends
 * at a tag's `<` (`markup`); in a plain file, a space or a line feed, where prose ends a URL
 * (`text`); in a value, none (`value`). `MARKS`: where the finder stops a link of any host,
 * besides whitespace (`GOES_ON`). The tests read the same sets.
 */
export const CHARACTERS = { LINK: "-._~/?#=", MARKS: '"`<>',
                            ENDS: { quoted: '"', markup: "<", text: " \n", value: "" } };
/** `text` as a regular expression's source that matches it literally, in a class or out. */
const literal = (text) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, String.raw`\$&`);
/** A GitHub link's own characters, from where its scheme and `//` leave off: the strict rule. */
const PLAIN = new RegExp(`^[A-Za-z0-9${literal(CHARACTERS.LINK)}]*`);
/** What a URL of any host goes on with, for finding it: everything up to whitespace or a mark. */
const GOES_ON = String.raw`[^\s${literal(CHARACTERS.MARKS)}]*`;
/** GitHub's hosts of a repository and its tree, as the URL standard's parser writes them. */
const HOSTS = ["github.com", "www.github.com", "raw.githubusercontent.com"];
const RAW = "raw.githubusercontent.com";
/** One of `HOSTS` standing as a host in a text: no letter, digit, `.` or `-` either side. */
const HOST = String.raw`(?<![\w.-])(?:${HOSTS.map(literal).join("|")})(?![\w-])`;
/**
 * A link written out, found broadly: any authority after `//`, with or without a scheme, in any
 * case; and a GitHub host with no scheme, in any case. Another host's link keeps what follows its
 * authority, a GitHub URL in its query among it, for the backstop (`unseen`).
 */
const WRITTEN = new RegExp(String.raw`(?<![\w.+-])(?:(?:https?:)?//|(?=${HOST}))${GOES_ON}`, "gi");
/** Where a written link's scheme and `//` leave off. */
const LEAD = /^(?:(?:https?:)?\/\/)?/i;
/**
 * A route of the repository standing apart from the host: a text's first segment, after an
 * optional `/` or `\`, is a route with a `/` or `\` before or after it (`"/tree/main/x"`,
 * `"/tree"`, `"tree/main/x"`, `"tree\\main"`, which the strict rule refuses). A bare route word
 * (`"search"`, `"find"`, `"blob"`) is a value the bundles use otherwise. A page's markup and a
 * plain file are one text each, which starts with no route.
 */
const ROUTE_WORD = String.raw`(?:${ROUTES.join("|")})(?![\w.-])`;
const PART = new RegExp(String.raw`^(?=[/\\]|${ROUTE_WORD}[/\\])[/\\]?${ROUTE_WORD}${GOES_ON}`);
/** What the check makes of a bundle's link the browser goes on to complete. */
const BUILT = { unread: "it goes on with a part built in the browser" };
/** What the check makes of a GitHub link that stops short of an end of its kind of text. */
const ENDLESS = { unread: "the check cannot read where it ends" };
/** Why a file no reader names fails where it names GitHub or the repository. */
const NO_READER = "there is no reader for this kind of file";

const { SyntaxKind } = ts;
/** The operators that join more onto their left operand. */
const JOINS = new Set([SyntaxKind.PlusToken, SyntaxKind.PlusEqualsToken]);
/** The operators whose value is one of their operands, which they pass on. */
const PASSES = new Set([SyntaxKind.BarBarToken, SyntaxKind.AmpersandAmpersandToken,
                        SyntaxKind.QuestionQuestionToken]);
/** Whether `node` is the callee of a `.concat(` call: `x.concat` or `x?.concat`. */
const isConcat = (node) => ts.isPropertyAccessExpression(node) && node.name.text === "concat";

/**
 * Whether a bundle joins more after the text of `literal`: a string literal, a template with no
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

/** A JSON value's strings: each string, and each object's keys, which a page may render. */
const stringsOf = (value) => (typeof value === "string" ? [{ text: value }]
  : Array.isArray(value) ? value.flatMap(stringsOf)
    : value !== null && typeof value === "object"
      ? Object.entries(value).flatMap(([key, each]) => [{ text: key }, ...stringsOf(each)])
      : []);

/** The strings of a JSON text, failing loudly on one that does not parse. */
function jsonTexts(code, file) {
  try {
    return stringsOf(JSON.parse(code));
  } catch (error) {
    throw new Error(`${file}: its JSON does not parse: ${error.message}`);
  }
}

/**
 * A value's texts. A value that is itself a JSON text, as a page's JSON-LD is in its payload
 * (`{` or `[` first, after whitespace, and it parses), is read as its strings, each in turn; so
 * the syntax is guessed from the content. Any other value, a JSON-looking one that does not
 * parse among them, is one text, which the strict rule reads, so a misparse fails.
 */
function valueTexts(each) {
  let json;
  try {
    json = /^\s*[{[]/.test(each.text) ? JSON.parse(each.text) : undefined;
  } catch {
    json = undefined;
  }
  return json === undefined ? [each] : stringsOf(json).flatMap(valueTexts);
}

/**
 * The texts of a React payload, Next's rows (`index.txt`, and a page's inline payload): each row
 * is a hex id, `:`, then a `T` row's length in bytes, `,` and its raw text, or a row's tag
 * letters and JSON, up to its newline. A row that does not parse fails loudly.
 */
function rowTexts(payload, file) {
  const bytes = Buffer.from(payload, "utf8");
  const texts = [];
  for (let at = 0; at < bytes.length;) {
    const [head, id, length] = /^([0-9a-f]*):(?:T([0-9a-f]+),)?/
      .exec(bytes.toString("latin1", at, at + 32)) ?? [];
    const start = at + (head?.length ?? 0);
    const end = length !== undefined ? start + Number.parseInt(length, 16)
      : bytes.includes(0x0a, start) ? bytes.indexOf(0x0a, start) : bytes.length;
    if (head === undefined || end > bytes.length) {
      throw new Error(`${file}: a payload row does not parse at byte ${at}`);
    }
    const text = bytes.toString("utf8", start, end);
    texts.push(...(length !== undefined ? [{ text }]
      : jsonTexts(text.replace(/^[A-Z]*/, ""), `${file} row ${id}`)));
    at = length !== undefined ? end : end + 1;
  }
  return texts;
}

/** Whether a page's script literal is a string of its payload: `self.__next_f.push([1, s])`. */
function isPayload(literal) {
  const [kind, text, ...more] = ts.isArrayLiteralExpression(literal.parent)
    ? literal.parent.elements : [];
  return text === literal && kind.getText() === "1" && more.length === 0
    && ts.isCallExpression(literal.parent.parent)
    && literal.parent.parent.expression.getText() === "self.__next_f.push";
}

const SCRIPT = /(<script\b([^>]*)>)([\s\S]*?)<\/script>/gi;

/**
 * A page's or other markup's texts: its markup, raw, with its scripts' bodies cut out, and as
 * values each JSON-LD script's strings, each other script's literals, and its payload strings
 * joined and read as rows. No entity is decoded: an HTML parser ends an attribute's value before
 * it decodes one, so the strict rule reads the raw markup, where `&` ends no link.
 */
function pageTexts(code, file) {
  const texts = [{ text: code.replace(SCRIPT, "$1</script>"), kind: "markup" }];
  let payload = "";
  for (const [, , attributes, body] of code.matchAll(SCRIPT)) {
    if (/\btype="application\/ld\+json"/i.test(attributes)) {
      texts.push(...jsonTexts(body, file));
      continue;
    }
    for (const literal of literalsOf(body, `${file}.js`)) {
      if (isPayload(literal)) {
        payload += literal.text;
      } else {
        texts.push({ text: literal.text, literal });
      }
    }
  }
  return [...texts, ...rowTexts(payload, file)];
}

/** A script's literals, each with its text, as a bundle holds them. */
const bundleTexts = (code, file) => literalsOf(code, file)
  .map((literal) => ({ text: literal.text, literal }));
/** A file the export holds that is no text: an image or a font. */
const NOT_TEXT = [".png", ".ico", ".jpg", ".jpeg", ".gif", ".webp", ".woff", ".woff2"];
/**
 * The reader of each kind of file the export holds, by its extension: markup (`.html`, `.svg`,
 * `.xml`, `pageTexts`), a bundle (`.js`, `.mjs`), JSON (`.json`, `.webmanifest`), and a plain
 * file (`.txt`, one text of the kind `text`), save a page's payload, `index.txt` by name; an
 * image or a font holds no text. Any other extension, or none, has no reader.
 */
const READERS = {
  ".html": pageTexts, ".svg": pageTexts, ".xml": pageTexts, ".js": bundleTexts,
  ".mjs": bundleTexts, ".json": jsonTexts, ".webmanifest": jsonTexts,
  ".txt": (code, file) => (basename(file) === "index.txt" ? rowTexts(code, file)
    : [{ text: code, kind: "text" }]),
  ...Object.fromEntries(NOT_TEXT.map((each) => [each, () => []])),
};

/**
 * The texts `code`, the export's file `file`, holds, each decoded by its syntax and of its
 * `kind`, decided here alone, by the reader its extension names (`READERS`): a page's markup is
 * of the kind `markup` and a plain file of the kind `text`; every other text is a `value`, a
 * script's literal comes with its node (`literal`), and a value holding a JSON text is read as
 * its strings (`valueTexts`). A file no reader names is one text of the kind `unread`, which only
 * the backstop reads.
 */
function textsOf(file, code) {
  const reader = READERS[extname(file)];
  if (reader === undefined) {
    return [{ text: code, kind: "unread" }];
  }
  return reader(code, file).flatMap((each) => (each.kind ? [each] : valueTexts(each)))
    .map((each) => ({ kind: "value", ...each }));
}

/** The owner and name of a GitHub repository's URL. */
export function repositoryOf(url) {
  const named = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/.exec(url ?? "")?.[1];
  if (named === undefined) {
    throw new Error(`platform_repo is not a GitHub repository's URL: ${url}`);
  }
  return named;
}

/** `text` with its `%xx` decoded, or as it is where they do not decode. */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Where the link `text` takes the browser, as the URL standard's parser reads it in one parse
 * (`https:` where it names no scheme; its host lowercased; no query or fragment; `.` and `..`
 * resolved): GitHub's `host` (undefined for any other, or where the parser refuses it), the
 * repository, the first two segments of its path (`named`, `owner/name`, undefined where there
 * are not two), and the rest of the path after them (`path`).
 */
function reached(text) {
  let url;
  try {
    url = new URL(text, "https://site.invalid");
  } catch {
    return {};
  }
  if (!HOSTS.includes(url.host)) {
    return {};
  }
  const [, owner, name, ...rest] = url.pathname.split("/");
  return { host: url.host, named: owner && name ? `${owner}/${name.replace(/\.git$/, "")}`
             : undefined, path: rest.map((each) => `/${each}`).join("") };
}

const ENTITY = /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi;
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const entity = (_, decimal, hex, name) => (name ? NAMED[name.toLowerCase()]
  : String.fromCodePoint(decimal ? Number(decimal) : Number.parseInt(hex, 16)));
/**
 * `text` as the browser and GitHub may read a name or host in it, for the backstop: markup's
 * entities decoded (numeric ones and the five React writes), tabs, CRs and LFs dropped (the URL
 * standard drops them anywhere), `%xx` decoded, NFKC-normalized, the default-ignorable characters
 * UTS 46 maps to nothing dropped, the ideographic full stops it maps to `.` made dots, and
 * lowercased (a host's case, and GitHub's for owner and name).
 */
const spelled = (text) => text.replace(ENTITY, entity).replace(/[\t\r\n]/g, "")
  .replace(/(?:%[\da-f]{2})+/gi, decoded)
  .normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "")
  .replace(/[\u3002\uff61]/g, ".").toLowerCase();
/** The backstop's reason, for a text that names GitHub or the repository outside every link. */
const UNSEEN = "it names GitHub or the repository outside any link the check reads";

/**
 * What a link into the repository asks of the tree: `{ path }` of main, `{}` for a route that
 * names none, or `{ unread }` with why the check cannot hold it to the tree. `path` is the path
 * after `owner/name`, on github.com or on the raw host (`raw`).
 */
function route(path, { raw = false } = {}) {
  if (raw) {
    const at = /^\/(?:refs\/heads\/)?([^/]+)\/(.+)$/.exec(path);
    return at === null ? { unread: "it names no ref and path on the raw host" }
      : at[1] !== "main" ? { unread: `it names the ref ${at[1]}, not main` } : { path: at[2] };
  }
  if (path === "" || path === "/") {
    return {};
  }
  const at = /^\/([a-z]+)(?:\/([^/]*)(?:\/(.*))?)?$/.exec(path);
  if (at !== null && TREE.includes(at[1])) {
    return !at[2] ? { unread: `its ${at[1]} route names no ref` }
      : at[2] !== "main" ? { unread: `it names the ref ${at[2]}, not main` }
        : { path: (at[3] ?? "").replace(/\/+$/, "") };
  }
  return ELSEWHERE.some((each) => each.test(path)) ? {}
    : { unread: "it is a route of the repository the check does not read" };
}

/**
 * Each link the export's file `file`, holding `code`, makes into `repository` (owner/name), as
 * `{ link, path }` or `{ link, unread }`, and each other GitHub repository it names outside a
 * script's literal (`foreign`): a script's others are its packages' own (a licence's link). Every
 * GitHub link is held to the strict rule first, whichever repository it names.
 */
export function linksIn(code, repository, { file = "index.html" } = {}) {
  const links = [];
  const foreign = [];
  const wanted = repository.toLowerCase();
  const names = new RegExp(`${HOST}|${literal(wanted)}`, "g");
  for (const { text: piece, literal, kind } of textsOf(file, code)) {
    const read = [];
    /**
     * Reads `match`, found at its text's `match.index`, whose own characters start `lead` after
     * it, as a link the browser reaches at `at(text)`. Of a GitHub link only its plain run is read
     * (`PLAIN`): the repository it names is the one the parser takes it to, read with its host and
     * path in one parse, and it is written as the repository's where its URL through its path
     * names it. A link to another host is left to the backstop, and so are a GitHub link's query
     * and fragment. A GitHub link must end where its run does, at its text's end or an end of its
     * kind of text, or it fails as unreadable; one that runs to its literal's end, where the
     * script joins more after, is built in the browser.
     */
    const reads = (match, at, lead) => {
      const [link] = match;
      const start = match.index + lead;
      const run = piece.slice(match.index, start) + PLAIN.exec(piece.slice(start))[0];
      const next = piece[match.index + run.length];
      const reading = reached(at(run));
      if (reading.host === undefined) {
        return;
      }
      const through = link.search(/[?#]/) < 0 ? link.length : link.search(/[?#]/);
      read.push([match.index, match.index + through]);
      const ends = kind === "markup" && piece[match.index - 1] === '"' ? CHARACTERS.ENDS.quoted
        : CHARACTERS.ENDS[kind];
      if (next === undefined && literal !== undefined && joinedAfter(literal)) {
        links.push({ link, ...BUILT });
      } else if (next !== undefined && !ends.includes(next)) {
        links.push({ link, ...ENDLESS });
      } else if (reading.named?.toLowerCase() === wanted) {
        links.push({ link, ...route(reading.path, { raw: reading.host === RAW }) });
      } else if (spelled(at(link.slice(0, through))).includes(wanted)) {
        links.push({ link, unread: "it leaves the repository" });
      } else if (reading.named !== undefined && literal === undefined) {
        foreign.push(reading.named);
      }
    };
    if (kind !== "unread") {
      for (const match of piece.matchAll(WRITTEN)) {
        reads(match, (text) => (/^(?:https?:)?\/\//i.test(text) ? text : `//${text}`),
              LEAD.exec(match[0])[0].length);
      }
      const part = PART.exec(piece);
      if (part !== null) {
        reads(part, (text) => `https://github.com/${repository}/${text.replace(/^\//, "")}`, 0);
      }
    }
    // The backstop: what names GitHub or the repository outside the GitHub links read fails.
    const unseen = spelled(read.reduceRight((text, [from, to]) =>
      `${text.slice(0, from)} ${text.slice(to)}`, piece));
    for (const [name] of unseen.matchAll(names)) {
      links.push({ link: name, unread: kind === "unread" ? NO_READER : UNSEEN });
    }
  }
  return { links, foreign };
}

/**
 * How `files` (path, text) fail the check: each link it cannot read, each path of main the tree
 * does not hold (`held`), each other repository a page names. Throws when no file links the
 * repository at all, which an export that lost its pages would pass.
 */
export function problems(files, repository, held) {
  const found = [];
  let read = 0;
  for (const [file, text] of files) {
    const { links, foreign } = linksIn(text, repository, { file });
    read += links.length;
    for (const each of links) {
      if (each.unread !== undefined) {
        found.push(`${file}: ${each.link}: the check cannot read it: ${each.unread}`);
      } else if (each.path !== undefined && !held(each.path)) {
        found.push(`${file}: ${each.link}: main holds no ${each.path}`);
      }
    }
    for (const named of foreign) {
      found.push(`${file}: names ${named}, not platform_repo's ${repository}`);
    }
  }
  if (read === 0) {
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
  const record = JSON.parse(readFileSync(join(siteRoot, "lib", "legal-info.json"), "utf8"));
  const repository = repositoryOf(record.platform_repo);
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: siteRoot,
                                                                       encoding: "utf8" }).trim();
  const files = filesBelow(out).map((file) => [relative(out, file), readFileSync(file, "utf8")]);
  const found = problems(files, repository, indexHolds(root));
  if (found.length > 0) {
    process.stderr.write(`${found.join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write(`${files.length} files of the export: every link into ${repository} ` +
                       "names a path main holds\n");
}
