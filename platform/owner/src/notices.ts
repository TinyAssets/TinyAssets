/**
 * The owner's notices: what the owner's work reports that no call fails with, kept in the owner's
 * own object for the owner to read (`OwnerDO.noticeList`), each `add` site naming its type. A
 * notice is a type and a short detail of at most `NOTICE_DETAIL` characters, cut with `CUT_SHORT`
 * past them, the platform's own words, and for a refusal (`refused`) the refusal's own words beside
 * it (`said`), cut the same: data the owner is shown apart from the words, since a refusal can
 * quote an agent's own files. A notice a run, a call or a write can tell is kept one a type and
 * detail (`once`, `refused`: an event that recurs) or one a type and subject (`state`: a state that
 * holds), so however often it is told it is one row. Only the newest `NOTICES_KEPT` stay, so a
 * report that repeats can never grow the owner's storage. Each is added in one unit of the object's
 * write gate.
 */
import { HEX64 } from "../../contract/src/ids";
import { NOTICE_DETAIL } from "../../contract/src/limits";
import { VENDOR_LIMIT } from "../../contract/src/run-events";
import type { OwnerStorage } from "./gate";
import type { Call } from "./door";

/** The newest notices kept; an older one goes as a new one comes. */
export const NOTICES_KEPT = 1000;

/**
 * What ends a notice's text that was cut: a cut is never silent, so the owner reads that
 * words are missing, and every notice puts its essential words first, so a cut loses only
 * detail (`untangle-2026-11/vendor-limit-held-wait.md` decision 4).
 */
export const CUT_SHORT = "… (cut short)";

/** The characters of a text a cut keeps before `CUT_SHORT`. */
const ROOM = NOTICE_DETAIL - [...CUT_SHORT].length;

/**
 * A subject's words as every notice of it starts, cut or whole: its first `ROOM` characters,
 * so a notice kept by its subject is found by them however its detail was cut.
 */
const head = (text: string) => [...text].slice(0, ROOM).join("");

/** Text as a notice's text column holds it: whole within `NOTICE_DETAIL`, else marked cut. */
const cut = (text: string) =>
  [...text].length <= NOTICE_DETAIL ? text : `${head(text)}${CUT_SHORT}`;

/**
 * `type`, refused where it is a vendor's limit's: that notice is kept and let go only by
 * `Notices.limitNotice`, so whether one goes is decided in one place (`Runs.#letGo`), and
 * any other way to it fails loudly here, whatever its call spells
 * (`untangle-2026-11/vendor-limit-move-2.md` decision 2).
 */
function general(type: string): string {
  if (type === VENDOR_LIMIT) {
    throw new Error(`a ${VENDOR_LIMIT} notice is kept and let go only by limitNotice`);
  }
  return type;
}

/** A notice's type and detail as kept: each cut to what its column holds. */
function kept(type: string, detail: string): [string, string] {
  return [type.slice(0, 64), cut(detail)];
}

export interface Notice {
  readonly seq: number;
  readonly at: number;
  readonly type: string;
  readonly detail: string;
  /**
   * Data beside a recurring event's notice (`refused`): a refusal's own words, or the
   * vendor's reset; else null.
   */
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
    general(type);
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
   * Keep one notice of an event that recurs (a run refused, a card filed, a lapse reported),
   * one a type and detail, its words the platform's and closed data (an agent, a code, a
   * record id), so it is bounded by them, not by the runs, calls or writes that tell it. A
   * repeat is the event again, so it takes the kept one's place, newest and dated now, as a
   * collapse key does: on a list read whole, with no read state and nothing that alerts, a
   * repeat is told by its place and date, so a cause that cleared and came back is told
   * again (`untangle-2026-11/owner-notice-bounds.md`). No reader holds a notice's `seq` as a
   * cursor (the list is read whole), and the export and the change log key a row by it, so a
   * moved row is a row gone and a row new.
   */
  once(type: string, detail: string, at: number): void {
    this.#keyed(general(type), detail, null, at);
  }

  /**
   * Keep one notice of a recurring event, as `once` does, and `said` beside it as data: the
   * newest refusal's own words (which limit, or which file and field), or the vendor's reset.
   */
  refused(type: string, detail: string, said: string, at: number): void {
    this.#keyed(general(type), detail, said, at);
  }

  /**
   * The notice of a state `subject` is in (the model an agent's runs are given, a model no
   * entry ranks), told where the state is read, often at every run: `detail`, which starts
   * with `subject`, while it holds, and null once it is read gone. One a type and subject is
   * kept, told only when its state changes: the same state again writes nothing and keeps its
   * first date, another takes its place, and a state gone lets its notice go, so it is told
   * again when it comes back. Its writes are bounded by the state's changes, not the reads.
   */
  state(type: string, subject: string, detail: string | null, at: number): void {
    general(type);
    if (detail !== null && !detail.startsWith(subject)) {
      throw new Error(`a ${type} notice's detail does not start with its subject`);
    }
    const [cutType, cutSubject] = [kept(type, subject)[0], head(subject)];
    const sql = this.#storage.sql;
    const of = "FROM owner_notices WHERE type = ? AND substr(detail, 1, ?) = ?";
    const held = sql.exec<{ detail: string }>(`SELECT detail ${of}`, cutType,
                                              [...cutSubject].length, cutSubject).toArray();
    if (detail === null ? held.length === 0
      : held.length === 1 && held[0]!.detail === kept(type, detail)[1]) {
      return;
    }
    this.#storage.transactionSync(() => {
      sql.exec(`DELETE ${of}`, cutType, [...cutSubject].length, cutSubject);
      if (detail !== null) {
        this.#insert(type, detail, null, at);
      }
    });
  }

  /**
   * Let go of `subject`'s state notice of `type` unless it is of `current`, a subject of its
   * own that starts with `subject`: for a subject whose states are versions, of which only
   * the newest can hold (a file's), read where the version is known but not yet whether it
   * holds the state. Writes only when there is one to let go.
   */
  outdated(type: string, subject: string, current: string): void {
    general(type);
    if (!current.startsWith(subject)) {
      throw new Error(`a ${type} notice's version does not start with its subject`);
    }
    const [cutType, cutSubject, cutCurrent] = [kept(type, subject)[0], head(subject),
                                                head(current)];
    const of = "FROM owner_notices WHERE type = ? AND substr(detail, 1, ?) = ? AND " +
      "substr(detail, 1, ?) != ?";
    const args = [cutType, [...cutSubject].length, cutSubject, [...cutCurrent].length,
                  cutCurrent] as const;
    const sql = this.#storage.sql;
    if (sql.exec(`SELECT 1 ${of}`, ...args).toArray().length > 0) {
      this.#storage.transactionSync(() => sql.exec(`DELETE ${of}`, ...args));
    }
  }

  /**
   * The notice of a vendor's limit on `subject` (`Runs` `vendorSubject`'s: an agent, its
   * authority, an engine's id and a credential), the one way such a notice is kept or let go
   * (every other way refuses its type, `general`): `detail`, which starts with `subject`,
   * kept as its one notice, `said` beside it, the subject's others let go and a change
   * newest, dated now, as `once` keeps one; or, with none, the subject's notice let go.
   * Whether to is its one caller's to decide (`Runs.#letGo`), which tells again at every end
   * of a limit, so writes only what changes: the same words and reset standing alone keep
   * their date, and with none to let go nothing is written.
   */
  limitNotice(subject: string, detail: string | null, said: string | null, at: number): void {
    if (detail !== null && !detail.startsWith(subject)) {
      throw new Error(`a ${VENDOR_LIMIT} notice's detail does not start with its subject`);
    }
    const [cutType, cutSubject] = [kept(VENDOR_LIMIT, subject)[0], head(subject)];
    const of = "FROM owner_notices WHERE type = ? AND substr(detail, 1, ?) = ?";
    const args = [cutType, [...cutSubject].length, cutSubject] as const;
    const sql = this.#storage.sql;
    const standing = sql.exec<{ detail: string; said: string | null }>(
      `SELECT detail, said ${of}`, ...args).toArray();
    const same = detail === null ? standing.length === 0 : standing.length === 1
      && standing[0]!.detail === kept(VENDOR_LIMIT, detail)[1]
      && standing[0]!.said === (said === null ? null : cut(said));
    if (same) {
      return;
    }
    this.#storage.transactionSync(() => {
      sql.exec(`DELETE ${of}`, ...args);
      if (detail !== null) {
        this.#insert(VENDOR_LIMIT, detail, said, at);
      }
    });
  }

  /**
   * In a revoke's unit: every notice of the outside client `client`'s sandbox let go, states
   * and events alike, since that sandbox has ended: a state of it is false now, and an event's
   * advice there can no longer be followed; each run keeps its own record (`runs`). Every
   * notice of a client's sandbox names it by the subject `<client>'s sandbox`, so the owner's
   * own notices (`your sandbox`) and another client's never match
   * (`untangle-2026-11/revoked-sandbox-notices.md`). Writes only when there is one to let go.
   */
  forgetSandbox(client: string): void {
    if (!HEX64.test(client)) {
      throw new Error("a sandbox's notices are let go by its client's id");
    }
    const of = "FROM owner_notices WHERE instr(detail, ?) > 0";
    const sandbox = `${client}'s sandbox`;
    const sql = this.#storage.sql;
    if (sql.exec(`SELECT 1 ${of} LIMIT 1`, sandbox).toArray().length > 0) {
      this.#storage.transactionSync(() => sql.exec(`DELETE ${of}`, sandbox));
    }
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

  /** The types of the notices kept, each once, sorted: what the platform's probe reads. */
  types(): string[] {
    return this.#storage.sql.exec<{ type: string }>(
      "SELECT DISTINCT type FROM owner_notices ORDER BY type").toArray().map(({ type }) => type);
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
