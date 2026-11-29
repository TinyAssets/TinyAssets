/**
 * The owner's notices: what the owner's work reports that no call fails with, kept in the
 * owner's own object for the owner to read (`OwnerDO.noticeList`), each `add` site naming its
 * type. A notice is a type and a short detail cut to `NOTICE_DETAIL` characters, the
 * platform's own words, and for a refusal (`refused`) the refusal's own words beside it
 * (`said`), cut the same: data the owner is shown apart from the words, since a refusal can
 * quote an agent's own files. A notice a run, a call or a write can tell is kept one a type
 * and detail (`once`), so however often it repeats it is one row. Only the newest
 * `NOTICES_KEPT` stay, so a report that repeats can never grow the owner's storage. Each is
 * added in one unit of the object's write gate.
 */
import { NOTICE_DETAIL } from "../../contract/src/limits";
import type { OwnerStorage } from "./gate";
import type { Call } from "./door";

/** The newest notices kept; an older one goes as a new one comes. */
export const NOTICES_KEPT = 1000;

/** Text cut to what a notice's text column holds. */
const cut = (text: string) => [...text].slice(0, NOTICE_DETAIL).join("");

/** A notice's type and detail as kept: each cut to what its column holds. */
function kept(type: string, detail: string): [string, string] {
  return [type.slice(0, 64), cut(detail)];
}

export interface Notice {
  readonly seq: number;
  readonly at: number;
  readonly type: string;
  readonly detail: string;
  /** The newest refusal's own words, for a refusal's notice (`refused`); else null. */
  readonly said: string | null;
}

/** What a refusal's notice says of its `said`, so each such notice points at it alike. */
export const SAID_BESIDE = "the newest refusal's own words are beside this notice";

/**
 * Where a card's notice sends the owner: the app's Home lists every waiting card under this
 * heading (`doors/app/app.js` `home`), so the notice names no card and is one an asker.
 */
export const WAITING_ON_HOME = "under Waiting for you, on Home";

export class Notices {
  readonly #storage: OwnerStorage;

  constructor(storage: OwnerStorage) {
    this.#storage = storage;
  }

  /** Keep one notice, and drop what falls past the newest `NOTICES_KEPT`. */
  add(type: string, detail: string, at: number): void {
    this.#storage.transactionSync(() => this.#insert(type, detail, null, at));
  }

  /** In a transaction: one notice kept, and what falls past the newest `NOTICES_KEPT` let go. */
  #insert(type: string, detail: string, said: string | null, at: number): void {
    const sql = this.#storage.sql;
    sql.exec("INSERT INTO owner_notices (at, type, detail, said) VALUES (?, ?, ?, ?)", at,
             ...kept(type, detail), said === null ? null : cut(said));
    sql.exec("DELETE FROM owner_notices WHERE seq <= " +
               "(SELECT seq FROM owner_notices ORDER BY seq DESC LIMIT 1 OFFSET ?)",
             NOTICES_KEPT);
  }

  /**
   * Keep one notice of a type and detail, its words the platform's and closed data (an
   * agent, a code, a record id), so it is bounded by them, not by the runs, calls or writes
   * that tell it. A repeat takes the kept one's place, newest and dated now, as a collapse
   * key does: on a list read whole, with no read state and nothing that alerts, a repeat is
   * told by its place and date, so a cause that cleared and came back is told again, and one
   * that holds stays newest (`untangle-2026-11/owner-notice-bounds.md`). No reader holds a
   * notice's `seq` as a cursor (the list is read whole), and the export and the change log
   * key a row by it, so a moved row is a row gone and a row new.
   */
  once(type: string, detail: string, at: number): void {
    this.#keyed(type, detail, null, at);
  }

  /**
   * Keep one notice of a refusal, as `once` does, and `said`, the refusal's own words, beside
   * it as data: the newest refusal's, so the owner reads why the latest was refused, which
   * limit or which file and field.
   */
  refused(type: string, detail: string, said: string, at: number): void {
    this.#keyed(type, detail, said, at);
  }

  #keyed(type: string, detail: string, said: string | null, at: number): void {
    const [cutType, cutDetail] = kept(type, detail);
    this.#storage.transactionSync(() => {
      this.#storage.sql.exec("DELETE FROM owner_notices WHERE type = ? AND detail = ?", cutType,
                             cutDetail);
      this.#insert(type, detail, said, at);
    });
  }

  /** Every kept notice, newest first. */
  list(): Notice[] {
    return this.#storage.sql.exec<{ seq: number; at: number; type: string; detail: string;
                                    said: string | null }>(
      "SELECT seq, at, type, detail, said FROM owner_notices ORDER BY seq DESC").toArray();
  }
}

// -- THE DOORS: the `notices` rows' handlers (`owner/doors.json`) ---------------------------------

/** What the `notices` doors reach: the notices. */
export interface NoticesDoorNeeds {
  readonly notices: Notices;
}

export const noticesDoors = Object.freeze({
  /** The owner's notices, newest first (`notices.ts`). */
  noticeList(o: NoticesDoorNeeds, _call: Call<undefined>): { notices: Notice[] } {
    return { notices: o.notices.list() };
  },
});
