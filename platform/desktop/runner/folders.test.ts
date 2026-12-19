/**
 * The folders the owner grants this computer's runs (`runner/folders.ts`, `app/folders.ts`): a
 * grant is a folder there now, by its own real path; neither the user's home folder nor one holding
 * it, wherever TinyAssets' data is; none of TinyAssets' own folders (its data, its cache, where
 * every agent's scratch is, the engines' installs, the pinned Node's folder; in the window, the
 * app's own files too), inside one, nor holding one; its path holding no character an engine's CLI
 * splits its folders at (Gemini's comma); a grant inside another taken; checked as the owner picks
 * it and again as each run starts, so one gone, swapped for a link, or moved into TinyAssets' own
 * since is left out of that run and said; the owner's grants kept as each of their settings here is
 * (in a temporary `userData`, the keychain a stand-in for Electron's `safeStorage`, as
 * `capacity.test.ts`), none as no file, each once, a pick refused changing nothing, a withdrawal
 * kept, a kept list that is not one refused and said, and one the protected install's helper
 * refuses said in its words and standing off, listed and withdrawable, kept for the next start and
 * for the next grant, which joins them.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync,
         writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { grantedFolders } from "../../contract/src/device.ts";

/** The stand-in keychain's seal: plain text after a mark, which alone opens. */
const SEAL = "test-keychain:";
const keychain = { available: true };
/** The app as Electron says it runs: packaged or not, and its tree where not. */
const electronApp = { isPackaged: false };
vi.mock("electron", () => ({
  app: electronApp,
  safeStorage: {
    isAsyncEncryptionAvailable: async () => keychain.available,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptStringAsync: async (text: string) => Buffer.from(`${SEAL}${text}`),
    decryptStringAsync: async (sealed: Buffer) => {
      const text = sealed.toString("utf8");
      if (!text.startsWith(SEAL)) {
        throw new Error("Error while decrypting the ciphertext provided to " +
                        "safeStorage.decryptString.");
      }
      return { result: text.slice(SEAL.length), shouldReEncrypt: false };
    },
  },
}));

const { grantRefused, heldFolders, ownPaths, runnerOwn } = await import("./folders.ts");
const { deviceLayout } = await import("./layout.ts");
const { appOwnPaths, Folders, FORGOTTEN, GrantRefused, helperRefused, REFUSED } =
  await import("../app/folders.ts");

/** The words of a refusal of TinyAssets' own folders, and of the home folder. */
const OWN = "It holds TinyAssets' own files on this computer, which no run may change.";
const HOME = "It is your home folder, or holds it: grant a folder inside it instead.";

/** A temporary folder of the test's, standing for the computer's disk. */
let disk = "";
/** The user's home folder there, which TinyAssets' data is outside (as `XDG_DATA_HOME` may). */
let home = "";
/** TinyAssets' own data folder on this computer (`runner/layout.ts` `dataFolder`). */
let data = "";
/** TinyAssets' own cache folder, every agent's scratch in it (`runner/layout.ts` `cacheFolder`). */
let cache = "";
/** The engines' installs and the pinned Node's folder, outside both. */
let engines = "";
let node = "";
/** A folder of the owner's, in their home. */
let project = "";
let file = "";
/** TinyAssets' own paths, as the app and a run judge a grant against them. */
let own: ReturnType<typeof ownPaths>;
beforeEach(() => {
  keychain.available = true;
  disk = realpathSync.native(mkdtempSync(join(tmpdir(), "ta-folders-")));
  home = join(disk, "home");
  data = join(disk, "data", "TinyAssets");
  cache = join(disk, "cache", "TinyAssets");
  engines = join(disk, "install", "engines");
  node = join(disk, "install", "node", "bin");
  project = join(home, "project");
  for (const folder of [join(data, "app"), engines, node, project]) {
    mkdirSync(folder, { recursive: true });
  }
  file = join(data, "app", "folders.bin");
  own = ownPaths(runnerOwn(deviceLayout(data, cache, join(node, "node"), engines)), home);
});
afterEach(() => {
  rmSync(disk, { recursive: true, force: true });
});

/** The window's own paths, the app's runner at its layout (its engines in its data folder). */
const windowOwn = () => appOwnPaths(deviceLayout(data, cache, join(node, "node")));

/** The app started again: the owner's grants as it reads them back. */
const restart = () => Folders.open(file, own);

describe("the window's own paths", () => {
  const platform = process.platform;
  afterEach(() => {
    electronApp.isPackaged = false;
    Object.defineProperty(process, "platform", { value: platform, configurable: true });
  });

  /** The app packaged on `system`, its Electron resources at `resources`. */
  function packaged(system: string, resources: string): ReturnType<typeof ownPaths> {
    electronApp.isPackaged = true;
    Object.defineProperty(process, "platform", { value: system, configurable: true });
    Object.defineProperty(process, "resourcesPath", { value: resources, configurable: true });
    return windowOwn();
  }

  it("hold a packaged Mac app's .app, which it runs unconfined, and no more", () => {
    const bundle = join(disk, "Applications", "TinyAssets.app");
    mkdirSync(join(bundle, "Contents", "Frameworks"), { recursive: true });
    mkdirSync(join(disk, "Applications", "Other.app"));
    const own = packaged("darwin", join(bundle, "Contents", "Resources"));
    for (const folder of [join(bundle, "Contents", "Frameworks"), bundle,
                          join(disk, "Applications")]) {
      expect(grantRefused(folder, own)).toBe(OWN);
    }
    expect(grantRefused(join(disk, "Applications", "Other.app"), own)).toBeNull();
    expect(grantRefused(engines, own)).toBeNull();
    expect(grantRefused(node, own)).toBe(OWN);
    expect(grantRefused(join(data, "app"), own)).toBe(OWN);
  });

  // Windows runs no agents yet (`runner/layout.ts` `deviceSystem`, untangle/device-windows).
  it("refuse loudly a packaged app on Linux, whose own files no packaging decides yet", () => {
    expect(() => packaged("linux", join(disk, "opt", "TinyAssets", "resources")))
      .toThrow("a packaged app on Linux has no own files decided");
  });

  it("hold, unpackaged, the npm workspace the app is in: every workspace's sources and the " +
     "hoisted node_modules, and not the folder holding it", () => {
    // This tree's own workspace, whose `package.json` names its workspaces.
    const workspace = realpathSync.native(join(import.meta.dirname, "..", ".."));
    expect(Object.keys(JSON.parse(readFileSync(join(workspace, "package.json"), "utf8"))))
      .toContain("workspaces");
    const own = windowOwn();
    for (const folder of [workspace, join(workspace, "desktop"), join(workspace, "sources"),
                          join(workspace, "contract", "src"), join(workspace, "node_modules")]) {
      expect(grantRefused(folder, own)).toBe(OWN);
    }
    expect(grantRefused(realpathSync.native(join(workspace, "..", "docs")), own)).toBeNull();
  });
});

describe("a folder a run may take", () => {
  it("is a folder there now, by its own real path, apart from the home folder and " +
     "TinyAssets' own", () => {
    symlinkSync(project, join(home, "linked"));
    writeFileSync(join(home, "a-file"), "");
    mkdirSync(join(disk, "data", "TinyAssets-other"));
    mkdirSync(join(project, "inner"));
    expect(grantRefused(project, own)).toBeNull();
    // A grant inside another is taken: it reaches nothing more.
    expect(grantRefused(join(project, "inner"), own)).toBeNull();
    // A sibling whose name only starts as the data folder's is not inside it.
    expect(grantRefused(join(disk, "data", "TinyAssets-other"), own)).toBeNull();
    expect(grantRefused(join(home, "gone"), own)).toBe("It is not on this computer now.");
    expect(grantRefused(join(home, "a-file"), own)).toBe("It is not a folder.");
    expect(grantRefused(join(home, "linked"), own))
      .toBe(`It is a link to ${project}: grant that folder itself instead.`);
    // The home folder, and every folder holding it, though TinyAssets' data is outside it.
    expect(grantRefused(home, own)).toBe(HOME);
    expect(grantRefused(disk, own)).toBe(HOME);
    // TinyAssets' data, the engines and the pinned Node: each, inside each, and holding each.
    for (const folder of [data, join(data, "app"), join(disk, "data"), engines, node,
                          join(disk, "install"), join(disk, "install", "node")]) {
      expect(grantRefused(folder, own)).toBe(OWN);
    }
    // A comma, which Gemini CLI reads as a list of folders and refuses to start on.
    mkdirSync(join(home, "a,b"));
    expect(grantRefused(join(home, "a,b"), own)).toBe("Its path holds \",\", which Gemini " +
      "reads as a list of folders: rename it, or grant a folder inside it.");
  });

  it("is never TinyAssets' cache folder, where every agent's scratch is and a tree is moved " +
     "aside to be removed, nor in it or holding it, at a run and in the window", () => {
    const scratch = join(cache, "scratch");
    for (const folder of [join(scratch, "builder"), join(scratch, ".going-0123456789abcdef")]) {
      mkdirSync(folder, { recursive: true });
    }
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const window = windowOwn();
    for (const folder of [join(disk, "cache"), cache, scratch, join(scratch, "builder"),
                          join(scratch, ".going-0123456789abcdef")]) {
      expect([grantRefused(folder, own), grantRefused(folder, window), heldFolders([folder], own)])
        .toEqual([OWN, OWN, []]);
    }
    said.mockRestore();
  });

  it("is taken by a run only while it still is one, any other left out of that run and said",
     () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const later = join(home, "later");
    expect(heldFolders([project, later, join(data, "app")], own)).toEqual([project]);
    expect(said.mock.calls.map(([line]) => line)).toEqual([
      `a run here goes without the granted folder ${later}: It is not on this computer now.`,
      `a run here goes without the granted folder ${join(data, "app")}: ${OWN}`]);
    // Made since the grant: the next run takes it.
    mkdirSync(later);
    expect(heldFolders([project, later], own)).toEqual([project, later]);
    // Swapped for a link since: left out again.
    rmSync(later, { recursive: true });
    symlinkSync(project, later);
    expect(heldFolders([later], own)).toEqual([]);
    said.mockRestore();
  });
});

describe("the owner's granted folders", () => {
  it("are none where none is kept, and the contract takes only absolute paths, each once",
     async () => {
    expect((await restart()).view()).toEqual({ value: null, kept: true, said: null,
                                               folders: [] });
    expect(grantedFolders(null)).toBeNull();
    expect(grantedFolders([])).toBeNull();
    expect(grantedFolders(["/a", "/b"])).toEqual(["/a", "/b"]);
    for (const bad of [["/a", "/a"], ["relative"], [""], ["/a\0b"], [1], "/a", {}, undefined]) {
      expect(() => grantedFolders(bad)).toThrow(
        "the granted folders are none, or absolute paths, each once");
    }
  });

  it("grants a pick by its real path, once, kept across a restart, and withdraws it, none " +
     "kept as no file", async () => {
    const folders = await restart();
    let told = 0;
    folders.on("changed", () => { told += 1; });
    await folders.grant(project);
    // A link picked in the picker is granted as the folder it names, now.
    symlinkSync(project, join(home, "linked"));
    await folders.grant(join(home, "linked"));
    expect([folders.value, told]).toEqual([[project], 1]);
    expect(readFileSync(file, "utf8")).toBe(`${SEAL}${JSON.stringify([project])}`);
    const again = await restart();
    expect(again.view()).toEqual({ value: [project], kept: true, said: null,
                                   folders: [{ folder: project, said: null }] });
    // Gone since: still granted, and said, so the owner sees why runs go without it.
    rmSync(project, { recursive: true });
    expect(again.view().folders).toEqual([{ folder: project,
                                            said: "It is not on this computer now." }]);
    await again.withdraw(project);
    expect([again.value, existsSync(file)]).toEqual([null, false]);
  });

  it.each([["home/gone", "It is not on this computer now."],
           ["data/TinyAssets", OWN], ["data/TinyAssets/app", OWN], ["install", OWN],
           ["home", HOME], [".", HOME]])(
    "refuses a pick of %s, its words said, and nothing changes", async (picked, why) => {
      const folders = await restart();
      await folders.grant(project);
      let told = 0;
      folders.on("changed", () => { told += 1; });
      const refused = folders.grant(join(disk, picked));
      await expect(refused).rejects.toThrow(GrantRefused);
      await expect(refused).rejects.toThrow(why);
      expect([folders.value, told]).toEqual([[project], 0]);
    });

  it.each(["\"/a\"", "[\"relative\"]", "[\"/a\",\"/a\"]", "three", ""])(
    "refuses a kept %j at the start, says so, and grants none", async (kept) => {
      writeFileSync(file, `${SEAL}${kept}`);
      const folders = await restart();
      expect(folders.view()).toEqual({ value: null, kept: true, said: REFUSED, folders: [] });
    });

  it("forgets kept folders the keychain cannot open, says so, and grants none", async () => {
    writeFileSync(file, "not a seal");
    expect((await restart()).view()).toEqual({ value: null, kept: true, said: FORGOTTEN,
                                               folders: [] });
    expect(existsSync(file)).toBe(false);
  });

  it("holds grants until the app quits where no keychain keeps them, and says so", async () => {
    keychain.available = false;
    const folders = await restart();
    await folders.grant(project);
    expect(folders.view()).toEqual({ value: [project], kept: false, said: null,
                                     folders: [{ folder: project, said: null }] });
    expect(existsSync(file)).toBe(false);
  });

  it("stands off at the protected install's helper's refusal, said in its words, its grants " +
     "listed, each withdrawable", async () => {
    const folders = await restart();
    await folders.grant(project);
    folders.refused("the helper does not know that request");
    const said = helperRefused("the helper does not know that request");
    expect(folders.view()).toEqual({ value: null, kept: true, said,
                                     folders: [{ folder: project, said: null }] });
    await folders.withdraw(project);
    expect(folders.view()).toEqual({ value: null, kept: true, said: null, folders: [] });
    expect((await restart()).value).toBeNull();
  });

  it("keeps the grants a helper's refusal stood off: a grant after it joins them", async () => {
    const [a, b, c] = [join(home, "a"), join(home, "b"), join(home, "c")];
    for (const folder of [a, b, c]) {
      mkdirSync(folder);
    }
    const folders = await restart();
    await folders.grant(a);
    await folders.grant(b);
    folders.refused("the helper does not know that request");
    await folders.grant(c);
    expect(folders.value).toEqual([a, b, c]);
    expect((await restart()).value).toEqual([a, b, c]);
  });
});
