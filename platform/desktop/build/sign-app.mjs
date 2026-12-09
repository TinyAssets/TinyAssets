// The packaged Mac app (`package.mjs`) signed and zipped, as a release ships it
// (`docs/decisions/untangle-2026-11/desktop-release.md`): every piece of its code signed from
// the inside out by Apple's `codesign`, with the hardened runtime and the entitlements of the
// signature's kind (`mac.mjs` `SIGNING`), but the code that has its own (`OWN_ENTITLEMENTS`:
// the pinned Node, `device-node.md`), the whole then verified strictly, its kind read back
// from the signature, and the app zipped by `ditto`, which keeps the frameworks' links and so
// their seals, under the name the release gives it (`release.ts` `appFile`).
//
// It loads only `node:` modules and the repository's own code, so the job that signs installs
// nothing (`ci/guards/release-signing.test.ts`): once a certificate is in its keychain, no
// dependency's code runs beside it. A kind is never chosen for it: one with no identity fails,
// and never falls back to another.
//
//   node desktop/build/sign-app.mjs --kind ad-hoc --system darwin-arm64 --packaged <dir> \
//     --out <dir>
//
// signs `<packaged>/TinyAssets.app` in place and writes its zip into `<out>`.
import { spawnSync } from "node:child_process";
import {
  closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readSync, realpathSync,
  rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { APP_SYSTEMS, appFile } from "../install/release.ts";
import { entitlementsPlist } from "../install/system.ts";
import { OWN_ENTITLEMENTS, PRODUCT, SIGNING } from "./mac.mjs";

/** The first four bytes of a Mach-O file, thin or fat, either byte order. */
const MACH_O = new Set(["feedface", "cefaedfe", "feedfacf", "cffaedfe", "cafebabe", "bebafeca"]);

/** Whether the file at `path` is Mach-O code. */
function machO(path) {
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(4);
    return readSync(fd, head, 0, 4, 0) === 4 && MACH_O.has(head.toString("hex"));
  } finally {
    closeSync(fd);
  }
}

/**
 * Every piece of code in the bundle at `dir` that is signed on its own: each Mach-O file and each
 * nested bundle (`.app`, `.framework`), never through a link (a framework's `Versions/Current`).
 */
function code(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      return [...code(path), ...[".app", ".framework"].includes(extname(path)) ? [path] : []];
    }
    return stat.isFile() && machO(path) ? [path] : [];
  });
}

/**
 * The order `codesign` needs: deeper first, since sealing a bundle needs its nested code signed;
 * at one depth, a bundle's main executable (`X.app/Contents/MacOS/X`) last, since signing it
 * seals the bundle (`@electron/osx-sign` `signingRank`, the same order).
 */
function rank(path) {
  const main = /\.app\/Contents\/MacOS\/[^/]+$/.test(path);
  return path.split(sep).length * 2 + (main ? 0 : 1);
}

/** `argv` run, its output; a failure throws, saying what it said. */
function ran(argv) {
  const done = spawnSync(argv[0], argv.slice(1), { encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`${argv.join(" ")} failed: ${(done.stderr ?? "").trim()
      || done.error?.message || `status ${done.status}`}`);
  }
  return done;
}

/** The app in `packaged` signed as `kind` says, and zipped into `out` as `system`'s app. */
export function signApp({ kind, system, packaged, out }) {
  const signing = Object.hasOwn(SIGNING, kind) ? SIGNING[kind] : undefined;
  if (signing === undefined) {
    throw new Error(`no signature is of the kind ${JSON.stringify(kind)}`);
  }
  if (signing.identity === null) {
    throw new Error(`a ${kind} signature has no identity yet, so the app is not signed`);
  }
  if (!APP_SYSTEMS.includes(system)) {
    throw new Error(`a release has no app for ${JSON.stringify(system)}`);
  }
  const app = join(packaged, `${PRODUCT}.app`);
  const work = mkdtempSync(join(tmpdir(), "ta-sign-"));
  try {
    /** An entitlements file in `work` granting `keys`, by its name there. */
    const plist = (name, keys) => {
      const file = join(work, `${name}.plist`);
      writeFileSync(file, entitlementsPlist(keys));
      return file;
    };
    const kinds = plist("kind", signing.entitlements);
    const own = Object.fromEntries(Object.entries(OWN_ENTITLEMENTS).map(([path, keys], at) =>
      [path, plist(`own-${at}`, keys)]));
    const found = code(app).sort((a, b) => rank(b) - rank(a));
    const missing = Object.keys(own).filter((path) => !found.includes(join(app, path)));
    if (missing.length > 0) {
      throw new Error(`the app holds no code at ${missing.join(", ")}, which mac.mjs signs`);
    }
    for (const path of [...found, app]) {
      ran(["codesign", "--sign", signing.identity, "--force", "--options", "runtime",
           signing.timestamp ? "--timestamp" : "--timestamp=none",
           "--entitlements", own[relative(app, path)] ?? kinds, path]);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  ran(["codesign", "--verify", "--deep", "--strict", "--verbose=2", app]);
  const shown = ran(["codesign", "--display", "--verbose=2", app]).stderr;
  if (!signing.says.test(shown)) {
    throw new Error(`the app's signature is not ${kind}: codesign says ${shown.trim()}`);
  }
  mkdirSync(out, { recursive: true });
  const zip = join(out, appFile(system));
  ran(["ditto", "-c", "-k", "--keepParent", app, zip]);
  return { zip, shown };
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const { zip, shown } = signApp({ kind: flag("--kind"), system: flag("--system"),
                                   packaged: resolve(flag("--packaged")),
                                   out: resolve(flag("--out")) });
  console.log(`${shown.trim()}\nsigned and zipped: ${zip}`);
}
