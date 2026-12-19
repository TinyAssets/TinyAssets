import { legal } from "./legal";

/** The source repository, as the legal record names it. */
const repo = legal.platform_repo;
const origin = "https://tinyassets.io";
const mcp = "https://tinyassets.io/mcp";
/** A canonical surface as a page prints it: its address without the scheme. */
const shown = (url: string) => url.replace(/^https:\/\//, "");

/**
 * Canonical public addresses the site links to. One list, so a moved surface
 * is a one-line change and the copy never drifts from the real URLs. It makes
 * every string the site ships that names the repository, and `check:links`
 * allows those strings and no other, each printed whole as its own child.
 */
export const SITE = {
  origin,
  /** The web app: sign in, connect a model you already use, talk to your agent. */
  app: "https://tinyassets.io/app",
  /** The one public MCP endpoint (Claude.ai / ChatGPT connector URL). */
  mcp,
  repo,
  /** The fine print's canonical surfaces, each without its scheme. */
  surfaces: { site: shown(origin), endpoint: shown(mcp), code: shown(repo) },
  /** The developers page's first line of setup. */
  clone: `git clone ${repo}.git`,
  license: `${repo}/blob/main/LICENSE`,
  /**
   * The Android app: Google Play's opt-in page for the closed test. This is the
   * only install path the site offers people -- a Play install keeps updating.
   */
  android: "https://play.google.com/apps/testing/io.tinyassets.app",
  /**
   * Developer debug build from main. It installs separately, as
   * io.tinyassets.app.debug ("TinyAssets (debug)"), because it is signed with a
   * development key: sharing the Play package made every Play update fail.
   */
  androidDebugApk: `${repo}/releases/download/android-latest/app-debug.apk`,
  desktopSource: `${repo}/tree/main/desktop-app`,
  /** What the platform does, as built: its specs, one part per file. */
  specs: `${repo}/tree/main/openspec/changes/clean-sheet-platform/specs`,
  connectorSpec: `${repo}/blob/main/openspec/changes/clean-sheet-platform/specs/doors/spec.md`,
  designSystem: `${repo}/tree/main/WebSite/design-system`,
  plan: `${repo}/blob/main/docs/architecture.md`,
  agents: `${repo}/blob/main/AGENTS.md`,
  /** A public pull request used as an example of a real run. */
  proof: {
    pr: `${repo}/pull/2728`,
    prNumber: 2728,
    mergedOn: "2026-08-30",
    firstPr: `${repo}/pull/2720`,
    firstPrNumber: 2720,
  },
  /** The one mailbox the maintainer reads. Same record as the legal pages. */
  contact: legal.contact,
} as const;

export const NAV = [
  { href: "/start/", label: "Join" },
  { href: "/build/", label: "How it works" },
  { href: "/commons/", label: "Creators" },
  { href: "/developers/", label: "Source" },
  { href: "/fine-print/", label: "Fine print" },
] as const;
