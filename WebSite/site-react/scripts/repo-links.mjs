/**
 * The links the site's static export (`out/`) makes into this repository each name a path of
 * main the tree holds (`git ls-files --cached`). It reads what ships, not how the source spells
 * it: the export prerenders every page, so a page's links are in its HTML and its payload as full
 * URLs however the source built them. A client bundle holds the parts of a link a page builds in
 * the browser, so it is parsed (the site's own TypeScript), and each of its string literals and
 * template texts is read for a link: the repository written out, or a text whose first segment,
 * after an optional `/`, is one of GitHub's repository routes (`ROUTES`) with a `/` before or
 * after it, with or without a ref, as a compiled template leaves it (`"".concat(d,
 * "/tree/main/x")`) or as a value joined on after a `/` (`"tree/main/x"`). A bare route word
 * (`"search"`) is no link. A link that runs to the end of its text fails when the
 * bundle joins more after that text (`joinedAfter`). So does each link it reads that names no
 * ref, a ref other than main, or a route other than `TREE`'s and `ELSEWHERE`'s, a GitHub
 * repository other than the legal record's `platform_repo` named in a page or text file, and a
 * bundle that does not parse.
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
/** Its routes that name no path of the tree, which the check leaves alone. */
const ELSEWHERE = [/^\/pull\/\d+$/, /^\/releases\/download\/[^/]+\/[^/]+$/];
/**
 * GitHub's routes of a repository, the segment after `owner/name`. A bundle's text that starts
 * with one beside a `/` is read as a route of the repository, so the site names none of its own
 * pages so.
 */
const ROUTES = [...TREE, "pull", "pulls", "releases", "wiki", "issues", "actions", "compare",
                "commit", "discussions", "projects", "security", "pulse", "graphs", "network",
                "settings", "tags", "branches", "archive", "labels", "milestones", "find",
                "search", "forks", "stargazers", "watchers", "deployments", "packages",
                "activity", "contributors"];
/**
 * What a URL goes on with in a text: everything up to the whitespace, `"`, backtick, `<`, `>` or
 * `${` that ends it. Any other character is read as part of the path and held to the tree, a
 * backslash too (the browser reads one as `/`), except where the text is still `escaped`: the
 * export's pages, payloads and text files hold their links inside JS and JSON strings, so there
 * a backslash that starts an escape (`\"`, `\\`, `\n`, `\u`) ends the link. A bundle's text is
 * TypeScript's decoded value, so every backslash in it is the path's.
 */
const goesOn = (escaped) => String.raw`(?:[^\s"\x60<>$\\]|\$(?!\{)|\\` +
  (escaped ? String.raw`(?!["'\x60\\nrtux])` : "") + ")*";
/** A GitHub repository written out, with or without a scheme or `www.`, and what follows it. */
const written = (escaped) => new RegExp(String.raw`(?<![\w.-])(?:https?:)?(?://)?(?:www\.)?` +
                                        String.raw`(github\.com|raw\.githubusercontent\.com)` +
                                        String.raw`/([\w.-]+)/([\w.-]+)(${goesOn(escaped)})`, "g");
const WRITTEN = { escaped: written(true), decoded: written(false) };
/**
 * A route of the repository as a bundle's text names it: its first segment, after an optional
 * `/`, is a route with a `/` before or after it (`"/tree/main/x"`, `"/tree"`, `"tree/main/x"`).
 * A bare route word (`"search"`, `"find"`, `"blob"`) is a value the bundle uses otherwise.
 */
const ROUTE_WORD = String.raw`(?:${ROUTES.join("|")})(?![\w.-])`;
const PART = new RegExp(`^(?=/|${ROUTE_WORD}/)/?(${ROUTE_WORD})(${goesOn(false)})`);
/** What the check makes of a bundle's link the browser goes on to complete. */
const BUILT = { unread: "it goes on with a part built in the browser" };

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
 * A bundle's string literals and template texts, parsed by the site's own TypeScript. It fails
 * loudly on a bundle that does not parse, which the check could not read.
 */
function textsOf(code, file) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const host = ts.createCompilerHost({});
  host.getSourceFile = (name) => (name === file ? source : undefined);
  const program = ts.createProgram({ rootNames: [file], host,
                                     options: { allowJs: true, noLib: true, noResolve: true } });
  const [error] = program.getSyntacticDiagnostics(source);
  if (error !== undefined) {
    const { line, character } = source.getLineAndCharacterOfPosition(error.start ?? 0);
    throw new Error(`${file}:${line + 1}:${character + 1}: the bundle does not parse: ` +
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

/** The owner and name of a GitHub repository's URL. */
export function repositoryOf(url) {
  const named = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/.exec(url ?? "")?.[1];
  if (named === undefined) {
    throw new Error(`platform_repo is not a GitHub repository's URL: ${url}`);
  }
  return named;
}

/** A link's path as written: no query, fragment or closing punctuation, `%xx` decoded. */
function bare(path) {
  const cut = path.replace(/[?#].*$/s, "").replace(/[.,:;!]+$/, "");
  try {
    return decodeURIComponent(cut);
  } catch {
    return cut;
  }
}

/**
 * What a link into the repository asks of the tree: `{ path }` of main, `{}` for a route that
 * names none, or `{ unread }` with why the check cannot hold it to the tree. `rest` is what
 * follows `owner/name` on github.com, or a route and what follows it in a bundle's text (`raw`
 * false).
 */
function route(rest, { raw = false } = {}) {
  const path = bare(rest);
  if (raw) {
    const at = /^\/(?:refs\/heads\/)?([^/]+)\/(.+)$/.exec(path);
    return at === null ? { unread: "it names no ref and path on the raw host" }
      : at[1] !== "main" ? { unread: `it names the ref ${at[1]}, not main` } : { path: at[2] };
  }
  if (path === "" || path === "/" || path === ".git") {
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
 * Each link `text` makes into `repository` (owner/name), as `{ link, path }` or
 * `{ link, unread }`, and each other GitHub repository it names (`foreign`). A bundle's other
 * repositories are its packages' own (a licence's link), so only a page's are named. A bundle
 * (`bundle`, named `file`) is read text by text, and a link running to the end of a text the
 * bundle joins more after (`joinedAfter`) fails as built in the browser.
 */
export function linksIn(text, repository, { bundle = false, file = "bundle.js" } = {}) {
  const links = [];
  const foreign = [];
  const wanted = repository.toLowerCase();
  const read = (piece, literal) => {
    const built = (match) => literal !== undefined
      && match.index + match[0].length === piece.length && joinedAfter(literal);
    for (const match of piece.matchAll(literal === undefined ? WRITTEN.escaped : WRITTEN.decoded)) {
      const [link, host, owner, name, after] = match;
      const named = `${owner}/${name.replace(/\.git$/, "")}`;
      if (named.toLowerCase() !== wanted) {
        if (literal === undefined) {
          foreign.push(named);
        }
      } else {
        const raw = host !== "github.com";
        links.push({ link, ...(built(match) ? BUILT : route(after, { raw })) });
      }
    }
    const part = literal === undefined ? null : PART.exec(piece);
    if (part !== null) {
      const [link, kind, after] = part;
      links.push({ link, ...(built(part) ? BUILT : route(`/${kind}${after}`)) });
    }
  };
  if (bundle) {
    for (const literal of textsOf(text, file)) {
      read(literal.text, literal);
    }
  } else {
    read(text);
  }
  return { links, foreign };
}

/** Whether a file of the export is a bundle the browser runs. */
const isBundle = (file) => [".js", ".mjs"].includes(extname(file));

/**
 * How `files` (path, text) fail the check: each link it cannot read, each path of main the tree
 * does not hold (`held`), each other repository a page names. Throws when no file links the
 * repository at all, which an export that lost its pages would pass.
 */
export function problems(files, repository, held) {
  const found = [];
  let read = 0;
  for (const [file, text] of files) {
    const { links, foreign } = linksIn(text, repository, { bundle: isBundle(file), file });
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
