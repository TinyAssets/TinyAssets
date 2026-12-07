/**
 * The starter package in the owner's object (the founder's answers of 2026-11-03): the files every
 * owner's default agent, `main`, starts from, written into the owner's files by the object itself,
 * as the owner, and kept current by one rule.
 *
 * The package is data (`platform/starter/`, read by `starter-package.ts`): a version and
 * its files, each `managed` (the platform's to update) or `personal` (`SOUL.md`, `USER.md`:
 * seeded once, never touched again). Each path the object ever wrote holds a **receipt**:
 * the version it last reconciled, the content id it installed, the content id it last
 * offered beside it, and its state.
 *
 * **Seeding.** An admitted owner with no reconciled version is seeded by the `starter` lane
 * (the object's schedule), at once: so every owner, however it first arrives (the app, or Claude or
 * ChatGPT over MCP), has `main`. Each file is written through the files plane as the
 * owner's own write (`writer` `owner`, history op `starter`, so `file_history` shows it), a
 * receipt for each, `agent.json` last: until it lands there is no agent, and a seed that
 * fails part way leaves none. A file already at a path (the owner's own) is never
 * overwritten.
 *
 * **Updates**, when the carried version is newer than the reconciled one (once a deploy, at
 * the owner's next wake or its first door that reads an agent, whichever comes first), the
 * dpkg conffile rule:
 * - a managed file whose content is still what was installed is replaced (a compare-and-swap
 *   on its etag, so an edit made meanwhile is never lost);
 * - an edited one is never overwritten: the new version is written beside it as
 *   `<file>.ta-new`, a name no engine loads, and the owner gets one notice for the pass;
 * - a deleted one is never restored (its receipt's `deleted`);
 * - a change that widens what the agent may do (more `agent.json` scopes, an `mcp.json` server
 *   or `hooks.json` hook added or changed, a new or changed script, or what the package marks
 *   `widens` for that version) arrives as a proposal even when unedited: written beside it as
 *   `.ta-new`, with a notice, applied only by the owner moving it over the file;
 * - the owner adopting an offered `.ta-new` (the file's content now the offered one) is
 *   taken as installed;
 * - a proposal a later version installs as it was offered (no longer a widening, as a renamed
 *   scope is not) takes its `.ta-new` back while it still holds the offer, with a notice.
 * Undo is the files plane's own history: every write here is a version, and `file_restore`
 * brings the last one back (the file is then the owner's edit, never replaced again).
 *
 * A pass that fails (a refused or failed write) stops where it is, keeps what it did, tells
 * the owner once for that version, and is tried again `STARTER_RETRY_S` later, as its row
 * says: never by inventing a file. Every write is a unit of the object's gate; a pass is
 * single-flight on its lane.
 */
import { definitionFileOf, definitionWidening } from "../../contract/src/agent-definition";
import { Refusal } from "../../contract/src/refusal";
import { contentIdOf } from "../../contract/src/content";
import { type Content, type Files, lostSwap } from "./files";
import { clock } from "./clock";
import { OWNER } from "./authority";
import type { OwnerStorage, Write } from "./gate";
import type { Call } from "./door";
import { NEWER, type StarterClass, type StarterFile, type StarterPackage } from "./starter-package";

/** How long a pass that failed waits before it is tried again. */
export const STARTER_RETRY_S = 300;
/** The history op of the starter's own writes. */
const STARTER_OP = "starter";

type ReceiptState = "installed" | "edited" | "deleted" | "proposed";

export interface Receipt {
  readonly path: string;
  readonly version: number;
  readonly class: StarterClass;
  readonly state: ReceiptState;
  /** The content the starter last installed there, or null when it never installed any. */
  readonly installed: string | null;
  /** The content it last wrote beside it as `.ta-new`, or null. */
  readonly offered: string | null;
}

/** Why replacing `before` with `after` at `file`'s path widens what the agent may do, or null. */
export function widening(file: StarterFile, from: number | null, before: Uint8Array | null,
                         after: Uint8Array): string | null {
  if (file.widens !== undefined && from !== null && file.widens.version > from) {
    return file.widens.why;
  }
  const definition = definitionFileOf(file.path);
  if (definition !== null) {
    const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    return definitionWidening(definition, before === null ? null : decode(before), decode(after));
  }
  if (!file.path.endsWith(".md")) {
    return before === null ? `${file.path} is a new script` : `${file.path} changes a script`;
  }
  return null;
}

type ReceiptRow = {
  path: string; version: number; class: StarterClass; state: ReceiptState; installed: string | null;
  offered: string | null;
};
type StateRow = { version: number; retry_at: number | null; noticed: number | null };

interface StarterDeps {
  readonly storage: OwnerStorage;
  readonly files: Files;
  readonly write: Write;
  /** In a unit: one owner notice. */
  readonly notice: (type: string, detail: string) => void;
  /** Whether the owner is admitted for work: a read. */
  readonly admitted: () => boolean;
  /**
   * Whether the files can take a write: the tier's numbers, which bound the files' bytes,
   * are known (a door's binding hands them). A read.
   */
  readonly ready: () => boolean;
}

export class Starter {
  readonly #deps: StarterDeps;
  /** The package it reconciles. */
  readonly #pkg: StarterPackage;
  /** The pass running now, which the lane and a door share: one at a time. */
  #running: Promise<void> | null = null;

  constructor(deps: StarterDeps, pkg: StarterPackage) {
    this.#deps = deps;
    this.#pkg = pkg;
  }

  get #sql(): OwnerStorage["sql"] {
    return this.#deps.storage.sql;
  }

  #state(): StateRow | undefined {
    return this.#sql.exec<StateRow>("SELECT version, retry_at, noticed FROM starter_state")
      .toArray()[0];
  }

  /** The receipts, by path. A read. */
  receipts(): Receipt[] {
    return this.#sql.exec<ReceiptRow>(
      "SELECT path, version, class, state, installed, offered FROM starter_receipts " +
        "ORDER BY path").toArray();
  }

  /** The version this object carries. */
  carried(): number {
    return this.#pkg.version;
  }

  /** The version last reconciled whole, 0 for none. A read. */
  version(): number {
    return this.#state()?.version ?? 0;
  }

  /** When the lane next has work: now while the carried version is not reconciled, past a retry. */
  next(now: number): number | null {
    if (!this.#deps.admitted() || !this.#deps.ready()) {
      return null;  // no write could land yet: no failure to tell of
    }
    const state = this.#state();
    if (state !== undefined && state.version >= this.#pkg.version) {
      return null;
    }
    return Math.max(now, state?.retry_at ?? now);
  }

  /**
   * The owner's files reconciled to the carried version, awaited by a door that reads an agent
   * or its files (`converse`, `run_start`, a file read, `agents_list`): a pass now when one is
   * due (a new owner's seed, or the first door after a deploy carrying a newer version, before
   * the lane's alarm), joined if one runs; nothing when none is due, or while a failed pass
   * waits its retry (its notice says why). True when it waited on a pass.
   */
  async seeded(now: number): Promise<boolean> {
    if (this.#running !== null) {
      await this.#running;
      return true;
    }
    const next = this.next(now);
    if (next === null || next > now) {
      return false;
    }
    await this.run(now);
    return true;
  }

  /** One pass, single-flight: the lane's and a door's share it. */
  run(now: number): Promise<void> {
    if (this.#running === null) {
      this.#running = this.#pass(now).finally(() => {
        this.#running = null;
      });
    }
    return this.#running;
  }

  /** One pass: the package reconciled, or the failure kept in the row and told once. */
  async #pass(now: number): Promise<void> {
    if (this.next(now) === null || this.next(now)! > now) {
      return;
    }
    const pkg = this.#pkg;
    try {
      await this.#reconcile(pkg);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      await this.#deps.write(() => {
        const state = this.#state();
        const version = pkg.version;
        this.#sql.exec(
          "INSERT INTO starter_state (only, version, retry_at, noticed) VALUES (1, 0, ?, ?) " +
            "ON CONFLICT (only) DO UPDATE SET retry_at = excluded.retry_at, " +
            "noticed = excluded.noticed", clock() + STARTER_RETRY_S, version);
        if (state?.noticed !== version) {
          this.#deps.notice("starter_failed", `your agent's starter files (version ${version}) ` +
                            `could not all be written, and are tried again: ${why}`);
        }
      });
      if (!(error instanceof Refusal)) {
        console.error("the starter pass failed; it runs again later");  // no paths or ids
      }
    }
  }

  async #reconcile(pkg: StarterPackage): Promise<void> {
    const seeded = this.version() > 0;
    const edited: string[] = [];
    const proposed: string[] = [];
    const withdrawn: string[] = [];
    /** Each proposal installed, and whether the owner's changed copy stays beside it. */
    const applied: { path: string; kept: boolean }[] = [];
    const moved: string[] = [];
    for (const file of pkg.files) {
      const bytes = new TextEncoder().encode(file.text);
      const id = contentIdOf(bytes);
      const seen = await this.#deps.write(() => {
        const receipt = this.#sql.exec<ReceiptRow>(
          "SELECT path, version, class, state, installed, offered FROM starter_receipts " +
            "WHERE path = ?", file.path).toArray()[0];
        const entry = this.#deps.files.stat(file.path);
        const content = entry?.kind === "file" ? this.#deps.files.open(file.path) : null;
        return { receipt, entry, content };
      });
      const { receipt, entry, content } = seen;
      if (receipt?.state === "deleted") {
        continue;  // never restored
      }
      if (receipt?.state === "proposed" && entry === null) {
        // A proposal of a new file not adopted yet: still a proposal, its offer kept current.
        if (receipt.offered !== id) {
          await this.#offer(file, bytes, receipt, "proposed", null, id);
          proposed.push(`${file.path}: ${widening(file, receipt.version, null, bytes)
            ?? "a newer version of a proposal you have not adopted"}`);
        }
        continue;
      }
      if (receipt !== undefined && entry === null) {
        await this.#record(file, receipt.version, "deleted", receipt.installed, receipt.offered);
        continue;
      }
      if (content?.content_id === id) {
        await this.#record(file, pkg.version, "installed", id, null);
        await this.#withdraw(file, receipt, id, withdrawn);
        continue;
      }
      if (receipt === undefined) {
        const from = seeded ? this.version() : null;
        // The owner's own file there before the starter's (or one written as the pass ran):
        // never overwritten, and a widening over it is still a proposal.
        const owned = async (current: Content | null) => {
          const why = widening(file, from, current === null ? null : await this.#bytes(current),
                               bytes);
          await this.#offer(file, bytes, null, why === null ? "edited" : "proposed", null, id);
          if (why === null) {
            edited.push(file.path);
          } else {
            proposed.push(`${file.path}: ${why}`);
          }
        };
        if (entry !== null) {
          await owned(content);
        } else if (seeded && widening(file, this.version(), null, bytes) !== null) {
          await this.#offer(file, bytes, null, "proposed", null, id);
          proposed.push(`${file.path}: ${widening(file, this.version(), null, bytes)}`);
        } else if (!await this.#install(file, await this.#movedBytes(file, moved) ?? bytes, "")) {
          await owned(await this.#deps.write(() => {
            const now = this.#deps.files.stat(file.path);
            return now?.kind === "file" ? this.#deps.files.open(file.path) : null;
          }));
        }
        continue;
      }
      if (file.class === "personal") {
        continue;  // seeded once, never updated
      }
      const base = receipt.offered !== null && content?.content_id === receipt.offered
        ? receipt.offered : receipt.installed;
      if (content !== null && content.content_id === base) {
        const before = await this.#bytes(content);
        const why = widening(file, receipt.version, before, bytes);
        if (why !== null) {
          if (receipt.offered !== id) {
            await this.#offer(file, bytes, receipt, "proposed", base, id);
            proposed.push(`${file.path}: ${why}`);
          }
        } else if (!await this.#install(file, bytes, content.entry.etag)) {
          await this.#offer(file, bytes, receipt, "edited", base, id);
          edited.push(file.path);
        } else if (receipt.state === "proposed" && receipt.offered === id) {
          // The very text it had proposed, which no longer widens (a renamed scope): installed,
          // so its copy goes too, unless the owner changed it.
          const copy = await this.#takeBack(file, id);
          if (copy !== "gone") {
            applied.push({ path: file.path, kept: copy === "kept" });
          }
        } else {
          await this.#withdraw(file, receipt, id, withdrawn);
        }
        continue;
      }
      if (receipt.offered !== id) {
        // Edited: never overwritten. A widening is still a proposal, whatever the edit.
        const why = widening(file, receipt.version, content === null ? null
          : await this.#bytes(content), bytes);
        await this.#offer(file, bytes, receipt, why === null ? "edited" : "proposed",
                          receipt.installed, id);
        if (why === null) {
          edited.push(file.path);
        } else {
          proposed.push(`${file.path}: ${why}`);
        }
      }
    }
    // A retired path's proposal not adopted: the version that retires it withdraws it too,
    // and its receipt keeps the path from coming back.
    for (const path of pkg.retired) {
      const receipt = await this.#deps.write(() => this.#sql.exec<ReceiptRow>(
        "SELECT path, version, class, state, installed, offered FROM starter_receipts " +
          "WHERE path = ?", path).toArray()[0]);
      if (receipt?.state !== "proposed") {
        continue;
      }
      const gone = { path, class: receipt.class, text: "" } satisfies StarterFile;
      const before = withdrawn.length;
      await this.#withdraw(gone, receipt, "", withdrawn);
      if (withdrawn.length > before || await this.#deps.write(
        () => this.#deps.files.stat(path) === null)) {
        await this.#record(gone, receipt.version, "deleted", receipt.installed, null);
      }
    }
    await this.#deps.write(() => {
      const kept = [...pkg.files.map((file) => file.path), ...pkg.retired];
      this.#sql.exec(`DELETE FROM starter_receipts WHERE path NOT IN (${
        kept.map(() => "?").join(", ")})`, ...kept);
      this.#sql.exec(
        "INSERT INTO starter_state (only, version, retry_at, noticed) VALUES (1, ?, NULL, NULL) " +
          "ON CONFLICT (only) DO UPDATE SET version = excluded.version, retry_at = NULL, " +
          "noticed = NULL", pkg.version);
      if (edited.length > 0) {
        this.#deps.notice("starter_update", `TinyAssets updated your agent's starter files ` +
          `(version ${pkg.version}). You edited ${edited.length === 1 ? "this one" : "these"}, ` +
          `so ${edited.length === 1 ? "it was" : "they were"} left as you made them, and the ` +
          `new version is beside ${edited.length === 1 ? "it" : "each"} as ${NEWER}: ${
            edited.join(", ")}. Ask your agent to merge, or delete the ${NEWER} file.`);
      }
      if (moved.length > 0) {
        // The managed files still holding text from before this version (the owner's edits,
        // and proposals not adopted): they may still name the old place.
        const held = this.#sql.exec<{ path: string }>(
          "SELECT path FROM starter_receipts WHERE class = 'managed' AND state IN " +
            "('edited', 'proposed') ORDER BY path").toArray()
          .map((row) => row.path).filter((path) => this.#deps.files.stat(path) !== null);
        this.#deps.notice("starter_moved", `Your agent's files moved (version ${pkg.version}): ${
          moved.join("; ")}. The starter's files now read the new place, and the old file is ` +
          "left as it was. " + (held.length === 0
            ? "Delete it when you like, once nothing of your own still names it."
            : `${held.length === 1 ? "This file keeps" : "These files keep"} your own text ` +
              `until you adopt the ${NEWER} copy beside ${held.length === 1 ? "it" : "each"}, ` +
              `and may still read the old file, so keep it until then: ${held.join(", ")}.`));
      }
      if (withdrawn.length > 0) {
        this.#deps.notice("starter_withdrawn", `A TinyAssets update (version ${pkg.version}) ` +
          `takes back what it had proposed for ${withdrawn.join(", ")}: the ${NEWER} ` +
          `${withdrawn.length === 1 ? "copy is" : "copies are"} gone, and nothing you have ` +
          "was changed by it.");
      }
      if (applied.length > 0) {
        const one = applied.length === 1;
        const taken = applied.filter((each) => !each.kept).map((each) => each.path);
        const gone = taken.length === 0 ? ""
          : `, so the ${NEWER} ${taken.length === 1 ? "copy" : "copies"}${
            taken.length === applied.length ? "" : ` beside ${taken.join(", ")}`} ${
            taken.length === 1 ? "is" : "are"} gone`;
        this.#deps.notice("starter_applied", `A TinyAssets update (version ${pkg.version}) ` +
          `installed what it had proposed for ${applied.map((each) => each.kept
            ? `${each.path} (your changed copy is kept beside it as ${NEWER})` : each.path)
            .join(", ")}: it no longer widens what your agent may do (its scopes were ` +
          `renamed)${gone}. Your earlier ${one ? "file is in its" : "files are in their"} ` +
          "history (file_restore).");
      }
      if (proposed.length > 0) {
        this.#deps.notice("starter_proposal", `A TinyAssets update (version ${pkg.version}) ` +
          `widens what your agent may do, so nothing changes until you accept it. Each waits ` +
          `beside its file as ${NEWER}: ${proposed.join("; ")}. To accept one, ask your agent ` +
          `to adopt it, or replace the file with the ${NEWER} copy yourself; to refuse it, ` +
          `delete the ${NEWER} copy.`);
      }
    });
  }

  /** The content's bytes, inline or fetched. */
  async #bytes(content: Content): Promise<Uint8Array> {
    if (content.inline !== undefined) {
      return content.inline;
    }
    const parts = await this.#deps.files.fetch((content.chunks ?? []).map(({ sha256 }) =>
      ({ sha256 })));
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.byteLength;
    }
    return out;
  }

  /**
   * The file written at its path, as the owner, against `expected` (`""` creates only, an
   * etag replaces only that version), and its receipt; false when someone else's write won.
   */
  async #install(file: StarterFile, bytes: Uint8Array, expected: string): Promise<boolean> {
    try {
      await this.#deps.files.write(file.path, bytes, { expected, writer: OWNER,
                                                       op: STARTER_OP });
    } catch (error) {
      if (lostSwap(error)) {
        return false;
      }
      throw error;
    }
    await this.#record(file, this.#pkg.version, "installed", contentIdOf(bytes), null);
    return true;
  }

  /**
   * The bytes to seed a moved personal file with: the owner's file at its old path when it is
   * theirs (changed from what the starter installed there, or never the starter's), its move
   * told in `moved`; null to seed the package's own text.
   */
  async #movedBytes(file: StarterFile, moved: string[]): Promise<Uint8Array | null> {
    const from = file.moved_from;
    if (from === undefined) {
      return null;
    }
    const found = await this.#deps.write(() => {
      const entry = this.#deps.files.stat(from);
      const receipt = this.#sql.exec<{ installed: string | null }>(
        "SELECT installed FROM starter_receipts WHERE path = ?", from).toArray()[0];
      return { content: entry?.kind === "file" ? this.#deps.files.open(from) : null, receipt };
    });
    if (found.content === null || found.content.content_id === found.receipt?.installed) {
      return null;  // gone, or the starter's own text untouched: the new text is seeded
    }
    moved.push(`${from} is now ${file.path}, copied with what it held`);
    return this.#bytes(found.content);
  }

  /**
   * A proposal a later version withdrew (its file now installed as something else): its
   * `.ta-new` removed while it still holds the offered bytes, so nothing withdrawn can be
   * adopted. One the owner changed is theirs, and stays.
   */
  async #withdraw(file: StarterFile, receipt: Receipt | undefined, installed: string,
                  withdrawn: string[]): Promise<void> {
    if (receipt?.state !== "proposed" || receipt.offered === null
        || receipt.offered === installed) {
      return;
    }
    if (await this.#takeBack(file, receipt.offered) === "taken") {
      withdrawn.push(file.path);
    }
  }

  /**
   * The `.ta-new` copy beside `file` removed while it still holds `offered`, the bytes the
   * starter wrote there (`taken`); else what became of it: the owner changed it (theirs, and
   * `kept`), or there is none (`gone`).
   */
  async #takeBack(file: StarterFile, offered: string): Promise<"taken" | "kept" | "gone"> {
    const path = `${file.path}${NEWER}`;
    const copy = await this.#deps.write(() => {
      const entry = this.#deps.files.stat(path);
      return entry?.kind === "file" ? this.#deps.files.open(path) : null;
    });
    if (copy === null) {
      return "gone";
    }
    if (copy.content_id !== offered) {
      return "kept";
    }
    try {
      await this.#deps.write(() => this.#deps.files.remove(path, {
        expected: copy.entry.etag, recursive: false, writer: OWNER }));
    } catch (error) {
      if (lostSwap(error)) {
        return this.#takeBack(file, offered);  // changed as the pass ran: read again
      }
      throw error;
    }
    return "taken";
  }

  /** The version written beside the file as `.ta-new`, and the receipt that says so. */
  async #offer(file: StarterFile, bytes: Uint8Array, receipt: Receipt | null,
               state: "edited" | "proposed", installed: string | null, id: string):
      Promise<void> {
    await this.#deps.files.write(`${file.path}${NEWER}`, bytes, {
      expected: null, writer: OWNER, op: STARTER_OP });
    await this.#record(file, receipt?.version ?? this.#pkg.version, state, installed, id);
  }

  #record(file: StarterFile, version: number, state: ReceiptState, installed: string | null,
          offered: string | null): Promise<void> {
    return this.#deps.write(() => {
      this.#sql.exec(
        "INSERT INTO starter_receipts (path, version, class, state, installed, offered) " +
          "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (path) DO UPDATE SET version = excluded.version, " +
          "class = excluded.class, state = excluded.state, installed = excluded.installed, " +
          "offered = excluded.offered", file.path, version, file.class, state, installed, offered);
    });
  }
}

// -- THE DOORS: the `starter` rows' handlers (`owner/doors.json`) ---------------------------------

/** What the `starter` doors reach: the starter package's receipts. */
export interface StarterDoorNeeds {
  readonly starter: Starter;
}

export const starterDoors = Object.freeze({
  /**
   * The starter package's receipts (`starter.ts`): each path it wrote, the version, and
   * whether it stands as installed, edited, deleted or proposed; with the version the owner's
   * files were last reconciled to and the version this code carries.
   */
  starterReceipts(o: StarterDoorNeeds, _call: Call<undefined>):
      { version: number; carried: number; receipts: Receipt[] } {
    return { version: o.starter.version(), carried: o.starter.carried(),
           receipts: o.starter.receipts() };
  },
});
