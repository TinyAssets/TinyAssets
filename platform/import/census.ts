/**
 * The census (`import_research.md` §1, slice 1): read-only counts of a backup copy, rule 0
 * held over every store, table and entry (`rules.ts`), and each owner's fit against the new
 * platform's own limits: `FILE_DEFAULTS` (`max_file_bytes`), the stored-path rules
 * (`contract/src/paths.ts`, read by the survey), the tier's storage from the control
 * record, and the file index's ceiling, each on the tree the bundle builder would make
 * (`build.ts`): both the storage and the index measured by the owner's object itself taking
 * the tree (`object.ts`). Every later choice is made from its numbers; each refusal at a
 * limit, and each owner held for an app it published, is told in words (`refusalWords`).
 *
 * Its report is counts, and each refusal's shape in words from closed lists (`describe.ts`):
 * no principal, no name an owner chose, no path, no content, no secret, no key. The
 * per-owner table is keyed by `sha256(principal)[:16]` and is the caller's to keep 0600: it
 * also says where each refused entry is in the copy (`placeIn`), for the operator's read.
 */
import { lstatSync, readdirSync } from "node:fs";

import type { Tiers } from "../contract/src/control";
import { INLINE_BYTES } from "../contract/src/limits";
import { FILE_DEFAULTS } from "../contract/src/file-defaults";
import { INDEX_BYTES } from "../owner/src/manifest";

import { fileSha256, layout, nameText } from "./backup";
import { OwnerObject } from "./object";
import { inMemory } from "./sqlite";
import { type Built, buildTree, type Fit, fitOf, type PolicyImport, tierOf } from "./build";
import {
  type Code, type Copy, type Fleet, type Owner, type Problem, type Refusal, survey, withoutDigest,
} from "./survey";
import { TAR_MEMBER_MAX } from "./tar";

/**
 * The backup copy's own integrity, before anything is read from it (research §4.4): the
 * archive's hash is the manifest's and each pinned image's is its pin's (over the
 * uncompressed image, `dr-owner-restore.py`).
 */
export function verifyCopy(copy: Copy): Problem[] {
  const where = layout(copy.work);
  const problems: Problem[] = [];
  const archive = where.archive(copy.manifest.archive);
  if (!exists(archive) || fileSha256(archive) !== copy.manifest.sha256) {
    problems.push({ code: "manifest_archive", at: "archive" });
  }
  for (const pin of copy.manifest.snapshots) {
    const image = where.image(pin.uid);
    if (!exists(image)) {
      problems.push({ code: "image_missing", at: `pin/${pin.uid}` });
    } else if (fileSha256(image) !== pin.sha256) {
      problems.push({ code: "image_mismatch", at: `pin/${pin.uid}` });
    }
  }
  return problems;
}

function exists(path: string): boolean {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

/** Whether the old stack erased the owner (its admission reads erased). */
export function erased(owner: Owner): boolean {
  return owner.erasure === "erased";
}

/**
 * Whether the owner is withheld from every bundle: any erasure fact names them
 * (`erasure.ts`), erased or with the erasure not yet through (the person's request
 * honoured, though the backup predates its end).
 */
export function withheld(owner: Owner): boolean {
  return owner.erasure !== null;
}

/**
 * What holds an owner from the import beside its tree, refused and counted:
 * - one the old stack never admitted (no `owner_admission` row: `admission.py`'s "absent",
 *   `OwnerUnadmitted`), so slice 5's admit step never admits one by accident;
 * - each app the owner published (`published`), whose link no door serves after `routes`
 *   (`doors/src/pages.ts`), so no published app goes dark at `routes` unseen (founder call 7).
 */
export function ownerProblems(owner: Owner): Problem[] {
  return [...owner.admission === null ? [{ code: "never_admitted" as const,
                                            at: `owner/${owner.key}` }] : [],
          ...owner.published.map((slug) => ({ code: "published_app" as const,
                                              at: `app/${slug}` }))];
}

/** The largest regular file at or below `source`, never following a link. */
function largestBelow(source: Buffer): number {
  const stat = lstatSync(source);
  if (stat.isFile()) {
    return stat.size;
  }
  if (!stat.isDirectory()) {
    return 0;
  }
  let largest = 0;
  for (const name of readdirSync(source, { encoding: "buffer" })) {
    largest = Math.max(largest, largestBelow(Buffer.concat([source, Buffer.from("/"), name])));
  }
  return largest;
}

/**
 * What refuses an owner before its tree is made, read from sizes alone: a file past the
 * platform's largest or the tier's storage, or a file past what a tar member can hold in `refused.tar` or `ignored.tar`. So a 40 GiB file
 * is refused by its size, never read.
 */
export function precheck(owner: Owner, tiers: Tiers | null): Problem[] {
  const tree = owner.tree;
  const at = `owner/${owner.key}`;
  const largest = [...tree.carried.map((item) => item.size), ...tree.archived.map((a) => a.size)]
    .reduce((a, b) => Math.max(a, b), 0);
  const members = (list: readonly Refusal[]) =>
    list.reduce((a, member) => Math.max(a, largestBelow(member.source)), 0);
  const problems: Problem[] = [];
  if (largest > FILE_DEFAULTS.max_file_bytes) {
    problems.push({ code: "over_file_bytes", at });
  }
  const tier = tiers === null ? undefined : tierOf(owner, tiers);
  if (tier !== undefined && largest > tier.storage_bytes) {
    problems.push({ code: "over_storage", at });
  }
  if (Math.max(members(tree.refused), members(tree.ignoredTrees)) > TAR_MEMBER_MAX) {
    problems.push({ code: "over_tar_member", at });
  }
  return problems;
}

/**
 * The owner's fit, measured on its tree as the bundle builder makes it (written to `dir`,
 * or counted and not kept) and as the owner's object takes it (`object.ts`), once nothing
 * refuses it first; and its old policy, refused when it does not map (`policy.ts`). With
 * `tiers` null (a backup, which neither the limits nor the new rules bind, its old policy
 * kept verbatim) only what a tar cannot hold refuses it.
 */
export function measure(owner: Owner, copy: Copy, tiers: Tiers | null, dir: string | null):
    { built: Built | null; fit: Fit | null; problems: Problem[] } {
  const first = precheck(owner, tiers)
    .filter((problem) => tiers !== null || problem.code === "over_tar_member");
  if (first.length > 0) {
    return { built: null, fit: null, problems: first };
  }
  const measured = (object: OwnerObject | null) => {
    const built = buildTree(owner, copy, dir, object);
    if (tiers === null) {
      return { built, fit: null, problems: [] };
    }
    const fit = fitOf(owner, built, tiers, object?.written() ?? null);
    const mapped = built.policy.mapped;
    return { built, fit, problems: [...fit.problems, ...("problem" in mapped
      ? [{ code: mapped.problem, at: `owner/${owner.key}` }] : [])] };
  };
  const tier = tiers === null ? undefined : tierOf(owner, tiers);
  return tier === undefined ? measured(null) : inMemory((store) =>
    measured(new OwnerObject(owner.principal, tier.storage_bytes, store)));
}

/**
 * The operator's words for each refusal whose fix is outside the import: at one of the
 * platform's limits, the measure, its ceiling, and the fix, which is the owner's (research §3:
 * the import never raises a setting); for a published app, what serves it; for a box's work at
 * the backup, the old stack's drain. The per-owner table names the owner and its measure.
 */
const refusalWords = (): Partial<Record<Code, string>> => ({
  pending_work: "an owner's box had work at the backup (awake, or its sleep's snapshot not " +
    "yet published), so its pinned image may be older than its files: before the backup, " +
    "wait until every box asleep has its snapshot published (`platform/deploy/checklist.md`, " +
    "the old stack's stop), then take the backup again and census that copy; the same copy " +
    "counts it again",
  over_file_bytes: `a file larger than the platform's largest, ${FILE_DEFAULTS.max_file_bytes} ` +
    "bytes (the table's `largest`): ask the owner to remove it, then run the census again",
  over_storage: "more bytes in files and rows than the owner's tier stores: a file larger " +
    "than it, or the owner's object refused the rows' and the tree's writes at it " +
    "(`storage_full`; the table's `stored` is what the object stored then, after " +
    "`index_writes` of the writes; each tier's figure is the control record's): ask the owner " +
    "to delete what they no longer need, then run the census again",
  over_file_index: "more files and versions than one owner's file index holds: the owner's " +
    `object refused the tree's writes at the index's ceiling, ${INDEX_BYTES} bytes ` +
    "(`file_index_full`; the table's `index_bytes` is what the index held then, after " +
    "`index_writes` of the tree's writes): ask the owner to delete files they no longer need, " +
    "then run the census again",
  over_tar_member: "a refused name or an ignored folder holding a file larger than one tar " +
    `member holds, ${TAR_MEMBER_MAX} bytes: ask the owner to remove it, then run the census ` +
    "again",
  published_app: "an app the owner published at tinyassets.io/app/<slug> (the table names it " +
    "by its slug's digest), which the old stack serves until `routes` and no door serves " +
    "after it (founder call 7): the run's close refuses while one is held, an excluded " +
    "owner's too, and every run holds it again until `untangle/s6-app-serving-3` serves it on " +
    "an origin of its own and stops holding its slug",
});

/**
 * Where `place` is in the copy, from its work folder, for the table on the host alone: as JSON
 * text, or `hex:` and its bytes where it is not UTF-8. The operator reads the entry there.
 */
function placeIn(work: string, place: Buffer): string {
  const from = Buffer.from(`${work}/`);
  const path = place.subarray(0, from.length).equals(from) ? place.subarray(from.length) : place;
  const text = nameText(path);
  return text === null ? `hex:${path.toString("hex")}` : JSON.stringify(text);
}

const tally = <T extends string>(items: readonly T[]): Record<string, number> => {
  const found: Record<string, number> = {};
  for (const item of [...items].sort()) {
    found[item] = (found[item] ?? 0) + 1;
  }
  return found;
};

export interface Census {
  /** The counts that may leave the host: no principal, no owner's name, no secret. */
  readonly report: Record<string, unknown>;
  /** The per-owner table, keyed by owner key, one row a line (keep it 0600). */
  readonly table: string;
  readonly ready: boolean;
  readonly fleet: Fleet;
}

/** The census of a backup copy. */
export function census(copy: Copy, tiers: Tiers): Census {
  const copyProblems = verifyCopy(copy);
  const fleet = survey(copy);
  const live = fleet.owners.filter((owner) => !withheld(owner));
  const fits = new Map<string, Fit>();
  const owned = new Map<string, Problem[]>();
  const policies = new Map<string, PolicyImport>();
  for (const owner of live) {
    const problems = [...owner.tree.problems, ...ownerProblems(owner)];
    if (owner.tree.problems.length === 0) {
      const measured = measure(owner, copy, tiers, null);
      problems.push(...measured.problems);
      if (measured.built !== null) {
        policies.set(owner.key, measured.built.policy);
      }
      if (measured.fit !== null) {
        fits.set(owner.key, measured.fit);
      }
    }
    owned.set(owner.key, problems);
  }
  const problems = [...copyProblems, ...fleet.problems, ...[...owned.values()].flat()];
  const stores: Record<string, number> = {};
  for (const store of [...fleet.stores, ...fleet.owners.flatMap((owner) => owner.tree.stores)]) {
    if (store.tables.length === 0) {
      // A store kept only in the final backup, never read: how many there are.
      stores[`${store.at} drop, not read`] = (stores[`${store.at} drop, not read`] ?? 0) + 1;
    }
    for (const table of store.tables) {
      const key = `${store.at}/${table.table} ${table.use}`;
      stores[key] = (stores[key] ?? 0) + table.rows;
    }
  }
  const sum = (pick: (owner: Owner) => number) => live.reduce((a, owner) => a + pick(owner), 0);
  const files = (owner: Owner) => owner.tree.carried.filter((item) => item.kind === "file");
  const most = (pick: (fit: Fit) => number) =>
    [...fits.values()].reduce((a, fit) => Math.max(a, pick(fit)), 0);
  const mapped = [...policies.values()].flatMap((p) => "document" in p.mapped ? [p.mapped] : []);
  const report = {
    backup: { pins: copy.manifest.snapshots.length, verified: copyProblems.length === 0 },
    owners: {
      identities: fleet.owners.length,
      imported: live.length,
      erased: fleet.owners.filter(erased).length,
      erasure_pending: fleet.erasurePending,
      admission: tally(fleet.owners.map((owner) => owner.admission?.state ?? "absent")),
      tier: tally(live.map((owner) => owner.plan?.tier ?? "none")),
      with_customer: live.filter((owner) => owner.plan?.customer_id != null).length,
      with_subscription: live.filter((owner) => owner.plan?.subscription_id != null).length,
      not_authkit: fleet.owners.filter((owner) => !owner.principal.startsWith("user_")).length,
      with_volume: fleet.owners.filter((owner) => owner.volume !== null).length,
      no_volume: fleet.noVolume,
      // A box never run, or one whose local image the old stack lost before any snapshot
      // (`image_absent`): either way no files, imported empty.
      never_ran: fleet.neverRan,
      centers: sum((owner) => owner.centers.length),
      retired_centers: sum((owner) => owner.centers.filter((center) => center.retired).length),
      orphan_accounts: fleet.orphanAccounts,
      orphan_rows: fleet.orphans,
    },
    tombstones: { by_principal: fleet.tombstones.principals.length,
                  digest_only: fleet.tombstones.digests.length },
    files: {
      files: sum((owner) => files(owner).length),
      dirs: sum((owner) => owner.tree.carried.length - files(owner).length),
      bytes: sum((owner) => files(owner).reduce((a, item) => a + item.size, 0)),
      inline_files: sum((owner) => files(owner).filter((f) => f.size <= INLINE_BYTES).length),
      largest: most((fit) => fit.largest),
      links: sum((owner) => owner.tree.links.length),
      refused_names: sum((owner) => owner.tree.refused.length),
      ignored: sum((owner) => owner.tree.ignored),
      ignored_trees: sum((owner) => owner.tree.ignoredTrees.length),
      specials: sum((owner) => owner.tree.specials),
      hardlinks: sum((owner) => owner.tree.hardlinks),
      sqlite_in_user_files: sum((owner) => owner.tree.sqliteInUser),
      archived_stores: sum((owner) => owner.tree.archived.length),
      // What an owner or their agent named at the image root or a center's top, carried as
      // their files (`OWNER_NAMED`): how many at each, never a name or a digest.
      owner_named: { root: sum((owner) => owner.tree.ownerNamed.root),
                     center: sum((owner) => owner.tree.ownerNamed.center) },
    },
    rows: { policies: sum((owner) => owner.tree.rows.policy),
            collection_rows: sum((owner) => owner.tree.rows.collection),
            body_bytes: sum((owner) => owner.tree.rows.body_bytes) },
    fit: {
      most_entries: most((fit) => fit.entries),
      most_stored: most((fit) => fit.object?.stored ?? 0),
      most_index_bytes: most((fit) => fit.object?.index_bytes ?? 0),
    },
    // The old policies mapped (d3 §N7): who had none or never set a rule (the old defaults
    // written), who set some, and egress `ask`. A spend cap or an unreadable document is a
    // problem (`policy_spend`, `policy_unreadable`), counted with the rest.
    policy: {
      none: [...policies.values()].filter((p) => p.old === null).length,
      never_set: mapped.filter((m) => m.entries === 0).length,
      entries: mapped.filter((m) => m.entries > 0).length,
      egress_ask: mapped.filter((m) => m.egressAsk).length,
      rules_written: mapped.reduce((a, m) => a + (m.document.actions?.length ?? 0), 0),
      not_carried: tally(mapped.flatMap((m) => m.notCarried.map((item) => item.why))),
    },
    stores,
    // Each owned shared table's rows by where they went: archived to their owners (as many as
    // the bundles copy), the platform's own and a withheld owner's dropped, refused.
    shared_rows: fleet.sharedRows,
    problems: tally(problems.map((problem) => problem.code)),
    // Each refused entry, unknown center and orphan row, by its code, its level (its name when
    // a rule elsewhere gives it, else `<level>/#`) and its shape (`describe.ts`: words from
    // closed lists, never a name an owner chose), so the operator settles each from the log;
    // the per-owner table names each by its digest and says where it is.
    described: tally(problems.flatMap((problem) => problem.shape === undefined ? []
      : [`${problem.code} ${withoutDigest(problem.at)}: ${problem.shape}`])),
    // What each refusal outside the import's own fix means, for the operator: the table names
    // each owner and its measure.
    refusals: Object.fromEntries(Object.entries(refusalWords())
      .filter(([code]) => problems.some((problem) => problem.code === code))),
    ready: problems.length === 0,
  };
  const lines = ["key\tfield\tvalue"];
  for (const owner of fleet.owners) {
    const fit = fits.get(owner.key);
    const row = (field: string, value: unknown) => lines.push(`${owner.key}\t${field}\t${value}`);
    row("uid", owner.uid);
    row("admission", owner.admission === null ? "absent"
      : [owner.admission.state, ...owner.admission.reasons].join(","));
    row("tier", owner.plan?.tier ?? "none");
    row("erased", erased(owner));
    row("erasure_pending", owner.erasure === "pending");
    row("centers", owner.centers.length);
    row("files", files(owner).length);
    if (fit !== undefined) {
      row("entries", fit.entries);
      row("inline_bytes", fit.inline_bytes);
      row("largest", fit.largest);
      if (fit.object !== null) {
        row("stored", fit.object.stored);
        row("index_bytes", fit.object.index_bytes);
        row("index_writes", `${fit.object.written} of ${fit.object.writes}`);
      }
    }
    row("links", owner.tree.links.length);
    row("refused_names", owner.tree.refused.length);
    row("ignored", owner.tree.ignored);
    row("owner_named_root", owner.tree.ownerNamed.root);
    row("owner_named_center", owner.tree.ownerNamed.center);
    const policy = policies.get(owner.key);
    if (policy !== undefined && "document" in policy.mapped) {
      row("policy_old", policy.old !== null);
      row("policy_entries", policy.mapped.entries);
      row("policy_egress_ask", policy.mapped.egressAsk);
      row("policy_rules", policy.mapped.document.actions?.length ?? 0);
      row("policy_not_carried", policy.mapped.notCarried.length);
    }
    for (const store of owner.tree.stores) {
      for (const table of store.tables) {
        row(`rows ${store.at}/${table.table}`, table.rows);
      }
    }
    for (const problem of owned.get(owner.key) ?? []) {
      row(`problem ${problem.code}`, problem.at);
      if (problem.place !== undefined) {
        row(`place ${problem.at}`, placeIn(copy.work, problem.place));
      }
    }
  }
  for (const problem of [...copyProblems, ...fleet.problems]) {
    lines.push(`fleet\tproblem ${problem.code}\t${problem.at}`);
    if (problem.place !== undefined) {
      lines.push(`fleet\tplace ${problem.at}\t${placeIn(copy.work, problem.place)}`);
    }
  }
  return { report, table: `${lines.join("\n")}\n`, ready: report.ready, fleet };
}
