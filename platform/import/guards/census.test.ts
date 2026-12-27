/**
 * The census (slice 1) on an old-stack-shaped backup copy (`fixture.ts`): its exact counts,
 * that it holds no user content and writes nothing to the copy, rule 0's loud refusals,
 * the backup's own gate, and each owner's fit against the platform's own limits.
 */
import {
  appendFileSync, closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  renameSync, rmSync, symlinkSync, utimesSync, writeFileSync, writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { TIERS } from "../../ci/fixtures";
import { PLATFORM } from "../../ci/paths";
import { FILE_DEFAULTS } from "../../contract/src/file-defaults";
import { IMPORTED, portableName, unportable } from "../../contract/src/paths";
import { DEFAULT_IGNORES, ignoredBy } from "../../contract/src/sync-ignore";
import { buildTree } from "../build";
import { buildBundles, HELD } from "../bundle";
import { census } from "../census";
import { ERASURE_SOURCES } from "../erasure";
import { TAR_MEMBER_MAX } from "../tar";
import { newTree, walkUser } from "../survey";
import {
  ALICE, BAD_NAME, bigBytes, bindUniverse, BOB, BRANCH_VERSIONS, branchVersion, deletionJob, DORA,
  ERASED, ERASING,
  type Fixture, fixture, FOUNDER, keyOf, makeStore, NEWBIE, NEWBIE_UID, sha, sparse, unmergedStore,
} from "./fixture";

const made: Fixture[] = [];
function fresh(): Fixture {
  const f = fixture();
  made.push(f);
  return f;
}
afterEach(() => {
  for (const f of made.splice(0)) {
    rmSync(f.work, { recursive: true, force: true });
  }
});

/** Every node under `root` as lstat sees it, with each file's bytes' hash: the copy's state. */
function state(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: Buffer) => {
    for (const name of readdirSync(dir, { encoding: "buffer" }).sort(Buffer.compare)) {
      const path = Buffer.concat([dir, Buffer.from("/"), name]);
      const stat = lstatSync(path);
      const bytes = stat.isFile() ? sha(readFileSync(path)) : "";
      found.push(`${path.toString("hex")} ${stat.mode} ${stat.size} ${stat.mtimeMs} ${bytes}`);
      if (stat.isDirectory()) {
        walk(path);
      }
    }
  };
  walk(Buffer.from(root));
  return found;
}

/** The report's refused entries by level: `described`'s counts, its shapes summed. */
function unknownEntries(report: Record<string, unknown>): Record<string, number> {
  const found: Record<string, number> = {};
  for (const [key, n] of Object.entries(report["described"] as Record<string, number>)) {
    if (key.startsWith("unknown_entry ")) {
      const level = key.slice("unknown_entry ".length, key.indexOf(": "));
      found[level] = (found[level] ?? 0) + n;
    }
  }
  return found;
}

/** Before and after the commons' versions were published (`branchVersion`). */
const BEFORE = "2026-08-01T00:00:00Z";
const AFTER = "2026-10-01T00:00:00Z";

describe("the census", () => {
  it("counts the backup copy exactly, ready to import", () => {
    const f = fresh();
    const { report, ready } = census(f.copy, TIERS);
    expect(ready).toBe(true);
    expect(report["problems"]).toEqual({});
    expect(report["backup"]).toEqual({ pins: 4, verified: true });
    expect(report["owners"]).toEqual({
      identities: 16, imported: 4, erased: 1, erasure_pending: 11,
      admission: { admitted: 14, suspended: 1, erased: 1 },
      tier: { free: 2, paid: 2 }, with_customer: 2, with_subscription: 2, not_authkit: 0,
      with_volume: 6, no_volume: 0, never_ran: 1, centers: 4, retired_centers: 1, orphan_accounts: 0,
      orphan_rows: { admission: 0, plans: 0, volumes: 0, apps: 0, shared_rows: 0 },
    });
    // user_gone by principal; user_gone2 (erased admission) and user_gone3 by digest alone.
    expect(report["tombstones"]).toEqual({ by_principal: 1, digest_only: 2 });
    expect(report["files"]).toEqual({
      files: 10, dirs: 5, bytes: (report["files"] as { bytes: number }).bytes, inline_files: 9,
      largest: (report["files"] as { largest: number }).largest, links: 1, refused_names: 2,
      ignored: 2, ignored_trees: 1, specials: 1, hardlinks: 0, sqlite_in_user_files: 0,
      archived_stores: 8, owner_named: { root: 0, center: 0 },
    });
    expect((report["files"] as { largest: number }).largest).toBe(4 * 1024 * 1024 + 10);
    expect(report["rows"]).toEqual({ policies: 2, collection_rows: 2, body_bytes: 27 });
    // Alice's and the founder's old policies, and bob's and the new owner's none: no one set a
    // rule, so each gets the four old defaults that have a place, and not the four that have
    // none (d3 §N7); alice's egress asked.
    expect(report["policy"]).toEqual({ none: 2, never_set: 4, entries: 0, egress_ask: 1,
                                       rules_written: 16, not_carried: { no_act: 4, unseen: 12 } });
    expect(report["stores"]).toMatchObject({
      "account/policy.db/policy carry": 2, "account/policy.db/once_approvals drop": 1,
      "account/policy.db/receipts archive": 1, "account/conversations.db/collection_rows carry": 2,
      "account/message_ledger.db/* archive": 1, "sessions/steering.db drop, not read": 1,
      "center/.conversation_memory.db/conversation_turns archive": 2,
      "center/.conversation_memory.db/conversation_backfill drop": 1,
      "root/.runs.db/runs drop": 2, "root/.runs.db/branch_schedules archive": 1,
      "root/.tinyassets.db/branch_definitions archive": 1, "sessions/history.db/* archive": 1,
      "shared/.broker/state/owner-identities.db/owner_identities carry": 16,
      "shared/.broker/state/owner-identities.db/deletion_jobs drop": 1,
      "shared/.api-keys.sqlite3/api_keys drop": 2, "shared/.hook-owners.sqlite3/hook_owners drop": 1,
      "shared/.router-deleted-owners.sqlite3/deleted_owners carry": 2,
      "shared/.broker/state/owner-identities.db/owner_box_revocations drop": 2,
      "shared/.boxhost/boxhost.db/owner_destroys drop": 1,
      "shared/.erasure-ledger.sqlite3/events drop": 1,
      "shared/.workos-revocations.sqlite3/revocations drop": 2,
    });
  });

  it("reports counts only: no principal, no name an owner chose, no secret", () => {
    const f = fresh();
    const { report, table } = census(f.copy, TIERS);
    const text = JSON.stringify(report) + table;
    for (const secret of [ALICE, BOB, FOUNDER, "user_gone", "novel", "ch1", "big.bin", "chapter",
                          "sk-secret", "secret-user", "cus_alice", "sub_alice", "inside.md",
                          BAD_NAME.toString("latin1"), "dark night"]) {
      expect(text).not.toContain(secret);
    }
    expect(table).toContain(`${keyOf(ALICE)}\tfiles\t6`);
    expect(table).toContain(`${keyOf(BOB)}\tadmission\tsuspended,billing`);
  });

  it("never writes to the backup copy, its stores in WAL mode: not a census, not a bundle", () => {
    const f = fresh();
    // The fleet's, an account's and an image root's stores are in WAL mode, as the old
    // stack's were: opened by `mode=ro` alone, SQLite would make each one's -wal and -shm.
    for (const store of [join(f.work, "data", "_data", ".broker", "state", "owner-identities.db"),
                         join(f.account(ALICE), "policy.db"), join(f.tree(ALICE), ".tinyassets.db")]) {
      expect(readFileSync(store).subarray(18, 20)).toEqual(Buffer.from([2, 2]));
    }
    const before = state(f.work);
    census(f.copy, TIERS);
    expect(state(f.work)).toEqual(before);
    const out = mkdtempSync(join(tmpdir(), "ta-out-"));
    const priv = mkdtempSync(join(tmpdir(), "ta-priv-"));
    try {
      expect(buildBundles(f.copy, { out, private: priv, exclude: new Set([FOUNDER]),
                                    tiers: TIERS }).bundled).toBe(3);
      expect(state(f.work)).toEqual(before);
    } finally {
      rmSync(out, { recursive: true, force: true });
      rmSync(priv, { recursive: true, force: true });
    }
  });

  it("reports the owner's object's stored bytes, and its refusal past the tier's storage", () => {
    const f = fresh();
    const field = (table: string, name: string) =>
      new RegExp(`${keyOf(ALICE)}\\t${name}\\t(.+)`).exec(table)?.[1];
    const at = (bytes: number) =>
      census(f.copy, { ...TIERS, paid: { ...TIERS.paid, storage_bytes: bytes } }).table;
    const stored = Number(field(census(f.copy, TIERS).table, "stored"));
    // Alice's tier at her figure: she fits. A byte under: her object refuses a write.
    expect(at(stored)).not.toContain(`${keyOf(ALICE)}\tproblem over_storage`);
    const over = at(stored - 1);
    expect(over).toContain(`${keyOf(ALICE)}\tproblem over_storage`);
    const [written, writes] = field(over, "index_writes")!.split(" of ").map(Number);
    expect(written).toBeLessThan(writes!);
    expect(Number(field(over, "stored"))).toBeLessThan(stored);
  });
});

describe("rule 0", () => {
  it("refuses a table no rule names, by its schema name, and only that owner", () => {
    const f = fresh();
    const db = new DatabaseSync(join(f.tree(BOB), ".centers.db"));
    db.exec("CREATE TABLE mystery (x)");
    db.close();
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ unknown_table: 1 });
    expect(table).toContain(`${keyOf(BOB)}\tproblem unknown_table\troot/.centers.db/mystery`);
  });

  it("carries what an owner or their agent named at the image root or a center's top as their " +
     "files (`OWNER_NAMED`), counted by level, never named", () => {
    const f = fresh();
    const root = f.tree(BOB);
    writeFileSync(join(root, "main", "mystery-novel.txt"), "who wrote this");
    // A folder whose name is no center's: carried, and read for tombstones all the same.
    mkdirSync(join(root, "mystery drafts"));
    writeFileSync(join(root, "mystery drafts", "chapter-1.md"), "a dark night");
    writeFileSync(join(root, "mystery.txt"), "at the root");
    const { report, ready, table, fleet } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(ready).toBe(true);
    expect(report["files"]).toMatchObject({ owner_named: { root: 2, center: 1 } });
    expect(table).toContain(`${keyOf(BOB)}\towner_named_root\t2`);
    expect(table).toContain(`${keyOf(BOB)}\towner_named_center\t1`);
    const bob = fleet.owners.find((owner) => owner.principal === BOB)!;
    expect(bob.tree.carried.map((item) => item.path)).toEqual(expect.arrayContaining([
      `${IMPORTED}/main/mystery-novel.txt`, `${IMPORTED}/mystery drafts`,
      `${IMPORTED}/mystery drafts/chapter-1.md`, `${IMPORTED}/mystery.txt`]));
    expect(JSON.stringify(report) + table).not.toContain("mystery");
    for (const name of ["mystery-novel.txt", "mystery drafts", "mystery.txt"]) {
      expect(JSON.stringify(report) + table).not.toContain(sha(name).slice(0, 12));
    }
  });

  it("carries an owner's entry under a free name where the import makes its own or a Windows " +
     "computer cannot hold it, recorded, the import's own never replaced", () => {
    const f = fresh();
    const root = f.tree(BOB);
    const readme = "the owner's own readme";
    writeFileSync(join(root, "README.md"), readme);
    mkdirSync(join(root, ".records"));
    writeFileSync(join(root, ".records", "x.txt"), "the owner's records");
    writeFileSync(join(root, "main", ".records"), "a file of the owner's");
    writeFileSync(join(root, "a:b.txt"), "colon");
    const copy = f.copy;
    const { report, ready, fleet } = census(copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(ready).toBe(true);
    const bob = fleet.owners.find((owner) => owner.principal === BOB)!;
    const I = IMPORTED;
    expect(bob.tree.renamed.map((each) => [each.from, each.path]).sort()).toEqual([
      [`${I}/.records`, `${I}/.records (2)`], [`${I}/README.md`, `${I}/README (2).md`],
      [`${I}/a:b.txt`, `${I}/a-b.txt`], [`${I}/main/.records`, `${I}/main/.records (2)`],
    ].sort());
    const built = buildTree(bob, copy, null, null);
    const size = (path: string) => built.entries.find((entry) => entry.path === path)?.size;
    expect(size(`${I}/README (2).md`)).toBe(Buffer.byteLength(readme));
    expect(size(`${I}/README.md`)).not.toBe(Buffer.byteLength(readme));
    expect(size(`${I}/.records (2)/x.txt`)).toBe(Buffer.byteLength("the owner's records"));
    expect(size(`${I}/renamed.txt`)).toBeGreaterThan(0);
  });

  it("refuses a center's folder its centers list does not name, never carrying its stores, " +
     "credentials or runtime", () => {
    // Each holds, at its top, a name a center's rule gives the platform: a store, a credential
    // with no store beside it, a runtime record. Beside each, a name of the owner's.
    const cases: [string, (dir: string) => void][] = [
      ["a store", (dir) => makeStore(join(dir, ".tinyassets.db"), "CREATE TABLE notes (x)", {})],
      ["a credential", (dir) => writeFileSync(join(dir, ".credential-vault.json"), "{}")],
      ["a runtime record", (dir) => writeFileSync(join(dir, "status.json"), "{}")],
    ];
    for (const [what, make] of cases) {
      const f = fresh();
      const dir = join(f.tree(BOB), "old");
      mkdirSync(dir);
      writeFileSync(join(dir, "AGENTS.md"), "an agent");
      make(dir);
      const { report, table, fleet } = census(f.copy, TIERS);
      expect(report["problems"], what).toEqual({ unknown_center: 1 });
      expect(table, what)
        .toContain(`${keyOf(BOB)}\tproblem unknown_center\troot/#${sha("old").slice(0, 12)}`);
      const bob = fleet.owners.find((owner) => owner.principal === BOB)!;
      expect(bob.tree.carried.filter((item) => item.path.startsWith(`${IMPORTED}/old`)), what)
        .toEqual([]);
    }
    // A center's store's log alone, its store gone: a center's all the same.
    const w = fresh();
    mkdirSync(join(w.tree(BOB), "old"));
    writeFileSync(join(w.tree(BOB), "old", ".subscription_state.db-wal"), "pages");
    expect(census(w.copy, TIERS).report["problems"]).toEqual({ unknown_center: 1 });
    // A folder of the owner's names alone is theirs.
    const f = fresh();
    mkdirSync(join(f.tree(BOB), "old"));
    writeFileSync(join(f.tree(BOB), "old", "AGENTS.md"), "an agent");
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(report["files"]).toMatchObject({ owner_named: { root: 1, center: 0 } });
  });

  it("refuses a store's log whose store is gone, at the image root or a center's top, never " +
     "carrying it as the owner's", () => {
    const f = fresh();
    writeFileSync(join(f.tree(BOB), ".auth.db-wal"), "a credentials store's pages");
    writeFileSync(join(f.tree(BOB), "main", ".subscription_state.db-wal"), "pages");
    writeFileSync(join(f.tree(BOB), "main", ".conversation_memory.db-journal"), "pages");
    const { report, fleet } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 3 });
    expect(unknownEntries(report)).toEqual({ "center/#": 2, "root/#": 1 });
    expect(report["files"]).toMatchObject({ owner_named: { root: 0, center: 0 } });
    const bob = fleet.owners.find((owner) => owner.principal === BOB)!;
    expect(bob.tree.carried.filter((item) => /-(wal|journal)$/.test(item.path))).toEqual([]);
  });

  it("refuses a copy the old code made of a store under any suffix, never carrying it, and " +
     "carries a name no platform name begins", () => {
    const f = fresh();
    const center = join(f.tree(BOB), "main");
    // `storage/__init__.py` `_legacy_backup_path`, moved with its log; and a copy of
    // `platform_state_move.py`'s superseded consents store under a suffix of its own.
    const legacy = ".workflow.db.legacy-20261102T030405Z";
    makeStore(join(center, legacy), "CREATE TABLE notes (x)", {});
    writeFileSync(join(center, `${legacy}-wal`), "pages");
    makeStore(join(center, ".effector_consents.db.premigration.bak-1"), "CREATE TABLE c (x)", {});
    writeFileSync(join(center, "notes.md"), "the owner's notes");
    // `memory/episodic.py`: a backup under the root store's stem, a tag and a stamp.
    makeStore(join(f.tree(BOB), "episodic.episodic-neutral.20261102T030405Z.bak"),
              "CREATE TABLE e (x)", {});
    const { report, fleet } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 4 });
    expect(unknownEntries(report)).toEqual({ "center/#": 3, "root/#": 1 });
    expect(report["files"]).toMatchObject({ owner_named: { root: 0, center: 1 } });
    const bob = fleet.owners.find((owner) => owner.principal === BOB)!;
    const paths = bob.tree.carried.map((item) => item.path);
    expect(paths).toContain(`${IMPORTED}/main/notes.md`);
    expect(paths.filter((path) => /legacy|premigration|episodic/.test(path))).toEqual([]);
  });

  it("refuses the logs of a backup built on a store's stem, with or without the backup beside " +
     "them, never carrying them", () => {
    // `memory/episodic.py` `_backup_sqlite_database`: SQLite keeps `<target>-journal` beside
    // the copy while it is written, and opening the copy makes `-wal` the same way.
    const backup = "episodic.episodic-neutral.20261102T030405Z.bak";
    for (const beside of [false, true]) {
      const f = fresh();
      const root = f.tree(BOB);
      if (beside) {
        makeStore(join(root, backup), "CREATE TABLE e (x)", {});
      }
      writeFileSync(join(root, `${backup}-journal`), "pages");
      writeFileSync(join(root, `${backup}-wal`), "pages");
      const { report, fleet, ready } = census(f.copy, TIERS);
      const refused = beside ? 3 : 2;
      expect(report["problems"], String(beside)).toEqual({ unknown_entry: refused });
      expect(unknownEntries(report), String(beside)).toEqual({ "root/#": refused });
      expect(report["files"]).toMatchObject({ owner_named: { root: 0, center: 0 } });
      expect(ready).toBe(false);
      const bob = fleet.owners.find((owner) => owner.principal === BOB)!;
      expect(bob.tree.carried.filter((item) => /episodic/.test(item.path))).toEqual([]);
    }
  });

  it("drops the packages' blobs, the box's HOME and the rollback log at the image root, and " +
     "carries what the box's tools made in a center", () => {
    const f = fresh();
    const put = (path: string) => {
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, "x");
    };
    const files = () => census(f.copy, TIERS).report["files"] as { files: number;
                                                                     ignored_trees: number };
    const before = files();
    const root = f.tree(ALICE);
    for (const path of [`.command-center-packages/blobs/${sha("package")}.json`,
                        ".cache/pip/http/x", ".config/gh/hosts.yml", ".local/bin/tool",
                        ".npm/_logs/debug.log", ".npmrc", ".gitconfig", ".git-credentials",
                        ".pki/nssdb/cert9.db", ".agents/rollback.log"]) {
      put(join(root, path));
    }
    for (const path of [".git/HEAD", "package.json", "package-lock.json",
                        "node_modules/dep/index.js", "__pycache__/tool.cpython-311.pyc",
                        ".pytest_cache/README.md"]) {
      put(join(root, "novel", path));
    }
    const { report, ready } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(ready).toBe(true);
    // The repository and npm's manifests are the owner's files; the regenerable trees are
    // left in the final backup by the sync's defaults, as anywhere in the workspace.
    expect(files()).toMatchObject({ files: before.files + 3,
                                    ignored_trees: before.ignored_trees + 3 });
  });

  it("drops what the owner-box move left in the shared root: the data root's runtime folders, " +
     "each center's emptied sessions and sidecars, and the commons' package copies", () => {
    const f = fresh();
    const shared = join(f.work, "data", "_data");
    const put = (path: string, text = "x") => {
      mkdirSync(join(shared, path, ".."), { recursive: true });
      writeFileSync(join(shared, path), text);
    };
    // The folders the move emptied file by file and left (`_publish_cutover`), as run
    // 50547805271's census found them, some still holding what was written since.
    for (const folder of [".agent-sessions/gone", ".agent-turn-runners", ".delivery-locks",
                          ".platform/owners", ".run-execution-locks", ".run-file-operation-locks",
                          ".universe-sidecars/gone", ".universe-tool-slots"]) {
      mkdirSync(join(shared, folder), { recursive: true });
    }
    mkdirSync(join(shared, ".executors", "codex", ".codex"), { recursive: true });
    put(`.consumer_liveness/${sha("token")}.lock`);
    put(`.owner_tree/${sha("tree")}/member.lock`);
    put(".run-file-custody/.blob-root.lock", "");
    put(`.broker/.outbound-proxy/${sha("grant")}/audit.jsonl`, "{}\n");
    // The published blobs the move kept in place, and the commons' copy of their records.
    put(`.command-center-packages/blobs/${sha("package")}.json`, "{}");
    makeStore(join(shared, ".published", ".command-center-packages", "packages.db"),
              "CREATE TABLE blobs (digest TEXT PRIMARY KEY, body BLOB);" +
              "CREATE TABLE package_versions (package_id TEXT, version INTEGER);",
              { blobs: [[sha("package"), "{}"]], package_versions: [["p1", 1]] });
    const { report, ready } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(ready).toBe(true);
  });

  it("refuses a file in a shared folder the move emptied, an upload left in the shared " +
     "run-file custody, and a data root name the move did not regenerate, each placed on the " +
     "host: the move moved or unlinked every file it could place, and refused the rest", () => {
    const f = fresh();
    const shared = join(f.work, "data", "_data");
    const files = [`.run-file-custody/${sha("upload")}.body`, ".executors/codex/.codex/config.toml",
                   ".platform/cc-01hx/assignment.json", ".platform/owners/7/agent-home/notes.md",
                   ".agent-sessions/gone/agent-activities.db",
                   ".universe-sidecars/gone/.effector_consents.db",
                   // An operator reset's staged home: the move refused it (`unattributed`).
                   ".scoped-reset-staging/op1/home/notes.md"];
    for (const path of files) {
      mkdirSync(join(shared, path, ".."), { recursive: true });
      writeFileSync(join(shared, path), "x");
    }
    writeFileSync(join(shared, ".run-file-custody", ".blob-root.lock"), "");
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ unknown_entry: 7 });
    expect(unknownEntries(report)).toEqual({
      "shared/.run-file-custody/#": 1, "shared/.executors/#": 1, "shared/.platform/#": 2,
      "shared/.agent-sessions/agent-activities.db": 1,
      "shared/.universe-sidecars/.effector_consents.db": 1, "shared/.scoped-reset-staging": 1,
    });
    for (const path of files.slice(0, -1)) {
      expect(table).toContain(`\t${JSON.stringify(`data/_data/${path}`)}\n`);
    }
  });

  it("archives the legacy domain stores and the old rules where a center or its sessions kept " +
     "them, and drops a center's run checkpoints and outbound ledger unread", () => {
    const f = fresh();
    const novel = join(f.tree(ALICE), "novel");
    makeStore(join(novel, "knowledge.db"), "CREATE TABLE entities (id TEXT PRIMARY KEY);",
              { entities: [["e1"], ["e2"]] });
    makeStore(join(novel, "story.db"), "CREATE TABLE extracted_facts (id TEXT PRIMARY KEY);",
              { extracted_facts: [["f1"]] });
    makeStore(join(novel, "checkpoints.db"), "CREATE TABLE checkpoints (id TEXT PRIMARY KEY);");
    makeStore(join(novel, "outbound.db"), "CREATE TABLE outbound_connections (id TEXT);");
    makeStore(join(f.tree(ALICE), ".agent-sessions", "novel", "rules.db"),
              "CREATE TABLE rules (id TEXT PRIMARY KEY);", { rules: [["r1"]] });
    const { report, ready, fleet } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(ready).toBe(true);
    expect(report["stores"]).toMatchObject({
      "center/knowledge.db/* archive": 2, "center/story.db/* archive": 1,
      "sessions/rules.db/* archive": 1, "center/checkpoints.db drop, not read": 1,
      "center/outbound.db drop, not read": 1,
    });
    const alice = fleet.owners.find((owner) => owner.principal === ALICE)!;
    expect(alice.tree.archived.map((item) => item.path)).toEqual(expect.arrayContaining([
      `${IMPORTED}/novel/.records/knowledge.db`, `${IMPORTED}/novel/.records/story.db`,
      `${IMPORTED}/novel/.records/sessions/rules.db`]));
  });

  it("archives each owner's own rows of the commons' copy of their published branch versions " +
     "to them alone, by their principal or a universe the old stack recorded as theirs when " +
     "it published, and counts apart the platform's own and a withheld or erased owner's, " +
     "a universe that outlived its erased owner's among them", () => {
    const f = fresh();
    // The old stack's ownership records, as the move carried them into each image.
    bindUniverse(f.tree(ALICE), "novel", ALICE, BEFORE);
    // A record naming another owner counts for no one, neither the image's owner nor the
    // owner it names: `novel` is Alice's by her own image's record alone.
    bindUniverse(f.tree(BOB), "novel", ALICE, BEFORE);
    // A universe that outlived its owner's erasure: `account_deletion` rewrote its record to
    // `deleted:` and the first 16 hex of their tombstone's digest, which names no one.
    bindUniverse(f.tree(BOB), "kept", `deleted:${keyOf("user_gone")}`, BEFORE);
    // A founder's home, backfilled after its versions (`backfill_from_founder_home`).
    bindUniverse(f.tree(ALICE), "old", ALICE, AFTER, "founder_home");
    bindUniverse(join(f.tree(BOB), "main"), "main", BOB, BEFORE);
    bindUniverse(f.tree(DORA), "diary", DORA, BEFORE);
    makeStore(join(f.work, "data", "_data", ".published", ".runs.db"), BRANCH_VERSIONS, {
      branch_versions: [
        branchVersion("v1", ALICE), branchVersion("v2", ALICE), branchVersion("v3", BOB),
        // `account_for_actor`: a universe acting as itself is its owner's (`owner_of`).
        branchVersion("v4", "universe:novel"), branchVersion("v5", "universe:old"),
        branchVersion("v6", "universe:main"),
        // Withheld, as the owner is: a tombstoned principal, an erased admission, and a
        // universe of an owner whose erasure is not through.
        branchVersion("v7", "user_gone"), branchVersion("v8", ERASED),
        branchVersion("v10", "universe:diary"),
        // And a universe of an owner erased before the move, which outlived them.
        branchVersion("v11", "universe:kept"),
        // `selector_dispatch.py`: the platform's default selector, published by the platform.
        branchVersion("v9", "platform", "platform_default_selector_v1_20260521"),
      ],
    });
    const { report, ready, fleet } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(ready).toBe(true);
    expect(report["stores"])
      .toMatchObject({ "shared/.published/.runs.db/branch_versions archive": 6,
                       "shared/.published/.runs.db/branch_versions drop": 5 });
    expect(report["shared_rows"]).toEqual({
      "shared/.published/.runs.db/branch_versions":
        { archive: 6, platform: 1, withheld: 4, orphan: 0 },
    });
    const path = `${IMPORTED}/.records/shared/.published/.runs.db`;
    const records = (principal: string) => fleet.owners
      .find((owner) => owner.principal === principal)!.tree.archived
      .filter((item) => item.path === path)
      .map((item) => ({ rows: item.owner!.rows.length, tables: item.tables }));
    expect(records(ALICE)).toEqual([{
      rows: 4, tables: [{ table: "branch_versions", use: "archive", rows: 4 }],
    }]);
    expect(records(BOB)).toEqual([{
      rows: 2, tables: [{ table: "branch_versions", use: "archive", rows: 2 }],
    }]);
    expect(records(FOUNDER)).toEqual([]);
  });

  it("refuses each row of a shared store it can give no imported owner, by its actor's digest " +
     "on the host alone: the host's, the platform's beyond its selector, an empty one, an " +
     "unknown principal, a universe no record names, one two owners' records name, one " +
     "recorded only after it published, one whose only record sits in another owner's " +
     "image, and one recorded to an erased person no tombstone names", () => {
    const f = fresh();
    bindUniverse(join(f.tree(BOB), "main"), "main", BOB, BEFORE);
    bindUniverse(f.tree(FOUNDER), "main", FOUNDER, BEFORE);
    // A center Bob made after the move under the name of a universe whose owner is gone.
    bindUniverse(f.tree(BOB), "u-gone", BOB, AFTER);
    // Bob's universe, recorded only in the founder's image: no one's, not Bob's.
    bindUniverse(f.tree(FOUNDER), "lent", BOB, BEFORE);
    // An erased person's fingerprint that no tombstone has: a live principal could be named so.
    bindUniverse(f.tree(BOB), "faked", "deleted:0123456789abcdef", BEFORE);
    const actors = ["host", "system", "", "user_stranger", "universe:nowhere", "universe:main",
                    "platform", "universe:u-gone", "universe:lent", "universe:faked",
                    "universe:elsewhere"];
    makeStore(join(f.work, "data", "_data", ".published", ".runs.db"), BRANCH_VERSIONS, {
      branch_versions: [...actors.map((actor, n) => branchVersion(`v${n}`, actor)),
                        branchVersion("v99", "host")],
    });
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ orphan_row: 11 });
    expect(report["owners"]).toMatchObject({
      orphan_rows: { admission: 0, plans: 0, volumes: 0, apps: 0, shared_rows: 12 },
    });
    expect(report["shared_rows"]).toEqual({
      "shared/.published/.runs.db/branch_versions":
        { archive: 0, platform: 0, withheld: 0, orphan: 12 },
    });
    expect(report["stores"])
      .toMatchObject({ "shared/.published/.runs.db/branch_versions archive": 0 });
    // What each actor is, for the operator to settle from the log.
    const row = "orphan_row shared/.published/.runs.db/branch_versions/#: ";
    expect(report["described"]).toEqual({
      [`${row}the actor host`]: 1, [`${row}the actor system`]: 1, [`${row}an empty actor`]: 1,
      [`${row}a principal no identity holds`]: 1, [`${row}a universe no image records`]: 2,
      [`${row}a universe two holders' records name`]: 1,
      [`${row}the platform's actor beyond its selector`]: 1,
      [`${row}a universe recorded only after the row`]: 1,
      // `lent`'s record sits in another owner's image, and `faked` names no tombstone.
      [`${row}a universe whose records name no holder`]: 2,
    });
    for (const actor of actors) {
      const at = `shared/.published/.runs.db/branch_versions/#${sha(actor).slice(0, 12)}`;
      expect(table).toContain(`fleet\tproblem orphan_row\t${at}\n`);
      expect(table).toContain(`fleet\tplace ${at}\t"data/_data/.published/.runs.db"\n`);
      expect(JSON.stringify(report)).not.toContain(sha(actor).slice(0, 12));
    }
  });

  it("carries each upload in an image's run-file custody verbatim as the owner's, drops the " +
     "store's own lock, index and an interrupted write, and refuses anything else there and " +
     "any file in the image's old platform folder", () => {
    const f = fresh();
    const custody = join(f.tree(ALICE), ".run-file-custody");
    const upload = `${sha("upload").slice(0, 32)}.body`;
    mkdirSync(custody);
    writeFileSync(join(custody, upload), "the owner's upload");
    writeFileSync(join(custody, ".blob-root.lock"), "");
    writeFileSync(join(custody, ".blob-index.json"), "{}");
    writeFileSync(join(custody, `.blob-tmp-${sha("tmp").slice(0, 32)}`), "half");
    mkdirSync(join(f.tree(ALICE), ".platform", "owners", "7"), { recursive: true });
    let { report, ready, fleet } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect(ready).toBe(true);
    const alice = fleet.owners.find((owner) => owner.principal === ALICE)!;
    expect(alice.tree.carried.filter((item) => item.path.includes(".run-file-custody"))
      .map((item) => [item.path, item.size]))
      .toEqual([[`${IMPORTED}/.run-file-custody/${upload}`, "the owner's upload".length]]);
    writeFileSync(join(custody, "notes.txt"), "?");
    writeFileSync(join(f.tree(ALICE), ".platform", "owners", "7", "status.json"), "{}");
    ({ report, ready } = census(f.copy, TIERS));
    expect(ready).toBe(false);
    expect(unknownEntries(report)).toEqual({ "root/.run-file-custody/#": 1,
                                                "root/.platform/status.json": 1 });
  });

  it("refuses a name a platform rule gives where no rule places it, naming it, and a name that " +
     "is not UTF-8 by its digest on the host alone; lets out only each level's count", () => {
    const f = fresh();
    writeFileSync(join(f.tree(BOB), "main", ".gitconfig"), "[user]\n");
    mkdirSync(join(f.tree(BOB), "status.json"));
    writeFileSync(Buffer.concat([Buffer.from(join(f.tree(BOB), "main") + "/"), BAD_NAME]), "odd");
    // A folder holding a file: one of folders alone is the move's leftover (`MOVE_LEFT`).
    mkdirSync(join(f.work, "data", "_data", ".npm"));
    writeFileSync(join(f.work, "data", "_data", ".npm", "cache"), "x");
    const { report, table } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 4 });
    expect(unknownEntries(report)).toEqual({ "center/.gitconfig": 1, "center/#": 1,
                                                "root/status.json": 1, "shared/.npm": 1 });
    expect(report["files"]).toMatchObject({ owner_named: { root: 0, center: 0 } });
    expect(table).toContain(`${keyOf(BOB)}\tproblem unknown_entry\tcenter/.gitconfig`);
    expect(table).toContain(`${keyOf(BOB)}\tproblem unknown_entry\troot/status.json`);
    expect(table).toContain("fleet\tproblem unknown_entry\tshared/.npm");
    const digest = sha(BAD_NAME).slice(0, 12);
    expect(table).toContain(`${keyOf(BOB)}\tproblem unknown_entry\tcenter/#${digest}`);
    expect(JSON.stringify(report)).not.toContain(digest);
  });

  it("names where each refused entry and each unknown center is in the copy, in the table on " +
     "the host alone, and says in the report what each is, in words that hold no name, place, " +
     "content or digest, so the operator settles each from the log", () => {
    const f = fresh();
    const main = join(f.tree(BOB), "main");
    // Two days before the backup's stamp (`ARCHIVE`), each entry's and each folder's own.
    const when = new Date("2026-11-05T03:00:00Z");
    const aged = (path: string | Buffer) => utimesSync(path, when, when);
    const badPath = Buffer.concat([Buffer.from(`${main}/`), BAD_NAME]);
    writeFileSync(badPath, "odd");
    writeFileSync(join(main, ".subscription_state.db-wal"), "an orphan log");
    const legacy = ".tinyassets.db.legacy-20261102T030405Z";
    makeStore(join(main, legacy), "CREATE TABLE goals (id TEXT PRIMARY KEY);", {});
    mkdirSync(join(f.tree(BOB), "drafts"));
    writeFileSync(join(f.tree(BOB), "drafts", "status.json"), "{}");
    mkdirSync(join(f.work, "data", "_data", "old universe"));
    writeFileSync(join(f.work, "data", "_data", "old universe", "page.md"), "x");
    for (const path of [badPath, join(main, ".subscription_state.db-wal"), join(main, legacy),
                        join(f.tree(BOB), "drafts", "status.json"), join(f.tree(BOB), "drafts"),
                        join(f.work, "data", "_data", "old universe", "page.md"),
                        join(f.work, "data", "_data", "old universe")]) {
      aged(path);
    }
    const { report, table } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 4, unknown_center: 1 });
    const age = "written 1 to 7 days before the backup";
    expect(report["described"]).toEqual({
      [`unknown_entry center/#: a name not UTF-8, a file, under 1 KiB, ${age}`]: 1,
      ["unknown_entry center/#: made from .subscription_state.db, by SQLite's log, a file, " +
        `under 1 KiB, ${age}`]: 1,
      ["unknown_entry center/#: made from .tinyassets.db, by a backup copy's suffix, a file, " +
        "1 KiB to 1 MiB, a SQLite store of 1 table, all named by the rules of " +
        `.author_server.db or .tinyassets.db or .workflow.db, ${age}`]: 1,
      ["unknown_center root/#: letters, digits, - and _ alone (a center id's characters), a " +
        "folder, below it 1 file, 0 folders, 0 other entries and 0 SQLite stores, under 1 KiB, " +
        `at its top 1 name a center's rules give and 0 a sessions folder's, ${age}`]: 1,
      ["unknown_entry shared/#: another name, a folder, below it 1 file, 0 folders, 0 other " +
        "entries and 0 SQLite stores, under 1 KiB, at its top 0 names a center's rules give " +
        `and 0 a sessions folder's, ${age}`]: 1,
    });
    const bob = keyOf(BOB);
    const bad = Buffer.concat([Buffer.from("mnt/300002/main/"), BAD_NAME]).toString("hex");
    const places: [string, string][] = [
      [`center/#${sha(BAD_NAME).slice(0, 12)}`, `hex:${bad}`],
      [`center/#${sha(".subscription_state.db-wal").slice(0, 12)}`,
       '"mnt/300002/main/.subscription_state.db-wal"'],
      [`root/#${sha("drafts").slice(0, 12)}`, '"mnt/300002/drafts"'],
    ];
    for (const [at, place] of places) {
      expect(table).toContain(`${bob}\tproblem ${at.startsWith("root") ? "unknown_center"
        : "unknown_entry"}\t${at}\n`);
      expect(table).toContain(`${bob}\tplace ${at}\t${place}\n`);
    }
    expect(table).toContain(`fleet\tplace shared/#${sha("old universe").slice(0, 12)}\t` +
                            '"data/_data/old universe"\n');
    // The report says none of it: no place, no name the owner chose, no suffix's text, no
    // content, no digest. A platform name's own word (`.subscription_state.db`) is public.
    const said = JSON.stringify(report);
    for (const text of ["mnt/", "_data", "drafts", "old universe", "legacy-2026", "db-wal",
                        "status.json", "orphan log", "odd", BAD_NAME.toString("latin1"),
                        ...[BAD_NAME, ".subscription_state.db-wal", legacy, "drafts",
                            "old universe"].map((name) => sha(name).slice(0, 12))]) {
      expect(said).not.toContain(text);
    }
  });

  it("says no name an owner may have chosen even where a rule gives it: an unknown center by " +
     "an owner's rule's name, a shared folder by one, or by a platform name's stem", () => {
    const f = fresh();
    // `workspace` and `notes` are names a center's `user` rule gives, `status` a stem of
    // `status.json`'s: none is `published`, so `at` withholds each and the shape must too.
    mkdirSync(join(f.tree(BOB), "workspace"));
    writeFileSync(join(f.tree(BOB), "workspace", "status.json"), "{}");
    for (const name of ["notes", "status"]) {
      mkdirSync(join(f.work, "data", "_data", name));
      writeFileSync(join(f.work, "data", "_data", name, "page.md"), "x");
    }
    // A platform rule's name out of place, which `at` names, and a name made from a platform
    // name's stem, which no rule gives: neither said in its shape.
    for (const name of ["status.json", "status.tmp"]) {
      writeFileSync(join(f.work, "data", "_data", name), "{}");
    }
    // A sessions folder's entry its centers list does not name, made from a platform name: a
    // center's name is the owner's, so not even its base is said.
    mkdirSync(join(f.tree(BOB), ".agent-sessions"), { recursive: true });
    writeFileSync(join(f.tree(BOB), ".agent-sessions", ".tinyassets.db.bak"), "x");
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 4, unknown_center: 2 });
    const described = Object.keys(report["described"] as object);
    expect(described.map((key) => key.split(", a f")[0]))
      .toEqual(["unknown_center root/#: a name an owner's rule gives",
                "unknown_center sessions/#: made from a platform name, by a backup copy's suffix",
                "unknown_entry shared/#: a name an owner's rule gives",
                "unknown_entry shared/#: letters, digits, - and _ alone (a center id's " +
                  "characters)",
                "unknown_entry shared/#: made from a platform name, by a temporary's suffix",
                "unknown_entry shared/status.json: a name a platform rule gives"]);
    // `at` names the platform's `status.json` alone; no shape says a name.
    expect(JSON.stringify(report)).not.toMatch(/workspace|notes/);
    for (const shape of described.map((key) => key.slice(key.indexOf(": ")))) {
      expect(shape).not.toMatch(/workspace|notes|status|tinyassets/);
    }
  });

  it("drops the locks and older session records the old code leaves in a sessions folder, " +
     "and refuses one outside their grammar", () => {
    const f = fresh();
    const sessions = join(f.tree(ALICE), ".agent-sessions", "novel");
    // The fixture holds owner-control.lock, request-continuation.lock, a request lock and a
    // 32-hex session record there, as every used center does: ready.
    expect(readdirSync(sessions)).toEqual(expect.arrayContaining([
      "owner-control.lock", `${sha("thread 1").slice(0, 32)}.json`]));
    expect(census(f.copy, TIERS).ready).toBe(true);
    // `agent_sessions.save`'s temporary, a write a stop cut short: dropped.
    writeFileSync(join(sessions, ".record-k3x_9q2a.tmp"), "{");
    expect(census(f.copy, TIERS).ready).toBe(true);
    writeFileSync(join(sessions, `${sha("thread 2").slice(0, 31)}.json`), "{}");
    // Python's temporary is eight characters, never nine.
    writeFileSync(join(sessions, ".record-k3x_9q2ab.tmp"), "{");
    const { report, table } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 2 });
    expect(table).toContain("problem unknown_entry\tsessions/#");
    expect(Object.keys(report["described"] as object).map((key) => key.split(", a file")[0]))
      .toEqual(["unknown_entry sessions/#: another name, dotted, extension .tmp",
                "unknown_entry sessions/#: another name, extension .json"]);
  });

  it("drops what the old code left beside its own files in a center and its sessions folder " +
     "and refuses a name one step off each", () => {
    const f = fresh();
    const center = join(f.tree(ALICE), "novel");
    const sessions = join(f.tree(ALICE), ".agent-sessions", "novel");
    // `platform_state_move.py`: the center's consents store set aside, one table.
    makeStore(join(center, ".effector_consents.db.premigration"),
              "CREATE TABLE effector_consents (x)", {});
    // The four visible locks before 1871d58cf and e09750aab, and `agent_sessions.py`'s resume
    // lock before cea945a5f: empty.
    for (const name of ["branch_tasks.json.lock", "auto_ship_attempts.jsonl.lock",
                        "subscriptions.json.lock", "bid_execution_log.json.lock"]) {
      writeFileSync(join(center, name), "");
    }
    writeFileSync(join(sessions, `${sha("thread 1").slice(0, 32)}.lock`), "");
    const { report, ready, fleet } = census(f.copy, TIERS);
    expect([report["problems"], ready]).toEqual([{}, true]);
    const alice = fleet.owners.find((owner) => owner.principal === ALICE)!;
    expect(alice.tree.carried.filter((item) => /premigration|\.lock$/.test(item.path)))
      .toEqual([]);
    // One step off each: a lock of the lock, another suffix, 31 hex.
    writeFileSync(join(center, "branch_tasks.json.lock.lock"), "");
    writeFileSync(join(center, "auto_ship_attempts.jsonl.lock-1"), "");
    writeFileSync(join(sessions, `${sha("thread 2").slice(0, 31)}.lock`), "");
    const again = census(f.copy, TIERS);
    expect(again.report["problems"]).toEqual({ unknown_entry: 3 });
    expect(unknownEntries(again.report)).toEqual({ "center/#": 2, "sessions/#": 1 });
  });

  it("drops a folder no rule names at the shared root whose whole tree holds folders alone, " +
     "whatever its name, and refuses one holding a file, a link or anything else", () => {
    const f = fresh();
    const shared = join(f.work, "data", "_data");
    // What the move left of folders it could not place: every file unlinked, the folders kept.
    // A name a platform rule gives elsewhere (`.agents`) is taken the same way.
    for (const path of [".left-a", ".left-b/x", ".left-b/y/z", "old-universe_1/drafts",
                        ".agents/deep/er"]) {
      mkdirSync(join(shared, path), { recursive: true });
    }
    expect(census(f.copy, TIERS).ready).toBe(true);
    // A file at any depth, a link below, a file at the top, a link to a folder of folders.
    writeFileSync(join(shared, ".left-b", "y", "z", "note.md"), "x");
    symlinkSync("/nowhere", join(shared, "old-universe_1", "drafts", "link"));
    writeFileSync(join(shared, "loose"), "x");
    symlinkSync(join(shared, ".left-a"), join(shared, "linked"));
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 4 });
    expect(unknownEntries(report)).toEqual({ "shared/#": 4 });
  });

  it("drops the commons wiki at the shared root whole, unread and carried to no one", () => {
    const f = fresh();
    const shared = join(f.work, "data", "_data");
    // `api/wiki.py`'s layout, at the old data root the move kept for the commons.
    for (const wiki of ["wiki", ".wiki"]) {
      mkdirSync(join(shared, wiki, "pages", "people"), { recursive: true });
      mkdirSync(join(shared, wiki, "raw"), { recursive: true });
      writeFileSync(join(shared, wiki, "index.md"), "# Index\n");
      writeFileSync(join(shared, wiki, "log.md"), "## [2026-10-02] update | people/ada\n");
      writeFileSync(join(shared, wiki, "pages", "people", "ada.md"), "a commons page\n");
    }
    const { report, ready, fleet } = census(f.copy, TIERS);
    expect([report["problems"], ready]).toEqual([{}, true]);
    for (const owner of fleet.owners) {
      expect(owner.tree.carried.filter((item) => /ada\.md|commons/.test(item.path))).toEqual([]);
    }
  });

  it("takes a folder of folders by its shape at the shared root alone", () => {
    const f = fresh();
    // In a sessions folder and an account's, a name no rule gives is refused, whatever it holds.
    mkdirSync(join(f.tree(ALICE), ".agent-sessions", "novel", "left", "x"), { recursive: true });
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 1 });
    expect(unknownEntries(report)).toEqual({ "sessions/#": 1 });
  });

  it("drops the temporaries the old code's writes at the data root and in the broker's state " +
     "leave when a stop cuts them short, and refuses one outside their grammar", () => {
    const f = fresh();
    const shared = join(f.work, "data", "_data");
    // `cutover_control.py` `_write`, `restore_recovery.py` `write_layout`, `broker/fence.py`.
    for (const path of [".cutover-a1b2c3d4", ".platform-layout-zz_09xyq",
                        ".broker/state/.fence.m0n1o2p3"]) {
      writeFileSync(join(shared, path), "{");
    }
    expect(census(f.copy, TIERS).ready).toBe(true);
    // One character off each: capitals, seven characters, nine.
    for (const path of [".cutover-A1B2C3D4", ".platform-layout-zz_09xy",
                        ".broker/state/.fence.m0n1o2p3q"]) {
      writeFileSync(join(shared, path), "{");
    }
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ unknown_entry: 3 });
    expect(unknownEntries(report)).toEqual({ "shared/#": 2, "shared/.broker/state/#": 1 });
  });

  it("refuses a store stopped uncleanly (its log not merged), and one that fails its check", () => {
    const f = fresh();
    unmergedStore(join(f.tree(ALICE), "novel", ".authoring.db"));
    writeFileSync(join(f.tree(BOB), "main", "rules.db"),
                  Buffer.concat([Buffer.from("SQLite format 3\0", "latin1"), Buffer.alloc(200, 7)]));
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ integrity: 1, unclean_store: 1 });
  });

  it("reads the centers list only once its store holds to its rule", () => {
    const f = fresh();
    // A hot journal beside Bob's centers list: the list names no center, so his center's
    // folder is a center's the list does not name, never carried as his files, and none of
    // his centers is counted (the erasure's read of the same list refuses it too).
    writeFileSync(join(f.tree(BOB), ".centers.db-journal"), "a journal");
    const { report, table } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ erasure_unread: 1, unclean_store: 1, unknown_center: 1 });
    expect(table)
      .toContain(`${keyOf(BOB)}\tproblem unknown_center\troot/#${sha("main").slice(0, 12)}`);
    expect(report["owners"]).toMatchObject({ centers: 3 });
  });

  it("reports a store kept whole by one total, never the names its tables were given", () => {
    const f = fresh();
    makeStore(join(f.tree(ALICE), "knowledge.db"), "CREATE TABLE my_secret_plot (x);",
              { my_secret_plot: [[1], [2]] });
    const { report, table } = census(f.copy, TIERS);
    expect(report["stores"]).toMatchObject({ "root/knowledge.db/* archive": 2 });
    expect(JSON.stringify(report) + table).not.toContain("my_secret_plot");
  });

  it("refuses an account folder that is a link, never following it", () => {
    const f = fresh();
    const real = f.account(ALICE);
    renameSync(real, join(f.work, "elsewhere"));
    symlinkSync(join(f.work, "elsewhere"), real);
    const { report, ready } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ unknown_entry: 1 });
  });

  it("refuses a shared store's table no rule names: the whole backup is not ready", () => {
    const f = fresh();
    makeStore(join(f.work, "data", "_data", ".broker", "plans.db"), "CREATE TABLE coupons (x)");
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ unknown_table: 1 });
    expect(table).toContain("fleet\tproblem unknown_table\tshared/.broker/plans.db/coupons");
  });
});

describe("the backup's own gate", () => {
  it("refuses an image whose hash is not its pin, an unpublished snapshot and an unmounted image", () => {
    const f = fresh();
    appendFileSync(join(f.work, "300002.img"), "changed");
    const db = new DatabaseSync(join(f.work, "data", "_data", ".broker", "state",
                                     "owner-identities.db"));
    db.prepare("UPDATE owner_volumes SET work = 'snapshot' WHERE principal = ?").run(ALICE);
    db.close();
    const copy = { ...f.copy, volume: (uid: number) => uid === 300_003
      ? { problem: "is mounted writable" } : f.copy.volume(uid) };
    const { report, ready } = census(copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"])
      .toEqual({ image_mismatch: 1, not_mounted: 1, pending_work: 1, erasure_unread: 1 });
    // Its fix is the old stack's, so the report says it in words.
    expect((report["refusals"] as Record<string, string>)["pending_work"])
      .toMatch(/awake.*not yet published.*every box asleep.*backup again/s);
  });
});

describe("the fleet's rows", () => {
  const identities = (f: Fixture) =>
    new DatabaseSync(join(f.work, "data", "_data", ".broker", "state", "owner-identities.db"));

  it("refuses a pinned image no owner_volumes row binds: never left unread", () => {
    const f = fresh();
    const db = identities(f);
    db.prepare("DELETE FROM owner_volumes WHERE principal = ?").run(BOB);
    db.close();
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ pin_mismatch: 1, erasure_unread: 1 });
    expect(table).toContain(`${keyOf(BOB)}\tproblem pin_mismatch\tvolume/300002`);
    // Its tombstones cannot be read as any owner's: the whole run stops.
    expect(table).toContain("fleet\tproblem erasure_unread\terasure/300002/no_volume");
  });

  it("counts an identity with no volume row and no pin, and refuses none for it", () => {
    const f = fresh();
    const db = identities(f);
    db.prepare("INSERT INTO owner_identities VALUES (?, ?)").run("user_nobox", 300_009);
    db.prepare("INSERT INTO owner_admission VALUES (?, 'admitted', '[]')").run(sha("user_nobox"));
    db.close();
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({});
    expect((report["owners"] as { no_volume: number }).no_volume).toBe(1);
  });

  it("counts and refuses an admission, plan or volume row that is no identity's", () => {
    for (const [what, sql] of [
      ["admission", "INSERT INTO owner_admission VALUES ('" + sha("user_x") + "', 'admitted', '[]')"],
      ["volumes", "INSERT INTO owner_volumes VALUES ('user_x', 300010, 1, NULL, NULL, NULL, 0, " +
                  "NULL, NULL)"],
    ] as const) {
      const f = fresh();
      const db = identities(f);
      db.exec(sql);
      db.close();
      const { report, ready } = census(f.copy, TIERS);
      expect(ready, what).toBe(false);
      // This volume row records no snapshot and no work: no image anywhere, nothing unread.
      expect(report["problems"], what).toEqual({ orphan_row: 1 });
      expect((report["owners"] as { orphan_rows: Record<string, number> }).orphan_rows[what])
        .toBe(1);
    }
    const f = fresh();
    const plans = new DatabaseSync(join(f.work, "data", "_data", ".broker", "plans.db"));
    plans.exec("INSERT INTO plans VALUES ('user_x', 'paid', 1, NULL, 'cus_x', NULL, NULL)");
    plans.close();
    const { report } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ orphan_row: 1 });
    expect((report["owners"] as { orphan_rows: { plans: number } }).orphan_rows.plans).toBe(1);
  });

  it("refuses an owner the old stack never admitted (no admission row), counted", () => {
    const f = fresh();
    const db = identities(f);
    db.prepare("DELETE FROM owner_admission WHERE digest = ?").run(sha(BOB));
    db.close();
    const { report, table } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ never_admitted: 1 });
    expect((report["owners"] as { admission: Record<string, number> }).admission)
      .toEqual({ absent: 1, admitted: 14, erased: 1 });
    expect(table).toContain(`${keyOf(BOB)}\tadmission\tabsent`);
  });
});

describe("an erasure the owner asked for", () => {
  const jobs = (f: Fixture, sql: string, ...values: string[]) => {
    const db = new DatabaseSync(join(f.work, "data", "_data", ".broker", "state",
                                     "owner-identities.db"));
    db.prepare(sql).run(...values);
    db.close();
  };

  it("withholds an owner whose deletion job has not finished: counted, the run not stopped", () => {
    const f = fresh();
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(true);
    expect(report["owners"]).toMatchObject({ identities: 16, imported: 4, erasure_pending: 11 });
    expect(table).toContain(`${keyOf(DORA)}\terasure_pending\ttrue`);
    // Nothing of hers is read: her files are in no count.
    expect(table).toContain(`${keyOf(DORA)}\tfiles\t0`);
    expect(table).not.toContain(`${keyOf(DORA)}\tentries`);
  });

  it("withholds every owner any erasure source names, each source alone", () => {
    const f = fresh();
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(true);
    for (const [source, principal] of Object.entries(ERASING)) {
      expect(table, source).toContain(`${keyOf(principal)}\terasure_pending\ttrue`);
      expect(table, source).toContain(`${keyOf(principal)}\tfiles\t0`);
    }
    expect(table).toContain(`${keyOf(ERASED)}\terased\ttrue`);
    expect(table).toContain(`${keyOf(ALICE)}\terasure_pending\tfalse`);
    expect(table).toContain(`${keyOf(BOB)}\terasure_pending\tfalse`);
    // An owner is no tombstone: only those no identity holds are counted as one.
    expect(report["tombstones"]).toEqual({ by_principal: 1, digest_only: 2 });
  });

  it("holds an owner in the fixture for every erasure source the importer reads", () => {
    const held = new Set([...Object.keys(ERASING).filter((k) => k !== "center_deleted_principals"),
                          "deletion_jobs", "owner_admission"]);
    expect([...held].sort()).toEqual([...ERASURE_SOURCES].sort());
  });

  it("stops the run on a disaster report's unfinished erasures, and on no other", () => {
    for (const [doc, ready] of [[{ pending_erasures: ["a/b"], erasure_failures: [] }, false],
                                [{ pending_erasures: [], erasure_failures: ["c"] }, false],
                                [{ pending_erasures: [], erasure_failures: [] }, true]] as const) {
      const f = fresh();
      writeFileSync(join(f.work, "data", "_data", ".disaster-restore.json"), JSON.stringify(doc));
      const { report } = census(f.copy, TIERS);
      expect(report["problems"], JSON.stringify(doc))
        .toEqual(ready ? {} : { unfinished_erasure: 1 });
    }
  });

  it("withholds one whose job finished but whose admission does not yet read erased", () => {
    const f = fresh();
    jobs(f, "DELETE FROM deletion_jobs");
    const [id, record] = deletionJob(BOB, ["withdrawal", "volume", "snapshots", "custody",
                                           "billing", "credentials", "identity", "receipt"]);
    jobs(f, "INSERT INTO deletion_jobs VALUES (?, ?)", id, record);
    expect(census(f.copy, TIERS).report["owners"])
      .toMatchObject({ imported: 4, erasure_pending: 11 });
  });

  it("stops the run on a job whose owner is no identity", () => {
    const f = fresh();
    const [id, record] = deletionJob("user_unknown", []);
    jobs(f, "INSERT INTO deletion_jobs VALUES (?, ?)", id, record);
    const { report, ready } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ orphan_row: 1 });
  });

  it("refuses anything an unfinished account deletion left in .deleting or .account-deletions",
     () => {
    // Absent is fine (the fixture), and so is empty.
    const quiet = fresh();
    for (const folder of [".deleting", ".account-deletions"]) {
      mkdirSync(join(quiet.work, "data", "_data", folder));
      mkdirSync(join(quiet.tree(ALICE), folder));
    }
    expect(census(quiet.copy, TIERS).ready).toBe(true);
    for (const folder of [".deleting", ".account-deletions"]) {
      // In the shared layer: the whole backup is not ready.
      const shared = fresh();
      mkdirSync(join(shared.work, "data", "_data", folder, "x"), { recursive: true });
      const fleet = census(shared.copy, TIERS);
      expect([fleet.ready, fleet.report["problems"]], folder)
        .toEqual([false, { unfinished_erasure: 1 }]);
      expect(fleet.table).toContain(`fleet\tproblem unfinished_erasure\tshared/${folder}`);
      // In an owner's image: that owner is not ready.
      const owner = fresh();
      mkdirSync(join(owner.tree(BOB), folder));
      writeFileSync(join(owner.tree(BOB), folder, "receipt.json"), "{}");
      const one = census(owner.copy, TIERS);
      expect(one.report["problems"], folder).toEqual({ unfinished_erasure: 1 });
      expect(one.table).toContain(`${keyOf(BOB)}\tproblem unfinished_erasure\troot/${folder}`);
    }
  });
});

describe("each owner's fit", () => {
  it("refuses a file past the platform's largest (FILE_DEFAULTS.max_file_bytes), read by size", () => {
    const f = fresh();
    sparse(join(f.tree(BOB), "main", "workspace", "huge.bin"), FILE_DEFAULTS.max_file_bytes + 1);
    const { report, table } = census(f.copy, TIERS);
    expect(report["problems"]).toEqual({ over_file_bytes: 1, over_storage: 1 });
    expect(table).toContain(`${keyOf(BOB)}\tproblem over_file_bytes`);
  });

  it("counts entries as the files plane does, folders and the starter's seed included", () => {
    const f = fresh();
    const { table } = census(f.copy, TIERS);
    const entries = Number(new RegExp(`${keyOf(BOB)}\\tentries\\t(\\d+)`).exec(table)![1]);
    // The starter's files and their folders, read from its package here independently.
    const starter = new Set<string>();
    for (const file of (JSON.parse(readFileSync(join(PLATFORM, "starter", "starter.json"),
                                                "utf8")) as { files: { path: string }[] }).files) {
      const parts = file.path.split("/");
      for (let i = 3; i <= parts.length; i += 1) {
        starter.add(parts.slice(0, i).join("/"));
      }
    }
    // Bob's: imported/, main/, MEMORY.md, workspace/, workspace/a.txt and README.md.
    expect(entries).toBe(6 + starter.size);
  });

  it("measures an owner holding the same content at many paths, empty content included, as " +
     "the files plane keeps one copy of each", () => {
    const f = fresh();
    const center = join(f.tree(ALICE), "novel");
    // What #6160 settled at alice's center (`census-settle.md`), so the census measures her.
    makeStore(join(center, ".effector_consents.db.premigration"),
              "CREATE TABLE effector_consents (x)", {});
    for (const name of ["branch_tasks.json.lock", "auto_ship_attempts.jsonl.lock"]) {
      writeFileSync(join(center, name), "");
    }
    writeFileSync(join(f.tree(ALICE), ".agent-sessions", "novel",
                       `${sha("thread 1").slice(0, 32)}.lock`), "");
    // Each content twice: empty, inline, chunked, and a row's placed body a file's bytes too.
    const body = JSON.stringify({ t: "x".repeat(5000) });
    const bodies = new DatabaseSync(join(f.account(ALICE), "conversations.db"));
    bodies.prepare("INSERT INTO collection_rows VALUES (?, ?, 1, 3, 'e3', ?, 0, ?, 3.0, ?)")
      .run("board", "b3", ALICE, body, ALICE);
    bodies.close();
    const workspace = join(center, "workspace");
    mkdirSync(workspace, { recursive: true });
    for (const [name, bytes] of [["empty", ""], ["small", "same"], ["big", bigBytes()],
                                 ["placed", body]] as const) {
      writeFileSync(join(workspace, `${name}-1`), bytes);
      writeFileSync(join(workspace, `${name}-2`), bytes);
    }
    const { report, table, ready } = census(f.copy, TIERS);
    expect([report["problems"], ready]).toEqual([{}, true]);
    const [written, writes] = new RegExp(`${keyOf(ALICE)}\\tindex_writes\\t(\\d+) of (\\d+)`)
      .exec(table)!.slice(1).map(Number);
    expect(written).toBe(writes);
  });

  it("refuses a file past what a tar member holds, ignored or refused, read by size", () => {
    const f = fresh();
    sparse(join(f.tree(BOB), "main", "workspace", "node_modules"), TAR_MEMBER_MAX + 1);
    expect(census(f.copy, TIERS).report["problems"]).toEqual({ over_tar_member: 1 });
  });
});

describe("the walk of an owner's files", () => {
  it("keeps for refused.tar a name whose stored path would pass 4,096 bytes, and all below it", () => {
    const f = fresh();
    const source = join(f.work, "deep");
    mkdirSync(join(source, "x".repeat(15)), { recursive: true });
    writeFileSync(join(source, "x".repeat(15), "inner.txt"), "kept");
    writeFileSync(join(source, "ok.txt"), "carried");
    // A stored path of 4,085 bytes: its child "ok.txt" fits, a name of 15 does not.
    const path = `${IMPORTED}${`/${"a".repeat(200)}`.repeat(20)}/${"b".repeat(45)}`;
    expect(Buffer.byteLength(path)).toBe(4085);
    const tree = newTree();
    walkUser(Buffer.from(source), path, Buffer.from("m"), tree, ignoredBy(DEFAULT_IGNORES));
    expect(tree.carried.map((item) => [item.kind, item.path.slice(path.length)]))
      .toEqual([["dir", ""], ["file", "/ok.txt"]]);
    expect(tree.refused.map((refusal) => refusal.member.toString())).toEqual([`m/${"x".repeat(15)}`]);
  });

  it("carries a name a Windows computer cannot hold under a portable one, recorded, a " +
     "sibling's name never taken, and keeps a renamed file as it came for refused.tar", () => {
    const f = fresh();
    const source = join(f.work, "titled");
    mkdirSync(join(source, "Part: One"), { recursive: true });
    writeFileSync(join(source, "Part: One", "inner.md"), "in the folder");
    writeFileSync(join(source, "Chapter 1: Beginnings.md"), "colon");
    writeFileSync(join(source, "What next?.md"), "question");
    // `a-b.md` is held, so `a:b.md` and `a*b.md` take the next free names after it.
    writeFileSync(join(source, "a-b.md"), "plain");
    writeFileSync(join(source, "a:b.md"), "colon");
    writeFileSync(join(source, "a*b.md"), "star");
    writeFileSync(join(source, "CON.txt"), "device");
    writeFileSync(join(source, "trailing."), "dot");
    const tree = newTree();
    walkUser(Buffer.from(source), IMPORTED, Buffer.from("m"), tree, ignoredBy(DEFAULT_IGNORES));
    const I = IMPORTED;
    expect(tree.carried.map((item) => item.path).sort()).toEqual([I, `${I}/CON-.txt`,
      `${I}/Chapter 1- Beginnings.md`, `${I}/Part- One`, `${I}/Part- One/inner.md`,
      `${I}/What next-.md`, `${I}/a-b (2).md`, `${I}/a-b (3).md`, `${I}/a-b.md`,
      `${I}/trailing`].sort());
    expect(tree.renamed.map((each) => [each.from.slice(I.length + 1),
                                       each.path.slice(I.length + 1)]).sort()).toEqual([
      ["CON.txt", "CON-.txt"], ["Chapter 1: Beginnings.md", "Chapter 1- Beginnings.md"],
      ["Part: One", "Part- One"], ["What next?.md", "What next-.md"],
      ["a*b.md", "a-b (2).md"], ["a:b.md", "a-b (3).md"], ["trailing.", "trailing"]].sort());
    // Each renamed file kept as it came; a renamed folder's files are carried, never twice.
    expect(tree.refused.map((each) => each.member.toString()).sort()).toEqual(
      ["m/CON.txt", "m/Chapter 1: Beginnings.md", "m/What next?.md", "m/a*b.md", "m/a:b.md",
       "m/trailing."].sort());
    for (const path of tree.carried.map((item) => item.path)) {
      expect([path, unportable(path.slice(path.lastIndexOf("/") + 1))]).toEqual([path, null]);
    }
  });

  it("makes every name portable that the rule refuses", () => {
    for (const name of ["a\\b", "a:b", "x\u0000y", "tab\tname", "dots...", " ", ".", "nul",
                        "LPT1.tar.gz", "COM¹ .txt", "q?\"<>|*.md"]) {
      expect([name, unportable(portableName(name))]).toEqual([name, null]);
    }
  });

  it("keeps for refused.tar a link whose target is not UTF-8, and lists it nowhere else", () => {
    const f = fresh();
    const source = join(f.work, "linked");
    mkdirSync(source);
    symlinkSync(BAD_NAME, join(source, "odd-link"));
    symlinkSync("ok.txt", join(source, "fine-link"));
    const tree = newTree();
    walkUser(Buffer.from(source), IMPORTED, Buffer.from("m"), tree, ignoredBy(DEFAULT_IGNORES));
    expect(tree.refused.map((refusal) => refusal.member.toString())).toEqual(["m/odd-link"]);
    expect(tree.links.map((link) => link.target)).toEqual(["ok.txt"]);
  });
});

describe("an image whose tombstones cannot be read whole", () => {
  const TOMBSTONES = "CREATE TABLE deleted_principals (digest TEXT PRIMARY KEY)";
  /**
   * A store holding `digest`'s tombstone whose table and index disagree: one row's bytes
   * changed in place, so `integrity_check` reports it, and every read still works.
   */
  const corrupt = (path: string, digest: string) => {
    makeStore(path, `${TOMBSTONES}; CREATE TABLE filler (x TEXT); CREATE INDEX by_x ON filler (x);`,
              { deleted_principals: [[digest]], filler: [["a-filler-marker"]] });
    const bytes = readFileSync(path);
    const at = bytes.indexOf("a-filler-marker");
    const fd = openSync(path, "r+");
    writeSync(fd, Buffer.from("b"), 0, 1, at);
    closeSync(fd);
  };
  const identities = (f: Fixture) =>
    new DatabaseSync(join(f.work, "data", "_data", ".broker", "state", "owner-identities.db"));
  /** Bob's tombstone in alice's root store, the reviewer's probe: no shared source names him. */
  const tombstoneBob = (f: Fixture) => {
    const db = new DatabaseSync(join(f.tree(ALICE), ".tinyassets.db"));
    db.prepare("INSERT INTO deleted_principals VALUES (?)").run(sha(BOB));
    db.close();
  };
  const cases: [string, string, (f: Fixture) => Fixture["copy"] | void][] = [
    ["not mounted, the image holding Bob's tombstone", "300001/not_mounted", (f) => {
      tombstoneBob(f);
      return { ...f.copy, volume: (uid: number) => uid === 300_001
        ? { problem: "not mounted" } : f.copy.volume(uid) };
    }],
    ["an erasing owner's volume row the manifest does not pin", "300011/not_pinned", (f) => {
      const db = identities(f);
      db.prepare("INSERT INTO owner_volumes VALUES (?, 300011, 1, 'snap', NULL, NULL, 0, NULL, " +
                 "NULL)").run(ERASING.deleted_owners);
      db.close();
    }],
    ["a volume row with no snapshot whose work is not through", `${NEWBIE_UID}/unpublished`,
     (f) => {
       const db = identities(f);
       db.prepare("UPDATE owner_volumes SET work = ? WHERE principal = ?")
         .run(JSON.stringify({ kind: "running" }), NEWBIE);
       db.close();
     }],
    ["Bob's tombstone only in an unmerged log, in an erasing owner's image", "300004/unclean",
     (f) => unmergedStore(join(f.tree(DORA), ".tinyassets.db"), TOMBSTONES,
                          `INSERT INTO deleted_principals VALUES ('${sha(BOB)}')`)],
    ["a hot journal beside a center's store", "300002/unclean", (f) => {
      writeFileSync(join(f.tree(BOB), "main", ".tinyassets.db-journal"), "a journal");
    }],
    ["an unmerged log beside the centers list", "300004/unclean", (f) => {
      writeFileSync(join(f.tree(DORA), ".centers.db-wal"), "a log");
    }],
    ["a store that fails its check", "300004/not_intact",
     (f) => corrupt(join(f.tree(DORA), "diary", ".tinyassets.db"), sha(BOB))],
    ["a link in a store's place", "300004/unreadable", (f) => {
      makeStore(join(f.work, "elsewhere.db"), TOMBSTONES, { deleted_principals: [[sha(BOB)]] });
      symlinkSync(join(f.work, "elsewhere.db"), join(f.tree(DORA), ".tinyassets.db"));
    }],
    ["a link at the root no rule names", "300004/unreadable", (f) => {
      symlinkSync(f.tree(ALICE), join(f.tree(DORA), "elsewhere"));
    }],
    ["a link in place of a folder a root rule claims (scratch)", "300001/unreadable", (f) => {
      makeStore(join(f.work, "elsewhere", ".tinyassets.db"), TOMBSTONES,
                { deleted_principals: [[sha(BOB)]] });
      rmSync(join(f.tree(ALICE), "scratch"), { recursive: true, force: true });
      symlinkSync(join(f.work, "elsewhere"), join(f.tree(ALICE), "scratch"));
    }],
    ["a center that is a link", "300004/unreadable", (f) => {
      rmSync(join(f.tree(DORA), "diary"), { recursive: true });
      symlinkSync(f.tree(ALICE), join(f.tree(DORA), "diary"));
    }],
  ];
  for (const [what, at, change] of cases) {
    it(`stops the run: ${what}`, () => {
      const f = fresh();
      const copy = change(f) ?? f.copy;
      const { report, ready, table } = census(copy, TIERS);
      expect(ready).toBe(false);
      expect(report["problems"]).toMatchObject({ erasure_unread: 1 });
      expect(table).toContain(`fleet\tproblem erasure_unread\terasure/${at}`);
      // Nothing is written: Bob never reaches a folder.
      const out = join(f.work, "out");
      const priv = join(f.work, "private");
      mkdirSync(out);
      mkdirSync(priv);
      expect(() => buildBundles(copy, { out, private: priv, exclude: new Set([FOUNDER]),
                                        tiers: TIERS })).toThrow(/erasure_unread/);
      expect([...readdirSync(out), ...readdirSync(priv)]).toEqual([]);
    });
  }

  it("reads every folder at the root not dotted, a center's or the owner's, listed or not", () => {
    // Dora is withheld, her image never walked: a center her centers list does not name, and
    // a folder whose name no center has.
    for (const name of ["unlisted", "not a center"]) {
      const f = fresh();
      makeStore(join(f.tree(DORA), name, ".tinyassets.db"), TOMBSTONES,
                { deleted_principals: [[sha(BOB)]] });
      const { report, ready, table } = census(f.copy, TIERS);
      expect(ready, name).toBe(true);
      expect(report["problems"], name).toEqual({});
      expect(table, name).toContain(`${keyOf(BOB)}\terasure_pending\ttrue`);
    }
    // Alice is live: hers is refused (`unknown_center`), and its tombstone still withholds Bob.
    const g = fresh();
    makeStore(join(g.tree(ALICE), "unlisted", ".tinyassets.db"), TOMBSTONES,
              { deleted_principals: [[sha(BOB)]] });
    const live = census(g.copy, TIERS);
    expect(live.report["problems"]).toEqual({ unknown_center: 1 });
    expect(live.table).toContain(`${keyOf(BOB)}\terasure_pending\ttrue`);
  });

  it("reads a folder a root rule claims (scratch) for tombstones all the same", () => {
    // Dora is withheld, her image never walked; alice is live, her scratch its own rule's.
    for (const owner of [DORA, ALICE]) {
      const f = fresh();
      makeStore(join(f.tree(owner), "scratch", ".tinyassets.db"), TOMBSTONES,
                { deleted_principals: [[sha(BOB)]] });
      const { table } = census(f.copy, TIERS);
      expect(table, owner).toContain(`${keyOf(BOB)}\terasure_pending\ttrue`);
    }
    // And one that cannot be read whole stops the run, as for any center.
    const f = fresh();
    mkdirSync(join(f.tree(DORA), "scratch"));
    writeFileSync(join(f.tree(DORA), "scratch", ".tinyassets.db"),
                  Buffer.concat([Buffer.from("SQLite format 3\0", "latin1"), Buffer.alloc(200, 7)]));
    expect(census(f.copy, TIERS).table)
      .toContain("fleet\tproblem erasure_unread\terasure/300004/");
  });

  it("reads a store whose log is merged (an empty -wal), and every pinned image", () => {
    const f = fresh();
    writeFileSync(join(f.tree(DORA), ".centers.db-wal"), "");
    makeStore(join(f.tree(DORA), ".tinyassets.db"), TOMBSTONES, { deleted_principals: [[sha(BOB)]] });
    const { report, ready, table } = census(f.copy, TIERS);
    // Dora is withheld, her image never walked, and still her tombstone for Bob is read.
    expect(ready).toBe(true);
    expect(report["problems"]).toEqual({});
    expect(table).toContain(`${keyOf(BOB)}\terasure_pending\ttrue`);
  });
});

describe("a volume row the manifest does not pin", () => {
  it("imports an owner whose box never ran with no files, and withholds an erased owner whose " +
     "snapshot was released: the run ready", () => {
    // `provision`'s row (`{"kind": "create"}`) and the erase step's (`snapshot_id` released):
    // the old backup pins neither, and neither has an image anywhere.
    const f = fresh();
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(true);
    expect(report["problems"]).toEqual({});
    expect(report["owners"]).toMatchObject({ never_ran: 1, erased: 1 });
    expect(table).toContain(`${keyOf(NEWBIE)}\tfiles\t0`);
    expect(table).toContain(`${keyOf(NEWBIE)}\terasure_pending\tfalse`);
    expect(table).toContain(`${keyOf(ERASED)}\terased\ttrue`);
    expect(table).not.toContain(`${keyOf(NEWBIE)}\tproblem`);
    const out = join(f.work, "out");
    const priv = join(f.work, "private");
    mkdirSync(out);
    mkdirSync(priv);
    expect(buildBundles(f.copy, { out, private: priv, exclude: new Set([FOUNDER]), tiers: TIERS }))
      .toMatchObject({ bundled: 3, erased: 1, refused: {} });
    expect(readdirSync(out)).toContain(keyOf(NEWBIE));
    expect(readdirSync(out)).not.toContain(keyOf(ERASED));
  });
});

describe("a published app", () => {
  /** The old router's bindings (`published_apps.py`), and the commons' files beside them. */
  const publish = (f: Fixture, bindings: Record<string, unknown>) => {
    const dir = join(f.work, "data", "_data", ".published");
    makeStore(join(dir, ".tinyassets.db"), "CREATE TABLE agent_definitions (x)");
    mkdirSync(join(dir, "published_previews"), { recursive: true });
    writeFileSync(join(dir, "published_previews", `${sha("listing")}.png`), "png");
    writeFileSync(join(dir, "apps.json"), JSON.stringify(bindings));
    return dir;
  };

  it("holds every owner with a published app from the import until a door serves it, " +
     "counted in words, the others going on", () => {
    // `tinyassets.io/app/<slug>` answers from the old stack until `routes`, and from nothing
    // on the platform after it (`doors/src/pages.ts`): the import holds its owner, never
    // drops the binding unread. An erasing owner's app goes with her; she is withheld anyway.
    const f = fresh();
    publish(f, { "dark-night": { owner: ALICE, name: "Dark night" },
                 "dora-game": { owner: DORA, name: "Dora game" } });
    const { report, ready, table } = census(f.copy, TIERS);
    expect(ready).toBe(false);
    expect(report["problems"]).toEqual({ published_app: 1 });
    expect(table).toContain(
      `${keyOf(ALICE)}\tproblem published_app\tapp/#${sha("dark-night").slice(0, 12)}`);
    expect(table).not.toContain(`${keyOf(DORA)}\tproblem`);
    // Her tree is still measured: what holds her is no fault of it.
    expect(table).toContain(`${keyOf(ALICE)}\tentries\t`);
    const words = (report["refusals"] as Record<string, string>)["published_app"];
    expect(words).toMatch(/tinyassets\.io\/app\/<slug>.*no door serves.*close refuses/s);
    expect(words).toMatch(/until `untangle\/s6-app-serving-3` serves it.*stops holding/s);
    expect(JSON.stringify(report) + table).not.toMatch(/dark-night|Dark night|dora-game/);
    const out = join(f.work, "out");
    const priv = join(f.work, "private");
    mkdirSync(out);
    mkdirSync(priv);
    expect(buildBundles(f.copy, { out, private: priv, exclude: new Set([FOUNDER]), tiers: TIERS }))
      .toMatchObject({ bundled: 2, excluded: 1, refused: { published_app: 1 } });
    expect(readdirSync(out).sort()).toEqual([keyOf(BOB), keyOf(NEWBIE)].sort());
    // The record that keeps the run's close shut (`window.sh`), counts alone.
    expect(JSON.parse(readFileSync(join(priv, HELD), "utf8")))
      .toMatchObject({ held: { published_app: 1 } });
  });

  it("keeps the close shut on an excluded owner's published app, still backing them up", () => {
    // The founder starts fresh and is never imported, but their app's link goes dark at
    // `routes` all the same: the bundle builder counts it in the record that holds the close.
    const f = fresh();
    publish(f, { "founder-game": { owner: FOUNDER, name: "Founder game" } });
    expect(census(f.copy, TIERS).report["problems"]).toEqual({ published_app: 1 });
    const out = join(f.work, "out");
    const priv = join(f.work, "private");
    mkdirSync(out);
    mkdirSync(priv);
    const summary = buildBundles(f.copy, { out, private: priv, exclude: new Set([FOUNDER]),
                                           tiers: TIERS });
    expect(summary).toMatchObject({ bundled: 3, excluded: 1 });
    expect(summary.refused).toEqual({});
    expect(summary.held).toEqual({ published_app: 1 });
    expect(readdirSync(priv)).toContain(keyOf(FOUNDER));
    expect(JSON.parse(readFileSync(join(priv, HELD), "utf8")))
      .toMatchObject({ held: { published_app: 1 } });
  });

  it("drops the commons' store and previews unread, and holds no one with no binding", () => {
    const f = fresh();
    publish(f, {});
    writeFileSync(join(f.work, "data", "_data", ".published", "apps.json.tmp"), "{");
    const { report, ready } = census(f.copy, TIERS);
    expect(ready).toBe(true);
    expect(report["stores"])
      .toMatchObject({ "shared/.published/.tinyassets.db drop, not read": 1 });
  });

  it("refuses a binding no identity holds, a bindings file the old stack could not have " +
     "written, and an entry beside it no rule names", () => {
    const orphaned = fresh();
    publish(orphaned, { "lost-game": { owner: "user_x", name: "Lost" } });
    const { report, table } = census(orphaned.copy, TIERS);
    expect(report["problems"]).toEqual({ orphan_row: 1 });
    expect((report["owners"] as { orphan_rows: { apps: number } }).orphan_rows.apps).toBe(1);
    expect(table)
      .toContain(`fleet\tproblem orphan_row\tpublished/#${sha("lost-game").slice(0, 12)}`);
    for (const bad of [{ game: { owner: "" } }, { game: { owner: ALICE, name: "G", x: 1 } },
                       { game: "user_alice" }, []]) {
      const f = fresh();
      publish(f, bad as Record<string, unknown>);
      expect(() => census(f.copy, TIERS), JSON.stringify(bad))
        .toThrow("a published app binding is no binding the old stack wrote");
    }
    const f = fresh();
    writeFileSync(join(publish(f, {}), "mystery.json"), "{}");
    const unknown = census(f.copy, TIERS);
    expect(unknown.report["problems"]).toEqual({ unknown_entry: 1 });
    expect(unknown.table).toContain(
      `fleet\tproblem unknown_entry\tshared/.published/#${sha("mystery.json").slice(0, 12)}`);
  });
});
