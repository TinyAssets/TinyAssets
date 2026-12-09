/**
 * This computer's sync on a disk that holds two names as one entry, as a Mac's does (letter
 * case, and accents written as one code point or two): the owner's files are never changed by
 * the fold, nothing the device holds is lost to it, and each name the disk cannot hold is
 * reported at every sync-out until it can (`sandbox/runner/core/sync.ts`, `foldedOnto`). On
 * two APFS images made here with `hdiutil`, never the runner's own boot volume: one
 * case-insensitive (a Mac's usual disk) and one case-sensitive, which still folds accents.
 * Each is probed first, so a disk that does not fold as a Mac's does fails loudly and never
 * passes as one that does. Only macOS has them; elsewhere the sync behaves as it does on any
 * disk that never folds (`core/sync.test.ts`), and a Linux casefold folder is the recorded
 * limit (`docs/decisions/untangle-2026-11/device-case.md`).
 */
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync,
         writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { WORKSPACE } from "../../contract/src/paths.ts";
import { defaultSyncIgnore, SYNC_IGNORE } from "../../contract/src/sync-ignore.ts";
import { Outbox } from "../../sandbox/runner/core/frames.ts";
import { reportSync, syncIn, syncOut } from "../../sandbox/runner/core/sync.ts";
import { client, feedOf, type Files, LEASE, mirrorOf, nextVersion,
         place } from "../../sandbox/runner/test/sync-door.ts";

const UPPER = `${WORKSPACE}/Notes.md`;
const LOWER = `${WORKSPACE}/notes.md`;
/** One name in the two forms Unicode allows: `é` as one code point, and as `e` and its mark. */
const NFC = "café.md";
const NFD = "café.md";

function hdiutil(...args: string[]): void {
  const done = spawnSync("hdiutil", args, { encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`hdiutil ${args[0]} failed: ${done.stderr || String(done.error)}`);
  }
}

/**
 * An APFS image of `format`, made and attached for the describe's tests and detached after
 * them: where it is mounted. Each image is made in hooks of its own, since `hdiutil` takes a
 * few seconds to make and attach one: within one hook's budget (`ci/classes.ts`, never under
 * 10 s), which two in one hook would not leave room in.
 */
function image(format: "APFS" | "Case-sensitive APFS", foldsCase: boolean): () => string {
  let root = "";
  let mount = "";
  let attached = false;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fold-"));
    mount = join(root, "disk");
    mkdirSync(mount);
    const file = join(root, "disk.sparseimage");
    hdiutil("create", "-quiet", "-size", "32m", "-type", "SPARSE", "-fs", format,
            "-volname", "fold", file);
    hdiutil("attach", "-quiet", "-nobrowse", "-mountpoint", mount, file);
    attached = true;
    const probe = mkdtempSync(join(mount, "probe-"));
    writeFileSync(join(probe, "Fold"), "");
    writeFileSync(join(probe, NFC), "");
    const found = (name: string) =>
      lstatSync(join(probe, name), { throwIfNoEntry: false }) !== undefined;
    const folds = { case: found("fold"), accents: found(NFD) };
    if (folds.case !== foldsCase || !folds.accents) {
      throw new Error(`the ${format} image does not fold as a Mac's does: ${
        JSON.stringify(folds)}`);
    }
    rmSync(probe, { recursive: true });
  });
  afterAll(() => {
    if (attached) {
      hdiutil("detach", "-quiet", "-force", mount);
    }
    rmSync(root, { recursive: true, force: true });
  });
  return () => mount;
}

/** A path's entry in a report's or an event's `collided`: the name held, and the one kept. */
const held = (path: string, kept: string) => ({ path, kept });

/**
 * A device place on `disk` and the owner's `files` behind a stand-in door: its syncs (a
 * sync-in, then a sync-out, its report and its events), each sync's commit ops but the
 * sync-ignore's own write, and what the place holds.
 */
async function owner(disk: string, files: Files) {
  const { place: p, local } = place(disk);
  const feed = feedOf(files, []);
  let ops: { op: string; path: string }[] = [];
  let reset = false;
  const door = await client((name, body) => {
    if (name === "changes" && reset) {
      reset = false;
      return { status: 200, body: { changes: [], reset: true, cursor: Math.max(
        0, ...[...files.values()].map((file) => file.version)) } };
    }
    if (name === "commit") {
      ops.push(...(body["ops"] as { op: string; path: string }[])
        .filter((op) => op.path !== SYNC_IGNORE).map(({ op, path }) => ({ op, path })));
    }
    return feed(name, body);
  });
  const mirror = mirrorOf();
  return {
    local, files, mirror,
    syncIn: () => syncIn(door, p, mirror),
    /** The next sync-in reads the whole tree again, by listing (a reset). */
    resetNext: () => { reset = true; },
    sync: async () => {
      ops = [];
      await syncIn(door, p, mirror);
      const report = await syncOut(door, p, mirror, LEASE, []);
      const outbox = new Outbox();
      reportSync(outbox, report, 0);
      const events = outbox.peek().map((frame) => frame.event as { type: string })
        .filter((event) => event.type === "ta.sync_collided");
      return { report, events, ops };
    },
    /** A folder's names as the disk stores them, but the sync's own `.ta`. */
    names: (rel = "") => readdirSync(join(local, rel)).filter((name) => name !== ".ta").sort(),
    read: (rel: string) => readFileSync(join(local, rel), "utf8"),
  };
}

const owned = (entries: [string, string | null][]): Files =>
  new Map(entries.map(([path, text]) => [path, text === null
    ? { version: nextVersion(), text: null, kind: "dir" as const }
    : { version: nextVersion(), text }]));

// runs-in=platform-desktop-macos.yml:fold-disk
describe.skipIf(process.platform !== "darwin")(
  "a sync on a disk that folds names (needs a folding disk: macOS, proved by " +
  "platform-desktop-macos.yml fold-disk)", () => {
  describe("case-insensitive APFS", () => {
    const disk = image("APFS", true);
    /** The owner's `Notes.md` and `notes.md` (in that order), synced once. */
    const both = async () => {
      const o = await owner(disk(), owned([[UPPER, "upper"], [LOWER, "lower"]]));
      return { o, first: await o.sync() };
    };

    it("T1: two names differing in case keep the first, the second held and reported",
       async () => {
      const { o, first } = await both();
      expect([o.names(), o.read("Notes.md"), first.ops]).toEqual([["Notes.md"], "upper", []]);
      expect([first.report.collided, first.report.collided_count])
        .toEqual([[held(LOWER, UPPER)], 1]);
      expect(first.events).toEqual([{ type: "ta.sync_collided", count: 1,
                                      collided: [held(LOWER, UPPER)] }]);
    });

    it("T2: two names differing in accents' form do the same", async () => {
      const o = await owner(disk(), owned([[`${WORKSPACE}/${NFC}`, "one point"],
                                           [`${WORKSPACE}/${NFD}`, "two points"]]));
      const { report, ops } = await o.sync();
      expect([o.names(), o.read(NFC), ops, report.collided])
        .toEqual([[NFC], "one point", [],
                  [held(`${WORKSPACE}/${NFD}`, `${WORKSPACE}/${NFC}`)]]);
    });

    it("T3: a file under a folder name the disk folds is held, never written into the other",
       async () => {
      const o = await owner(disk(), owned([[`${WORKSPACE}/Docs`, null],
                                           [`${WORKSPACE}/Docs/a.md`, "a"],
                                           [`${WORKSPACE}/docs`, null],
                                           [`${WORKSPACE}/docs/b.md`, "b"]]));
      const { report, ops } = await o.sync();
      expect([o.names(), o.names("Docs"), ops, report.collided])
        .toEqual([["Docs"], ["a.md"], [], [held(`${WORKSPACE}/docs/b.md`, `${WORKSPACE}/Docs`)]]);
    });

    it("T4: a file folding onto the device's folder removes nothing of it", async () => {
      const o = await owner(disk(), owned([[`${WORKSPACE}/docs`, "the owner's docs"]]));
      mkdirSync(join(o.local, "Docs", "node_modules"), { recursive: true });
      writeFileSync(join(o.local, "Docs", "node_modules", "x.js"), "rebuilt");
      writeFileSync(join(o.local, "Docs", "f.md"), "the device's");
      for (let sync = 0; sync < 2; sync++) {
        const { report } = await o.sync();
        expect([o.read("Docs/node_modules/x.js"), o.read("Docs/f.md"), report.collided])
          .toEqual(["rebuilt", "the device's", [held(`${WORKSPACE}/docs`, `${WORKSPACE}/Docs`)]]);
      }
    });

    it("T5: a sync with no change reports the same hold again", async () => {
      const { o } = await both();
      const again = await o.sync();
      expect([again.ops, again.report.collided, again.events.length])
        .toEqual([[], [held(LOWER, UPPER)], 1]);
    });

    it("T6: the owner's change to the held name changes nothing here, and stays reported",
       async () => {
      const { o } = await both();
      o.files.set(LOWER, { version: nextVersion(), text: "lower, edited" });
      const { report, ops } = await o.sync();
      expect([o.names(), o.read("Notes.md"), ops, report.collided, report.conflicts,
              [...o.files.keys()].filter((path) => path.includes(".ta-conflict"))])
        .toEqual([["Notes.md"], "upper", [], [held(LOWER, UPPER)], [], []]);
    });

    it("T7: the owner's removal of the held name lets the hold go", async () => {
      const { o } = await both();
      o.files.set(LOWER, { version: nextVersion(), text: null });
      const { report, events, ops } = await o.sync();
      expect([o.names(), o.read("Notes.md"), ops, report.collided, report.collided_count,
              events]).toEqual([["Notes.md"], "upper", [], [], 0, []]);
    });

    it("T8: the kept entry removed here: its removal sent, and the held name taken",
       async () => {
      const { o } = await both();
      rmSync(join(o.local, "Notes.md"));
      const { report, ops } = await o.sync();
      expect([ops, o.names(), o.read("notes.md"), report.collided])
        .toEqual([[{ op: "remove", path: UPPER }], ["notes.md"], "lower", []]);
      // The owner's removal, fed back, is of a name the disk now holds as the other's.
      await o.syncIn();
      expect([o.names(), o.read("notes.md")]).toEqual([["notes.md"], "lower"]);
    });

    it("T9: a rename here in case alone is sent as one: the new name, the old one removed",
       async () => {
      const o = await owner(disk(), owned([[LOWER, "lower"]]));
      await o.sync();
      renameSync(join(o.local, "notes.md"), join(o.local, "Notes.md"));
      const { report, ops } = await o.sync();
      expect([ops, report.collided]).toEqual([[{ op: "write", path: UPPER },
                                               { op: "remove", path: LOWER }], []]);
      await o.syncIn();
      expect([o.names(), o.read("Notes.md"), o.files.get(UPPER)?.text, o.files.get(LOWER)?.text])
        .toEqual([["Notes.md"], "lower", "lower", null]);
    });

    it("T10: the owner's rename in case alone, written before its removal, ends renamed",
       async () => {
      const o = await owner(disk(), owned([[LOWER, "lower"]]));
      await o.sync();
      // As a sandbox's own `mv` lands: the write, then the removal, in one feed page.
      o.files.set(UPPER, { version: nextVersion(), text: "renamed" });
      o.files.set(LOWER, { version: nextVersion(), text: null });
      await o.syncIn();
      expect([o.names(), o.read("Notes.md")]).toEqual([["Notes.md"], "renamed"]);
      // The same, read whole by a reset.
      const r = await owner(disk(), owned([[LOWER, "lower"]]));
      await r.sync();
      r.files.set(UPPER, { version: nextVersion(), text: "renamed" });
      r.files.delete(LOWER);
      r.resetNext();
      const { report, ops } = await r.sync();
      expect([r.names(), r.read("Notes.md"), ops, report.collided])
        .toEqual([["Notes.md"], "renamed", [], []]);
    });

    it("T11: under a custom sync-ignore line, the kept file is never replaced; the other " +
       "held and reported, never as held back", async () => {
      const o = await owner(disk(), owned([[`${WORKSPACE}/private`, null],
                                           [`${WORKSPACE}/private/Notes.md`, "upper"],
                                           [`${WORKSPACE}/private/notes.md`, "lower"]]));
      mkdirSync(join(o.local, ".ta"));
      writeFileSync(join(o.local, ".ta", "sync-ignore"),
                    [...defaultSyncIgnore(), "private/", ""].join("\n"));
      for (let sync = 0; sync < 2; sync++) {
        const { report } = await o.sync();
        expect([o.names("private"), o.read("private/Notes.md"), report.collided,
                report.skipped])
          .toEqual([["Notes.md"], "upper", [held(`${WORKSPACE}/private/notes.md`,
                                                  `${WORKSPACE}/private/Notes.md`)], []]);
      }
    });
  });

  describe("case-sensitive APFS", () => {
    const disk = image("Case-sensitive APFS", false);

    it("T2: two names differing in accents' form hold one, two differing in case hold both",
       async () => {
      const o = await owner(disk(), owned([[UPPER, "upper"], [LOWER, "lower"],
                                           [`${WORKSPACE}/${NFC}`, "one point"],
                                           [`${WORKSPACE}/${NFD}`, "two points"]]));
      const { report, ops } = await o.sync();
      expect([o.names(), o.read("Notes.md"), o.read("notes.md"), o.read(NFC), ops,
              report.collided])
        .toEqual([["Notes.md", NFC, "notes.md"], "upper", "lower", "one point", [],
                  [held(`${WORKSPACE}/${NFD}`, `${WORKSPACE}/${NFC}`)]]);
    });
  });
});
