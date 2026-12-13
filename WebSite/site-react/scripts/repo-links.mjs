/**
 * The links the site's static export (`out/`) makes into this repository each name a path of main
 * the tree holds (`git ls-files --cached`). It reads what ships, not how the source spells it: the
 * export prerenders every page, so a page's links are in its HTML and its payload as full URLs
 * however the source built them. A client bundle holds the parts of a link a page builds in the
 * browser. Each file is first decoded by its syntax (`textsOf`), which also names, by the file's
 * name alone, the kind of each text: a page's markup, a plain file's text, or a value (every
 * other). A value holding a JSON text (guessed from its content) is read as that text's strings,
 * and every backslash as the `/` the browser reads it as. Then every text is read alike, for every
 * link written out (any authority after `//`, or a GitHub host with no scheme, in any case), whose
 * host the parser reads, and for a route standing apart from the host: a text whose first segment,
 * after an optional `/`, is one of GitHub's repository routes (`ROUTES`) with a `/` before or after
 * it, with or without a ref, as a compiled template leaves it (`"".concat(d, "/tree/main/x")`) or
 * as a value joined on after a `/` (`"tree/main/x"`). A bare route word (`"search"`) is no link. A
 * link is read where the URL standard's parser takes the browser (`reached`), whole and in one
 * parse: its host as the parser maps it (case, port, `%xx`), no query or fragment, `.` and `..`
 * resolved, `%xx` decoded, and the repository it names is the first two segments of that path, so a
 * `..` can neither leave this repository unseen nor bring another's link into it; in a plain file,
 * closing punctuation after a link ends the sentence, and in markup and in a value it is part of
 * the path. A backstop fails whatever names GitHub or the repository outside every GitHub link read
 * through its path (its query and fragment are the backstop's), spelled as the browser and GitHub
 * may read it (`spelled`). Each GitHub link is also read as the browser reads on past where it
 * stopped, to where it ends (`readTo`): only characters on its kind's allowlist end a link short of
 * its text's end (in markup, a quote, `<` or `>`; in a plain file, a space or a line feed; in a
 * value, a space), and the parser drops the tabs, CRs and LFs on the way and encodes the rest. A
 * link the browser reads to its script literal's end, where the script joins more after it
 * (`joinedAfter`), fails as built in the browser. One whose reading asks this repository's tree for
 * other than the link does fails as unreadable (`ENDLESS`), wherever it stopped: after its path,
 * before its route, or inside its repository's name; a reading of another repository, or of none,
 * asks nothing. A link also fails that leaves the repository, names no ref, a ref other than main,
 * or a route other than `TREE`'s and `ELSEWHERE`'s, or a GitHub repository other than the legal
 * record's `platform_repo` named outside a script's literal; and so does a file it cannot decode.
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
 * The characters the check reads a link's text by, besides whitespace and what the URL
 * standard's parser reads in a path (`reached`). Where a link stops: marks, characters the browser
 * percent-encodes into a path, which a page uses to end a URL (an attribute's quote, a tag); and
 * a template's substitution, `${`. Where a link ends, the only characters the check lets end it
 * short of its text's end (`readTo`), one set per kind of text (`textsOf`), each with its
 * reason: in a page's markup, the quote and `<` and `>` an HTML parser ends an attribute's value
 * or a tag at (it keeps a space or a line feed inside an `href`, and the browser reads on past
 * them); in a plain file, the space and the line feed a reader ends a URL in prose at (GFM's
 * autolinks end at whitespace); in a value, the space alone, as prose ends a URL. `CLOSING`: the
 * punctuation that ends a sentence after a URL in a plain file. The tests read the same sets.
 */
export const CHARACTERS = { MARKS: '"`<>', SUBSTITUTION: "${", CLOSING: ".,:;!",
                            MARKUP_ENDS: '"<>', TEXT_ENDS: " \n", VALUE_ENDS: " " };
/** `text` as a regular expression's source that matches it literally, in a class or out. */
const literal = (text) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, String.raw`\$&`);
const MARKS = literal(CHARACTERS.MARKS);
const SUBSTITUTION = literal(CHARACTERS.SUBSTITUTION);
/**
 * What a URL goes on with in a decoded text: everything up to the whitespace, mark or `${` that
 * stops it. Any other character is read as part of the path and held to the tree. Where it
 * stops short of a character that ends it (`readTo`), the browser reads on.
 */
const GOES_ON = String.raw`(?:(?!${SUBSTITUTION})[^\s${MARKS}])*`;
/** GitHub's hosts of a repository and its tree, as the URL standard's parser writes them. */
const HOSTS = ["github.com", "www.github.com", "raw.githubusercontent.com"];
const RAW = "raw.githubusercontent.com";
/** One of `HOSTS` standing as a host in a text: no letter, digit, `.` or `-` either side. */
const HOST = String.raw`(?<![\w.-])(?:${HOSTS.map(literal).join("|")})(?![\w-])`;
/**
 * A link written out, found broadly and read by the parser (`reached`): any authority after
 * `//`, with or without a scheme, in any case; and a GitHub host with no scheme, in any case.
 * Whatever names GitHub or the repository outside the links read is the backstop's (`unseen`).
 */
const WRITTEN = new RegExp(String.raw`(?<![\w.+-])(?:(?:https?:)?//|(?=${HOST}))${GOES_ON}`, "gi");
/**
 * A route of the repository standing apart from the host: a text's first segment, after an
 * optional `/`, is a route with a `/` before or after it (`"/tree/main/x"`, `"/tree"`,
 * `"tree/main/x"`). A bare route word (`"search"`, `"find"`, `"blob"`) is a value the bundles
 * use otherwise. A page's markup and a plain file are one text each, which starts with no
 * route.
 */
const ROUTE_WORD = String.raw`(?:${ROUTES.join("|")})(?![\w.-])`;
const PART = new RegExp(`^(?=/|${ROUTE_WORD}/)/?${ROUTE_WORD}${GOES_ON}`);
/** What the check makes of a bundle's link the browser goes on to complete. */
const BUILT = { unread: "it goes on with a part built in the browser" };
/** The characters that end a link short of its text's end, per kind of text (`textsOf`). */
const ENDS = { markup: new RegExp(`[${literal(CHARACTERS.MARKUP_ENDS)}]`),
               text: new RegExp(`[${literal(CHARACTERS.TEXT_ENDS)}]`),
               value: new RegExp(`[${literal(CHARACTERS.VALUE_ENDS)}]`) };
/**
 * Where the browser reads a link that starts `text`, of the kind `kind`, to: past wherever
 * `GOES_ON` stopped, up to the first character that ends a link in that kind of text (`ENDS`),
 * or the text's end. The URL standard's parser drops the tabs, CRs and LFs on the way and
 * encodes the rest.
 */
function readTo(text, kind) {
  const end = text.search(ENDS[kind]);
  return end < 0 ? text : text.slice(0, end);
}
/** What the check makes of a link the browser reads on to ask otherwise. */
const ENDLESS = { unread: "the check cannot read where it ends" };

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
 * parse among them, is one text, read by the strict rule (`readTo`), so a misparse fails.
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
const ENTITY = /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi;
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const entity = (_, decimal, hex, name) => (name ? NAMED[name.toLowerCase()]
  : String.fromCodePoint(decimal ? Number(decimal) : Number.parseInt(hex, 16)));

/**
 * A page's texts: its markup with its scripts' bodies cut out and its entities decoded, each
 * JSON-LD script's strings, each other script's literals, and its payload strings joined and
 * read as rows.
 */
function pageTexts(code, file) {
  const texts = [{ text: code.replace(SCRIPT, "$1</script>").replace(ENTITY, entity),
                   kind: "markup" }];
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

/** Whether a file of the export is a bundle the browser runs. */
const isBundle = (file) => [".js", ".mjs"].includes(extname(file));

/**
 * The texts `code`, the export's file `file`, holds, each decoded by its syntax and of its
 * `kind`, decided here alone by the file's name: a bundle's literals (`.js`, `.mjs`); a page's
 * (`.html`, `pageTexts`), whose markup is of the kind `markup`; a payload's rows (`index.txt`,
 * by name, beside its page); a JSON file's strings (`.json`, `.webmanifest`); and any other
 * file (`llms.txt`, `robots.txt`, `sitemap.xml`, CSS) as it is, one text of the kind `text`. A
 * script's literal comes with its text (`literal`). Every other text is a `value`, a value
 * holding a JSON text is read as its strings (`valueTexts`), and in each text a backslash is
 * the `/` the browser reads it as (the URL standard's special-scheme path).
 */
function textsOf(file, code) {
  const texts = isBundle(file)
    ? literalsOf(code, file).map((literal) => ({ text: literal.text, literal }))
    : extname(file) === ".html" ? pageTexts(code, file)
      : basename(file) === "index.txt" ? rowTexts(code, file)
        : [".json", ".webmanifest"].includes(extname(file)) ? jsonTexts(code, file)
          : [{ text: code, kind: "text" }];
  return texts.flatMap((each) => (each.kind ? [each] : valueTexts(each)))
    .map((each) => ({ kind: "value", ...each, text: each.text.replaceAll("\\", "/") }));
}

/** The owner and name of a GitHub repository's URL. */
export function repositoryOf(url) {
  const named = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/.exec(url ?? "")?.[1];
  if (named === undefined) {
    throw new Error(`platform_repo is not a GitHub repository's URL: ${url}`);
  }
  return named;
}

/** Closing punctuation that ends a plain file's sentence after a link. */
const CLOSED = new RegExp(`[${literal(CHARACTERS.CLOSING)}]+$`);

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
 * (`https:` where it names no scheme; its host lowercased, percent-decoded and mapped; no query
 * or fragment; `.` and `..` resolved), `%xx` decoded: GitHub's `host` (undefined for any other,
 * or where the parser refuses it), the repository, the first two segments of its path (`named`,
 * `owner/name`, undefined where there are not two), and the rest of the path after them
 * (`path`). In a plain file (`kind` `text`), closing punctuation after the link ends the
 * sentence, not the path; in a page's markup and in a value it is part of the path.
 */
function reached(text, kind) {
  let url;
  try {
    url = new URL(kind === "text" ? text.replace(CLOSED, "") : text, "https://site.invalid");
  } catch {
    return {};
  }
  if (!HOSTS.includes(url.host)) {
    return {};
  }
  const [, owner, name, ...rest] = url.pathname.split("/");
  return { host: url.host,
           named: owner && name ? `${decoded(owner)}/${decoded(name).replace(/\.git$/, "")}`
             : undefined,
           path: decoded(rest.map((each) => `/${each}`).join("")) };
}

/**
 * `text` as the browser and GitHub may read a name or host in it, for the backstop: tabs, CRs
 * and LFs dropped (the URL standard drops them anywhere), `%xx` decoded, NFKC-normalized, the
 * default-ignorable characters UTS 46 maps to nothing dropped, the ideographic full stops it maps
 * to `.` made dots, and lowercased (a host's case, and GitHub's for owner and name).
 */
const spelled = (text) => text.replace(/[\t\r\n]/g, "").replace(/(?:%[\da-f]{2})+/gi, decoded)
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
 * script's literal (`foreign`): a script's others are its packages' own (a licence's link). A
 * GitHub link the browser reads to the end of a script's literal the script joins more after
 * (`joinedAfter`) fails as built in the browser, whichever repository it names.
 */
export function linksIn(code, repository, { file = "index.html" } = {}) {
  const links = [];
  const foreign = [];
  const wanted = repository.toLowerCase();
  const names = new RegExp(`${HOST}|${literal(wanted)}`, "g");
  /** What a link the parser reads (`reached`) asks of this repository's tree: nothing elsewhere. */
  const asking = ({ host, named, path }) => (named?.toLowerCase() === wanted
    ? route(path, { raw: host === RAW }) : {});
  for (const { text: piece, literal, kind } of textsOf(file, code)) {
    const read = [];
    /**
     * Reads `match`, a link the browser reaches at `at(text)`: the repository it names is the one
     * the parser takes it to, read with its host and path in one parse, and it is written as the
     * repository's where its URL through its path names it. A link to another host is left to the
     * backstop, and so are a GitHub link's query and fragment. The browser reads a GitHub link on
     * to where it ends (`readTo`): one it reads to its literal's end, where the script joins more
     * after, is built in the browser; one it reads on to ask otherwise of this repository is
     * refused.
     */
    const reads = (match, at) => {
      const [link] = match;
      const reading = reached(at(link), kind);
      if (reading.host === undefined) {
        return;
      }
      const through = link.search(/[?#]/) < 0 ? link.length : link.search(/[?#]/);
      read.push([match.index, match.index + through]);
      const asked = asking(reading);
      const reach = readTo(piece.slice(match.index), kind);
      if (literal !== undefined && match.index + reach.length === piece.length
          && joinedAfter(literal)) {
        links.push({ link, ...BUILT });
      } else if (JSON.stringify(asking(reached(at(reach), kind))) !== JSON.stringify(asked)) {
        links.push({ link, ...ENDLESS });
      } else if (reading.named?.toLowerCase() === wanted) {
        links.push({ link, ...asked });
      } else if (spelled(at(link.slice(0, through))).includes(wanted)) {
        links.push({ link, unread: "it leaves the repository" });
      } else if (reading.named !== undefined && literal === undefined) {
        foreign.push(reading.named);
      }
    };
    for (const match of piece.matchAll(WRITTEN)) {
      reads(match, (text) => (/^(?:https?:)?\/\//i.test(text) ? text : `//${text}`));
    }
    const part = PART.exec(piece);
    if (part !== null) {
      reads(part, (text) => `https://github.com/${repository}/${text.replace(/^\//, "")}`);
    }
    // The backstop: what names GitHub or the repository outside the GitHub links read fails.
    const unseen = spelled(read.reduceRight((text, [from, to]) =>
      `${text.slice(0, from)} ${text.slice(to)}`, piece));
    for (const [name] of unseen.matchAll(names)) {
      links.push({ link: name, unread: UNSEEN });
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

const BINARY = new Set([".png", ".ico", ".jpg", ".jpeg", ".gif", ".webp", ".woff", ".woff2"]);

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
  const files = filesBelow(out).filter((file) => !BINARY.has(extname(file)))
    .map((file) => [relative(out, file), readFileSync(file, "utf8")]);
  const found = problems(files, repository, indexHolds(root));
  if (found.length > 0) {
    process.stderr.write(`${found.join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write(`${files.length} files of the export: every link into ${repository} ` +
                       "names a path main holds\n");
}
