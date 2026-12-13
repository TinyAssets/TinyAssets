/**
 * The owner's runs at once as the app keeps it (`app/capacity.ts`), in a temporary `userData`,
 * the keychain a stand-in for Electron's `safeStorage` (as `test/keychain.cjs`): off where
 * none is kept; kept across a restart, and off as no file; a value off the range refused where
 * it is set, changing nothing; a kept value off the range, or one the keychain cannot open,
 * refused and said at the start, so none is sent, never clamped; where no keychain keeps
 * it, held until the app quits, and said so; and one the protected install's helper refuses
 * (`app/store.ts`, a stand-in helper on its socket), at the app's connect or at a change,
 * said the same way and standing off, the helper told off too. That store also reads how many
 * runs the helper's runner holds from its status, and no count from an older helper's; and
 * none once the helper stops that runner, at a forget or once its socket closes, so keep awake
 * (`app/awake.ts`) lets go; once that socket closes, every ask refused by name, never left
 * waiting, until the store connects again on its own and hands the helper the owner's runs at
 * once, the folders they grant and the session again, the start's read of the device waiting
 * for it; a first connection closed before it attaches tried again the same way, the start
 * waiting, up to its bound, past which it fails by name, the store trying no more; a runs at
 * once set while a connection attaches handed on it; the folders the owner grants handed at
 * the connect and at each change, and an older helper's refusal of them said and standing off;
 * and the system's wake relayed to the helper's link. That store is the window's engines too
 * where the helper runs the runner (`app/engines.ts`): each sign-in ask relayed to the helper
 * of its own fields alone, and no install; the runner's engines and last sign-in report read
 * from its status, each change told, none once the helper stops that runner, and a waiting
 * sign-in's page opened only as its record pins it. The links' backoff (`runner/link.ts` `retryIn`), which that store waits by, is
 * bounded.
 */
import { EventEmitter } from "node:events";
import {
  existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { until } from "../../ci/wait.ts";
import { RUNS_CEILING } from "../../contract/src/control.ts";

/** The stand-in keychain's seal: plain text after a mark, which alone opens. */
const SEAL = "test-keychain:";
const keychain = { available: true };
/** Each hold of this computer awake, started and stopped, as `app/awake.ts` asks it. */
const holds: unknown[][] = [];
let nextHold = 1;
/** The system's wake as the app hears it (`powerMonitor`'s `resume`), a test's to say. */
const power = new EventEmitter();
vi.mock("electron", () => ({
  powerMonitor: power,
  powerSaveBlocker: {
    start: (kind: string) => {
      holds.push(["start", kind]);
      return nextHold++;
    },
    stop: (id: number) => {
      holds.push(["stop", id]);
    },
  },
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

/** Where the stand-in helper listens: this system's own run folder, a test's here. */
const helperRun = { at: "" };
vi.mock("../install/system.ts", async (real) => ({
  ...await real<typeof import("../install/system.ts")>(),
  systemOf: () => ({ run: helperRun.at }),
}));

const { FORGOTTEN, helperRefused, REFUSED, RunsAtOnce } = await import("../app/capacity.ts");
const { HelperGone, HelperSilent, HelperStore, START_MS } = await import("../app/store.ts");
const { KeepAwake } = await import("../app/awake.ts");
const { Folders, helperRefused: foldersRefused } = await import("../app/folders.ts");
const { ownPaths } = await import("./folders.ts");
const { retryIn } = await import("./link.ts");
const { served } = await import("../../sources/src/served.ts");

let userData = "";
let file = "";
beforeEach(() => {
  keychain.available = true;
  userData = mkdtempSync(join(tmpdir(), "ta-capacity-"));
  file = join(userData, "capacity.bin");
});
afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
});

/** The app started again on the same `userData`: its runs at once as it reads it back. */
const restart = () => RunsAtOnce.open(file);
/** The folders the owner grants, as the app reads them back on the same `userData`. */
const grants = () => Folders.open(join(userData, "folders.bin"), ownPaths([userData]));

describe("the owner's runs at once", () => {
  it("is off where none is kept, so each runner is handed no limit", async () => {
    const runs = await restart();
    expect(runs.value).toBeNull();
    expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true, said: null });
  });

  it("is kept across a restart, and off as no file at all", async () => {
    const runs = await restart();
    let told = 0;
    runs.on("changed", () => { told += 1; });
    await runs.set(3);
    expect([runs.value, told]).toEqual([3, 1]);
    expect(readFileSync(file, "utf8")).toBe(`${SEAL}3`);
    expect((await restart()).view()).toEqual({ value: 3, most: RUNS_CEILING, kept: true,
                                               said: null });
    await runs.set(RUNS_CEILING);
    expect((await restart()).value).toBe(RUNS_CEILING);
    await runs.set(null);
    expect([runs.value, told, existsSync(file)]).toEqual([null, 3, false]);
    expect((await restart()).value).toBeNull();
  });

  it.each([0, RUNS_CEILING + 1, 2.5, -1, "3", undefined, Number.NaN])(
    "refuses %s where it is set, and nothing changes", async (value) => {
      const runs = await restart();
      await runs.set(4);
      let told = 0;
      runs.on("changed", () => { told += 1; });
      await expect(runs.set(value)).rejects.toThrow(
        `runs at once is off, or a whole number from 1 to ${RUNS_CEILING}`);
      expect([runs.value, told, readFileSync(file, "utf8")]).toEqual([4, 0, `${SEAL}4`]);
    });

  it.each(["0", String(RUNS_CEILING + 1), "2.5", "-3", "\"3\"", "three", ""])(
    "refuses a kept %j at the start, says so, and sends none: never clamped", async (kept) => {
      writeFileSync(file, `${SEAL}${kept}`);
      const runs = await restart();
      expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                    said: REFUSED });
      // Left as it was, so each start says so until the owner sets one again.
      expect(readFileSync(file, "utf8")).toBe(`${SEAL}${kept}`);
      await runs.set(2);
      expect(runs.view().said).toBeNull();
      expect((await restart()).value).toBe(2);
    });

  it("forgets a kept value the keychain cannot open, says so, and sends none", async () => {
    writeFileSync(file, "not a seal");
    const runs = await restart();
    expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                  said: FORGOTTEN });
    expect(existsSync(file)).toBe(false);
  });

  it("holds a value until the app quits where no keychain keeps it, and says so", async () => {
    keychain.available = false;
    const runs = await restart();
    await runs.set(6);
    expect(runs.view()).toEqual({ value: 6, most: RUNS_CEILING, kept: false, said: null });
    expect(existsSync(file)).toBe(false);
  });
});

describe("the protected install's helper, as the app's store reads it", () => {
  /**
   * The helper's answer to its `capacity` op of `value`, a test's; null holds it back until the
   * next op is asked, and answered just before that op's.
   */
  let answer: (value: unknown) => Record<string, unknown> | null;
  /** The helper's answer to its `folders` op of `value`, a test's: taken, unless set. */
  let answerFolders: (value: unknown) => Record<string, unknown>;
  /** Each op the helper was asked, in order, with its fields' values. */
  let asked: unknown[][];
  /** The helper's status, a test's: an older helper's, with no count of runs, unless set. */
  let status: Record<string, unknown>;
  /**
   * What the helper does at its next ask of `op` but `capacity`, once, a test's: `drop` closes
   * the socket unanswered (the helper restarting), `hold` keeps its answer until `release`.
   */
  let next: { op: string; then: "drop" | "hold" } | null;
  let release: () => void;
  let server: Server;
  const sockets: Socket[] = [];
  /** Each store a test connected, closed after it, so none connects again past its test. */
  const stores: { close(): void }[] = [];
  /** Where the stand-in helper listens. */
  const socketPath = () => join(userData, `${process.getuid!()}.sock`);
  async function connect(runs: Parameters<typeof HelperStore.connect>[0],
                         folders?: Parameters<typeof HelperStore.connect>[1]) {
    const store = await HelperStore.connect(runs, folders ?? await grants());
    stores.push(store!);
    return store;
  }
  beforeEach(async () => {
    asked = [];
    answerFolders = () => ({ ok: true });
    status = { paired: null };
    next = null;
    helperRun.at = userData;
    server = createServer((socket) => {
      sockets.push(socket);
      let buffered = "";
      let held = "";
      socket.on("data", (chunk) => {
        buffered += chunk.toString("utf8");
        for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
          const ask = JSON.parse(buffered.slice(0, at)) as { id: number; op: string;
                                                             capacity?: unknown;
                                                             folders?: unknown };
          buffered = buffered.slice(at + 1);
          const { id: _, op, ...fields } = ask;
          asked.push([op, ...Object.values(fields)]);
          if (next?.op === ask.op) {
            const { then } = next;
            next = null;
            if (then === "drop") {
              socket.destroy();
              return;
            }
            const reply = `${JSON.stringify({ id: ask.id, ok: true, status })}\n`;
            release = () => socket.write(reply);
            continue;
          }
          const said = ask.op === "capacity" ? answer(ask.capacity)
            : ask.op === "folders" ? answerFolders(ask.folders) : { ok: true, status };
          if (said === null) {
            held = `${JSON.stringify({ id: ask.id, ok: false, said: "past 5" })}\n`;
            continue;
          }
          socket.write(`${held}${JSON.stringify({ id: ask.id, ...said })}\n`);
          held = "";
        }
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(socketPath(), resolve);
    });
  });
  afterEach(async () => {
    vi.useRealTimers();
    for (const store of stores.splice(0)) {
      store.close();
    }
    for (const socket of sockets.splice(0)) {
      socket.destroy();
    }
    await new Promise((resolve) => server.close(resolve));
  });

  /** The ops the helper was asked once `count` were. */
  async function heard(count: number): Promise<unknown[][]> {
    await until(`the helper's ask number ${count}`, () => asked.length >= count);
    return asked;
  }

  it("says a limit an older helper refuses at the app's connect, before its runner runs, " +
     "and stands off, the helper told off", async () => {
    // A helper from before the op: it knows no such request.
    answer = () => ({ ok: false, said: "the helper does not know that request" });
    await (await restart()).set(3);
    const runs = await restart();
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = await connect(runs);
    expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                  said: helperRefused("the helper does not know that request") });
    expect(await heard(5)).toEqual([["status"], ["capacity", 3], ["capacity", null],
                                    ["folders", null], ["run"]]);
    store!.close();
    said.mockRestore();
    // The owner's kept value stays theirs.
    expect((await restart()).value).toBe(3);
  });

  it("says a limit the helper refuses at a change, and stands off, the helper told off",
     async () => {
       // A helper of another range, refusing past 5.
       answer = (value) => typeof value === "number" && value > 5
         ? { ok: false, said: "runs at once is off, or a whole number from 1 to 5" }
         : { ok: true };
       const runs = await restart();
       const store = await connect(runs);
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       await runs.set(7);
       expect(await heard(6)).toEqual([["status"], ["capacity", null], ["folders", null],
                                       ["run"], ["capacity", 7], ["capacity", null]]);
       expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                     said: helperRefused("runs at once is off, or a whole " +
                                                         "number from 1 to 5") });
       store!.close();
       said.mockRestore();
     });

  it("hands the helper the folders the owner grants at the app's connect and at each change",
     async () => {
       answer = () => ({ ok: true });
       const granted = realpathSync.native(mkdtempSync(join(tmpdir(), "ta-granted-")));
       try {
         const folders = await grants();
         await folders.grant(granted);
         const store = await connect(await restart(), folders);
         await folders.withdraw(granted);
         expect(await heard(5)).toEqual([["status"], ["capacity", null], ["folders", [granted]],
                                         ["run"], ["folders", null]]);
         store!.close();
       } finally {
         rmSync(granted, { recursive: true, force: true });
       }
     });

  it("says folders an older helper refuses at the app's connect, before its runner runs, and " +
     "stands off, the helper handed none and the grant listed", async () => {
       answer = () => ({ ok: true });
       // A helper from before the op: it knows no such request, whatever its value.
       answerFolders = () => ({ ok: false, said: "the helper does not know that request" });
       const granted = realpathSync.native(mkdtempSync(join(tmpdir(), "ta-granted-")));
       try {
         await (await grants()).grant(granted);
         const folders = await grants();
         const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
         const store = await connect(await restart(), folders);
         const refused = foldersRefused("the helper does not know that request");
         expect(folders.view()).toEqual({ value: null, kept: true, said: refused,
                                          folders: [{ folder: granted, said: null }] });
         expect(await heard(5)).toEqual([["status"], ["capacity", null], ["folders", [granted]],
                                         ["folders", null], ["run"]]);
         store!.close();
         said.mockRestore();
       } finally {
         rmSync(granted, { recursive: true, force: true });
       }
     });

  it("only logs an older helper's refusal of no folder granted, the setting unchanged",
     async () => {
       answer = () => ({ ok: true });
       answerFolders = () => ({ ok: false, said: "the helper does not know that request" });
       const folders = await grants();
       const before = folders.view();
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       const store = await connect(await restart(), folders);
       expect(await heard(4)).toEqual([["status"], ["capacity", null], ["folders", null],
                                       ["run"]]);
       expect(said.mock.calls.map(([line]) => String(line))).toEqual([
         "the protected copy's helper refused the folders granted: the helper does not know " +
         "that request"]);
       expect(folders.view()).toEqual(before);
       store!.close();
       said.mockRestore();
     });

  it("keeps a later limit the helper took when an earlier one's refusal comes after it",
     async () => {
       // A helper refusing past 5, its refusal of 7 answered only once 3 is asked.
       answer = (value) => typeof value === "number" && value > 5 ? null : { ok: true };
       const runs = await restart();
       const store = await connect(runs);
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       await runs.set(7);
       await heard(5);
       await runs.set(3);
       expect(await heard(6)).toEqual([["status"], ["capacity", null], ["folders", null],
                                       ["run"], ["capacity", 7], ["capacity", 3]]);
       // The refusal of 7 read, and said in the log alone.
       await until("the refusal of 7 in the log", () => said.mock.calls.length > 0);
       expect(runs.view()).toEqual({ value: 3, most: RUNS_CEILING, kept: true, said: null });
       expect(asked).toHaveLength(6);
       store!.close();
       said.mockRestore();
     });

  it("reads how many runs the helper's runner holds from its status, and no count at all, " +
     "never 0, from an older helper's that does not say", async () => {
       answer = () => ({ ok: true });
       const store = await connect(await restart());
       expect(store!.live).toBeNull();
       let told = 0;
       store!.on("changed", () => told++);
       status = { paired: null, runs: 2 };
       await store!.open();
       expect([store!.live, told]).toEqual([2, 1]);
       status = { paired: null, runs: 0 };
       await store!.open();
       expect([store!.live, told]).toEqual([0, 2]);
       status = { paired: null, runs: -1 };
       await store!.open();
       expect([store!.live, told]).toEqual([null, 3]);
       store!.close();
     });

  it("counts no run of the helper's runner once the helper stops it, at a forget and once its " +
     "socket closes, so keep awake lets go", async () => {
       answer = () => ({ ok: true });
       holds.length = 0;
       nextHold = 1;
       const store = (await connect(await restart()))!;
       const awake = await KeepAwake.open(join(userData, "awake.bin"), store);
       await awake.set(true);
       status = { paired: null, runs: 1 };
       await store.open();
       expect([store.live, awake.view().held]).toEqual([1, true]);
       // Unpaired, or removed in the owner's app: the helper stops its runner at the forget,
       // and the pairing's poll of its status ends.
       await store.forget();
       expect([store.live, awake.view().held]).toEqual([0, false]);
       await store.open();
       expect([store.live, awake.view().held]).toEqual([1, true]);
       // The helper gone, or restarted: it stops its runner once the app's socket closes, and
       // a restarted one's holds none.
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       status = { paired: null, runs: 0 };
       for (const socket of sockets) {
         socket.destroy();
       }
       await until("no run counted once the socket closed", () => store.live === 0);
       expect(awake.view().held).toBe(false);
       expect(holds).toEqual([["start", "prevent-app-suspension"], ["stop", 1],
                              ["start", "prevent-app-suspension"], ["stop", 2]]);
       awake.stop();
       said.mockRestore();
     });

  it("relays the owner's asks to the helper, each of its own fields alone, and says one that " +
     "does not reach it", async () => {
       answer = () => ({ ok: true });
       const store = (await connect(await restart()))!;
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       store.askRunner({ type: "login", engine: "claude-code" });
       store.askRunner({ type: "code", engine: "claude-code", code: "a-test-code" });
       store.askRunner({ type: "cancel-login" });
       store.askRunner({ type: "install", engine: "pi" });
       store.askRunner({ type: "logout", engine: "codex" });
       expect(await heard(9)).toEqual([["status"], ["capacity", null], ["folders", null],
                                       ["run"], ["login", "claude-code"],
                                       ["code", "claude-code", "a-test-code"], ["cancel-login"],
                                       ["install", "pi"], ["logout", "codex"]]);
       expect(said).not.toHaveBeenCalled();
       // Closed, the store refuses an ask at once, before its socket's close is heard.
       store.close();
       const refused = store.ask("status").then(() => "answered", () => "refused");
       const before = new Promise((resolve) => setImmediate(() => resolve("socket not closed")));
       expect(await Promise.race([refused, before])).toBe("refused");
       const told = new Promise<string>((resolve) => {
         said.mockImplementation((line: unknown) => resolve(String(line)));
       });
       store.askRunner({ type: "logout", engine: "codex" });
       expect(await told).toBe(
         "the logout did not reach the protected copy's helper: the protected copy of " +
         "TinyAssets on this computer is not answering the app just now; it connects again on " +
         "its own");
       expect(said).toHaveBeenCalledTimes(1);
       said.mockRestore();
     });

  it("shows the helper's runner's engines and sign-in as its status says them, each change " +
     "told, none once the helper stops that runner, and opens only a waiting sign-in's page " +
     "held to its record", async () => {
       answer = () => ({ ok: true });
       const store = (await connect(await restart()))!;
       // An older helper's status says neither: none shown, and nothing installs here.
       expect([store.engines, store.signin, store.installs]).toEqual([null, null, false]);
       let told = 0;
       store.on("changed", () => told++);
       const rows = [{ engine: "claude-code", name: "Claude Code", version: "2.1.309",
                       signed_in: false, state: "installed" }];
       const login = served().get("claude-code")!.cli.login!.url;
       const page = `https://${login.hosts[0]}${login.path}?${new URLSearchParams({
         ...login.params as Record<string, string>, code_challenge: "c".repeat(43),
         state: "s".repeat(43) }).toString()}`;
       const report = { engine: "claude-code", state: "open", url: page, code: null,
                        accepts_code: true, reason: null };
       expect(() => store.signinPage()).toThrow(/no sign-in here shows/);
       status = { paired: null, runs: 0, engines: rows, signin: report };
       await store.open();
       expect([store.engines, store.signin, told]).toEqual([rows, report, 1]);
       expect(store.signinPage()).toBe(page);
       // The same status again: no change told.
       await store.open();
       expect(told).toBe(1);
       // Off its record's page, or no longer waiting: never opened.
       for (const shown of [{ url: page.replace("claude.com/cai", "claude.ai") },
                            { state: "signed_in" }, { engine: "pi" }]) {
         status = { paired: null, runs: 0, engines: rows, signin: { ...report, ...shown } };
         await store.open();
         expect(() => store.signinPage()).toThrow(/no sign-in here shows/);
       }
       expect(told).toBe(4);
       // The helper stops its runner at a forget: no engine or sign-in is shown.
       await store.forget();
       expect([store.engines, store.signin, told]).toEqual([null, null, 5]);
       store.close();
     });

  it("refuses an ask waiting at its socket's close, and every new one at once, by name, its " +
     "link offline, until it connects again on its own and hands the helper the owner's runs " +
     "at once as they are now and the session, then is answered", async () => {
       answer = () => ({ ok: true });
       const runs = await restart();
       const store = (await connect(runs))!;
       let told = 0;
       store.on("changed", () => told++);
       // A helper that holds its answer to the next limit, then goes, and takes no connection
       // until it is started again.
       answer = () => null;
       const waiting = store.ask("capacity", { capacity: 3 });
       await heard(5);
       // The link's poll of the status run by the test, on its fake clock.
       vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
       const link = store.link();
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       // Each try again at once (`retryIn`, its jitter 0), so the test waits on no backoff.
       const random = vi.spyOn(Math, "random").mockReturnValue(0);
       const stopped = new Promise((resolve) => server.close(resolve));
       for (const socket of sockets.splice(0)) {
         socket.destroy();
       }
       await stopped;
       await expect(waiting).rejects.toThrow(HelperGone);
       await expect(store.ask("status")).rejects.toThrow(HelperGone);
       // The device as the app's start reads it waits for the next connection instead.
       const reopened = store.open();
       expect(asked).toHaveLength(5);
       // Its link, read from its status, is offline in that refusal's words.
       const state = new Promise((resolve) => link.once("state", resolve));
       vi.runOnlyPendingTimers();
       expect(await state).toEqual({ kind: "offline", said: new HelperGone().message });
       expect(said).toHaveBeenCalledWith("the protected copy's helper closed the app's " +
                                         `connection: ${new HelperGone().message}`);
       // A later limit is refused the same way, and said in the log, not left waiting.
       await runs.set(2);
       const lines = () => said.mock.calls.map(([line]) => String(line));
       await until("the later limit's refusal in the log", () => lines().includes(
         "the protected copy's helper was not handed the runs at once: " +
         new HelperGone().message));
       // Tried again while no helper takes it, and said so.
       const tried = "the protected copy's helper did not take the app's connection";
       await until("a try that found no helper in the log",
                   () => lines().some((line) => line.startsWith(tried)));
       // The helper started again, its runner holding a run: the store connects to it.
       answer = () => ({ ok: true });
       status = { paired: null, runs: 1 };
       rmSync(socketPath(), { force: true });
       await new Promise<void>((resolve) => {
         server.listen(socketPath(), resolve);
       });
       expect((await heard(9)).slice(5, 9)).toEqual([["status"], ["capacity", 2],
                                                    ["folders", null], ["run"]]);
       await until("a status the helper answered",
                   () => store.ask("status").then(() => true, () => false));
       expect(await reopened).toBeNull();
       // Its count read anew: 0 at the close, then the new runner's.
       expect([store.live, told]).toEqual([1, 2]);
       // Each try that found no helper said once in the log, however many there were.
       expect(lines().filter((line) => line.startsWith(tried))).toHaveLength(1);
       link.close();
       random.mockRestore();
       said.mockRestore();
     });

  it("connects again on its own when the helper closes its first connection before it " +
     "attaches, the app's start waiting for it, never ended by it", async () => {
       answer = () => ({ ok: true });
       // The helper restarting as the app starts: the first connection closes unanswered.
       next = { op: "status", then: "drop" };
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       const random = vi.spyOn(Math, "random").mockReturnValue(0);
       const store = (await connect(await restart()))!;
       expect(asked).toEqual([["status"], ["status"], ["capacity", null], ["folders", null],
                              ["run"]]);
       expect(await store.open()).toBeNull();
       expect(said.mock.calls.map(([line]) => String(line))).toEqual([
         "the protected copy's helper did not take the app's connection, so it is tried again " +
         `later: ${new HelperGone().message}`]);
       random.mockRestore();
       said.mockRestore();
     });

  it("fails the app's start by name, promising no reconnect, once a helper that took its " +
     "connection has not answered by the start's bound", async () => {
       answer = () => ({ ok: true });
       // A helper that takes the connection, then never answers.
       next = { op: "status", then: "hold" };
       vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
       let settled = false;
       const starting = HelperStore.connect(await restart(), await grants());
       starting.then(() => { settled = true; }, () => { settled = true; });
       // The helper asked, and the start's bound set: read from the clock's own record.
       await until("the helper asked and the start's bound set",
                   () => vi.getTimerCount() > 0 && asked.length > 0);
       expect(asked).toEqual([["status"]]);
       await vi.advanceTimersByTimeAsync(START_MS - 1);
       expect(settled).toBe(false);
       await vi.advanceTimersByTimeAsync(1);
       await expect(starting).rejects.toThrow(HelperSilent);
       await expect(starting).rejects.toThrow("did not answer the app as it started: open " +
                                              "TinyAssets again");
       expect(vi.getTimerCount()).toBe(0);
     });

  it("fails the start's read of the device by name, and tries no more, once a helper lost " +
     "under it stays away past the start's bound", async () => {
       answer = () => ({ ok: true });
       const store = (await connect(await restart()))!;
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       const lines = () => said.mock.calls.map(([line]) => String(line));
       // Each try again at half its ceiling: 1 s, 2 s, 4 s ... on the test's clock.
       const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
       vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
       // The helper drops the attached connection and takes no other.
       const stopped = new Promise((resolve) => server.close(resolve));
       for (const socket of sockets.splice(0)) {
         socket.destroy();
       }
       await stopped;
       // The loss seen: a try again set.
       await until("the loss's try again set", () => vi.getTimerCount() === 1);
       // The start's read waits, its bound set beside that try.
       const reading = store.open();
       reading.catch(() => undefined);
       await vi.advanceTimersByTimeAsync(START_MS - 1);
       // The tries that fell before the bound found no helper, said so, and set the next.
       await until("the tries before the bound said, and the next set",
                   () => lines().some((line) => line.startsWith(
                     "the protected copy's helper did not take the app's connection")) &&
                     vi.getTimerCount() === 2);
       await vi.advanceTimersByTimeAsync(1);
       await expect(reading).rejects.toThrow(HelperSilent);
       // Closed at the bound: the next try is gone with it.
       expect(vi.getTimerCount()).toBe(0);
       random.mockRestore();
       said.mockRestore();
     });

  it("hands a runs at once set while a connection attaches on that connection", async () => {
       answer = () => ({ ok: true });
       next = { op: "run", then: "hold" };
       const runs = await restart();
       const connecting = connect(runs);
       expect(await heard(4)).toEqual([["status"], ["capacity", null], ["folders", null],
                                       ["run"]]);
       await runs.set(4);
       expect(await heard(5)).toEqual([["status"], ["capacity", null], ["folders", null],
                                       ["run"], ["capacity", 4]]);
       release();
       expect(await connecting).not.toBeNull();
     });

  it("asks the helper to open its link afresh at each wake of this computer, and not once that " +
     "link is closed", async () => {
       answer = () => ({ ok: true });
       const store = (await connect(await restart()))!;
       const link = store.link();
       power.emit("resume");
       expect(await heard(5)).toEqual([["status"], ["capacity", null], ["folders", null],
                                       ["run"], ["reattach"]]);
       link.close();
       power.emit("resume");
       await store.open();
       expect(asked).toEqual([["status"], ["capacity", null], ["folders", null], ["run"],
                              ["reattach"], ["status"]]);
     });
});

describe("the links' backoff", () => {
  it("waits a random part of a ceiling that doubles from 2 s with each failure, to 60 s at most",
     () => {
       const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
       expect([1, 2, 5, 6, 7, 1100].map(retryIn))
         .toEqual([1000, 2000, 16_000, 30_000, 30_000, 30_000]);
       random.mockReturnValue(0);
       expect(retryIn(3)).toBe(0);
       random.mockRestore();
     });
});
