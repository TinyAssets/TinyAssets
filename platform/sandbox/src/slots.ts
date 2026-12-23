/**
 * The waiting line for one more running sandbox (`SandboxSlots`, a Durable Object of the
 * sandbox Worker's own, one by name for the whole platform): E2B runs as many sandboxes as
 * its plan allows, and an owner whose start found no room waits here, in the order it came,
 * never refused and never polled.
 *
 * - **A turn.** A start that needs one more running sandbox (a create, or a resume that is
 *   not a renewal's) may try only while no one waits, or when its owner is the first in
 *   line, so a newcomer never takes a freed slot ahead of an owner that waited longer.
 * - **The doorbell.** Each sandbox the platform pauses or kills (a release, an idle reap, an
 *   erasure, a renewal that found no run) rings the first owner in line: a message on the
 *   ring queue (`RING`), which the doors Worker takes to that owner's object
 *   (`sandboxRung`), whose waiting runs then start again through their whole admission. A
 *   start that got its sandbox leaves the line and rings the next (room may be left); one
 *   that found none again keeps its place; an owner with no run waiting leaves.
 * - **A renewal keeps its slot.** A renewing sandbox is paused for about a second, which
 *   frees a slot in E2B's count; it holds that slot here (`reserve`) across its pause and
 *   resume, and every start counts the slots held as taken (`turn`), so the first owner in
 *   line cannot create into it (the founder's rule: no run dies at the ceiling). Giving it
 *   back rings the line.
 * - **What no doorbell sees.** E2B's count is the team's: a sandbox outside the platform
 *   that ends, or E2B's own capacity coming back (`503`), rings nothing. So while anyone
 *   waits, the first in line is rung again, its wait doubling from `LEASE_TTL_S` (the
 *   transient failure's back-off, with no count) up to the plan's runtime ceiling, the
 *   longest any running sandbox runs before it is paused or renewed: a technical ceiling,
 *   not a poll of E2B.
 * - **The founder's pages** (founder, 2026-11-28: "we will need a way of knowing when we hit
 *   this limit so we can upgrade then"). Every start that reads E2B's count gives the line
 *   its reading of the room (`read`): what is taken against the control record's
 *   `sandbox_concurrency_ceiling`, the two read together nowhere else. The line pages the
 *   founder through the pager queue (`PAGES`, which the doors send to the pager,
 *   `doors/src/pager.ts`) when 80% of the ceiling is taken, when all of it is (the next start
 *   waits), and at once when E2B refused one more running sandbox (`AtLimit`). Each is told
 *   once a day while starts still read it (`RETELL_MS`), and at once at a raised ceiling:
 *   told is kept by the ceiling and the time it was told at. The line cannot learn whether the
 *   founder's pager took a page (the doors send it, and nothing comes back), so a page lost
 *   on the way (no pager keys yet, Pushover down past the queue's retries, then its
 *   dead-letter queue) is told again the next day the room is still that full. A page is
 *   claimed before it is sent, so starts reading at once send it once.
 *
 * It holds owner ids and an order, and what it told the founder at which ceiling and when,
 * nothing else; an owner's erasure takes its row.
 */
import { DurableObject } from "cloudflare:workers";

import type { Page } from "../../contract/src/canary";
import { LEASE_TTL_S } from "../../contract/src/lease";
import { migrate } from "../../contract/src/migrate";

import { SLOTS_MIGRATIONS } from "./schema";
import LOCK from "../migrations/SandboxSlots.json" with { type: "json" };
import type { SandboxEnv } from "./env";

export const SLOTS = "slots";

/** A start's reading of the platform's room, as it read E2B's count and the control record. */
export interface Reading {
  /**
   * The running sandboxes taken: E2B's count for the team, the slots renewals hold, and the
   * start's own once it got one; null when E2B gave no count.
   */
  readonly taken: number | null;
  /** The control record's `sandbox_concurrency_ceiling`, as the start read it. */
  readonly ceiling: number;
  /** E2B refused the start one more running sandbox (`AtLimit`). */
  readonly refused: boolean;
}

/** What a reading tells the founder: 80% of the ceiling taken, all of it, or E2B's refusal. */
type Told = "near" | "full" | "refused";

/** How long a told page stands: a reading that still tells it a day on tells it again. */
const RETELL_MS = 24 * 3600_000;

/** What the founder does about each: the same act, since E2B's plan is what binds. */
const RAISE = "Upgrade the E2B plan, then raise sandbox_concurrency_ceiling to the new " +
  "plan's limit with the deploy kit's mode control (platform/deploy/checklist.md).";

function toldOf({ taken, ceiling, refused }: Reading): Told | null {
  if (refused) {
    return "refused";
  }
  if (taken === null) {
    return null;
  }
  return taken >= ceiling ? "full" : taken * 5 >= ceiling * 4 ? "near" : null;
}

function pageFor(told: Told, { taken, ceiling }: Reading): Page {
  const title = { near: "E2B sandboxes at 80% of the ceiling",
                  full: "E2B sandboxes at the ceiling", refused: "E2B refused a sandbox" }[told];
  const said = {
    near: `${taken} of the ${ceiling} running sandboxes the control record allows are taken. ` +
          `At ${ceiling}, the next run waits for one to free.`,
    full: `${taken} of the ${ceiling} running sandboxes the control record allows are taken: ` +
          "the next run waits for one to free.",
    refused: `E2B refused one more running sandbox at its concurrency limit (HTTP 429) with ${
             taken ?? "an unknown number"} of the control record's ${ceiling} taken: the team ` +
             "is at its E2B plan's limit of concurrent sandboxes, below the ceiling, and the " +
             "run waits for one to free.",
  }[told];
  return { title: `TinyAssets: ${title}`, message: `${said} ${RAISE}`, urgent: false };
}

/** The line, as the sandbox Worker's control and entrypoint call it. */
export interface SlotLine {
  /**
   * Whether `owner` may try for one more running sandbox now, and how many slots renewals
   * hold meanwhile (taken, whatever E2B's count says).
   */
  turn(owner: string): Promise<{ turn: boolean; reserved: number }>;
  /** A renewing sandbox's slot held across its pause and resume. */
  reserve(sandboxId: string): Promise<void>;
  /** The slot given back (the sandbox runs again, or is gone): the line is rung. */
  unreserve(sandboxId: string): Promise<void>;
  /**
   * `owner` found no room: it waits, in the place it first took. `ceilingS` is the plan's
   * runtime ceiling as the owner's start read it: the longest the first in line goes
   * unrung.
   */
  wait(owner: string, ceilingS: number): Promise<void>;
  /** A start took a slot but still needs a retry behind the other waiters. */
  retry(owner: string, ceilingS: number): Promise<void>;
  /** `owner`'s start got its sandbox: it leaves the line, and the next is rung. */
  took(owner: string): Promise<void>;
  /** `owner` waits no more (no run of its waits, or it is erased); the next is rung. */
  leave(owner: string): Promise<void>;
  /** A sandbox of the platform's paused or was killed: the first in line is rung. */
  freed(): Promise<void>;
  /** A start's reading of the room: the founder paged at what it tells, once a day. */
  read(reading: Reading): Promise<void>;
}

export class SandboxSlots extends DurableObject<SandboxEnv> implements SlotLine {
  readonly #sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: SandboxEnv) {
    super(ctx, env);
    this.#sql = ctx.storage.sql;
    migrate(ctx.storage, SLOTS_MIGRATIONS, LOCK);
  }

  #head(): { owner: string; seq: number; misses: number } | null {
    return this.#sql.exec<{ owner: string; seq: number; misses: number }>(
      "SELECT owner, seq, misses FROM waiting ORDER BY seq LIMIT 1").toArray()[0] ?? null;
  }

  async turn(owner: string): Promise<{ turn: boolean; reserved: number }> {
    const head = this.#head();
    return { turn: head === null || head.owner === owner,
             reserved: this.#sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM held").one().n };
  }

  async reserve(sandboxId: string): Promise<void> {
    this.#sql.exec("INSERT INTO held (sandbox_id) VALUES (?) ON CONFLICT DO NOTHING", sandboxId);
  }

  async unreserve(sandboxId: string): Promise<void> {
    if (this.#sql.exec("DELETE FROM held WHERE sandbox_id = ? RETURNING sandbox_id", sandboxId)
      .toArray().length > 0) {
      await this.#ring("pending");
    }
  }

  #register(owner: string, ceilingS: number): void {
    const line = this.#sql.exec<{ next_seq: number }>("SELECT next_seq FROM line").toArray()[0];
    const seq = line?.next_seq ?? 1;
    this.#sql.exec("INSERT INTO line (only, next_seq, ceiling_s) VALUES (1, ?, ?) ON CONFLICT " +
                     "(only) DO UPDATE SET next_seq = excluded.next_seq, ceiling_s = " +
                     "excluded.ceiling_s", seq + 1, ceilingS);
    this.#sql.exec("INSERT INTO waiting (owner, seq) VALUES (?, ?) ON CONFLICT (owner) DO " +
                     "NOTHING", owner, seq);
  }

  async wait(owner: string, ceilingS: number): Promise<void> {
    this.#register(owner, ceilingS);
    await this.#arm("keep");
  }

  async retry(owner: string, ceilingS: number): Promise<void> {
    const head = this.#head();
    if (head?.owner !== owner) {
      // No prior registration, or another waiter already has the turn.
      return this.wait(owner, ceilingS);
    }
    this.#sql.exec("DELETE FROM waiting WHERE seq = ?", head.seq);
    // The provider is busy. Give the peer the turn, but use the ordinary back-off.
    // Even a peer hint can bounce straight back before this owner records the wait.
    this.#register(owner, ceilingS);
    await this.#arm("replace");
  }

  async took(owner: string): Promise<void> {
    // The line tracks owners, not jobs. A different start (even a sign-in) may have
    // consumed this turn. Wake the owner's remaining runs before retiring its only retry.
    const row = this.#sql.exec<{ seq: number }>("SELECT seq FROM waiting WHERE owner = ?", owner)
      .toArray()[0];
    if (row === undefined) {
      return;
    }
    try {
      await this.env.RING.send({ owner });
    } catch (error) {
      // Pass the turn even on failure. Keep the failed wake behind the other waiters,
      // with the ordinary alarm as its retry. Never move a later registration.
      if (this.#head()?.seq === row.seq) {
        const { ceiling_s } = this.#sql.exec<{ ceiling_s: number }>(
          "SELECT ceiling_s FROM line").one();
        await this.retry(owner, ceiling_s);
      }
      throw error;
    }
    const wasHead = this.#head()?.seq === row.seq;
    if (this.#sql.exec("DELETE FROM waiting WHERE seq = ? RETURNING owner", row.seq)
      .toArray().length > 0) {
      await this.#ring(wasHead ? "replace" : "pending");
    }
  }

  async leave(owner: string): Promise<void> {
    const wasHead = this.#head()?.owner === owner;
    this.#sql.exec("DELETE FROM waiting WHERE owner = ?", owner);
    if (wasHead) {
      await this.#ring("replace");
    }
  }

  async freed(): Promise<void> {
    await this.#ring("pending");
  }

  async read(reading: Reading): Promise<void> {
    const told = toldOf(reading);
    if (told === null) {
      return;
    }
    const at = Date.now();
    const last = this.#sql.exec<{ ceiling: number; at: number }>(
      "SELECT ceiling, at FROM told WHERE told = ?", told).toArray()[0];
    // Only a raise tells it again at once: the control record reaches each owner's object
    // through KV's edge cache, so for about a minute after a change starts read the old and
    // the new ceiling in turn, and a fall never needs the founder sooner than a day.
    if (last !== undefined && reading.ceiling <= last.ceiling && at - last.at < RETELL_MS) {
      return;
    }
    // Claimed before the send, which lets another call in. All of the ceiling taken tells
    // 80% of it too: falling back to 80% is no news.
    const claimed = told === "full" ? ["full", "near"] : [told];
    for (const each of claimed) {
      this.#sql.exec("INSERT INTO told (told, ceiling, at) VALUES (?, ?, ?) ON CONFLICT (told) " +
                       "DO UPDATE SET ceiling = excluded.ceiling, at = excluded.at", each,
                     reading.ceiling, at);
    }
    try {
      await this.env.PAGES.send(pageFor(told, reading));
    } catch (error) {
      for (const each of claimed) {
        this.#sql.exec("DELETE FROM told WHERE told = ? AND at = ?", each, at);
      }
      throw error;
    }
  }

  /**
   * A consumed alarm or a change of head needs a new alarm even if the send fails.
   * A pending alarm for this head moves only after success, giving it time to act.
   */
  async #ring(alarm: "pending" | "replace"): Promise<void> {
    if (alarm === "replace") {
      await this.#arm("replace");
    }
    const head = this.#head();
    if (head !== null) {
      await this.env.RING.send({ owner: head.owner });
      await this.#arm(head.seq);
    }
  }

  /** The first in line rung again after its back-off; no one waiting, no alarm. */
  async #arm(reason: "keep" | "replace" | number): Promise<void> {
    // New arrivals may shorten the ceiling but cannot postpone the only pending wake.
    const pending = reason === "keep" ? await this.ctx.storage.getAlarm() : null;
    const head = this.#head();
    // A send can finish after the owner has left and even joined again.
    if (typeof reason === "number" && head?.seq !== reason) {
      return;
    }
    if (head === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const ceilingMs = (this.#sql.exec<{ ceiling_s: number }>("SELECT ceiling_s FROM line")
      .toArray()[0]?.ceiling_s ?? LEASE_TTL_S) * 1000;
    const wait = Math.min(LEASE_TTL_S * 1000 * 2 ** head.misses, ceilingMs);
    const due = Date.now() + wait;
    if (pending === null || due < pending) {
      await this.ctx.storage.setAlarm(due);
    }
  }

  /** The first in line's back-off ran out with no free rung: it is rung again, later next. */
  override async alarm(): Promise<void> {
    this.#sql.exec("UPDATE waiting SET misses = misses + 1 WHERE owner = (SELECT owner FROM " +
                     "waiting ORDER BY seq LIMIT 1)");
    await this.#ring("replace");
  }
}
