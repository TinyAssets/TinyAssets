/**
 * The links the site's static export (`out/`) makes into this repository each name a path of
 * main the tree holds (`git ls-files --cached`). It reads what ships, not how the source spells
 * it: the export prerenders every page, so a page's links are in its HTML and its payload as full
 * URLs however the source built them. A client bundle holds the parts of a link a page builds in
 * the browser, so each route of a ref in one is read as well, and one the browser goes on to
 * complete fails: a path ending in `/`, or after its string a `${`, any closing parentheses and
 * then a `+` or a `.concat(`, or a further `.concat` argument. So do a route of the repository
 * the check cannot read, a ref other than main, and a GitHub repository other than the legal
 * record's `platform_repo` named in a page or text file.
 *
 *   npm run check:links    (after `npm run build`)
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, "..");

/** A repository's routes that name a ref, then a path of the tree at it. */
const TREE = ["blob", "tree", "raw", "edit", "commits", "blame"];
/** Its routes that name no path of the tree, which the check leaves alone. */
const ELSEWHERE = [/^\/pull\/\d+$/, /^\/releases\/download\/[^/]+\/[^/]+$/];
/** What a URL goes on with, up to the space, quote, bracket or `${` that ends it. */
const GOES_ON = String.raw`(?:[^\s"'\x60<>()[\]{}\\,;$]|\$(?!\{))*`;
/** A GitHub repository written out, with or without a scheme or `www.`, and what follows it. */
const WRITTEN = new RegExp(String.raw`(?<![\w.-])(?:https?:)?(?://)?(?:www\.)?` +
                           String.raw`(github\.com|raw\.githubusercontent\.com)` +
                           String.raw`/([\w.-]+)/([\w.-]+)(${GOES_ON})`, "g");
/** In a bundle, a route of a ref standing apart from the host, as a compiled template leaves it. */
const PART = new RegExp(String.raw`(?<=["'\x60}])/(${TREE.join("|")})/([\w.-]+)(${GOES_ON})`, "g");

/** How far back the check looks for the `.concat(` a piece stands in, in characters. */
const WINDOW = 400;
/**
 * An open `.concat(` call, up to the argument about to start: its first, or one after earlier
 * arguments that hold no parenthesis and no template literal, each quoted one read past its
 * escapes.
 */
const IN_CONCAT =
  /\.concat\((?:(?:[^()"'\x60]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')*,)?\s*$/;

/**
 * Whether a bundle's string piece, at `start` to `end` in `text`, goes on with a part the
 * browser computes. It catches exactly these shapes: a template's `${`; after its closing quote,
 * any closing parentheses and then a `+` or a `.concat(` (`"".concat(d, "/tree/main/x")+tail`);
 * or a further argument of the `.concat(` it stands in, when it is that call's first argument
 * (`d.concat("/tree/main/x", tail)`) or follows arguments that hold no parenthesis and no
 * template literal (`"".concat(d, "/tree/main/x", tail)`), and the `.concat(` starts within
 * `WINDOW` characters before it. A regex over minified code cannot list every join, so any
 * other expression the piece is an operand of passes unread: for example an operand of `?:` or
 * `||`, a `.concat(` with a parenthesis (a call's or a group's, as in `(a||b)`) or a template
 * literal among its earlier arguments, one past the `WINDOW`, a call's argument, or an array's
 * `join`. The bundles hold no such join of a repository route today.
 */
function continued(text, start, end) {
  if (text.startsWith("${", end)) {
    return true;
  }
  if (!["\"", "'", "\x60"].includes(text[end])) {
    return false;
  }
  const after = text.slice(end + 1, end + 40);
  return /^\s*\)*\s*(?:\+|\.concat\()/.test(after)
    || (/^\s*,/.test(after)
        && IN_CONCAT.test(text.slice(Math.max(0, start - WINDOW), start - 1)));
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
 * follows `owner/name` on github.com, or a route and what follows it in a bundle (`raw` false).
 */
function route(rest, { raw = false, bundle = false, goesOn = false } = {}) {
  if (bundle && (goesOn || rest.endsWith("/") || rest === "")) {
    return rest === "" && !goesOn ? {}
      : { unread: "it goes on with a part built in the browser" };
  }
  const path = bare(rest);
  if (raw) {
    const at = /^\/(?:refs\/heads\/)?([^/]+)\/(.+)$/.exec(path);
    return at === null ? { unread: "it names no ref and path on the raw host" }
      : at[1] !== "main" ? { unread: `it names the ref ${at[1]}, not main` } : { path: at[2] };
  }
  if (path === "" || path === "/" || path === ".git") {
    return {};
  }
  const at = /^\/([a-z]+)(?:\/([^/]+)(?:\/(.*))?)?$/.exec(path);
  if (at !== null && TREE.includes(at[1])) {
    return at[2] === undefined ? { unread: `its ${at[1]} route names no ref` }
      : at[2] !== "main" ? { unread: `it names the ref ${at[2]}, not main` }
        : { path: (at[3] ?? "").replace(/\/+$/, "") };
  }
  return ELSEWHERE.some((each) => each.test(path)) ? {}
    : { unread: "it is a route of the repository the check does not read" };
}

/**
 * Each link `text` makes into `repository` (owner/name), as `{ link, path }` or
 * `{ link, unread }`, and each other GitHub repository it names (`foreign`). A bundle's other
 * repositories are its packages' own (a licence's link), so only a page's are named.
 */
export function linksIn(text, repository, { bundle = false } = {}) {
  const links = [];
  const foreign = [];
  const wanted = repository.toLowerCase();
  const rest = text.replace(WRITTEN, (link, host, owner, name, after, at) => {
    const named = `${owner}/${name.replace(/\.git$/, "")}`;
    if (named.toLowerCase() !== wanted) {
      if (!bundle) {
        foreign.push(named);
      }
      return " ";
    }
    const goesOn = bundle && continued(text, at, at + link.length);
    links.push({ link, ...route(after, { raw: host !== "github.com", bundle, goesOn }) });
    return " ";
  });
  if (bundle) {
    for (const part of rest.matchAll(PART)) {
      const [link, kind, ref, after] = part;
      const goesOn = continued(rest, part.index, part.index + link.length);
      links.push({ link, ...route(`/${kind}/${ref}${after}`, { bundle, goesOn }) });
    }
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
    const { links, foreign } = linksIn(text, repository, { bundle: isBundle(file) });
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
