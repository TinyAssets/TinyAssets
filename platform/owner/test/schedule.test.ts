/**
 * The one schedule on the Agents SDK Lifecycle job queue: each lane's job is derived from its rows,
 * a run ends by setting its own job, a failed lane backs off, and the object holds a Lifecycle
 * without its runtime handlers.
 *
 * The lane tests run a real Lifecycle (agents 0.34.0) with the object's options over a fresh
 * object's own storage, with its alarm writes and isolate resets recorded instead of made, so
 * workerd never fires them and each test drives `alarm()` itself.
 */
import { runInDurableObject } from "cloudflare:test";
import { Lifecycle, LifecycleCapability } from "agents/lifecycle";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sqlIn, until } from "../../ci/workerd";
import { type Write, WriteGate } from "../src/gate";
import type { Ledger } from "../src/ledger";
import type { OwnerDO } from "../src/owner-do";
import { NOT_BINDER_SHAPE } from "../src/sockets";
import {
  type Lane, LANE_HUNG_S, LANE_PASS_S, LANE_RETRY_S, laneJob, LIFECYCLE, Schedule, SCHEDULE,
} from "../src/schedule";
import { Doorbell } from "../src/wakes";
import { sha256Hex } from "../../contract/src/digest";
import { MUSE, rig, dm } from "./ledger-support";
import {
  alarmOf, clockAt, drainDue, failure, laneJobs, ownerObject, unseededObject,
} from "./support";
import { clock, Deadline, inTime } from "../src/clock";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A lane over a script: its next work, and what each run does. */
class ScriptedLane implements Lane {
  due: number | null = null;
  runs = 0;
  /** Runs left that throw, and what they throw. */
  failing = 0;
  error: Error = new Error("the pass failed");
  /** Run inside each run, after its work: a door acting meanwhile. */
  during: (() => Promise<void>) | null = null;
  /** The next work a run leaves: null for none. */
  after: number | null = null;
  /** Ignore `now`, as a lane that breaks its contract would. */
  fixed = false;
  /** What each run waits on before its work, which the test lets go; the most runs at once. */
  held: Promise<void> | null = null;
  #running = 0;
  mostAtOnce = 0;
  /** The end each run was given. */
  readonly untils: Deadline[] = [];

  next(now: number): number | null {
    return this.due === null ? null : this.fixed ? this.due : Math.max(this.due, now);
  }

  async run(_now: number, until: Deadline): Promise<void> {
    this.untils.push(until);
    this.runs++;
    this.#running++;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.#running);
    try {
      await this.#work();
    } finally {
      this.#running--;
    }
  }

  async #work(): Promise<void> {
    await this.held;
    if (this.failing > 0) {
      this.failing--;
      throw this.error;
    }
    this.due = this.after;
    await this.during?.();
  }
}

interface Probe {
  readonly schedule: Schedule;
  readonly lifecycle: Lifecycle;
  /** The object's own storage, as the probe found it. */
  readonly storage: DurableObjectStorage;
  /** One alarm, as the object runs it: Lifecycle's. */
  alarm(): Promise<void>;
  /** Each alarm write Lifecycle made, in ms, null for a delete. */
  readonly alarms: (number | null)[];
  /** Set to make each alarm write fail, as a storage fault would. */
  alarmFault: Error | null;
  /** Each isolate reset Lifecycle asked for, by its options. */
  readonly resets: unknown[];
  /**
   * The next isolate over the same storage and lanes, as a reset object's alarm starts one: a
   * new Lifecycle and Schedule, with no sync.
   */
  restart(): void;
  readonly lanes: Record<string, ScriptedLane>;
  /** The owner's clock, in seconds, held by a fake `Date`; tests move it. */
  now: number;
  /** Whether the lanes' owner is being erased; tests set it. */
  halted: boolean;
  /** The schedule's jobs by lane: due time, and the lane work time each was set for. */
  jobs(): Record<string, { time: number; due: unknown }>;
  /** A statement on the object's own storage, as a direct change would make. */
  sql(statement: string, ...params: SqlStorageValue[]): void;
  /** Rows read from the object's own storage. */
  read(statement: string, ...params: SqlStorageValue[]): Record<string, SqlStorageValue>[];
}

/** A Schedule of scripted lanes `names`, installed on a Lifecycle over `state`'s storage. */
function probe(state: DurableObjectState, names: string[]): Probe {
  const alarms: (number | null)[] = [];
  const bound = (target: object, key: string | symbol) => {
    const value = Reflect.get(target, key) as unknown;
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target)
      : value;
  };
  const storage = new Proxy(state.storage, {
    get: (target, key) => key === "setAlarm" ? async (at: number) => {
      if (p.alarmFault !== null) {
        throw p.alarmFault;
      }
      alarms.push(at);
    }
      : key === "deleteAlarm" ? async () => { alarms.push(null); }
      : bound(target, key),
  });
  const resets: unknown[] = [];
  const ctx = new Proxy(state, {
    get: (target, key) => key === "storage" ? storage
      : key === "abort" ? (_reason: unknown, options: unknown) => { resets.push(options); }
      : bound(target, key),
  });
  const lanes = Object.fromEntries(names.map((name) => [name, new ScriptedLane()]));
  clockAt(clock());
  const p: Probe = {
    alarms, alarmFault: null, resets, lanes, storage: state.storage,
    get now() {
      return clock();
    },
    set now(seconds: number) {
      clockAt(seconds);
    },
    halted: false,
    alarm: () => p.lifecycle.alarm(),
    sql: (statement, ...params) => void state.storage.sql.exec(statement, ...params).toArray(),
    read: (statement, ...params) => state.storage.sql.exec(statement, ...params).toArray(),
    schedule: undefined as unknown as Schedule,
    lifecycle: undefined as unknown as Lifecycle,
    restart: () => {
      const schedule = new Schedule(lanes, new WriteGate(state.storage).write, () => p.halted);
      const host = { ctx, constructor: { name: "ProbeHost" } } as unknown as OwnerDO;
      Object.assign(p, { schedule, lifecycle: new Lifecycle(host, LIFECYCLE).use(schedule) });
    },
    jobs: () => Object.fromEntries(state.storage.sql.exec<{ id: string; time: number;
                                                            payload: string | null }>(
      "SELECT id, time, payload FROM cf_agents_jobs WHERE capability = ? ORDER BY id", SCHEDULE,
    ).toArray().map((row) => [row.id.slice(SCHEDULE.length + 1), {
      time: row.time,
      due: row.payload === null ? null : (JSON.parse(row.payload) as { due?: unknown }).due,
    }])),
  };
  p.restart();
  return p;
}

/**
 * Run `act` on a probe over a fresh owner's object, before any door of its own has handed it
 * work (`unseededObject`): its own lanes have no job, so the probe's jobs are the test's.
 */
async function withProbe<R>(names: string[], act: (p: Probe) => Promise<R>): Promise<R> {
  const { stub } = await unseededObject();
  return runInDurableObject(stub, (_i: OwnerDO, state) => act(probe(state, names)));
}

const ms = (seconds: number) => Math.ceil(seconds * 1000);

/** A job set at `time` for work at `due` (both in seconds). */
const at = (time: number, due = time) => ({ time: ms(time), due: ms(due) });

describe("a lane's job", () => {
  it("is set at the lane's next work, cancelled with none, and left alone when in place",
     () => withProbe(["a", "b"], async (p) => {
    const t = p.now;
    p.lanes["a"]!.due = t + 100;
    await p.schedule.sync();
    expect(p.jobs()).toEqual({ a: at(t + 100) });
    expect(p.alarms).toEqual([ms(t + 100)]);  // Lifecycle armed it; b has no work, no job
    await p.schedule.sync();
    expect(p.alarms).toHaveLength(1);  // already in place: no row and no alarm written
    p.lanes["b"]!.due = t + 50;
    await p.schedule.sync();
    expect(p.jobs()).toEqual({ a: at(t + 100), b: at(t + 50) });
    expect(p.alarms.at(-1)).toBe(ms(t + 50));  // the earliest job
    p.lanes["a"]!.due = null;
    p.lanes["b"]!.due = null;
    await p.schedule.sync();
    expect(p.jobs()).toEqual({});
    expect(p.alarms.at(-1)).toBeNull();  // no job: the alarm is cleared
  }));

  it("fails a set whose alarm cannot be armed, rather than leave its job unarmed",
     () => withProbe(["a"], async (p) => {
    p.lanes["a"]!.due = p.now + 100;
    p.alarmFault = new Error("the alarm could not be set");
    expect((await failure(() => p.schedule.sync())).message).toBe("the alarm could not be set");
    p.alarmFault = null;
  }));

  it("is never set before now, nor before the lane's work",
     () => withProbe(["a", "b"], async (p) => {
    p.lanes["a"]!.due = p.now - 600;
    await p.schedule.sync();
    expect(p.jobs()["a"]!.time).toBe(ms(p.now));
    const due = Math.floor(p.now) + 100.0004;  // work due part-way through a millisecond
    p.lanes["b"]!.due = due;
    await p.schedule.sync();
    expect(p.jobs()["b"]!.time / 1000).toBeGreaterThanOrEqual(due);
  }));

  it("is moved earlier by a door whose rows have earlier work, and later while not yet due",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now + 100;
    await p.schedule.sync();
    a.due = p.now + 50;
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now + 50));
    a.due = p.now + 300;
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now + 300));
  }));

  it("is left alone by a door once due, its run setting it from the rows",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    await p.schedule.sync();
    const due = p.jobs()["a"];
    a.due = p.now + 300;  // a door moves the rows' work later, and none at all
    await p.schedule.sync();
    a.due = null;
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(due);
    a.after = p.now + 300;
    await p.alarm();
    expect([a.runs, p.jobs()["a"]]).toEqual([1, at(p.now + 300)]);
  }));

  it("is kept where Lifecycle moved it later, unless the rows have earlier work",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now + 100;
    await p.schedule.sync();
    // The memory-limit breaker backs the job off, around the schedule.
    p.sql("UPDATE cf_agents_jobs SET time = time + 600000");
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now + 700, p.now + 100));
    a.due = p.now + 300;  // the rows' work moved later, still before the backoff: kept
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now + 700, p.now + 100));
    a.due = p.now + 50;  // earlier work than the job was set for
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now + 50));
  }));

  it("never shares an id with another capability's job", () =>
    withProbe(["pi-wake"], async (p) => {
      const pi = new (class extends LifecycleCapability {
        constructor() {
          super("pi-harness");
        }
        wake() {
          return this.lifecycle.jobs.push({ id: "pi-wake", fn: "wake", time: Date.now() + 1000 });
        }
      })();
      p.lifecycle.use(pi);
      await pi.wake();
      p.lanes["pi-wake"]!.due = p.now + 100;
      await p.schedule.sync();
      expect(Object.keys(p.jobs())).toEqual(["pi-wake"]);
      expect(laneJob("pi-wake")).toBe("owner-schedule/pi-wake");
    }));
});

describe("a lane's run", () => {
  it("is one bounded pass per alarm, and ends by setting its job from the rows",
     () => withProbe(["a", "b"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    a.after = p.now + 500;
    p.lanes["b"]!.due = p.now + 900;
    await p.schedule.sync();
    await p.alarm();
    expect([a.runs, p.lanes["b"]!.runs]).toEqual([1, 0]);  // only the due lane ran
    expect(p.jobs()["a"]).toEqual(at(p.now + 500));
    // A run that leaves more work due now sets its job at once; the next alarm takes it.
    a.due = p.now - 10;
    a.after = p.now - 10;
    await p.schedule.sync();
    await p.alarm();
    expect(a.runs).toBe(2);
    expect(p.jobs()["a"]!.time).toBe(ms(p.now));
    a.after = null;
    await p.alarm();
    expect([a.runs, p.jobs()["a"]]).toEqual([3, undefined]);  // no work left: no job
  }));

  it("keeps a door's change made while it runs", () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    a.after = null;
    a.during = async () => {
      a.due = p.now + 40;  // a door adds work while the run awaits its sends
      await p.schedule.sync();
    };
    await p.schedule.sync();
    await p.alarm();
    expect(p.jobs()["a"]).toEqual(at(p.now + 40));
  }));

  it("keeps its job when its next work is where the job already was",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.fixed = true;
    a.due = p.now - 10;
    a.after = p.now - 10;
    await p.schedule.sync();
    await p.alarm();
    expect(p.jobs()["a"]!.time).toBe(ms(p.now - 10));
  }));

  it("is single-flight: an overlapping alarm skips a lane while it runs",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    let release!: () => void;
    a.held = new Promise((resolve) => { release = resolve; });
    await p.schedule.sync();
    // The second alarm comes while the first's run is in the lane, held until it is let go.
    const first = p.alarm();
    await until(() => a.runs === 1, "the first alarm's run");
    await p.alarm();
    release();
    await first;
    expect([a.runs, a.mostAtOnce]).toEqual([1, 1]);
  }));

  it("stays single-flight past a door: an overlapping alarm skips a run a door's sync met",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    p.now -= 5;  // the job is set a while before its run's door
    a.due = p.now - 10;
    a.after = p.now - 10;  // work still due while the run goes on, as a long purge's is
    let met!: () => void;
    const doorMet = new Promise<void>((resolve) => { met = resolve; });
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    a.during = async () => {
      if (a.runs === 1) {
        p.now += 5;  // the run goes on a while: the rows' work is now, past the job's time
        await p.schedule.sync();  // a door's sync while the first run is in its pass
        met();
        await held;
      }
    };
    await p.schedule.sync();
    const first = p.alarm();
    await doorMet;
    // The run's single-flight mark, Lifecycle's, still on its row past the door.
    expect(p.read("SELECT running FROM cf_agents_jobs WHERE id = ?", laneJob("a")))
      .toEqual([{ running: 1 }]);
    await p.alarm();  // an overlapping alarm: the deadman's, or the platform's re-fire
    release();
    await first;
    expect([a.runs, a.mostAtOnce]).toEqual([1, 1]);
  }));

  it("gives each pass a wall-clock budget its single-flight hung timeout covers",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    await p.schedule.sync();
    const [job] = p.read("SELECT singleflight, hung_timeout_seconds FROM cf_agents_jobs " +
                         "WHERE id = ?", laneJob("a"));
    expect([Boolean(job!["singleflight"]), job!["hung_timeout_seconds"]])
      .toEqual([true, LANE_HUNG_S]);
    const start = p.now;
    p.now = start;
    await p.alarm();
    // The pass's end is LANE_PASS_S on, in the clock's own unit: not passed a second before.
    const [until] = a.untils;
    p.now = start + LANE_PASS_S - 1;
    expect([a.untils.length, until!.passed()]).toEqual([1, false]);
    p.now = start + LANE_PASS_S;
    expect(until!.passed()).toBe(true);
    expect(await inTime(new Promise(() => undefined), 10)).toBe("late");
    const slow = new Promise((resolve) => setTimeout(() => resolve("done"), 20));
    expect(await inTime(slow, Infinity)).toBe("done");  // unbounded waits it out
  }));

  it("that fails through Lifecycle's retries backs its lane off, and a door honours it",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    a.failing = 99;
    await p.schedule.sync();
    await p.alarm();
    expect(a.runs).toBe(3);  // Lifecycle's in-process attempts, then the lane's backoff
    const held = p.now + LANE_RETRY_S;
    expect(p.jobs()["a"]).toEqual(at(held, p.now));
    await p.schedule.sync();  // a door: the work is due now, but the lane is held
    expect(p.jobs()["a"]).toEqual(at(held, p.now));
    a.due = held;  // work at the hold's own time: the job is now set for that work
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(held));
    a.due = p.now + 10;  // so earlier work moves it, the hold spent
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now + 10));
    a.due = p.now + 2 * LANE_RETRY_S;  // work later than the backoff keeps its own time
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now + 2 * LANE_RETRY_S));
  }));

  it("that succeeds clears its lane's backoff", () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    a.failing = 3;
    await p.schedule.sync();
    await p.alarm();
    expect(p.jobs()["a"]).toEqual(at(p.now + LANE_RETRY_S, p.now));
    p.sql("UPDATE cf_agents_jobs SET time = 0");  // the backoff's time has come
    a.after = p.now + 900;
    await p.alarm();
    expect([a.runs, p.jobs()["a"]]).toEqual([4, at(p.now + 900)]);
  }));

  it("that hits a platform failure keeps its job for a fresh invocation, unbacked-off",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    a.failing = 1;
    a.error = new Error("Durable Object reset because its code was updated.");
    await p.schedule.sync();
    const before = p.jobs()["a"];
    expect((await failure(() => p.alarm())).message).toMatch(/code was updated/);
    expect([a.runs, p.jobs()["a"]]).toEqual([1, before]);
  }));

  it("struck by the memory-limit breaker past its limit keeps its job, and runs again by " +
     "itself, with no door, wake or sync", () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    a.failing = 3;
    // A reset the object's storage outlives (another isolate's), so the breaker counts it.
    a.error = new Error("Durable Object's isolate exceeded its memory limit and was reset.");
    const logged = vi.spyOn(console, "error");
    await p.schedule.sync();
    for (let strike = 1; strike <= 3; strike++) {  // the default limit's third strike seals
      await p.alarm();
      await until(() => p.resets.length === strike, "the breaker's isolate reset");
      const held = p.jobs()["a"]?.time;  // backed off by the breaker, and the alarm armed at it
      expect(held).toBeGreaterThan(ms(p.now));
      expect(p.alarms.at(-1)).toBe(held);
      p.now = held! / 1000;
      p.restart();  // only that alarm starts the next isolate
    }
    expect(p.resets).toEqual(Array(3).fill({ retryAlarm: false }));  // no platform retry
    // Lifecycle's error line, each strike with its count: the loop's only signal.
    expect(logged.mock.calls.map((args) => args.join(" "))
      .filter((line) => line.includes("memory-limit reset"))).toEqual(
      [1, 2, 3].map((n) => expect.stringContaining(`memory-limit reset (strike ${n}/`)));
    await p.alarm();
    expect([a.runs, a.due, p.jobs()]).toEqual([4, null, {}]);
  }));

  it("never runs once halted, even a lane already due: its job completes, and none is set",
     () => withProbe(["a"], async (p) => {
    const a = p.lanes["a"]!;
    a.due = p.now - 10;
    a.after = p.now - 10;
    await p.schedule.sync();
    expect(p.jobs()["a"]).toEqual(at(p.now));
    p.halted = true;  // the owner's erasure began after the job was set
    await p.alarm();
    await p.schedule.sync();
    expect([a.runs, p.jobs()]).toEqual([0, {}]);
  }));

  it("of a job no lane names completes it without running a lane",
     () => withProbe(["a"], async (p) => {
    p.lanes["a"]!.due = p.now + 900;
    await p.schedule.sync();
    p.sql("INSERT INTO cf_agents_jobs (id, capability, fn, time) VALUES " +
            "(?, ?, 'stray', 0), ('a', ?, 'a', 0), (?, ?, 'a', 0)",
          laneJob("stray"), SCHEDULE, SCHEDULE, laneJob("b"), SCHEDULE);
    await p.alarm();
    expect(p.lanes["a"]!.runs).toBe(0);
    expect(Object.keys(p.jobs())).toEqual(["a"]);
  }));
});

describe("the object's lanes", () => {
  it("count open wakes as work only while the owner is admitted (require_work): the " +
     "doorbell's own lane", () => {
    const seen: unknown[][] = [];
    const ledger = { nextDue: (now: number, ringing: boolean) => {
      seen.push([now, ringing]);
      return now + 1;
    } } as unknown as Ledger;
    const never = (): never => {
      throw new Error("the lane's next only reads the ledger");
    };
    let admitted = true;
    const doorbell = new Doorbell({
      ledger, live: never, reads: never, touched: never, notice: never,
      write: never as unknown as Write, admitted: () => admitted, gate: never,
      ring: never, reseal: never });
    expect(doorbell.next(7)).toBe(8);
    admitted = false;
    expect(doorbell.next(7)).toBe(8);
    expect(seen).toEqual([[7, true], [7, false]]);
  });
});

describe("the object's schedule", () => {
  it("is a fixed set of lane jobs, armed at the earliest", async () => {
    const r = await rig();
    const muse = await r.register(MUSE, "Muse", "mcp_event");
    await r.post(null, dm(muse));
    await r.stub.fileUploadBegin(r.bind(null), { size: 5000, chunks: ["e".repeat(64)] });
    const t = Date.now() / 1000;
    await r.inLedger((ledger) => {
      const claim = ledger.claim(ledger.dueOpen(t + 120, 1)[0]!.wake_id, t + 120);
      expect(claim.outcome).toBe("claimed");
    });
    // The post's wake was due at once, so its lane's job is due, which a door's sync leaves be
    // (its pass may be running): the pass, run now, sets it from the rows, the claim's lease.
    await drainDue(r.stub);
    await r.stub.grantRevoke(r.bind(null), { client: "f".repeat(64) });  // any change syncs
    const jobs = await laneJobs(r.stub);
    expect(Object.keys(jobs)).toEqual(["files", "manifest", "wakes"]);
    expect(await sqlIn(r.stub, "SELECT capability, COUNT(*) AS n FROM cf_agents_jobs " +
                                 "GROUP BY capability")).toEqual([{ capability: SCHEDULE, n: 3 }]);
    const earliest = Math.min(jobs["files"]!.time, jobs["wakes"]!.time);
    expect(earliest).toBe(jobs["wakes"]!.time);  // the claim's lease, before the upload's expiry
    expect(await alarmOf(r.stub)).toBe(earliest / 1000);
  });

  it("writes its doors' and its alarm's file steps through the write gate", async () => {
    const r = await rig();
    const path = "/workspace/one.bin";
    const bytes = new Uint8Array(5000).fill(7);
    // Each step a door writes around its FILES call is a unit of the gate: one written
    // outside a unit would be refused by the storage view the object's modules hold.
    const written = await r.stub.fileWrite(r.bind(null), { path, expected_etag: null,
                                                           content: bytes });
    const version = (written as { entry: { version: number } }).entry.version;
    expect((await r.stub.fileReadChunks(r.bind(null), { path, version, first: 0, count: 1 }))
      .chunks).toEqual([bytes]);
    await r.stub.fileRemove(r.bind(null), { path, expected_etag: null, recursive: false });
    await r.stub.fileHistoryPurge(r.bind(null), { path });
    const sha256 = sha256Hex(bytes);
    // The alarm's files pass deletes the garbage chunk, each of its writes a unit; a pass
    // that wrote outside one would throw, and the chunk would stay.
    await sqlIn(r.stub, "UPDATE file_chunks SET gc_after = 1 WHERE sha256 = ?", sha256);
    await r.stub.fileMkdir(r.bind(null), { path: "/workspace/d", expected_etag: null });
    // The door re-derived the files job: due now; or workerd already fired the alarm it
    // armed, and the lane deleted the chunk.
    const due = ((await laneJobs(r.stub))["files"]?.time ?? Infinity) <= Date.now();
    const ran = (await sqlIn(r.stub, "SELECT 1 FROM file_chunks WHERE sha256 = ?", sha256))
      .length === 0;
    expect(due || ran).toBe(true);
    await drainDue(r.stub);  // a pass workerd's alarm started may still run; one more skips it
    expect(await sqlIn(r.stub, "SELECT sha256 FROM file_chunks WHERE sha256 = ?", sha256))
      .toEqual([]);
  });

  it("is driven by the object's alarm; its fetch takes the binder's socket upgrade alone",
     async () => {
    const { stub, as, name } = await ownerObject();
    await stub.policyRead(as(name));
    // The base class's own two, and none of Lifecycle's handlers installed on the instance.
    expect(await runInDurableObject(stub, (instance: OwnerDO) =>
      Object.getOwnPropertyNames(instance).sort())).toEqual(["ctx", "env"]);
    const answer = await stub.fetch("https://owner.example/");
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: NOT_BINDER_SHAPE });
  });
});
