/**
 * Rule 0's own table (`rules.ts`): it names nothing twice (it would not load), every rule
 * says why, a shared store's table is archived into an owner's tree only by the column naming
 * each row's owner (it holds every owner's rows), and a name is matched by its exact rule or a
 * family the old stack minted, never by a default (an owner's name at the image root or a
 * center's top is theirs by one named rule, `OWNER_NAMED`, never one a platform rule gives);
 * and every table the old stack's own DDL makes in a store ruled table by table has its rule.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ACCOUNT, CENTER, type EntryRule, type Level, MOVE_LEFT, moveLeft, OWNER_NAMED, ownerNamed,
  ownerRuled, platformNamed, published, ROOT, ruleOf, SESSIONS, SHARED, tableUse,
} from "../rules";

function rules(level: Level, at = ""): [string, EntryRule][] {
  return Object.entries(level).flatMap(([name, rule]) => [[`${at}${name}`, rule] as [string, EntryRule],
    ...(rule.kind === "dir" ? rules(rule.entries, `${at}${name}/`) : [])]);
}

describe("rule 0", () => {
  it("gives every entry a reason", () => {
    for (const level of [SHARED, ACCOUNT, ROOT, CENTER, SESSIONS]) {
      for (const [name, rule] of rules(level)) {
        expect(rule.why.length, name).toBeGreaterThan(8);
      }
    }
  });

  it("archives a shared store's table into an owner's tree only by the column naming each " +
     "row's owner, and an image's store never by one", () => {
    const archives = (rule: EntryRule) => rule.kind === "store" && (rule.tables === "archive"
      || (typeof rule.tables === "object" && Object.values(rule.tables).includes("archive")));
    for (const [name, rule] of rules(SHARED)) {
      if (archives(rule)) {
        expect(rule.kind === "store" && typeof rule.tables === "object"
          && rule.owner !== null, name).toBe(true);
      }
    }
    for (const level of [ACCOUNT, ROOT, CENTER, SESSIONS]) {
      for (const [name, rule] of rules(level)) {
        expect(rule.kind !== "store" || rule.owner === null, name).toBe(true);
      }
    }
  });

  it("keeps each upload's record (name, type, digest) wherever its run store is, beside the " +
     "upload the image's custody carries", () => {
    for (const level of [ROOT, CENTER]) {
      const runs = level[".runs.db"]!;
      expect(runs.kind === "store" && tableUse(runs, "run_file_objects")).toBe("archive");
    }
  });

  it("carries live only the admission, tier, tombstones, policy and collections", () => {
    const carried = [SHARED, ACCOUNT, ROOT, CENTER, SESSIONS].flatMap((level) => rules(level))
      .flatMap(([name, rule]) => rule.kind === "store" && typeof rule.tables === "object"
        ? Object.entries(rule.tables).filter(([, use]) => use === "carry")
          .map(([table]) => `${name}/${table}`) : []);
    expect(carried.sort()).toEqual([
      ".broker/credential-custody.db/deleted_principals", ".broker/plans.db/plans",
      ".broker/state/owner-identities.db/owner_admission",
      ".broker/state/owner-identities.db/owner_identities",
      ".router-deleted-owners.sqlite3/deleted_owners", "conversations.db/collection_rows",
      "policy.db/policy",
    ]);
  });

  it("matches a store's old backup copy and the minted heartbeats, and nothing else by pattern", () => {
    expect(ruleOf(CENTER, ".conversation_memory.db.bak-premigrate-20261002"))
      .toBe(CENTER[".conversation_memory.db"]);
    expect(ruleOf(CENTER, ".worker_supervisor.queue-7.json")?.kind).toBe("drop");
    expect(ruleOf(CENTER, "AGENTS.md")?.kind).toBe("user");
    expect(ruleOf(CENTER, "chapter-1.md")).toBeNull();
    expect(ruleOf(CENTER, "AGENTS.md.bak-1")).toBeNull();
    expect(ruleOf(ROOT, "novel")).toBeNull();
    // A center's sessions folder: its locks and older session records, by their minted
    // grammar alone, and only there.
    for (const name of ["owner-control.lock", "request-continuation.lock",
                        `request-${"a".repeat(64)}.lock`, `${"b".repeat(32)}.json`]) {
      expect(ruleOf(SESSIONS, name)?.kind, name).toBe("drop");
    }
    for (const name of [`request-${"a".repeat(63)}.lock`, "request-x.lock",
                        `${"b".repeat(31)}.json`, `${"B".repeat(32)}.json`, "notes.json"]) {
      expect(ruleOf(SESSIONS, name), name).toBeNull();
    }
    expect(ruleOf(CENTER, `${"b".repeat(32)}.json`)).toBeNull();
    // The box's HOME was the image root and its tools' working folder a center: each name
    // where the tool made it, and nowhere else.
    expect([ruleOf(ROOT, ".npm")?.kind, ruleOf(CENTER, ".npm")])
      .toEqual(["drop", null]);
    expect([ruleOf(CENTER, "node_modules")?.kind, ruleOf(ROOT, "node_modules")])
      .toEqual(["user", null]);
    const packages = ROOT[".command-center-packages"]!;
    expect(packages.kind === "dir" && ruleOf(packages.entries, "blobs")?.kind).toBe("drop");
    const policy = ACCOUNT["policy.db"]!;
    expect(policy.kind === "store" && [tableUse(policy, "policy"), tableUse(policy, "receipts"),
      tableUse(policy, "once_approvals"), tableUse(policy, "coupons")])
      .toEqual(["carry", "archive", "drop", null]);
  });

  it("publishes exactly the names its rules give the platform's own entries, at any level", () => {
    for (const name of [".gitconfig", "blobs", ".agents", "owner-identities.db", "status.json"]) {
      expect(published(name), name).toBe(true);
    }
    // An owner's names (a `user` rule's), a name no rule gives, and a minted family's member.
    for (const name of ["AGENTS.md", "notes", "node_modules", "chapter-1.md",
                        ".worker_supervisor.queue-7.json", `request-${"a".repeat(64)}.lock`,
                        ".conversation_memory.db.bak-1", ""]) {
      expect(published(name), name).toBe(false);
    }
  });

  it("drops the commons wiki at the shared root, and keeps `wiki` and `.wiki` an owner's word " +
     "everywhere else: never printed, never a base a derived name is refused by", () => {
    for (const name of ["wiki", ".wiki"]) {
      expect(ruleOf(SHARED, name)?.kind, name).toBe("drop");
      expect([ruleOf(ROOT, name)?.kind, published(name), ownerRuled(name)], name)
        .toEqual(["user", false, true]);
    }
    expect(ruleOf(CENTER, "wiki")?.kind).toBe("user");
    // The owner's own names built on theirs stay theirs at the image root and a center's top.
    for (const name of [".wiki-old", ".wiki.bak", "wiki.tmp", "wiki.new"]) {
      expect([ownerNamed(ROOT, name), ownerNamed(CENTER, name)], name)
        .toEqual([OWNER_NAMED, OWNER_NAMED]);
    }
  });

  it("carries as the owner's files a name they or their agent gave at the image root or a " +
     "center's top (`OWNER_NAMED`), never one a platform rule gives, nor at another level", () => {
    expect(OWNER_NAMED.kind).toBe("user");
    expect(OWNER_NAMED.why).toMatch(/Fact 9/);
    for (const level of [ROOT, CENTER]) {
      for (const name of ["chapter-1.md", "my drafts", "AGENTS.md.bak-1",
                          `${"b".repeat(32)}.json`]) {
        expect(ownerNamed(level, name), name).toBe(OWNER_NAMED);
        // Not a default: `ruleOf` still answers that no rule of the level gives it.
        expect(ruleOf(level, name), name).toBeNull();
      }
      // A name a platform rule gives, at any level: out of place it is refused, by its name.
      for (const name of [".gitconfig", "status.json", "blobs", "owner-identities.db"]) {
        expect(ownerNamed(level, name), name).toBeNull();
      }
    }
    // A name the level's own rules give is that rule's; an owner's name out of place is theirs.
    expect([ownerNamed(ROOT, ".npm"), ownerNamed(CENTER, "AGENTS.md")]).toEqual([null, null]);
    expect([ownerNamed(ROOT, "AGENTS.md"), ownerNamed(CENTER, "knowledge")])
      .toEqual([OWNER_NAMED, OWNER_NAMED]);
    for (const level of [SHARED, ACCOUNT, SESSIONS]) {
      expect(ownerNamed(level, "chapter-1.md")).toBeNull();
    }
  });

  it("leaves a folder the move emptied of every file at the shared root to one named rule " +
     "(`MOVE_LEFT`), there alone, never a default", () => {
    expect(MOVE_LEFT.kind).toBe("hollow");
    expect(moveLeft(SHARED)).toBe(MOVE_LEFT);
    for (const level of [ACCOUNT, ROOT, CENTER, SESSIONS]) {
      expect(moveLeft(level)).toBeNull();
    }
    // Not a default: `ruleOf` still answers that no rule of the shared root gives such a name.
    expect(ruleOf(SHARED, "old-universe_1")).toBeNull();
  });

  it("tells a name a level's rule gives the platform's own entries from an owner's", () => {
    // A center's store, its credentials and runtime, a store's backup copy, a heartbeat.
    for (const name of [".tinyassets.db", ".credential-vault.json", ".credentials",
                        ".oauth-refresh", ".provider-authority", "subscriptions.json", "status.json",
                        ".conversation_memory.db.bak-1", ".worker_supervisor.queue-7.json"]) {
      expect(platformNamed(CENTER, name), name).toBe(true);
    }
    for (const name of ["AGENTS.md", "workspace", "node_modules", "chapter-1.md", ".npm"]) {
      expect(platformNamed(CENTER, name), name).toBe(false);
    }
  });

  /**
   * Each shape the platform or SQLite derives from a name of its own (`fromPlatform`): a name so
   * made from a platform name is the platform's, at the level that rules the name, and never
   * the owner's at any level; one made from an owner's name stays theirs.
   */
  const SHAPES: [string, string[], string[]][] = [
    ["SQLite's log, shared memory and rollback journal",
     [".subscription_state.db-wal", ".conversation_memory.db-shm", ".authoring.db-journal"],
     ["chapter-1.md-wal", "workspace-journal"]],
    ["SQLite's super-journal", [".conversation_memory.db-mj1A2B3C49F"], ["notes-mj0A1B2C3D"]],
    ["a store's backup copy", [".subscription_state.db.bak-premigrate",
                               ".conversation_memory.db.prerepair.bak"],
     ["AGENTS.md.bak-1", "AGENTS.md.old.bak"]],
    ["an atomic write's temporary, the name kept", [".credential-vault.json.tmp",
                                                    "subscriptions.json.k3j2x9.tmp",
                                                    ".subscriptions.json.k3j2x9.tmp",
                                                    ".credentials.json.partial",
                                                    "status.json.new",
                                                    ".worker_supervisor.queue-7.json.tmp"],
     ["chapter-1.md.tmp", ".AGENTS.md.k3j2x9.tmp", "notes.json.partial"]],
    ["an atomic write's temporary, the extension replaced", ["status.tmp", "requests.json.tmp",
                                                             "universe.new"],
     ["chapter-1.tmp", "goals.new"]],
    ["a lock beside a name", [".credentials.json.lock", ".subscriptions.json.lock",
                              "status.lock"],
     ["notes.lock", "AGENTS.md.lock"]],
    ["a copy under any suffix the old code appends (a platform file's name, then `.` or `-`)",
     [".workflow.db.legacy-20261102T030405Z", ".workflow.db.legacy-20261102T030405Z-wal",
      ".effector_consents.db.premigration", "provider_definitions.json.cutover",
      "status.json.sha256", ".credential-vault.json.draft",
      // A trailing dot, which a Windows computer cannot hold: refused at the top, never made
      // portable into the platform's own name.
      "status.json."],
     // No platform file's name begins these: a plain word (`state`, `runs`, `scratch`,
     // `reviews`) or a bare stem (`status`) is no base.
     ["notes.md", "state.md", "runs.txt", "scratch-notes.md", "reviews-q3.md", "status.md",
      "status-report.md"]],
    // A name made from one the `stem` row makes: `status.json` gives the center the stem.
    ["shapes stacked", [".subscription_state.db.bak-1-wal", ".credentials.json.4821.tmp.lock",
                        "status.tmp.lock", "status.v2.20261102T030405Z.bak-journal",
                        ".status.new-wal", "...conversation_memory.db.abc123.tmp.abc123.tmp",
                        "status.v2.20261102T030405Z.tmp", ".conversation_memory.json.new"],
     ["AGENTS.md.bak-1-wal", "notes.tmp.lock", "notes.v2.20261102T030405Z.bak-journal",
      "status.draft.tmp", "status.md.bak"]],
  ];
  for (const [shape, platform, owner] of SHAPES) {
    it(`takes a name derived from a platform name for the platform's: ${shape}`, () => {
      for (const name of platform) {
        expect(platformNamed(CENTER, name), name).toBe(true);
        expect([ownerNamed(ROOT, name), ownerNamed(CENTER, name)], name).toEqual([null, null]);
      }
      for (const name of owner) {
        expect(platformNamed(CENTER, name), name).toBe(false);
        expect([ownerNamed(ROOT, name), ownerNamed(CENTER, name)], name)
          .toEqual([OWNER_NAMED, OWNER_NAMED]);
      }
    });
  }

  it("takes a temporary under a prefix the platform names for the platform's, where it writes it",
     () => {
    // `providers/definition.py`: `mkstemp(prefix=".provdef-", suffix=".json.tmp")` beside the
    // center's `provider_definitions.json`, eight of Python's temporary name characters.
    const name = ".provdef-ab12cd_9.json.tmp";
    expect(ruleOf(CENTER, name)?.kind).toBe("drop");
    expect([platformNamed(CENTER, name), ownerNamed(CENTER, name)]).toEqual([true, null]);
    for (const other of [".provdef-ab12.json.tmp", ".provdef-AB12CD_9.json.tmp"]) {
      expect(ruleOf(CENTER, other), other).toBeNull();
    }
  });

  it("drops what the old code left beside its own files, by each writer's exact name: the " +
     "consents store set aside, the old visible locks and a session's resume lock", () => {
    // `platform_state_move.py`: the center's old consents store renamed `.premigration`, the
    // store's own rule (it drops whole).
    expect(ruleOf(CENTER, ".effector_consents.db.premigration")?.kind).toBe("store");
    // `branch_tasks.py`, `auto_ship_ledger.py` (until 1871d58cf), `subscriptions.py` and
    // `bid/execution_log.py` (until e09750aab): `<center>/<file>.lock`, empty.
    for (const name of ["branch_tasks.json.lock", "auto_ship_attempts.jsonl.lock",
                        "subscriptions.json.lock", "bid_execution_log.json.lock"]) {
      expect(ruleOf(CENTER, name)?.kind, name).toBe("drop");
      expect([ruleOf(ROOT, name), ruleOf(SESSIONS, name)], name).toEqual([null, null]);
    }
    // `agent_sessions.py` (until cea945a5f): `<32 hex>.lock` beside its record, in a sessions
    // folder alone.
    expect(ruleOf(SESSIONS, `${"b".repeat(32)}.lock`)?.kind).toBe("drop");
    for (const name of [`${"b".repeat(31)}.lock`, `${"B".repeat(32)}.lock`,
                        `${"b".repeat(33)}.lock`, `${"b".repeat(32)}.lock.tmp`]) {
      expect(ruleOf(SESSIONS, name), name).toBeNull();
    }
    expect(ruleOf(CENTER, `${"b".repeat(32)}.lock`)).toBeNull();
    // Nothing else of that writer's shapes: a copy of a copy, a lock's lock, another case.
    for (const name of [".effector_consents.db.premigration.1", "branch_tasks.json.lock.tmp",
                        "Branch_tasks.json.lock", ".effector_consents.db.Premigration"]) {
      expect(ruleOf(CENTER, name), name).toBeNull();
    }
  });

  it("takes a store's backup under its stem, a tag and a stamp for the platform's " +
     "(`memory/episodic.py`), and no owner's name built on a bare stem", () => {
    // `{source.stem}.episodic-neutral.{stamp}.bak` beside the root's `episodic.db`.
    const name = "episodic.episodic-neutral.20261102T030405Z.bak";
    expect([platformNamed(ROOT, name), ownerNamed(ROOT, name), ownerNamed(CENTER, name)])
      .toEqual([true, null, null]);
    // And beside a center's, where a universe kept its legacy stores (`LEGACY_DOMAIN`).
    expect(platformNamed(CENTER, name)).toBe(true);
    // A bare stem then `.` takes ordinary names, so it is no base: these stay the owner's.
    for (const owner of
      ["episodic.md", "status.md.bak", "status.notes", "chapter.v2.final.bak"]) {
      expect([ownerNamed(ROOT, owner), ownerNamed(CENTER, owner)], owner)
        .toEqual([OWNER_NAMED, OWNER_NAMED]);
    }
  });

  it("answers a long name on a platform stem at once, whatever its segments", () => {
    // The `stem` row is read by a regular expression: one with nested choices that overlap
    // would take exponential time on an owner's name such as this.
    const name = `rules.${"json.".repeat(48)}x`;
    const started = performance.now();
    expect([ownerNamed(CENTER, name), platformNamed(CENTER, name)]).toEqual([OWNER_NAMED, false]);
    expect(platformNamed(CENTER, `rules.${"json.".repeat(48)}tmp`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("takes a name derived from any level's platform name out of the owner's at the top", () => {
    // The shared root's credentials store, its log at the image root: never the owner's.
    for (const name of [".auth.db-wal", ".auth.db-journal", ".hosted-model-auth.db-shm"]) {
      expect([ownerNamed(ROOT, name), ownerNamed(CENTER, name)], name).toEqual([null, null]);
      expect(platformNamed(CENTER, name), name).toBe(false);
    }
    // Printed only as the exact names the rules give: a derived name may carry a tag no rule
    // publishes.
    expect([published(".auth.db"), published(".auth.db-wal")]).toEqual([true, false]);
  });
});

/**
 * The old stack's DDL by store (`old-tables.json`): rule 0's sweep, every `CREATE TABLE` of
 * `tinyassets/` placed in the store its module opens (`import12_report.md` says how). A
 * store's older names (`.workflow.db`, `.author_server.db`) hold the main store's tables.
 */
const OLD = (JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)),
                                          "old-tables.json"), "utf8")) as
  { stores: Record<string, { tables: string[] }> }).stores;
const LEVELS = { SHARED, ACCOUNT, ROOT, CENTER, SESSIONS } as const;
const ALIASES: Readonly<Record<string, string>> = { ".workflow.db": ".tinyassets.db",
                                                    ".author_server.db": ".tinyassets.db" };
const swept = (store: string): string => {
  const [where, name] = store.split(":") as [string, string];
  return `${where}:${ALIASES[name] ?? name}`;
};

describe("rule 0 against the old stack's own DDL", () => {
  const mapped = Object.entries(LEVELS).flatMap(([where, level]) => rules(level)
    .filter(([, rule]) => rule.kind === "store" && typeof rule.tables === "object")
    .map(([name, rule]) => [`${where}:${name}`, rule] as const));

  it("names every table each table-mapped store's old DDL makes", () => {
    const missing = mapped.flatMap(([store, rule]) => (OLD[swept(store)]?.tables ?? [])
      .filter((table) => rule.kind === "store" && tableUse(rule, table) === null)
      .map((table) => `${store}/${table}`));
    expect(missing).toEqual([]);
  });

  it("swept every table-mapped store, and rules each swept store table by table", () => {
    const keys = new Set(mapped.map(([store]) => swept(store)));
    expect([...keys].filter((key) => OLD[key] === undefined)).toEqual([]);
    expect(Object.keys(OLD).filter((key) => !keys.has(key))).toEqual([]);
  });
});
