/**
 * The desktop app holds Electron's security checklist
 * (https://www.electronjs.org/docs/latest/tutorial/security, read 2026-11-29) in its source,
 * so no change weakens it unnoticed. What a running window does is the end-to-end test's
 * (`test/app.e2e.mjs`: no Node, no new window, no permission, no navigation); this holds what
 * that test cannot see: the switches that would turn a protection off, and the page's ways to
 * make markup from text; and that a packaged app, started as the app, takes no command-line
 * argument of a caller's, switch or other, nor Node's inspector or a start as Node
 * (`app/arguments.ts`, the fuses in `build/mac.mjs`). The package check sees these refused on a
 * Mac (`test/packaged.mjs` `launch`, `as-node-off`), and reads the launch constraint that
 * refuses a start of the app's binary by anything but launchd (`mac.mjs` `LAUNCH_PARENT`,
 * `guards/sign-app.test.ts`), whose refusal it sees where SIP is on.
 */
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { refusedStart } from "../app/arguments.ts";

const APP = join(import.meta.dirname, "..", "app");

/** Electron's fuses as the app is packaged with them: an untyped `.mjs` file's. */
const { FUSES } = await import(join(import.meta.dirname, "..", "build", "mac.mjs")) as {
  FUSES: Record<string, boolean>;
};

/** Every script of the app, main process and page, by its path from `app/`. */
function sources(): Map<string, string> {
  return new Map((readdirSync(APP, { recursive: true, encoding: "utf8" }))
    .filter((path) => [".ts", ".js", ".cjs", ".html"].includes(extname(path)))
    .map((path) => [path.split("\\").join("/"), readFileSync(join(APP, path), "utf8")]));
}

/** What would turn a protection off, or make markup or code from text (checklist items). */
const WEAKENINGS: readonly [RegExp, string][] = [
  [/nodeIntegration\s*:\s*true|nodeIntegrationIn\w+\s*:/, "Node in a renderer (item 2)"],
  [/contextIsolation\s*:\s*false/, "no context isolation (item 3)"],
  [/sandbox\s*:\s*false|enableSandbox|no-sandbox/, "no renderer sandbox (item 4)"],
  [/webSecurity\s*:\s*false|allowRunningInsecureContent/, "web security off (items 6, 8)"],
  [/experimentalFeatures|enableBlinkFeatures|webviewTag\s*:\s*true/,
   "experimental features or webviews (items 9 to 12)"],
  [/\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write|\beval\(|new Function\(/,
   "markup or code made from text"],
  [/loadFile\(|loadURL\((?!PAGE_URL\))/, "a page other than the app's own, or a file: one " +
   "(items 1, 13, 18)"],
  [new RegExp("openPath\\(|shell\\.openExternal\\((?!APP_RESOURCE\\)|RELEASES_PAGE\\)|" +
              "`\\$\\{ORIGIN\\}\\/authorize|onDoors\\(|host\\.signinPage\\(\\)\\))"),
   "a handoff to the system of an address the app neither built nor checked (the release " +
   "page, `RELEASES_PAGE`, is one the app built) is the doors' (`onDoors`), or a vendor's " +
   "sign-in page held to its record (`signinPage`) (item 15)"],
];

describe("the desktop app's sources", () => {
  it("turn no protection off, make no markup from text, and load only their own page", () => {
    const found = [...sources()].flatMap(([path, text]) => WEAKENINGS
      .filter(([pattern]) => pattern.test(text)).map(([, what]) => `${path}: ${what}`));
    expect(found).toEqual([]);
  });

  it("see each weakening", () => {
    for (const [pattern, what] of WEAKENINGS) {
      const seen = ["sandbox: false", "nodeIntegration: true", "contextIsolation: false",
                    "webSecurity: false", "experimentalFeatures", "el.innerHTML = s",
                    "shell.openExternal(url)", "window.loadURL(x)", "window.loadFile(f)"]
        .some((text) => pattern.test(text));
      expect(seen, what).toBe(true);
    }
  });

  it("give the window the protections on, and a page that runs only its own script", () => {
    const window = sources().get("window.ts")!;
    expect(window).toMatch(/contextIsolation: true, nodeIntegration: false, sandbox: true/);
    expect(sources().get("page/index.html")!)
      .toContain("default-src 'none'; script-src 'self'; style-src 'self'");
  });
});

describe("a packaged app's start", () => {
  it.each([{ args: ["--renderer-cmd-prefix=/usr/bin/env"] }, { args: ["-e", "1"] },
           { args: ["--"] }, { args: ["notes.txt"] }])(
    "is refused with $args, any argument, which a run from this tree takes", ({ args }) => {
      expect(refusedStart(true, args)).toContain(JSON.stringify(args));
      expect(refusedStart(false, args)).toBeNull();
    });

  it("is not refused with no argument", () => {
    expect(refusedStart(true, [])).toBeNull();
  });

  it("opens no inspector of Node's, by a switch or a signal, nor runs as Node: their fuses " +
     "are off", () => {
    expect(FUSES.EnableNodeCliInspectArguments).toBe(false);
    expect(FUSES.RunAsNode).toBe(false);
  });
});
