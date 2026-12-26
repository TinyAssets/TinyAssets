/**
 * The protected install's helper (`helper/helper.ts`) as this test's own user, at a socket in
 * a temporary folder: its `capacity` request takes the owner's runs at once only as the app
 * holds it, off or a whole number from 1 to `RUNS_CEILING`, and refuses any other, saying
 * why; its `folders` request takes the folders the owner grants only as the app holds them,
 * none or absolute paths, each once, and refuses any other, saying why; its status says how
 * many runs its runner holds, and that runner's engines and last
 * sign-in report, none while none runs; and an owner's sign-in ask names an engine this
 * computer knows (a code, text), or is refused, and is refused while no runner of theirs runs;
 * and its status says the install's last proof, taken afresh at a runner's start, not at a
 * status; and, given a check of each client (a Mac's Developer ID install's, `peer.ts`), it
 * hands that check the connection itself and serves only one it passes, closing any other
 * unanswered, runs at most `CLIENT_CHECKS` of a user's at once, closing more unchecked, and
 * kills a check still running at `PEER_CHECK_MS`, closing its connection, and says a check
 * that crashed ended by its signal, not by the deadline. That its runner
 * is opened with it, that the count, the rows and the report are its runner's word, and that
 * each ask reaches the asking user's own runner alone, are the root trials'
 * (`test/root-trials.ts`), since only root starts one from a proven install.
 */
import {
  chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RUNS_CEILING } from "../../contract/src/control.ts";
import { CLIENT_CHECKS, Helper } from "../helper/helper.ts";
import { helperSocket } from "../helper/paths.ts";
import { PEER_CHECK_MS, signedClient } from "../helper/peer.ts";

const UID = process.getuid!();
let dir = "";
let helper: Helper;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "ta-helper-"));
  mkdirSync(join(dir, "state", "users", String(UID)), { recursive: true });
  helper = new Helper({ root: join(dir, "root"), state: join(dir, "state"), run: join(dir, "run"),
                        account: (uid) => uid === UID ? { uid, gid: process.getgid!(), home: dir,
                                                          name: "owner" } : null });
  await helper.listen();
});
afterEach(async () => {
  await helper.close();
  rmSync(dir, { recursive: true, force: true });
});

/**
 * One request to the helper at this user's socket (in `run`), answered; null where the helper
 * closed it unanswered.
 */
async function ask(request: Record<string, unknown>, run = join(dir, "run")):
    Promise<Record<string, unknown>> {
  const socket = createConnection(helperSocket(run, UID));
  socket.setEncoding("utf8");
  socket.write(`${JSON.stringify({ id: 1, ...request })}\n`);
  let heard = "";
  try {
    for await (const chunk of socket) {
      heard += chunk as string;
      if (heard.includes("\n")) {
        break;
      }
    }
  } catch (error) {
    // Closed with the request unread: unanswered.
    if (!["ECONNRESET", "EPIPE"].includes((error as NodeJS.ErrnoException).code ?? "")) {
      throw error;
    }
  }
  socket.destroy();
  return (heard === "" ? null : JSON.parse(heard)) as Record<string, unknown>;
}

describe("the helper's runs at once", () => {
  it.each([null, 1, 12, RUNS_CEILING])("takes %s", async (capacity) => {
    expect(await ask({ op: "capacity", capacity })).toEqual({ id: 1, ok: true });
  });

  it.each([0, RUNS_CEILING + 1, 2.5, -1, "3", undefined])(
    "refuses %s, saying why", async (capacity) => {
      expect(await ask({ op: "capacity", capacity })).toEqual({
        id: 1, ok: false,
        said: `runs at once is off, or a whole number from 1 to ${RUNS_CEILING}` });
    });
});

describe("the helper's granted folders", () => {
  it.each([null, [], ["/Users/me/project"], ["/Users/me/project", "/Volumes/Disk/x"]])(
    "takes %j", async (folders) => {
      expect(await ask({ op: "folders", folders })).toEqual({ id: 1, ok: true });
    });

  it.each([["relative"], ["/a", "/a"], ["/a\0b"], [1], "/a", undefined])(
    "refuses %j, saying why", async (folders) => {
      expect(await ask({ op: "folders", folders })).toEqual({
        id: 1, ok: false, said: "the granted folders are none, or absolute paths, each once" });
    });
});

describe("the helper's status", () => {
  it("says how many runs its runner holds: none while none runs", async () => {
    const said = await ask({ op: "status" });
    expect(said).toMatchObject({ id: 1, ok: true, status: { runner: false, runs: 0,
                                                            engines: null, signin: null } });
  });

  it("says the install's last proof, taken afresh at a runner's start, not at a status",
     async () => {
       const install = async () =>
         ((await ask({ op: "status" }))["status"] as { install: { state: string } }).install.state;
       expect(await install()).toBe("missing");
       // An install appears, in a folder not root's alone: proven now, it would be `tampered`.
       mkdirSync(join(dir, "root"));
       expect(await install()).toBe("missing");
       writeFileSync(join(dir, "state", "users", String(UID), "device.json"), JSON.stringify(
         { device_key: "a-test-key", device_id: "dev_test", name: "test", claimed_at: 1 }));
       expect(await ask({ op: "run" })).toMatchObject({ ok: false,
                                                        said: expect.stringMatching(/tampered/) });
       expect(await install()).toBe("tampered");
     });
});

describe("the helper's sign-in asks", () => {
  it.each([{ op: "login", engine: "claude-code" }, { op: "logout", engine: "codex" },
           { op: "code", engine: "claude-code", code: "a-test-code" }, { op: "cancel-login" }])(
    "refuses $op while no runner of the user's runs", async (request) => {
      expect(await ask(request)).toEqual({ id: 1, ok: false,
                                           said: "no runner of yours runs here now" });
    });

  it.each([{ op: "login" }, { op: "login", engine: "no-such-engine" }, { op: "logout", engine: 3 },
           { op: "code", engine: "claude-code" }, { op: "code", engine: "claude-code", code: 7 }])(
    "refuses %o, saying why", async (request) => {
      expect(await ask(request)).toEqual({
        id: 1, ok: false,
        said: "a sign-in's ask names an engine this computer knows, and a code is text" });
    });
});

describe("the helper's check of each client", () => {
  it("hands the check the connection itself, and serves only one it passes", async () => {
    // The service's tool stood in for: it passes a peer at descriptor 3, a socket, only under
    // the requirement `the-app`; else it says why, as `build/service.m` does.
    const tool = join(dir, "tinyassets-service");
    writeFileSync(tool, '#!/bin/sh\n[ "$1" = peer ] && [ -S /dev/fd/3 ] && ' +
      '[ "$2" = the-app ] && exit 0\necho "the peer is not the app" >&2\nexit 1\n');
    chmodSync(tool, 0o755);
    for (const [requirement, answered] of [["the-app", true], ["another-team", false]] as const) {
      const run = join(dir, `run-${requirement}`);
      const checked = new Helper({ root: join(dir, "root"), state: join(dir, "state"), run,
                                   account: (uid) => uid === UID
                                     ? { uid, gid: process.getgid!(), home: dir, name: "owner" }
                                     : null,
                                   client: signedClient(tool, requirement) });
      await checked.listen();
      try {
        const said = await ask({ op: "capacity", capacity: 1 }, run);
        expect(said, requirement).toEqual(answered ? { id: 1, ok: true } : null);
      } finally {
        await checked.close();
      }
    }
    // A tool that does not run refuses too.
    const run = join(dir, "run-missing");
    const missing = new Helper({ root: join(dir, "root"), state: join(dir, "state"), run,
                                 account: (uid) => uid === UID
                                   ? { uid, gid: process.getgid!(), home: dir, name: "owner" }
                                   : null,
                                 client: signedClient(join(dir, "no-such-tool"), "the-app") });
    await missing.listen();
    try {
      expect(await ask({ op: "status" }, run)).toBeNull();
    } finally {
      await missing.close();
    }
  });

  it("refuses a client whose check crashes, saying the signal it ended by", async () => {
    const tool = join(dir, "tinyassets-service");
    writeFileSync(tool, "#!/bin/sh\nkill -SEGV $$\n");
    chmodSync(tool, 0o755);
    const run = join(dir, "run-crash");
    const checked = new Helper({ root: join(dir, "root"), state: join(dir, "state"), run,
                                 account: (uid) => uid === UID
                                   ? { uid, gid: process.getgid!(), home: dir, name: "owner" }
                                   : null,
                                 client: signedClient(tool, "the-app") });
    await checked.listen();
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await ask({ op: "status" }, run)).toBeNull();
      expect(said.mock.calls.map(([line]) => String(line)))
        .toEqual([`user ${UID}'s socket closed a client its check refused: ${tool} peer ended ` +
                  "by SIGSEGV"]);
    } finally {
      said.mockRestore();
      await checked.close();
    }
  });

  it("runs a few checks of a user's at once, and kills one that does not answer in time",
     async () => {
    // The tool stood in for says each start, then hangs while `hang` is there, else passes.
    const tool = join(dir, "tinyassets-service");
    const started = join(dir, "started");
    const hang = join(dir, "hang");
    writeFileSync(tool, `#!/bin/sh\necho $$ >> '${started}'\n` +
      `[ -e '${hang}' ] && exec sleep 600\nexit 0\n`);
    chmodSync(tool, 0o755);
    writeFileSync(hang, "");
    const run = join(dir, "run-many");
    const checked = new Helper({ root: join(dir, "root"), state: join(dir, "state"), run,
                                 account: (uid) => uid === UID
                                   ? { uid, gid: process.getgid!(), home: dir, name: "owner" }
                                   : null,
                                 client: signedClient(tool, "the-app") });
    await checked.listen();
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const closed = await Promise.all(Array.from({ length: 20 },
                                                  () => ask({ op: "status" }, run)));
      expect(closed).toEqual(Array(20).fill(null));
      // How each closed, by the helper's own record: unchecked at once, or its check killed at
      // the deadline.
      const why = said.mock.calls.map(([line]) => String(line));
      expect(why.filter((line) => line.includes("closed a client unchecked")))
        .toHaveLength(20 - CLIENT_CHECKS);
      expect(why.filter((line) =>
        line.includes(`did not answer within ${PEER_CHECK_MS} ms (SIGKILL)`)))
        .toHaveLength(CLIENT_CHECKS);
      const pids = readFileSync(started, "utf8").trim().split("\n").map(Number);
      expect(pids).toHaveLength(CLIENT_CHECKS);
      for (const pid of pids) {
        expect(() => process.kill(pid, 0), `the check ${pid}`).toThrow(/ESRCH/);
      }
      // Their places are free again: a check that passes is served.
      rmSync(hang);
      expect(await ask({ op: "capacity", capacity: 1 }, run)).toEqual({ id: 1, ok: true });
    } finally {
      said.mockRestore();
      await checked.close();
    }
  });
});
