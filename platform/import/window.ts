/**
 * The import window's steps after staging (`import_research.md` §4, slice 5), each through the
 * import queue and answered in the staging bucket (the dark platform serves no HTTP, and only
 * the doors reach an owner's object), each safe to run again from any point:
 *
 * - `verify`: one `check` message an owner (`contract/src/import-message.ts`); its answer and
 *   pages read back over R2's S3 API and held to the owner's own bundle (`check.ts`), which must
 *   show 0 missing, 0 extra and 0 different. The doors' `importCheck` is the record of what
 *   failed, the dead-letter queue only a hint, since a step the consumer dropped is
 *   acknowledged and never reaches it. Each owner's import must also be done (its marker,
 *   `doneName`: the queue's backlog is no field of the Queues API's queue, so the import's own
 *   marker says it is drained). The result goes to the window's record (`--record`, 0600).
 * - `admit`: first its own deletion check, made by window.sh's admit from the current off-host
 *   requests right before it and taken once (`deletions.ts`), so no admit runs on an older
 *   read; then, only once every bundle it admits verified clean in the record and the
 *   dead-letter queue is empty, each withheld owner (one whose original owner asked to be
 *   deleted) discarded and unstaged, as `wipe` discards; then one `admit` message for each
 *   other owner, in turn, each answered before the next (the doors set its tier, admit it,
 *   suspend it for each old reason, then write its `o:` record). One owner that failed blocks
 *   every admit: going on without it is the founder's call, never this step's. It never
 *   admits an owner the old stack never admitted (`absent`), nor a withheld one.
 * - `wipe`: one `discard` message an owner whose index is still staged (`importDiscard`: no
 *   tombstone, no erased record, no issuer's deletion), each answer's namespace kept in the
 *   record (the doors delete each one's `o:` record before its wipe); then any
 *   `o:rehearsal-<run>-` record the directory still lists deleted, and the staging
 *   bucket's `<run>/` objects; then the proof: the `o:rehearsal-<run>-` listing, the `<run>/`
 *   listing, and each discarded namespace's listing in the files bucket, each empty. Durable
 *   Objects keep a point-in-time copy for 30 days (`owner/src/erasure.ts`), recoverable by
 *   Cloudflare alone.
 * - `close`: the window's, of every run (`r7-rotation-driver.md` item 8, the founder's B): it
 *   passes only when every bundle index the staging bucket holds names an owner the directory
 *   lists, so no owner the import may have written is out of the rotation's reach; else it
 *   names each owner left, by run and ordinal, and changes nothing. On the real window's pass,
 *   the workflow's next step deletes the doors' `IMPORT_KEY` (`unkey`), on its runner.
 * - `dlq`: the dead-letter queue read over its HTTP pull consumer (added when it has none; no
 *   Worker consumes it, and a Worker config may name no pull consumer: wrangler refuses one),
 *   reported by bundle ordinal and op; its messages are deleted only with `--delete`, otherwise
 *   left to come back when their lease ends.
 *
 * Stdout holds counts and ordinals alone, never an owner's name, key or namespace (`cli.ts`);
 * the record keeps the keys and namespaces, 0600. Deleted at the cutover with the job.
 */
import { randomBytes } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  answerName, BUNDLE_INDEX, BUNDLE_OWNER, type BundleOwner, bundlePrefix, doneName, type Entry,
  IMPORT_KEY, importMac, type ImportMessage, type ImportOp, importMessage, NO_ROWS, type Paged,
  pageNumber, rehearsalRun, type Row, rowsSum, RUN, stagedName,
} from "../contract/src/import-message";
import { DEFAULT_TIER } from "../contract/src/control";
import { objectPrefix } from "../contract/src/files";
import { HEX16, OWNER_ENTRY } from "../contract/src/ids";
import type { ImportNames } from "../contract/src/import-names";
import { QUEUES } from "../contract/src/queue-names";
import type { Cloudflare } from "../deploy/cloudflare";

import { type Answers, clean, type Differences, differences, expectedOf } from "./check";
import { takeCheck } from "./deletions";
import {
  bundlesIn, checkRun, cloudflareOf, type Fetcher, type Inputs, queueId, s3Request, type Staged,
} from "./stage";

/** How a step waits and reads the clock: the process's, or a test's. */
export interface Clock {
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  /** How long a step waits for each answer, and how often it looks. */
  readonly waitMs: number;
  readonly everyMs: number;
}

export const CLOCK: Clock = Object.freeze({
  now: () => new Date(),
  sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  waitMs: 30 * 60_000, everyMs: 5_000,
});

/** The window's record: what verify found, and what wipe discarded, by owner key. */
export interface WindowRecord {
  readonly run: string;
  readonly verified: Record<string, { readonly bundle: string; readonly clean: boolean;
                                      readonly differences: Differences }>;
  readonly discarded: Record<string, { readonly bundle: string; readonly namespace: string | null }>;
}

/** The record at `file`, or a new one for `run`; one of another run is refused. */
export function readRecord(file: string, run: string): WindowRecord {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { run, verified: {}, discarded: {} };
  }
  const record = JSON.parse(text) as WindowRecord;
  if (record.run !== run) {
    throw new Error("the record is another run's: refused");
  }
  return record;
}

/** The record written whole, 0600, so a step killed while writing leaves the last one. */
export function writeRecord(file: string, record: WindowRecord): void {
  writeFileSync(`${file}.next`, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.next`, file);
}

/** The window's network: the live names it reaches, its inputs, a fetcher, and the clock. */
export interface Window {
  readonly names: ImportNames;
  readonly inputs: Inputs;
  readonly fetcher: Fetcher;
  readonly clock: Clock;
}

async function ok(window: Window, request: Request, what: string): Promise<Response> {
  const answer = await window.fetcher(request);
  if (!answer.ok) {
    throw new Error(`${what} was refused (${answer.status}): nothing more is done`);
  }
  return answer;
}

/** An object of a bucket, as text, or null when the bucket has none. */
async function getText(window: Window, bucket: string, name: string): Promise<string | null> {
  const answer = await window.fetcher(s3Request(window.inputs, "GET", bucket, name, {}, null,
                                                window.clock.now()));
  if (answer.status === 404) {
    return null;
  }
  if (!answer.ok) {
    throw new Error(`a read of the ${bucket} bucket was refused (${answer.status})`);
  }
  return answer.text();
}

const XML_ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" });
const unescaped = (text: string) => text.replace(/&(amp|lt|gt|quot|apos);/g,
                                                  (_m, name: string) => XML_ENTITIES[name]!);

/** Every key a bucket lists under `prefix` (ListObjectsV2), or the first `most` of them. */
export async function listKeys(window: Window, bucket: string, prefix: string,
                               most = Number.MAX_SAFE_INTEGER): Promise<string[]> {
  const keys: string[] = [];
  let token: string | null = null;
  do {
    const query: Record<string, string> = { "list-type": "2", prefix,
                                            "max-keys": String(Math.min(1000, most)) };
    if (token !== null) {
      query["continuation-token"] = token;
    }
    const answer = await ok(window, s3Request(window.inputs, "GET", bucket, "", query, null,
                                              window.clock.now()), `a listing of ${bucket}`);
    const xml = await answer.text();
    keys.push(...[...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => unescaped(m[1]!)));
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
      ? unescaped(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "")
      : null;
  } while (token !== null && token !== "" && keys.length < most);
  return keys.slice(0, most);
}

/** One message for `staged`, of `op`, MAC'd under the window's key, with its ask. */
export function askOf(staged: Staged, run: string, op: Exclude<ImportOp, "import">,
                      importKey: string, ask = randomBytes(8).toString("hex")): ImportMessage {
  return { op, owner: staged.owner, bundle: staged.bundle, prefix: bundlePrefix(run, staged.key),
           mac: importMac(importKey, op, staged.owner, staged.bundle), ask };
}

/** The answer at `name`, waited for: its JSON, or a loud failure past the wait. */
async function answered(window: Window, name: string): Promise<Record<string, unknown>> {
  const until = window.clock.now().getTime() + window.clock.waitMs;
  for (;;) {
    const text = await getText(window, window.names.staging_bucket, name);
    if (text !== null) {
      return JSON.parse(text) as Record<string, unknown>;
    }
    if (window.clock.now().getTime() >= until) {
      throw new Error("an answer did not come within the wait: read the dead-letter queue " +
                      "(dlq), then run the step again");
    }
    await window.clock.sleep(window.clock.everyMs);
  }
}

/** A message sent, then its answer waited for; a refused send throws, nothing more sent. */
async function ask(window: Window, queue: string, message: ImportMessage):
    Promise<Record<string, unknown>> {
  await cloudflareOf(window.inputs.apiToken, window.fetcher)
    .send(window.inputs.account, queue, message);
  return answered(window, answerName(message.prefix, message.ask!));
}

/** A bundle's manifest entries and rows, from its folder. */
function bundleContent(staged: Staged): { entries: Entry[]; rows: Row[] } {
  const paged = <T>(kind: Paged, key: string): T[] => staged.parts
    .flatMap((name) => {
      const n = pageNumber(kind, name);
      return n === null ? [] : [{ n, name }];
    })
    .sort((a, b) => a.n - b.n)
    .flatMap(({ name }) => (JSON.parse(readFileSync(join(staged.dir, name), "utf8")) as
      Record<string, T[]>)[key]!);
  return { entries: paged<Entry>("manifest", "entries"), rows: paged<Row>("rows", "rows") };
}

/** A check's pages of `part`, read back from its first until one says no more follows. */
async function checkPages(window: Window, prefix: string, ask: string, part: string):
    Promise<Record<string, unknown>[]> {
  const pages: Record<string, unknown>[] = [];
  for (let page = 0; ; page += 1) {
    const text = await getText(window, window.names.staging_bucket,
                               answerName(prefix, ask, `${part}-${page}`));
    if (text === null) {
      throw new Error("a check's page is missing from the staging bucket: run verify again");
    }
    const read = JSON.parse(text) as Record<string, unknown>;
    pages.push(read);
    if (read["more"] !== true) {
      return pages;
    }
  }
}

/** What a step did, by bundle ordinal: counts and words alone. */
export interface StepSummary {
  readonly bundles: number;
  readonly clean: number;
  readonly lines: readonly string[];
}

/**
 * `verify`: each owner's import done, then checked, its answer held to its bundle; the result
 * by ordinal, and in the record. Clean only when every owner is.
 */
export async function verify(out: string, run: string, window: Window, recordFile: string,
                             print: (line: string) => void): Promise<StepSummary> {
  checkRun(run);
  const bundles = bundlesIn(out);
  const queue = await queueId(window.inputs, window.fetcher, QUEUES.IMPORTS);
  const record = readRecord(recordFile, run);
  const lines: string[] = [];
  let cleanCount = 0;
  for (const [n, staged] of bundles.entries()) {
    const prefix = bundlePrefix(run, staged.key);
    const done = await getText(window, window.names.staging_bucket, doneName(prefix));
    let found: Differences;
    if (done === null || (JSON.parse(done) as { bundle?: unknown }).bundle !== staged.bundle) {
      found = { missing: [], extra: [], different: ["import: not done (no marker)"] };
    } else {
      const message = askOf(staged, run, "check", window.inputs.importKey);
      const answer = await ask(window, queue, message);
      if (typeof answer["refused"] === "string" || answer["bundle"] !== staged.bundle) {
        found = { missing: [], extra: [], different: ["check: refused by the doors"] };
      } else {
        const [files, chunks, rows] = await Promise.all(["files", "chunks", "rows"].map(
          (part) => checkPages(window, prefix, message.ask!, part)));
        const answers: Answers = {
          entries: files!.flatMap((page) => page["entries"] as Answers["entries"]),
          chunks: chunks!.flatMap((page) => page["chunks"] as Answers["chunks"]),
          rows: rows!.reduce((sum: { count: number; sum: string }, page) => ({
            count: sum.count + (page["count"] as number),
            sum: rowsSum(sum.sum, page["sum"] as string) }), { count: 0, sum: NO_ROWS }),
          state: answer as unknown as Answers["state"],
        };
        const { entries, rows: bundleRows } = bundleContent(staged);
        found = differences(expectedOf(entries, bundleRows), answers, DEFAULT_TIER);
      }
    }
    const isClean = clean(found);
    cleanCount += isClean ? 1 : 0;
    record.verified[staged.key] = { bundle: staged.bundle, clean: isClean, differences: found };
    writeRecord(recordFile, record);
    const line = `bundle ${n + 1} of ${bundles.length}: ${found.missing.length} missing, ` +
      `${found.extra.length} extra, ${found.different.length} different`;
    lines.push(line);
    print(line);
  }
  return { bundles: bundles.length, clean: cleanCount, lines };
}

/** Every bundle verified clean in the record, by its digest: else why not, counted. */
function unverified(bundles: readonly Staged[], record: WindowRecord): number {
  return bundles.filter((staged) => record.verified[staged.key]?.bundle !== staged.bundle
    || record.verified[staged.key]?.clean !== true).length;
}

/**
 * `admit`, after its own deletion check (`takeCheck`, taken once, before anything else): every
 * owner it admits verified clean and the dead-letter queue empty, or nothing is done; then
 * each withheld owner discarded; only then each other owner admitted in turn, its answer read
 * before the next. A withheld owner is never sent an admit.
 */
export async function admit(out: string, run: string, window: Window, recordFile: string,
                            checkFile: string, print: (line: string) => void):
    Promise<StepSummary> {
  checkRun(run);
  const bundles = bundlesIn(out);
  const withheld = takeCheck(checkFile, run, bundles);
  const admitting = bundles.filter((staged) => !withheld.has(staged.key));
  const record = readRecord(recordFile, run);
  const failed = unverified(admitting, record);
  if (failed > 0) {
    throw new Error(`${failed} of ${admitting.length} owners did not verify clean: no owner is ` +
                    "admitted (going on without one is the founder's call)");
  }
  for (const staged of admitting) {
    const owner = JSON.parse(readFileSync(join(staged.dir, BUNDLE_OWNER), "utf8")) as
      Partial<BundleOwner>;
    if (owner.admission?.state !== "admitted" && owner.admission?.state !== "suspended") {
      throw new Error("a bundle's owner is one the old stack never admitted: no owner is admitted");
    }
  }
  const dead = await deadLetters(window, out, run, false, () => undefined);
  if (dead.messages > 0) {
    throw new Error(`the dead-letter queue holds ${dead.messages} messages: no owner is ` +
                    "admitted until it is read and empty");
  }
  const queue = await queueId(window.inputs, window.fetcher, QUEUES.IMPORTS);
  const which = (n: number) => `bundle ${n + 1} of ${bundles.length}`;
  for (const [n, staged] of bundles.entries()) {
    if (withheld.has(staged.key)) {
      await discardOwner(window, queue, run, staged, record, recordFile, which(n), print);
    }
  }
  const lines: string[] = [];
  for (const [n, staged] of bundles.entries()) {
    if (withheld.has(staged.key)) {
      continue;
    }
    const answer = await ask(window, queue, askOf(staged, run, "admit", window.inputs.importKey));
    if (typeof answer["refused"] === "string" || answer["bundle"] !== staged.bundle) {
      throw new Error(`bundle ${n + 1}'s admit was refused by the doors: nothing more is admitted`);
    }
    const line = `${which(n)}: admitted (${String(answer["state"])})`;
    lines.push(line);
    print(line);
  }
  return { bundles: bundles.length, clean: admitting.length, lines };
}

/** The directory's KV namespace id, by its title. */
async function directoryId(window: Window): Promise<string> {
  const id = (await cloudflareOf(window.inputs.apiToken, window.fetcher)
    .namespaces(window.inputs.account)).get(window.names.directory);
  if (id === undefined) {
    throw new Error(`the account lists no KV namespace ${window.names.directory}: nothing is done`);
  }
  return id;
}

/** What a wipe proved: each listing's count, every one 0 when the wipe holds. */
export interface WipeProof {
  readonly records: number;
  readonly staged: number;
  readonly namespaces: number;
  readonly objects: number;
}

/**
 * Whether `staged`'s index is in the staging bucket. The doors read it before any op, and an
 * import writes only from what is staged, so an owner can hold imported data only while its
 * index is staged or after its admit; `wipe` deletes a run's staging only once every one of
 * its owners is discarded.
 */
async function indexStaged(window: Window, run: string, staged: Staged): Promise<boolean> {
  return await getText(window, window.names.staging_bucket,
                       stagedName(bundlePrefix(run, staged.key), BUNDLE_INDEX)) !== null;
}

/**
 * One owner discarded, for `wipe` and for `admit`'s withheld owners: while its index is still
 * staged, its `discard` answered, its namespace kept in the record, then its staging deleted,
 * the index last, so `close` reads it as discarded and a step killed anywhere converges.
 */
async function discardOwner(window: Window, queue: string, run: string, staged: Staged,
                            record: WindowRecord, recordFile: string, which: string,
                            print: (line: string) => void): Promise<void> {
  if (!await indexStaged(window, run, staged)) {
    return;
  }
  const answer = await ask(window, queue, askOf(staged, run, "discard", window.inputs.importKey));
  if (answer["discarded"] !== true || answer["bundle"] !== staged.bundle) {
    throw new Error(`${which}'s discard was refused by the doors: nothing more is done (an ` +
                    "owner admitted already is erased with the deploy kit's mode erase)");
  }
  const namespace = answer["namespace"];
  record.discarded[staged.key] = { bundle: staged.bundle,
                                   namespace: typeof namespace === "string" ? namespace : null };
  writeRecord(recordFile, record);
  const prefix = bundlePrefix(run, staged.key);
  const index = stagedName(prefix, BUNDLE_INDEX);
  const keys = (await listKeys(window, window.names.staging_bucket, `${prefix}/`))
    .filter((key) => key !== index);
  for (const key of [...keys, index]) {
    await ok(window, s3Request(window.inputs, "DELETE", window.names.staging_bucket, key, {}, null,
                               window.clock.now()), "a staging delete");
  }
  print(`${which}: discarded`);
}

/** Each bundle index the staging bucket holds under `prefix`: its name, run and key. */
async function stagedIndexes(window: Window, prefix: string):
    Promise<{ name: string; run: string; key: string }[]> {
  return (await listKeys(window, window.names.staging_bucket, prefix)).flatMap((name) => {
    const [run = "", key = "", ...part] = name.split("/");
    return RUN.test(run) && HEX16.test(key) && part.join("/") === BUNDLE_INDEX
      ? [{ name, run, key }] : [];
  });
}

/**
 * `wipe`: each owner whose index is still staged discarded (its namespace kept in the record,
 * so a run again proves it too, and its `o:` record deleted by the doors before its wipe), then
 * any of the rehearsal's `o:` records left (a discard by doors from before they deleted it)
 * and the staging prefix deleted, then each listing read and proved empty. It refuses first,
 * changing nothing, while the run's staging holds an index its `out` names no bundle of (the
 * run bundled again, on a new host, since it staged it): deleting it would leave that owner's
 * data with no index, so `close` would read it as discarded.
 */
export async function wipe(out: string, run: string, window: Window, recordFile: string,
                           print: (line: string) => void): Promise<WipeProof> {
  checkRun(run);
  const bundles = bundlesIn(out);
  const record = readRecord(recordFile, run);
  const named = new Set(bundles.map((staged) => staged.key));
  const unnamed = (await stagedIndexes(window, `${run}/`)).filter(({ key }) => !named.has(key));
  if (unnamed.length > 0) {
    throw new Error(`run ${run} stages ${unnamed.length} bundle index(es) its bundles do not ` +
                    "name: nothing is discarded or deleted (admit or discard each from the " +
                    "bundles that staged it)");
  }
  const queue = await queueId(window.inputs, window.fetcher, QUEUES.IMPORTS);
  for (const [n, staged] of bundles.entries()) {
    await discardOwner(window, queue, run, staged, record, recordFile,
                       `bundle ${n + 1} of ${bundles.length}`, print);
  }
  const directory = await directoryId(window);
  const cloudflare = cloudflareOf(window.inputs.apiToken, window.fetcher);
  const prefix = `${OWNER_ENTRY}rehearsal-${run}-`;
  // The run's own records: a run whose id extends this one's (`r1-x` of `r1`) shares the prefix.
  const runs = async () => (await cloudflare.keys(window.inputs.account, directory, prefix))
    .filter((key) => rehearsalRun(key.slice(OWNER_ENTRY.length)) === run);
  await cloudflare.deleteKeys(window.inputs.account, directory, await runs());
  const staging = window.names.staging_bucket;
  for (const key of await listKeys(window, staging, `${run}/`)) {
    await ok(window, s3Request(window.inputs, "DELETE", staging, key, {}, null,
                               window.clock.now()), "a staging delete");
  }
  const namespaces = [...new Set(Object.values(record.discarded)
    .flatMap((each) => each.namespace === null ? [] : [each.namespace]))];
  let objects = 0;
  for (const ns of namespaces) {
    objects += (await listKeys(window, window.names.files_bucket, objectPrefix(ns), 1)).length;
  }
  const proof = { records: (await runs()).length,
                  staged: (await listKeys(window, staging, `${run}/`, 1)).length,
                  namespaces: namespaces.length, objects };
  print(`the directory lists ${proof.records} rehearsal records of the run, the staging bucket ` +
        `${proof.staged} objects of it, and the files bucket ${proof.objects} objects under ` +
        `the ${proof.namespaces} discarded namespaces`);
  return proof;
}

/** What the close found: every staged owner, and those left by run and ordinal. */
export interface CloseSummary {
  readonly owners: number;
  readonly left: readonly string[];
}

/**
 * `close`: every bundle index in the staging bucket, of every run, read for its owner, and
 * held to the directory's `o:` listing, the one the rotation sweeps. An index no longer staged
 * is a discarded owner's (`wipe`). Each owner left is named by its run and its ordinal among
 * the run's staged indexes, by key (the run's `out`'s order); nothing is written or deleted.
 */
export async function close(window: Window, print: (line: string) => void):
    Promise<CloseSummary> {
  const staging = window.names.staging_bucket;
  const runs = new Map<string, string[]>();
  for (const { name, run } of await stagedIndexes(window, "")) {
    runs.set(run, [...runs.get(run) ?? [], name]);
  }
  const listed = new Set(await cloudflareOf(window.inputs.apiToken, window.fetcher)
    .keys(window.inputs.account, await directoryId(window), OWNER_ENTRY));
  const left: string[] = [];
  let owners = 0;
  for (const [run, indexes] of [...runs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const [n, name] of indexes.sort().entries()) {
      const text = await getText(window, staging, name);
      const owner = text === null ? null : (JSON.parse(text) as { owner?: unknown }).owner;
      if (text !== null && typeof owner !== "string") {
        throw new Error(`run ${run}'s staged index ${n + 1} names no owner: nothing is closed`);
      }
      owners += owner === null ? 0 : 1;
      if (owner !== null && !listed.has(`${OWNER_ENTRY}${owner}`)) {
        const line = `run ${run}, bundle ${n + 1} of ${indexes.length}: left, staged and not ` +
          "admitted";
        left.push(line);
        print(line);
      }
    }
  }
  print(left.length === 0
    ? `every one of the ${owners} staged owners is admitted, and every other discarded: the ` +
      "window may close"
    : `${left.length} of ${owners} staged owners are neither admitted nor discarded: the ` +
      "window stays open (admit each, in this run or a later one, or wipe a rehearsal's run)");
  return { owners, left };
}

/**
 * The window closed: the doors' `IMPORT_KEY` deleted with the doors' own token, then their
 * secret listing read back without it, so the kit's rotation may run (`deploy.ts`
 * `rotationNamespaces`). The workflow runs it on its runner, for the real window alone, once
 * the host's `close` passed. The delete deploys the version it makes at once, so doors serving
 * two versions (a split) stop it before it (`Cloudflare.serving`).
 */
export async function unkey(cloudflare: Cloudflare, account: string, doors: string,
                            print: (line: string) => void): Promise<void> {
  if ((await cloudflare.secrets(account, doors)).includes(IMPORT_KEY)) {
    await cloudflare.serving(account, doors);
    await cloudflare.deleteSecret(account, doors, IMPORT_KEY);
    if ((await cloudflare.secrets(account, doors)).includes(IMPORT_KEY)) {
      throw new Error(`${doors} still lists ${IMPORT_KEY} after its deletion: the window is open`);
    }
  }
  print(`${doors} holds no ${IMPORT_KEY}: the import window is closed`);
}

/** What the dead-letter queue held, by bundle ordinal and op. */
export interface DeadLetters {
  readonly messages: number;
  readonly by: Readonly<Record<string, number>>;
  readonly deleted: number;
}

/**
 * `dlq`: every message the dead-letter queue holds, pulled over its HTTP pull consumer (added
 * when it has none) and counted by bundle ordinal (`out`'s, by its key in the message's
 * prefix) and op; acknowledged, so deleted, only with `remove`, else left to come back.
 */
export async function deadLetters(window: Window, out: string | null, run: string | null,
                                  remove: boolean, print: (line: string) => void):
    Promise<DeadLetters> {
  const dead = window.names.dead_letter_queue;
  const queue = await queueId(window.inputs, window.fetcher, dead);
  const cloudflare = cloudflareOf(window.inputs.apiToken, window.fetcher);
  const account = window.inputs.account;
  const consumers = await cloudflare.consumers(account, queue);
  if (consumers.some((type) => type !== "http_pull")) {
    throw new Error(`${dead} has a Worker consumer: it is read by none but this step`);
  }
  if (consumers.length === 0) {
    await cloudflare.addPullConsumer(account, queue, {
      batch_size: 100, max_retries: 100, visibility_timeout_ms: 60_000 });
    print(`${dead} had no reader: its HTTP pull consumer is added`);
  }
  const ordinals = new Map((out === null ? [] : bundlesIn(out))
    .map((staged, n) => [staged.key, n + 1]));
  const seen = new Map<string, string>();
  const by: Record<string, number> = {};
  // Every unacknowledged message, the ones an earlier read still leases too (a pull skips them).
  let backlog = 0;
  for (;;) {
    const pulled = await cloudflare.pull(account, queue, 100, 60_000);
    backlog = Math.max(backlog, pulled.backlog);
    const fresh = pulled.messages.filter((message) => !seen.has(message.id));
    if (fresh.length === 0) {
      break;
    }
    for (const message of fresh) {
      seen.set(message.id, message.lease);
      let label = "out of shape";
      try {
        const parsed = importMessage(pulledBody(message.body));
        const [at, key] = parsed.prefix.split("/");
        label = run !== null && at !== run ? `another run, ${parsed.op}`
          : `bundle ${ordinals.get(key!) ?? "?"}, ${parsed.op}`;
      } catch {
        // counted as out of shape
      }
      by[label] = (by[label] ?? 0) + 1;
    }
  }
  let deleted = 0;
  if (remove && seen.size > 0) {
    const leases = [...seen.values()].filter((lease) => lease !== "");
    await cloudflare.ack(account, queue, leases);
    deleted = leases.length;
  }
  for (const [label, count] of Object.entries(by).sort()) {
    print(`${label}: ${count} dead-lettered`);
  }
  const messages = Math.max(seen.size, backlog);
  print(`${dead}: ${messages} messages, ${deleted} deleted` +
        (remove ? "" : " (none is deleted without --delete)"));
  return { messages, by, deleted };
}

/**
 * A pulled message's body: the pull API hands a `json` message base64-encoded (Cloudflare's
 * pull consumers docs, "Content types"); plain JSON text is taken too.
 */
function pulledBody(body: unknown): unknown {
  if (typeof body !== "string") {
    return body;
  }
  try {
    return JSON.parse(body);
  } catch {
    return JSON.parse(Buffer.from(body, "base64").toString("utf8"));
  }
}
