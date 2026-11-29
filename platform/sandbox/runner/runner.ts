/**
 * The in-VM runner (`ta-runner`; ADR-034 decision 4.3, `engines-replan.md` §2.1 steps 4-7),
 * shipped by the sandbox Worker (`src/runner-bytes.ts`) and run as root through envd by the
 * template's loader (`template/ta-runner`), which names it by its SHA-256 and checks its
 * bytes before every command (`/opt/ta/runner/<sha256>/runner.mjs`, `TA_RUNNER_DIGEST` set).
 * Its commands, exit codes, state paths and documents are the protocol's (`protocol.ts`),
 * and its on-disk format and the rule that keeps a rollback one deploy deep are
 * `state-format.ts`'s. A run and a sign-in are each a job (`Job`).
 *
 * It is the sandbox's shell over the runner's core (`core/`: the invocation, the projection,
 * the sync, the frames and the session store, which name no place of their own,
 * `core/layout.ts`): root, the template's users (`users.ts`, `run-user.ts`), `lockDown` and
 * the envd commands below are the sandbox's, and it hands the core the sandbox's layout
 * (`sandbox.ts` `SANDBOX`).
 *
 * Root never follows a path another user controls: every file it writes or reads in a tree
 * another user can write goes through `core/fsafe.ts` (no link followed, owner and mode set on
 * the descriptor), the sync agent runs as its own user (`ta-sync`), and each run as a user of
 * its own from the template's pool (`users.ts`), its own home and its own root-owned system
 * directory made fresh for it.
 *
 * - `prepare <dns...>`: the sandbox just started or resumed: `/etc/resolv.conf` pinned to
 *   the network's resolvers (E2B opens the firewall only), `/proc` remounted `hidepid=2`,
 *   and nothing root runs left writable by another user (`lockDown`), fixed and checked
 *   at every start and resume.
 * - `adopt`: this runner to be made the sandbox's own, while nothing lives (3 otherwise):
 *   the disk held to its format. Its `prepare` then drops every other runner's bytes.
 * - `signin-check <engine>`: the record's `status_argv`, as a run user on a home made from
 *   the engine's store: 0 signed in, 3 not.
 * - `launch <run>`: the start document the Worker put in the root-only inbox taken, and the
 *   run's runner started detached; 0 once it runs.
 * - `run <run>` (the detached runner): a first empty post (the run's first heartbeat), the
 *   sandbox's sign-ins reported, the owner's files synced in (as `ta-sync`), the run's user
 *   taken and its home made from the engine's store (its `secret_paths` and
 *   `session_paths`, nothing else: a CLI's other home files never outlive a run), the
 *   refusal of env files the CLI would load (its home's, the agent's, and every ancestor's
 *   of its cwd; for a hooked run, none that sets the decide credential or a variable that
 *   loads code), the CLI's own pre-tool hook where the owner's rules name tools it matches
 *   (asked of the decide door first, its file written, then its start check, the hook run as
 *   the CLI runs it: one that fails fails the run, so a hook that fails open never starts
 *   broken), the agent's own hooks' dispatcher where its agent has a hook (its start check
 *   the same way, `hooks check`), the CLI as that user from the record, its events framed
 *   and posted (a batch at least every `HEARTBEAT_MS`); at its end every process of the user
 *   killed, the kept paths back into the store, the files synced out, the user given back,
 *   then the end.
 * - `cancel <run>`: SIGTERM to the CLI, a kill after `KILL_GRACE_MS`; 3 when not live.
 * - `status <run>`: 0 while its runner runs, else 3.
 * - `state`: the live runs, whether every CLI is quiet, and the protocol (`StateAnswer`).
 * - `quiet-wait <until_ms>`: until every live CLI is quiet (between turns, as its events
 *   show) or `until`, then the live runs and whether they are quiet (`QuietAnswer`): the
 *   renewal's look for a quiet moment, signalling nothing.
 * - `renew-wait <deadline_ms>`: each live run's runner, told on its channel at once (`tell`;
 *   the Worker's look chose the moment), posts `ta.renewing` and holds its posts, its answer
 *   waited for until the deadline; `renewed`: each posts `ta.renewed` and goes on.
 * - `recover`: after a resume that rebooted the sandbox, each run that was live is started
 *   again from its session (`resume_argv`).
 * - `carry-out <authority> <ms>`, `carry-in <sha256> <ms>` and `carry-drop`: a template move's
 *   carry, sent to this runner alone by the Worker that ships it (`control.ts` `#moveIdle`),
 *   each step stopped within its budget on the runner's own clock: what no sync holds (the
 *   sign-ins, the session copies the owner's files lack, the sync's session rows, the
 *   workspace's folders, links and unnamed entries, and a run user's own folders and files the
 *   sync agent may not read, with their owners and modes) packed while nothing lives and the
 *   workspace holds nothing unsent, then put in place in a new one, or stopped and dropped where
 *   the move went no further.
 * - `sync` (internal, as `ta-sync`, its job on stdin): the sync agent and the projection.
 * - `decide` and `hooks` (internal, as a run's user, by its CLI's hook file): the hook helper
 *   (`core/decide.ts`) and the agent's own hooks' dispatcher (`core/hooks.ts`), taken by the hook
 *   program built into these bytes (`hook-entry.ts`), not here: each run's start writes it
 *   beside the runner (`writeHookProgram`), and checks each as its CLI runs it.
 * - `login-launch <id>`: the vendor's own sign-in (`core/login.ts`), its document
 *   the Worker put in the root-only inbox, started detached (`login-run <id>`): the record's
 *   login as a user of its own, its home made from the engine's store, the URL or code the
 *   record's patterns find and its pinned page admits relayed (`ta.signin` frames on the
 *   sign-in's event door: fixed states, the URL and code, a refusal's fixed reason), a pasted
 *   code (`login-input <id>`, the Worker's upload, read and deleted at once; `login-drop
 *   <id>` deletes one never handed over) written to its stdin, then its secrets kept in the
 *   engine's store by compare-and-swap and the engine's presence reported (`urls.signin`). A
 *   sign-in and a sign-out each move the engine's store generation on, so no run live across
 *   one writes an older login back; a sign-out (`mode: out`) also stops that engine's live
 *   runs, runs the vendor's logout, deletes the engine's `secret_paths` from the store and
 *   reports the same. `login-cancel <id>` stops it.
 *
 * It takes no probe: the template's standing checks are a bundle of their own (`probes.ts`),
 * which nothing here imports.
 */
import { AUTHORITY, HEX64, RUN_ID, SIGNIN_ID } from "../../contract/src/ids";
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, lchownSync, lstatSync, mkdirSync, mkdtempSync,
         openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { createConnection, createServer, type Server } from "node:net";
import { createInterface } from "node:readline";

import { CODE_LOADING_ENV, RUN_BASICS } from "../../sources/src/run-env";
import type { Decide, Definition, DefinitionHooks } from "../../sources/src/schema";
import { type Served, served, signsIn } from "../../sources/src/served";
import { SIGNIN_REFUSALS, type SigninRefusal, signinShape } from "../../sources/src/signin";
import { DECIDE_HEADER, decideDoor, RUNNER_HEADER } from "../../contract/src/egress";
import { CHUNK_BYTES, SIGNIN_PASTE_MAX } from "../../contract/src/limits";
import { AGENTS_DIR, WORKSPACE } from "../../contract/src/paths";
import { FRAME_UNITS_MAX, readEvent } from "../../contract/src/run-events";

import { dispatcherArgv, type Invocation, invocation, isKept, keptPaths, shellWord,
         resumePaths } from "./core/engine";
import { DECIDE_ENV, DECIDE_MS, helperArgv, helperCommand, hookTools } from "./core/decide";
import { FLUSH_MS, HEARTBEAT_MS, lineEvent, Outbox, Poster } from "./core/frames";
import { remove, safeDirs, safePieces, safeRead, safeWrite, walkFiles } from "./core/fsafe";
import { alive, holderLine, liveHolder, withLock } from "./core/pid-lock";
import { ancestorEnvFile, definitionRefusal, envScanReach, homeEnvFile, projectEnvFile,
         projectEnvRefusal, secretAtoms } from "./core/guards";
import { project, skillsOf } from "./core/project";
import { diskLow, type DiskLow, diskOf, keepReserve, letGoSessions, low, markUsed,
         pruneScratch, readIndex, RESERVE_BYTES, SCRATCH, scratchCleared, type ScratchCleared,
         scratchEnv, writeOrRelease } from "./scratch";
import { credentialShaped, loginArgv, onTerminal, plain, type Prompt, prompted,
         statesHold } from "./core/login";
import { AUTOMATON_STATES, LIST_BYTES } from "../../contract/src/sync-ignore";
import {
  carryIn, carryOut, type Fetch, fetchSessions, type Held, heldOf, keepSeen, openMirror, SESSIONS,
  sessionsIn, sessionsOut, sessionsSeen, synced, stageSessions, stillHashed, storeSessions,
  type StoreSession, SyncClient, SyncFenced, syncIn, syncOut, type SyncReport, tookSessions,
} from "./core/sync";
import { sha256Hex, sha256Stream } from "../../contract/src/digest";
import { CARRY_FILE, CARRY_MAX_BYTES, type CarryAnswer, CODE_SUFFIX, type Command, COMMAND,
         COMMAND_MS, EXIT, type HookCommand, hookProgram, inboxCode, inboxDoc, JOB_FILES,
         type JobKind, JOBS, INBOX, LEASE_FILE, type LeaseFile, PROTOCOL, type QuietAnswer,
         RUNNERS, type SigninDoc, type StartDoc, type StateAnswer, STATE_DIR } from "./protocol";
import { type Bounded, dropHome, engineEnv, generationsDir, homeOf, keepHome, KILLED_BY_TERM,
         locksDir, nextGeneration, readJson, record, sortedWalk, spawnBounded, storeDir,
         systemOf, withStore } from "./core/session";
import { loginFiles, withRunUser } from "./run-user";
import { binPath, SANDBOX, SYNC_HOME } from "./sandbox";
import { checkFormat, dropRunners } from "./state-format";
import { asUser, E2B_USER, group, killAll, POOL_PREFIX, shared, SHARED_GROUP, SYNC_USER, user,
         users } from "./users";

const STATE = STATE_DIR;
const STORE = storeDir(SANDBOX);
/** Each agent's stamp of its scratch's last use (`scratch.ts`), and the runner's reserve. */
const SCRATCH_INDEX = `${STATE}/scratch-used`;
const RESERVE = `${STATE}/reserve`;
/** What the runner keeps that is a cache alone, discarded when its format changes. */
const CACHES: readonly string[] = Object.freeze([sessionsSeen(SANDBOX)]);

const OK = EXIT.ok;
const NO = EXIT.no;
const FENCED = EXIT.fenced;
/** The input a run resumed after a renewal or a reboot is continued with. */
const CONTINUE_PROMPT = "The sandbox paused to renew its runtime and your last step " +
  "was interrupted. Continue the task where you left off.";

/** A file of root's own state directory (no other user reaches it). */
function writeJson(path: string, value: unknown): void {
  safeWrite(STATE, path, new TextEncoder().encode(JSON.stringify(value)), 0o600);
}

// -- jobs: a run, or a sign-in ----------------------------------------------------------

/** What a job's state holds of either kind. */
interface JobState {
  pid: number;
  ended: boolean;
}

/** A run's live state on disk, which outlives a reboot of the sandbox. */
interface RunState extends JobState {
  cli_pid: number | null;
  seq: number;
  session_id: string | null;
  last_kind: string | null;
  renewing: boolean;
}

/** Each kind's id and the state its runner starts with, as `state-format.json` records. */
const KINDS = Object.freeze({
  run: {
    id: RUN_ID,
    refused: "a run id is run_ and 32 hex",
    started: (prior: () => JobState | null, pid: number | undefined): unknown => ({
      ...((prior() as RunState | null) ?? { seq: 0, session_id: null, last_kind: null,
                                            cli_pid: null }),
      pid, ended: false, renewing: false }),
  },
  signin: {
    id: SIGNIN_ID,
    refused: "a sign-in id is si_ and 32 hex",
    started: (_prior: () => JobState | null, pid: number | undefined): unknown => ({
      pid, ended: false }),
  },
});

function jobDir(kind: JobKind, id: string): string {
  if (!KINDS[kind].id.test(id)) {
    throw new Error(KINDS[kind].refused);
  }
  return `${JOBS[kind].dir}/${id}`;
}

function jobState<T extends JobState>(kind: JobKind, id: string): T | null {
  const path = `${jobDir(kind, id)}/${JOB_FILES.state}`;
  return existsSync(path) ? readJson<T>(path) : null;
}

function living(state: JobState | null): state is JobState {
  return state !== null && !state.ended && alive(state.pid);
}

function liveJobs<T extends JobState>(kind: JobKind): { id: string; state: T }[] {
  const dir = JOBS[kind].dir;
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir).filter((id) => KINDS[kind].id.test(id)).flatMap((id) => {
    const state = jobState<T>(kind, id);
    return living(state) ? [{ id, state }] : [];
  });
}

function liveRuns(): { id: string; state: RunState }[] {
  return liveJobs<RunState>("run");
}

function livingJobs(): number {
  return liveRuns().length + liveJobs("signin").length;
}

/**
 * The job's document taken from the inbox into its own directory, and its runner started
 * detached (`JOBS[kind].own`); 0 once it runs.
 */
function launchJob(kind: JobKind, id: string): number {
  const dir = jobDir(kind, id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  renameSync(inboxDoc(id), `${dir}/${JOB_FILES.start}`);
  return startJob(kind, id, []);
}

/** The job's runner started detached, its log beside its state. */
function startJob(kind: JobKind, id: string, extra: readonly string[]): number {
  const dir = jobDir(kind, id);
  const log = openSync(`${dir}/${JOB_FILES.log}`, "a", 0o600);
  const { child } = spawnBounded([process.execPath, ...process.execArgv, process.argv[1]!,
                                  JOBS[kind].own, id, ...extra],
                                 { stdio: ["ignore", log, log], env: process.env },
                                 Number.POSITIVE_INFINITY);
  closeSync(log);
  child.unref();
  writeJson(`${dir}/${JOB_FILES.state}`, KINDS[kind].started(() => jobState(kind, id),
                                                                  child.pid));
  return OK;
}

/** SIGTERM to a live job's runner, its cancel marked first; 3 when not live. */
function cancelJob(kind: JobKind, id: string): number {
  const state = jobState(kind, id);
  if (!living(state)) {
    return NO;
  }
  writeFileSync(`${jobDir(kind, id)}/${JOB_FILES.cancel}`, "");
  process.kill(state.pid, "SIGTERM");
  return OK;
}

/** A message on a job's channel: its verb, then what it carries. */
const VERB = Object.freeze({ renewing: "renewing", renewed: "renewed", code: "code" } as const);
type Verb = (typeof VERB)[keyof typeof VERB];

/** A job's channel, the socket its runner listens on while it runs. */
function channelOf(kind: JobKind, id: string): string {
  return `${jobDir(kind, id)}/${JOB_FILES.socket}`;
}

/**
 * One message sent on a job's channel: `sent` once written (the job's answer not waited
 * for), `none` when nothing listens there (not yet, or no more), `failed` otherwise.
 */
function send(channel: string, verb: Verb, payload: string):
    Promise<"sent" | "none" | "failed"> {
  return new Promise((resolve) => {
    const connection = createConnection(channel, () => {
      connection.end(`${verb}\n${payload}`, () => resolve("sent"));
    });
    connection.on("error", (error: NodeJS.ErrnoException) => {
      resolve(error.code === "ENOENT" || error.code === "ECONNREFUSED" ? "none" : "failed");
    });
  });
}

/**
 * A message to a live job's runner on its channel, sent whatever the time, and its answer
 * waited for until `deadline`: the job closes the connection once it acted (or once it
 * died). A runner not listening yet (just started) is asked again at a fifth of the flush
 * cadence while it lives, until `deadline`.
 */
async function tell(kind: JobKind, id: string, pid: number, verb: Verb,
                    deadline: number): Promise<void> {
  const channel = channelOf(kind, id);
  for (;;) {
    const listening = await new Promise<boolean>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const connection = createConnection(channel, () => {
        connection.end(`${verb}\n`, () => {
          timer = setTimeout(() => connection.destroy(), Math.max(0, deadline - Date.now()));
        });
      });
      connection.resume();  // what the job sends back is not read: its close is the answer
      connection.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT" || error.code === "ECONNREFUSED") {
          resolve(false);  // not listening yet
        }
      });
      connection.on("close", () => {
        if (timer !== null) {
          clearTimeout(timer);
        }
        resolve(true);
      });
    });
    if (listening || Date.now() >= deadline || !alive(pid)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, FLUSH_MS / 5));
  }
}

/**
 * The job's own side (its detached runner): the CLI it runs, stopped by SIGTERM to its
 * process group and killed after its grace; its frames posted (`Poster`), a first heartbeat
 * then one at the flush cadence; and its channel, a socket in its root-only directory that
 * the runner's commands reach it by (`tell`): one message a connection, its verb on its
 * first line, answered by its close once acted on.
 */
class Job {
  readonly dir: string;
  readonly outbox: Outbox;
  readonly poster: Poster;
  /** The CLI it runs, once started. */
  cli: Bounded | null = null;
  stopped = false;
  #pump: ReturnType<typeof setInterval> | null = null;
  #channel: Server | null = null;

  constructor(kind: JobKind, id: string, events: string, lease: LeaseFile, seq: number) {
    this.dir = jobDir(kind, id);
    this.outbox = new Outbox(seq);
    this.poster = new Poster(events, lease.tokens.runner_token, this.outbox, () => this.stop());
    process.on("SIGTERM", () => this.stop());
  }

  /** The CLI stopped (`spawnBounded`'s stop), and none started after. */
  stop(): void {
    this.stopped = true;
    this.cli?.stop();
  }

  /** Whether the job was cancelled (`cancelJob`'s mark). */
  cancelled(): boolean {
    return existsSync(`${this.dir}/${JOB_FILES.cancel}`);
  }

  /** Its first heartbeat, before anything slow, then a post at the flush cadence. */
  async begin(): Promise<void> {
    await this.poster.tick();
    this.#pump = setInterval(() => {
      void this.poster.tick();
    }, FLUSH_MS);
  }

  /** Every frame, then the end with the last of them, the cadence's posts stopped. */
  async finish(exitCode: number): Promise<void> {
    if (this.#pump !== null) {
      clearInterval(this.#pump);
    }
    await this.poster.finish(exitCode);
  }

  /**
   * Its channel open: each message to `act`, by its verb and what it carries (cut at `most`
   * characters), answered by the connection's close once `act` is done.
   */
  listen(most: number, act: (verb: string, payload: string) => void | Promise<void>): void {
    const path = `${this.dir}/${JOB_FILES.socket}`;
    remove(path);  // one a runner before a reboot left
    this.#channel = createServer({ allowHalfOpen: true }, (socket) => {
      let text = "";
      socket.on("data", (data: Buffer) => {
        text = (text + data.toString("utf8")).slice(0, most);
      });
      socket.on("end", () => {
        const at = text.indexOf("\n");
        const [verb, payload] = at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + 1)];
        text = "";
        void (async () => {
          await act(verb, payload);
          socket.end();  // the answer: acted on
        })();
      });
      socket.on("error", () => undefined);
    });
    this.#channel.listen(path);
  }

  /** Its channel closed: no message reaches it after. */
  unlisten(): void {
    this.#channel?.close();
    this.#channel = null;
  }
}

/**
 * The files a resume of `session` reads, in its engine's store before its home is made: the
 * sync agent fetches those the store lacks or holds stale (`fetchSessions`), each moved from
 * the sync agent's directory of this run's (`in/<run>`) into the store, which keeps no second
 * copy; one the owner's files no longer hold leaves the store. A store copy holding changes of
 * its own is never replaced: the resume reads it, and the run's staging sends it. The sync
 * agent then moves the mirror's rows of what the store took, and only those (`tookSessions`):
 * a copy a run kept meanwhile is sent against the base it was made on.
 */
async function storeResume(rec: Served, run: string, authority: string, session: string | null,
                           sync: (job: Pick<SyncJob, "direction" | "have" | "took">) =>
                             Promise<SyncAnswer>): Promise<void> {
  if (session === null) {
    return;
  }
  const store = join(STORE, rec.id);
  const prefix = `${SESSIONS}/${authority}/${rec.id}/`;
  const resumed = resumePaths(rec, session);
  // Hashed under the store's lock, as a let-go deletes (`sessionsRoom`): a copy it lets go
  // after this is one it sees this run resume. The sync agent fetches over no copy holding
  // changes of its own (`fetchSessions`), and what it fetched goes in only where the store
  // still holds the copy hashed: a newer one a run kept meanwhile stays, to be sent.
  const hashed = await withStore(SANDBOX, rec, () => {
    const found = new Map<string, { sha256: string; size: number; mtime_ms: number }>();
    for (const rel of existsSync(store) ? sortedWalk(store) : []) {
      const bytes = isKept(resumed, rel) ? safeRead(store, join(store, rel)) : null;
      if (bytes !== null) {
        const stat = lstatSync(join(store, rel));
        found.set(rel, { sha256: sha256Hex(bytes), size: stat.size, mtime_ms: stat.mtimeMs });
      }
    }
    return found;
  });
  const still = (rel: string) => {
    const was = hashed.get(rel);
    return was === undefined ? lstatSync(join(store, rel), { throwIfNoEntry: false }) === undefined
      : stillHashed(join(store, rel), was);
  };
  const answered = async (job: Pick<SyncJob, "direction" | "have" | "took">) => {
    const done = await sync(job);
    if (done.code === FENCED) {
      throw new SyncFenced("the sync door fenced the lease");
    }
    if (done.code !== OK || done.report === null) {
      throw new Error(`the sync agent's ${job.direction} for the resume of ${session} failed ` +
                      `(exit ${done.code}): the run does not start on a store it cannot trust`);
    }
    return done.report;
  };
  const { fetched, cursor } = await answered({ direction: "fetch", have: Object.fromEntries(
    [...hashed].map(([rel, each]) => [`${prefix}${rel}`, each.sha256])) }) as
    { fetched: Fetch[]; cursor: number };
  const staged = `${sessionsIn(SANDBOX, run)}/${rec.id}`;
  const took: Fetch[] = [];
  await withStore(SANDBOX, rec, () => {
    for (const each of fetched) {
      const rel = each.path.slice(prefix.length);
      if (!each.path.startsWith(prefix) || !isKept(resumed, rel) || !still(rel)) {
        continue;
      }
      if (each.got === null) {
        remove(join(store, rel));
        took.push(each);
        continue;
      }
      const bytes = safeRead(staged, join(staged, rel));
      if (bytes !== null) {
        safeDirs("/", store, 0o700);
        safeWrite(store, join(store, rel), bytes, 0o600);
        took.push(each);
      }
    }
    remove(sessionsIn(SANDBOX, run));
  });
  if (took.length > 0) {
    await answered({ direction: "took", took: { fetched: took, cursor } });
  }
}

/** Every secret's atoms, from every engine's store (its `secret_paths` files). */
function atoms(): string[] {
  const found: string[] = [];
  for (const rec of served().values()) {
    const store = `${STORE}/${rec.id}`;
    for (const rel of sortedWalk(store)) {
      if (isKept(keptPaths(rec).secrets, rel)) {
        const bytes = safeRead(store, join(store, rel));
        if (bytes !== null) {
          found.push(...secretAtoms(bytes.toString("utf8")));
        }
      }
    }
  }
  return found;
}

/**
 * Whether the engine is signed in inside this sandbox: its record's `status_argv` (and
 * `status_equals`), or, for a record with none, its `state_checks` over the engine's store.
 */
async function signedIn(rec: Served): Promise<boolean> {
  const login = rec.cli.login;
  if (login === undefined) {
    return false;
  }
  if (login.status_argv === undefined) {
    const store = `${STORE}/${rec.id}`;
    return statesHold(login, (path) => {
      const rel = path.replace(/^\{home\}\//, "");
      return existsSync(store) ? safeRead(store, join(store, rel))?.toString("utf8") ?? null
        : null;
    });
  }
  const argvOf = login.status_argv;
  const equals = login.status_equals;
  return withRunUser(rec, `check-${rec.id}-${process.pid}`,
                     { signedIn: true, resumes: null, keeps: false }, async ({ as, home }) => {
    const check = spawnBounded(asUser(as, [shared()], argvOf.map((arg) =>
      arg.replaceAll("{bin}", binPath(rec)).replaceAll("{home}", home))), {
      env: engineEnv(rec, home), cwd: home, stdio: ["ignore", "pipe", "ignore"] }, COMMAND_MS);
    const out: Buffer[] = [];
    check.child.stdout!.on("data", (chunk: Buffer) => { out.push(chunk); });
    if (await check.exit !== 0) {
      return false;
    }
    if (equals === undefined) {
      return true;
    }
    try {
      const status = JSON.parse(Buffer.concat(out).toString("utf8")) as Record<string, unknown>;
      return Object.entries(equals).every(([key, value]) => status[key] === value);
    } catch {
      return false;
    }
  });
}

// -- prepare --------------------------------------------------------------------------

async function prepare(servers: readonly string[]): Promise<number> {
  if (servers.length === 0 || !servers.every((server) => /^[0-9]{1,3}(?:\.[0-9]{1,3}){3}$/
    .test(server))) {
    throw new Error("prepare takes the network's resolvers, IPv4");
  }
  writeFileSync("/etc/resolv.conf",
                `${servers.map((server) => `nameserver ${server}`).join("\n")}\n`);
  const done = spawnSync("mount", ["-o", "remount,hidepid=2", "/proc"], { encoding: "utf8" });
  const mounts = readFileSync("/proc/mounts", "utf8");
  if (done.status !== 0 || !/ \/proc proc [^ ]*hidepid=(?:2|invisible)/.test(mounts)) {
    throw new Error(`/proc could not be hidden: ${done.stderr}`);
  }
  lockDown();
  lockSudo();
  // The runner's own room on the disk, kept while there is room for it (`scratch.ts`).
  mkdirSync(STATE, { recursive: true, mode: 0o700 });
  checkFormat(STATE, CACHES);
  dropOtherRunners();
  keepReserve(RESERVE);
  // A move's carry never runs or rests past its move: one under way that its Worker gave up on
  // (frozen by the pause) is stopped, and an archive a move that went no further left goes, at
  // the sandbox's next boot or resume, before anything launches.
  await stopCarry();
  // A pasted code is never left at rest: one a pause or a failed hand-over left
  // in the inbox goes at every boot and resume, before anything else reads it.
  const inbox = INBOX;
  for (const name of existsSync(inbox) ? readdirSync(inbox) : []) {
    if (name.endsWith(CODE_SUFFIX)) {
      remove(`${inbox}/${name}`);
    }
  }
  return OK;
}

/**
 * No user but root may `sudo`, checked at every boot: E2B's provisioning puts its default
 * `user` back in group `sudo` and grants it `NOPASSWD: ALL` in `/etc/sudoers` at each boot
 * (probed live: the template's build removed both, and a fresh sandbox had both again). No
 * run's user can become `user` (it has no password, and only the Worker reaches envd), so
 * this is the template's promise kept, not a door closed: `/etc/sudoers` keeps its defaults
 * and root's line and nothing else (no include), the `sudo` group has no member, and each of
 * `user`, `ta-sync` and a pool user is checked refused.
 */
function lockSudo(): void {
  // Its defaults and root's line, and no include of any kind (`@include`, `#include`,
  // their `dir` forms): an included file is one more grant this check would not read.
  const kept = readFileSync("/etc/sudoers", "utf8").split("\n").filter((line) =>
    line.trim() === "" || (/^\s*(#|Defaults|root\s)/.test(line)
                           && !/^\s*[@#]include/.test(line)));
  writeFileSync("/etc/sudoers.ta", `${kept.join("\n").trimEnd()}\n`, { mode: 0o440 });
  const valid = spawnSync("visudo", ["-cf", "/etc/sudoers.ta"], { encoding: "utf8" });
  if (valid.status !== 0) {
    throw new Error(`the sudoers kept are not valid: ${valid.stdout}${valid.stderr}`);
  }
  renameSync("/etc/sudoers.ta", "/etc/sudoers");
  for (const line of readFileSync("/etc/group", "utf8").split("\n")) {
    const [name, , , members] = line.split(":");
    if ((name === "sudo" || name === "admin") && members !== undefined && members !== "") {
      for (const member of members.split(",")) {
        spawnSync("gpasswd", ["-d", member, name], { encoding: "utf8" });
      }
    }
  }
  for (const file of existsSync("/etc/sudoers.d") ? readdirSync("/etc/sudoers.d") : []) {
    rmSync(`/etc/sudoers.d/${file}`, { force: true });
  }
  for (const name of [E2B_USER, SYNC_USER, `${POOL_PREFIX}0`]) {
    const listed = spawnSync("sudo", ["-l", "-U", name], { encoding: "utf8" });
    if (!/is not allowed to run sudo/.test(listed.stdout)) {
      throw new Error(`${name} may still sudo: ${listed.stdout}`);
    }
  }
}

/**
 * What may stay writable by a user other than root, each for its reason:
 * - `/workspace`, group `ta`: the owner's files every run shares by design;
 * - `/scratch`, group `ta` below its top: the agents' working files (`scratch.ts`), every
 *   run of the sandbox's by design, as the founder's rule has every agent of a user full
 *   power by default;
 * - each run's own home, the sync agent's directory: their own users', 0700, reached by no
 *   one else;
 * - `/proc` and `/sys`: the kernel's own;
 * and, wherever they are, sticky directories (`/tmp`, `/var/tmp`, `/dev/shm`, `/run/lock`:
 * every user's own entries, none another's), and device, socket and pipe nodes and links
 * (a node is no file root runs or reads as code; a link's own mode means nothing).
 */
const WRITABLE: readonly string[] = Object.freeze(["/proc", "/sys", WORKSPACE, SANDBOX.homes,
                                                   SYNC_HOME, SCRATCH]);
/**
 * Every path another user may write made root's alone, then checked: anything left fails
 * `prepare` loudly. E2B's base image boots with root's own programs world-writable
 * (probed: `/usr/bin/envd`, `/usr/local/bin`, systemd's units), and a template build's
 * modes do not survive into the sandbox. A path is writable by another user when others
 * may write it, or group `ta` (every run user's) may. Every mount is walked (`/run`,
 * `/dev`), at every start and resume.
 */
function lockDown(): void {
  const ta = String(shared());
  const prune = WRITABLE.flatMap((path, i) => [...(i === 0 ? [] : ["-o"]), "-path", path]);
  const find = (action: readonly string[]) => spawnSync("find", [
    "/", "(", ...prune, ")", "-prune", "-o", "!", "-type", "l", "!", "-type", "c", "!",
    "-type", "b", "!", "-type", "s", "!", "-type", "p", "(", "(", "-perm", "-0002", "!",
    "-perm", "-1000", ")", "-o", "(", "-perm", "-0020", "-group", ta, ")", ")", ...action],
  { encoding: "utf8", maxBuffer: Number.POSITIVE_INFINITY });
  find(["-exec", "chmod", "go-w", "{}", "+"]);
  const left = find(["-print"]);
  if (left.status !== 0 || left.stdout.trim() !== "") {
    throw new Error(`writable paths remain: ${left.stdout}`);
  }
}

/** The digest the loader ran this runner by: every command is run by the loader. */
function ownDigest(): string {
  const own = process.env["TA_RUNNER_DIGEST"];
  if (own === undefined || !HEX64.test(own)) {
    throw new Error("the runner is run by the loader, which names the runner's digest");
  }
  return own;
}

/** The hook program built into these bytes (`build/bundle.mjs`, from `hook-entry.ts`). */
declare const TA_HOOK_PROGRAM: string;

/**
 * The hook program written beside this runner, root's and 0644 as the loader installs the
 * runner, before a run's files name it (`hookProgram`): where the runner's digest names it.
 */
function writeHookProgram(): void {
  safeWrite(RUNNERS, hookProgram(ownDigest()), new TextEncoder().encode(TA_HOOK_PROGRAM),
            0o644);
}

/**
 * Every other runner's bytes gone from `/opt/ta/runner`, at `prepare`, only while nothing
 * lives (a live run's children start again from their own bytes) and only by the runner the
 * loader names, which the sandbox's row already names (the Worker commits it before it runs
 * this runner's `prepare`): a sandbox keeps the one it runs, and no row ever names bytes
 * that are gone.
 */
function dropOtherRunners(): void {
  if (livingJobs() === 0) {
    dropRunners(RUNNERS, ownDigest());
  }
}

/**
 * This runner to be made the sandbox's own (`adopt`, by the sandbox Worker, which ships it,
 * only when nothing lives: no run, no sign-in, as `state` saw): the disk held to its format
 * (`checkFormat`), changing nothing else. Refused (`NO`) while anything lives, whose runner
 * must stay. The other runners' bytes go at this runner's `prepare`, once the row names it.
 */
function adopt(): number {
  ownDigest();
  if (livingJobs() > 0) {
    process.stderr.write("ta-runner: a run or a sign-in lives; its runner stays\n");
    return NO;
  }
  mkdirSync(STATE, { recursive: true, mode: 0o700 });
  checkFormat(STATE, CACHES);
  return OK;
}

// -- a template move's carry ------------------------------------------------------------

/**
 * What a template move carries of the state directory: the engines' stores (their sign-ins,
 * which only this sandbox holds) and their generations, less every session copy the owner's
 * files hold as it is (`synced`), which a resume fetches from them where the store lacks it
 * (`fetchSessions`). The sync's part is its session rows and what of the workspace no sync can
 * hold (`core/sync.ts` `carryOut`); the workspace's files are the owner's files', synced in.
 * Nothing else of the disk lives in this sandbox alone: the jobs' states are read only while a
 * job lives, the caches and the agents' scratch are caches, and every other file is the
 * owner's or the image's.
 */
const CARRIED = Object.freeze([STORE, generationsDir(SANDBOX)]);

/**
 * A carry-out under way, as its pid, this boot's id (the lock's form, `core/pid-lock.ts`) and its
 * process's start, so `carry-drop` and `prepare` stop one its Worker gave up on, even past a
 * pause, and never another that took its pid since.
 */
const CARRY_PID = `${STATE}/carry.pid`;

/**
 * A carry command's budget (ms, its argument), counted on this process's own clock from its
 * start, never on the sandbox's wall clock, which lags after a resume: its deadline on
 * `performance.now()`. One not a count of ms is refused.
 */
function withinOf(arg: string): number {
  const ms = /^[0-9]{1,9}$/.test(arg) ? Number(arg) : 0;
  if (ms <= 0) {
    throw new Error("a carry command takes its budget, a count of ms");
  }
  return performance.now() + ms;
}

/** What is left of a carry's budget, ending at `until` (`withinOf`). */
const left = (until: number) => Math.max(1, Math.floor(until - performance.now()));

/** What comes at `until`, which a carry's sync agent stops on. */
const atUntil = (until: number) => new Promise((resolve) =>
  setTimeout(resolve, left(until)).unref());

/** `tar` with `args`, stopped at `until`: its exit, or a refusal naming what it did. */
function tarUntil(args: readonly string[], until: number, what: string): void {
  const done = spawnSync("tar", args, { encoding: "utf8", timeout: left(until) });
  if (done.status !== 0) {
    throw new Error(`the carry could not be ${what} (${String(done.status ?? done.signal)}): ${
      done.stderr}`);
  }
}

/** A file of the state directory's SHA-256, read a piece at a time. */
async function fileSha(path: string): Promise<string> {
  const hash = sha256Stream();
  if (!await safePieces(STATE, path, CHUNK_BYTES, (piece) => { hash.update(piece); })) {
    throw new Error(`${path} is no regular file`);
  }
  return hash.digest("hex");
}

/**
 * A tree unpacked from a carry held to what a carry holds, directories and regular files
 * alone (a link or a node refused, loudly), each given to `owner` with a mode set here: a
 * directory 0700, a file 0600, or 0700 where its owner could run it. No mode the old sandbox
 * wrote (setuid, one others may write) comes across.
 */
function ownTree(dir: string, owner: { uid: number; gid: number }): void {
  const stat = lstatSync(dir);
  if (!stat.isDirectory() && !stat.isFile()) {
    throw new Error(`the carry holds ${dir}, neither a directory nor a regular file`);
  }
  lchownSync(dir, owner.uid, owner.gid);
  chmodSync(dir, stat.isDirectory() || (stat.mode & 0o100) !== 0 ? 0o700 : 0o600);
  if (stat.isDirectory()) {
    for (const name of readdirSync(dir)) {
      ownTree(join(dir, name), owner);
    }
  }
}

/**
 * The workspace's entries no sync holds, as a carry packs them (`carry-out`, from the sync
 * agent's `entries.list`), root's: each link, each entry whose name is not UTF-8, and each the
 * sync agent may not read, with its owner and mode.
 */
const CARRY_WORKSPACE = `${STATE}/carry-workspace.tar`;
/** The list `carry-out` packs `CARRY_WORKSPACE` from, read into root's own directory. */
const CARRY_ENTRIES = `${STATE}/carry.entries`;

/**
 * Whom what a carry packs of the workspace may belong to, and so be put back as: the run users
 * and the sync agent, and of groups theirs and `ta`, the only ones a sandbox's runs write as.
 */
function carriedOwners():
    { readonly uids: ReadonlySet<number>; readonly gids: ReadonlySet<number> } {
  const ours = users().filter((each) => each.name.startsWith(POOL_PREFIX)
    || each.name === SYNC_USER);
  return { uids: new Set(ours.map((each) => each.uid)),
           gids: new Set([...ours.map((each) => each.gid), group(SHARED_GROUP)]) };
}

/** A NUL-ended list's names, each its bytes. */
function splitList(list: Buffer): Buffer[] {
  const names: Buffer[] = [];
  for (let from = 0, end = list.indexOf(0); end >= 0; from = end + 1, end = list.indexOf(0, from)) {
    names.push(list.subarray(from, end));
  }
  return names;
}

/** An entry's bytes on disk, its tree's where it is a folder, read by `lstat` alone. */
function treeBytes(at: Buffer): number {
  const stat = lstatSync(at);
  return stat.isDirectory() ? readdirSync(at, { encoding: "buffer" }).reduce(
    (sum, name) => sum + treeBytes(Buffer.concat([at, Buffer.from("/"), name])), 0) : stat.size;
}

/**
 * Each member's owner and group in the archive at `archive`, by name as `tar` lists them, held
 * to this template's own `carriedOwners`: why one is not, or null. A template numbers its users
 * itself, so a carry's owners cross by name, and one this template does not hold is refused.
 */
function ownersNotHeld(archive: string, until: number): string | null {
  const ours = users().filter((each) => each.name.startsWith(POOL_PREFIX)
    || each.name === SYNC_USER);
  const groups = new Map(readFileSync("/etc/group", "utf8").split("\n").flatMap((line) => {
    const [name, , gid] = line.split(":");
    return name && gid ? [[Number(gid), name] as const] : [];
  }));
  const names = new Set(ours.map((each) => each.name));
  const groupNames = new Set([...ours.map((each) => groups.get(each.gid)), SHARED_GROUP]);
  const done = spawnSync("tar", ["-t", "-v", "-f", archive, "--quoting-style=escape"],
                         { encoding: "utf8", timeout: left(until), maxBuffer: 64 * 1024 * 1024 });
  if (done.status !== 0) {
    throw new Error(`the workspace's carry could not be read (${String(done.status)}): ${
      done.stderr}`);
  }
  for (const line of done.stdout.split("\n").filter((each) => each !== "")) {
    const [owner, group] = (line.split(/ +/)[1] ?? "").split("/");
    if (!names.has(owner ?? "") || !groupNames.has(group ?? "")) {
      return `${line} is owned outside this template's run users and group ta`;
    }
  }
  return null;
}

/**
 * A carry of `bytes` past the cap refused, its largest parts named first, so its owner knows
 * what to remove: nothing is carried.
 */
function tooLarge(bytes: number, parts: readonly { name: string; size: number }[]): number {
  const largest = [...parts].sort((a, b) => b.size - a.size).slice(0, 3)
    .map((each) => `${each.name} (${each.size} bytes)`).join(", ");
  process.stderr.write(`ta-runner: the carry is ${bytes} bytes, past ${CARRY_MAX_BYTES}; its ` +
                       `largest: ${largest}: nothing is carried\n`);
  return NO;
}

/** A workspace path's bytes as a person reads it, a name not UTF-8 escaped. */
function shown(at: Buffer): string {
  return JSON.stringify(at.toString("latin1"));
}

/**
 * Why the workspace's entry at `rel` (its path's bytes from the workspace's top) is not packed
 * as it is, or null: a link or no folder on its path; or, in it or anywhere in its tree, which
 * `tar` takes whole, a device, or an owner outside `carriedOwners`. Read by `lstat` alone, no
 * link followed: nothing else runs in the sandbox while a carry does (`carry-out` stops what a
 * run left behind first), so nothing changes it between this and the pack.
 */
function notCarried(rel: Buffer, owners: ReturnType<typeof carriedOwners>): string | null {
  const parts: Buffer[] = [];
  for (let from = 0, at = rel.indexOf(0x2f); ; from = at + 1, at = rel.indexOf(0x2f, from)) {
    parts.push(rel.subarray(from, at < 0 ? rel.length : at));
    if (at < 0) {
      break;
    }
  }
  let at = Buffer.from(WORKSPACE);
  for (const part of parts) {
    if (part.length === 0 || part.equals(Buffer.from("..")) || part.equals(Buffer.from("."))) {
      return `${shown(rel)} is no path under the workspace`;
    }
    if (at.length > WORKSPACE.length
        && lstatSync(at, { throwIfNoEntry: false })?.isDirectory() !== true) {
      return `${shown(at)} is no folder, on ${shown(rel)}'s path`;
    }
    at = Buffer.concat([at, Buffer.from("/"), part]);
  }
  return treeNotCarried(at, owners);
}

function treeNotCarried(at: Buffer, owners: ReturnType<typeof carriedOwners>): string | null {
  const stat = lstatSync(at, { throwIfNoEntry: false });
  if (stat === undefined) {
    return `${shown(at)} is gone`;
  }
  if (stat.isBlockDevice() || stat.isCharacterDevice()) {
    return `${shown(at)} is a device`;
  }
  if (!owners.uids.has(stat.uid) || !owners.gids.has(stat.gid)) {
    return `${shown(at)} is ${stat.uid}:${stat.gid}'s, outside the run users and group ta`;
  }
  if (stat.isDirectory()) {
    for (const name of readdirSync(at, { encoding: "buffer" })) {
      const why = treeNotCarried(Buffer.concat([at, Buffer.from("/"), name]), owners);
      if (why !== null) {
        return why;
      }
    }
  }
  return null;
}

/**
 * `carry-out <authority> <ms>` (a template move, `control.ts` `#moveIdle`, in the sandbox it
 * leaves): what lives in this sandbox alone and no sync holds packed into `CARRY_FILE`, root's
 * alone, answered by the archive's size and SHA-256:
 * - `CARRIED`, each session copy the owner's files hold as it is left out (by the sync
 *   mirror's rows of them);
 * - the sync agent's carry (`carryOut`, as itself, for that authority's sandbox): its session
 *   rows, the workspace's folders, and the list of its entries no sync holds;
 * - those entries (`CARRY_WORKSPACE`), packed by root with their owner and mode.
 * Every process a run left behind is stopped first (every run user's, as `take` stops a run
 * user's before a run), so nothing of a run's writes in the workspace while it is walked and
 * packed; the sync agent's own are ordered by its lock, and make no link on a carried path.
 * Refused (3), packing nothing and naming why, while a job lives, the workspace holds what
 * sync-out would send, an entry no sync holds cannot be carried as it is (`notCarried`), or
 * what it would pack is past `CARRY_MAX_BYTES` on disk, its largest named (`tooLarge`; an
 * archive its headers take past it is refused the same, once packed). Every step stops within
 * `ms`, on this process's own clock, and a carry that does not end by then leaves no archive.
 * Nothing else changes, so a move that goes no further leaves the sandbox as it was
 * (`carry-drop`, or its next `prepare`, stops it and drops an archive).
 */
async function carryOutCommand(authority: string, withinArg: string): Promise<number> {
  if (!AUTHORITY.test(authority)) {
    throw new Error("carry-out takes the sandbox's authority");
  }
  const until = withinOf(withinArg);
  if (livingJobs() > 0) {
    process.stderr.write("ta-runner: a run or a sign-in lives; nothing is carried\n");
    return NO;
  }
  await stopCarry();
  for (const each of users().filter((one) => one.name.startsWith(POOL_PREFIX))) {
    await killAll(each);  // what a run's runner that died left behind, as `take` kills it
  }
  for (const dir of CARRIED) {
    safeDirs("/", dir, 0o700);
  }
  safeWrite(STATE, CARRY_PID, new TextEncoder().encode(holderLine()), 0o600);
  const list = `${STATE}/carry.list`;
  try {
    const { sessions, seen } = storeSessions(SANDBOX, authority);
    keepSeen(SANDBOX, seen);  // what it hashed kept, so a try cut short hashes no copy twice
    const { report } = await syncAgent({ direction: "carry-out", authority,
                                         paths: sessions.map((each) => each.path) },
                                       atUntil(until));
    if (report?.["carried"] !== true) {
      process.stderr.write("ta-runner: the workspace holds what no sync has sent; nothing is " +
                           "carried\n");
      return NO;
    }
    // The workspace's entries no sync holds, as the sync agent listed them, each checked.
    const entries = safeRead(SYNC_HOME, join(SYNC_CARRY, "entries.list"));
    if (entries === null) {
      throw new Error("the sync agent's carry holds no list of the workspace's entries");
    }
    const owners = carriedOwners();
    for (const rel of splitList(entries)) {
      const why = notCarried(rel, owners);
      if (why !== null) {
        process.stderr.write(`ta-runner: ${why}: nothing is carried\n`);
        return NO;
      }
    }
    const known = (report["known"] ?? {}) as Record<string, Held>;
    const held = new Set(sessions.filter((each) => synced(each, known[each.path]))
      .map((each) => `${STORE}/${each.rec.id}/${each.rel}`));
    // Each file of the two directories the carry holds.
    const files = CARRIED.flatMap((dir) => [...walkFiles(dir)].map((rel) => join(dir, rel)))
      .filter((path) => !held.has(path));
    // What it packs, each by its bytes on disk (`lstat` alone), summed before anything is
    // packed: one past the cap is refused at once, never packed until its budget ends.
    const parts = [...files.map((path) => ({ name: path, size: lstatSync(path).size })),
                   ...splitList(entries).map((rel) => {
                     const at = Buffer.concat([Buffer.from(`${WORKSPACE}/`), rel]);
                     return { name: shown(at), size: treeBytes(at) };
                   })];
    const sum = parts.reduce((total, each) => total + each.size, 0);
    if (sum > CARRY_MAX_BYTES) {
      return tooLarge(sum, parts);
    }
    safeWrite(STATE, CARRY_ENTRIES, entries, 0o600);
    // Owners by name, as each template numbers its own (`carry-in` holds them to its own).
    tarUntil(["-c", "-f", CARRY_WORKSPACE, "-C", WORKSPACE, "--null", "-T", CARRY_ENTRIES], until,
             "packed");
    // Each entry by its path in the state directory, NUL-ended, as `tar` reads a list: the two
    // directories, each file of theirs the carry holds, and the workspace's entries.
    const state = [...CARRIED.map((dir) => relative(STATE, dir)),
                   ...files.map((path) => relative(STATE, path)),
                   relative(STATE, CARRY_WORKSPACE)];
    safeWrite(STATE, list, new TextEncoder().encode(state.map((each) => `${each}\0`).join("")),
              0o600);
    tarUntil(["-c", "-f", CARRY_FILE, "-C", STATE, "--no-recursion", "--null", "-T", list],
             until, "packed");
    tarUntil(["-r", "-f", CARRY_FILE, "-C", SYNC_HOME, relative(SYNC_HOME, SYNC_CARRY)], until,
             "packed");
    chmodSync(CARRY_FILE, 0o600);
    // Its parts' headers and the sync's own carry can take the archive past the cap still.
    const bytes = lstatSync(CARRY_FILE).size;
    if (bytes > CARRY_MAX_BYTES) {
      remove(CARRY_FILE);
      return tooLarge(bytes, parts);
    }
    const packed = { bytes, sha256: await fileSha(CARRY_FILE) };
    if (performance.now() >= until) {
      throw new Error("the carry was packed past its budget");
    }
    return answer(packed);
  } catch (error) {
    remove(CARRY_FILE);
    throw error;
  } finally {
    remove(list);
    remove(CARRY_ENTRIES);
    remove(CARRY_WORKSPACE);
    remove(SYNC_CARRY);
    remove(CARRY_PID);
  }
}

/**
 * A carry-out under way stopped (`CARRY_PID`, its process while it lives in this boot as begun
 * when the file says, `liveHolder`, so a pid used again names no other): its own `tar` first,
 * then itself, then its sync agent (nothing lives in a sandbox a carry runs in, so every
 * process of the sync agent's user is the carry's). Then what a carry leaves: its pid, its
 * lists, its sync agent's carry and the archives, copies of the sign-ins and the workspace's
 * own.
 */
async function stopCarry(): Promise<void> {
  const pid = liveHolder(CARRY_PID);
  if (pid !== null && pid !== process.pid) {
    for (const child of childrenOf(pid)) {
      process.kill(child, "SIGKILL");
    }
    process.kill(pid, "SIGKILL");
    if (livingJobs() === 0) {
      await killAll(user(SYNC_USER));
    }
  }
  remove(CARRY_PID);
  remove(CARRY_ENTRIES);
  remove(CARRY_WORKSPACE);
  remove(SYNC_CARRY);
  remove(CARRY_FILE);
}

/** The processes whose parent is `pid` (`/proc/<pid>/stat`, its 4th field). */
function childrenOf(pid: number): number[] {
  return readdirSync("/proc").filter((name) => /^[0-9]+$/.test(name)).flatMap((name) => {
    try {
      const stat = readFileSync(`/proc/${name}/stat`, "utf8");
      return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]) === pid
        ? [Number(name)] : [];
    } catch {
      return [];
    }
  });
}

/**
 * `carry-in <sha256> <ms>` (a template move, in the sandbox it makes, its runner installed;
 * every step stopped within `ms`): the archive the Worker put at `CARRY_FILE` checked to be those
 * bytes, unpacked root's into a directory of root's own, held to what a carry holds
 * (`ownTree`), then `CARRIED` put in place, the sync's carry handed to the sync agent
 * (`carryIn`), and the workspace's own put back: each folder the walk met made as sync-in makes
 * one (`02775`, the sync agent's, of group `ta`), then the entries no sync holds, each with its
 * owner and mode (`--same-owner`, as packed and checked, `notCarried`), into a workspace that
 * holds nothing else yet, so no member is written through a link. Refused, changing nothing, in
 * a sandbox that already holds a store or a generation (or a mirror, `carryIn`): a carry goes
 * into a new sandbox only; and so, before any folder is made, a carry whose entries' owners
 * this template does not hold by name (`ownersNotHeld`). The archive and what was unpacked go
 * whatever follows.
 */
async function carryInCommand(sha: string, withinArg: string): Promise<number> {
  if (!HEX64.test(sha)) {
    throw new Error("carry-in takes the carry's sha256");
  }
  const until = withinOf(withinArg);
  if (CARRIED.some((dir) => existsSync(dir))) {
    throw new Error("this sandbox holds a store already: a carry goes into a new sandbox only");
  }
  const stage = mkdtempSync(`${STATE}/.carry-`);
  try {
    if (await fileSha(CARRY_FILE) !== sha) {
      throw new Error(`the carry uploaded is not ${sha}`);
    }
    // GNU tar's defaults, kept: a member's leading `/` is stripped and one whose name holds
    // `..` is refused, so nothing lands outside the stage; a link it makes is refused by
    // `ownTree`, which sets every owner and mode.
    tarUntil(["-x", "-f", CARRY_FILE, "-C", stage, "--no-same-owner"], until, "unpacked");
    const workspace = join(stage, relative(SYNC_HOME, SYNC_CARRY));
    const packedWorkspace = join(stage, relative(STATE, CARRY_WORKSPACE));
    for (const dir of CARRIED) {
      ownTree(join(stage, relative(STATE, dir)), { uid: 0, gid: 0 });
    }
    ownTree(workspace, user(SYNC_USER));
    ownTree(packedWorkspace, { uid: 0, gid: 0 });
    const foreign = ownersNotHeld(packedWorkspace, until);
    if (foreign !== null) {
      throw new Error(`the carry is refused: ${foreign}`);
    }
    const folders = JSON.parse(readFileSync(join(workspace, "dirs.json"), "utf8")) as string[];
    const sync = user(SYNC_USER);
    for (const rel of folders) {
      safeDirs(WORKSPACE, join(WORKSPACE, rel), 0o2775,
               { uid: sync.uid, gid: group(SHARED_GROUP) });
    }
    tarUntil(["-x", "-f", packedWorkspace, "-C", WORKSPACE, "--same-owner",
              "--same-permissions", "--no-overwrite-dir"], until, "put back");
    for (const dir of CARRIED) {
      renameSync(join(stage, relative(STATE, dir)), dir);
    }
    remove(SYNC_CARRY);
    renameSync(workspace, SYNC_CARRY);
    await syncAgent({ direction: "carry-in" }, atUntil(until));
  } finally {
    remove(stage);
    remove(CARRY_FILE);
    remove(SYNC_CARRY);
  }
  return OK;
}

/**
 * `carry-drop` (in the sandbox a move left, when it went no further): a carry-out under way
 * stopped, and the archive, a copy of the sign-ins, never left at rest for the run that goes on
 * there (`stopCarry`).
 */
async function carryDropCommand(): Promise<number> {
  await stopCarry();
  return OK;
}

// -- launch, cancel, state, renewal ---------------------------------------------------

/**
 * Whether a run's CLI is between turns, as its events show: none running (its runner is
 * syncing, or between a renewal's resume and its CLI's), or its last event a tool call, a
 * result or a usage report (its model call answered). A CLI that is never quiet is renewed
 * at the ceiling's edge regardless.
 */
function quiet(state: RunState): boolean {
  return !alive(state.cli_pid) || state.last_kind === "tool_call"
    || state.last_kind === "result" || state.last_kind === "usage";
}

function answer(value: StateAnswer | QuietAnswer | CarryAnswer): number {
  process.stdout.write(JSON.stringify(value));
  return OK;
}

function stateCommand(): number {
  const live = liveRuns();
  // A sign-in in progress keeps its sandbox from the idle reap; it is quiet (no model call).
  return answer({ live: live.length + liveJobs("signin").length,
                  quiet: live.every(({ state }) => quiet(state)), protocol: PROTOCOL });
}

/** Each live run's runner told `verb` on its channel, each answer waited for to `deadline`. */
async function told(verb: Verb, deadline: number): Promise<void> {
  await Promise.all(liveRuns().map(({ id, state }) => tell("run", id, state.pid, verb,
                                                            deadline)));
}

async function quietWait(until: number): Promise<number> {
  if (!Number.isSafeInteger(until)) {
    throw new Error("quiet-wait takes its end, in ms");
  }
  for (;;) {
    const live = liveRuns();
    const still = live.every(({ state }) => quiet(state));
    if (live.length === 0 || still || Date.now() >= until) {
      return answer({ live: live.length, quiet: still });
    }
    await new Promise((resolve) => setTimeout(resolve, FLUSH_MS));
  }
}

async function renewWait(deadline: number): Promise<number> {
  if (!Number.isSafeInteger(deadline)) {
    throw new Error("renew-wait takes its deadline, in ms");
  }
  await told(VERB.renewing, deadline);
  return OK;
}

async function recover(): Promise<number> {
  const dir = JOBS.run.dir;
  for (const run of existsSync(dir) ? readdirSync(dir).filter((each) => RUN_ID.test(each)) : []) {
    const state = jobState<RunState>("run", run);
    if (state !== null && !state.ended && !alive(state.pid)) {
      // The rebooted run's home: its kept paths into the store first (its processes died
      // with the boot), so its session resumes from where it was.
      const start = readJson<StartDoc>(`${jobDir("run", run)}/${JOB_FILES.start}`);
      const home = homeOf(SANDBOX, run);
      if (existsSync(home)) {
        await keepHome(SANDBOX, home, record(start.engine));
        dropHome(SANDBOX, home);
      }
      startJob("run", run, [RECOVERING]);
    }
  }
  return OK;
}

// -- the sync agent, as its own user ---------------------------------------------------

interface SyncJob {
  /**
   * In, out, `known` (the mirror's hash and mark of each of `paths`), `fetch` (the files a
   * resume of `session` reads, those the store holds (`have`) only where the owner's changed
   * and the store's holds no change of its own), or `took` (the rows of those the store took,
   * `took`), each under the lock.
   */
  readonly direction: "in" | "out" | "known" | "fetch" | "took";
  readonly origin: string;
  readonly token: string;
  readonly lease: { readonly lease_id: string; readonly epoch: number };
  readonly authority: string;
  readonly agent: string;
  readonly engine: string;
  readonly run: string;
  readonly atoms: readonly string[];
  readonly paths?: readonly string[];
  readonly session?: string;
  /** A fetch's store copies of the resume's files, each by its hash. */
  readonly have?: Readonly<Record<string, string>>;
  /** What the store took of a fetch, and the feed's cursor at it (`tookSessions`). */
  readonly took?: { readonly fetched: readonly Fetch[]; readonly cursor: number };
}

/**
 * A template move's part of the workspace, by the sync agent under its lock, with no lease
 * (nothing lives): `carry-out` writes it into its own `carry` directory (`core/sync.ts`
 * `carryOut`), `carry-in` puts the one found there in place (`carryIn`).
 */
type CarryJob = { readonly direction: "carry-out"; readonly authority: string;
                  readonly paths: readonly string[] }
  | { readonly direction: "carry-in" };

/** Each agent's projection's links as last made, `<agent>.json` after this. */
const PROJECTED = "projection-";

/** The sync agent's mirror, and a move's carry in its own directory. */
const SYNC_MIRROR = `${SYNC_HOME}/mirror.db`;
const SYNC_CARRY = `${SYNC_HOME}/carry`;

/** The sync agent's report (null when it printed none) and its exit. */
interface SyncAnswer {
  readonly report: Record<string, unknown> | null;
  readonly code: number;
}

/**
 * The sync agent run as `ta-sync`, its job on stdin; its report, or its refusal. It runs
 * as a child the runner waits on without blocking, so the run's heartbeat goes on posting
 * (each post renews the lease) however long a sync takes; stopped, and thrown, once `lapse`
 * comes: a run's job's heartbeat lapsed (its lease is over, so no sync of it lands, and one
 * that cannot reach the object would wait on it for ever), or a carry's command deadline.
 */
async function syncAgent(job: SyncJob | CarryJob, lapse: Promise<unknown>):
    Promise<SyncAnswer> {
  const as = user(SYNC_USER);
  const argv = asUser(as, [shared()], [process.execPath, ...process.execArgv,
                                       process.argv[1]!, COMMAND.sync]);
  const env: Record<string, string> = {};
  for (const name of RUN_BASICS) {
    if (process.env[name] !== undefined) {
      env[name] = process.env[name]!;
    }
  }
  // However long a sync takes: the run's heartbeats renew its lease meanwhile.
  const agent = spawnBounded(argv, { env, stdio: ["pipe", "pipe", "pipe"] },
                             Number.POSITIVE_INFINITY);
  const { child } = agent;
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  child.stdout!.on("data", (chunk: Buffer) => { out.push(chunk); });
  child.stderr!.on("data", (chunk: Buffer) => { err.push(chunk); });
  // A child that dies before reading its whole job closes its stdin under the write: the
  // write's EPIPE is let go here, and the child's exit status says what happened.
  child.stdin!.on("error", () => undefined);
  child.stdin!.end(JSON.stringify(job));
  const status = await Promise.race([agent.exit, lapse.then(() => null)]);
  if (status === null) {
    agent.stop();
    throw new Error(`the sync agent's ${job.direction} is stopped: its job's heartbeat ` +
                    "lapsed, or its command's deadline passed");
  }
  // Its report whole, however many paths.
  const done = { status, stdout: Buffer.concat(out).toString("utf8"),
                 stderr: Buffer.concat(err).toString("utf8") };
  let report: Record<string, unknown> | null = null;
  try {
    report = JSON.parse(done.stdout) as Record<string, unknown>;
  } catch {
    report = null;
  }
  if (done.status !== OK && done.status !== FENCED) {
    throw new Error(`the sync agent failed (${done.status}): ${done.stderr}`);
  }
  return { report, code: done.status };
}

/** The sync agent's own side (as `ta-sync`), one at a time in the sandbox by its lock. */
async function syncCommand(): Promise<number> {
  const job = JSON.parse(readFileSync(0, "utf8")) as SyncJob | CarryJob;
  return withLock(`${SYNC_HOME}/sync.lock`, Number.POSITIVE_INFINITY,
                  () => new Error("the sync agent's lock is held"), () => syncLocked(job));
}

async function syncLocked(job: SyncJob | CarryJob): Promise<number> {
  if (job.direction === "carry-in") {
    carryIn(SYNC_CARRY, SYNC_MIRROR);
    process.stdout.write(JSON.stringify({ ok: true }));
    return OK;
  }
  if (job.direction === "carry-out") {
    const mirror = openMirror(SYNC_MIRROR);
    try {
      // The projection's own links, which the next sync-in makes again, never carried.
      const made = new Set(readdirSync(SYNC_HOME).filter((name) => name.startsWith(PROJECTED))
        .flatMap((name) => readJson<string[]>(join(SYNC_HOME, name))));
      const carried = await carryOut({ local: WORKSPACE, authority: job.authority }, mirror,
                                     SYNC_CARRY, made);
      process.stdout.write(JSON.stringify({ carried, known: heldOf(mirror, job.paths) }));
    } finally {
      mirror.close();
    }
    return OK;
  }
  try {
    const client = new SyncClient(job.origin, job.token, FLUSH_MS, HEARTBEAT_MS);
    const place = { local: WORKSPACE, sessionsIn: sessionsIn(SANDBOX, job.run),
                    sessionsOut: sessionsOut(SANDBOX, job.run), authority: job.authority,
                    records: served() };
    // The mirror is a database on disk, written as each change lands (`openMirror`): a sync
    // cut short keeps what it sent.
    const mirror = openMirror(SYNC_MIRROR);
    try {
      if (job.direction === "known") {
        // What the owner's files hold of each path, as this sandbox last synced it.
        process.stdout.write(JSON.stringify({ known: heldOf(mirror, job.paths ?? []) }));
        return OK;
      }
      if (job.direction === "in") {
        await syncIn(client, place, mirror);
        const projected = `${SYNC_HOME}/${PROJECTED}${job.agent}.json`;
        const previous = existsSync(projected) ? readJson<string[]>(projected) : [];
        const made = project(WORKSPACE, job.agent, record(job.engine).cli.definition.skills.paths,
                             previous);
        safeWrite(SYNC_HOME, projected, new TextEncoder().encode(JSON.stringify(made)), 0o600);
        process.stdout.write(JSON.stringify({ ok: true }));
        return OK;
      }
      if (job.direction === "fetch") {
        safeDirs(SYNC_HOME, place.sessionsIn, 0o700);
        process.stdout.write(JSON.stringify(await fetchSessions(
          client, place, mirror, job.engine, resumePaths(record(job.engine), job.session!),
          new Map(Object.entries(job.have ?? {})))));
        return OK;
      }
      if (job.direction === "took") {
        tookSessions(mirror, job.took!.fetched, job.took!.cursor);
        process.stdout.write(JSON.stringify({ ok: true }));
        return OK;
      }
      const report = await syncOut(client, place, mirror, job.lease, job.atoms);
      process.stdout.write(JSON.stringify(report));
      return OK;
    } finally {
      mirror.close();
    }
  } catch (error) {
    if (error instanceof SyncFenced) {
      process.stdout.write(JSON.stringify({ fenced: true }));
      return FENCED;
    }
    throw error;
  }
}

/** How long matching the sync-ignore list may take before the run's report says so. */
const SLOW_MATCH_MS = 5_000;

/** The paths an event names at most: past them, its count says how many more. */
const EVENT_PATHS = 100;

/**
 * What a sync-out reported, to the run's events, as codes and facts (the app says them in
 * words, `doors/app/view.js`): each refused file, a full storage's (and open uploads') by its
 * code alone, the object's others in its own words, the sync agent's by its code; the one
 * `ta.storage_full` with the object's whole message, once a sync, the only place an upgrade
 * is offered, what did not fit kept in the sandbox and sent again by the next run;
 * `ta.uploads_open` likewise, never an upgrade; what was skipped (changed or gone while the
 * sync ran) once; the conflicts.
 */
function reportSync(outbox: Outbox, report: SyncReport | null, startedAt: number): void {
  const refused = report?.refused ?? [];
  const walls = ["storage_full", "uploads_open"] as const;
  const wall = (code: string) => walls.find((each) => each === code) ?? null;
  for (const each of refused) {
    outbox.push("reason" in each
      ? { type: "ta.sync_refused", path: each.path, reason: wall(each.code) ?? each.reason }
      : { type: "ta.sync_refused", path: each.path, code: each.code });
  }
  for (const code of walls) {
    const these = refused.filter((each) => each.code === code && "reason" in each);
    if (these.length > 0) {
      outbox.push({ type: `ta.${code}`, message: (these[0] as { reason: string }).reason,
                    files: these.length,
                    kept_in_sandbox: these.slice(0, EVENT_PATHS).map((each) => each.path) });
    }
  }
  const skipped = report?.skipped ?? [];
  if (skipped.length > 0) {
    outbox.push({ type: "ta.sync_skipped",
                  files: skipped.length + (report?.skipped_unlisted ?? 0),
                  skipped: skipped.slice(0, EVENT_PATHS) });
  }
  if ((report?.conflicts ?? []).length > 0) {
    outbox.push({ type: "ta.sync_conflicts", paths: report!.conflicts });
  }
  // Lines past a ceiling are not applied, never in silence: which, how many, and why.
  const unapplied = report?.unapplied ?? [];
  const past = report?.list_bytes_past ?? 0;
  if ((report?.unapplied_count ?? 0) > 0 || past > 0) {
    outbox.push({ type: "ta.sync_ignore_unapplied", lines: unapplied,
                  count: report?.unapplied_count ?? 0, list_bytes_past: past,
                  automaton_states: AUTOMATON_STATES, list_bytes: LIST_BYTES });
  }
  // Names that are not UTF-8 never sync (a path is text at the owner's files): said, with
  // their bytes escaped, never silently missed. Said at every sync-out, a count of none too,
  // so the object's notice of the sandbox's names is let go once a sync finds none; with when
  // the sync started on this VM's clock, since another run's in the same sandbox can land
  // first, and a refused batch is posted again.
  if (report !== null) {
    outbox.push({ type: "ta.sync_unnamed", paths: report.unnamed,
                  count: report.unnamed_count, synced_at: startedAt });
  }
  // A slow list says so, so the owner sees why a sync took long: its pattern lines (`*`,
  // `?`) cost the most. Said past `SLOW_MATCH_MS`, which refuses nothing.
  if ((report?.match_ms ?? 0) >= SLOW_MATCH_MS) {
    outbox.push({ type: "ta.sync_ignore_slow", match_ms: report!.match_ms });
  }
}

// -- a run ----------------------------------------------------------------------------

class RunRefused extends Error {
  override readonly name = "RunRefused";
}

/**
 * Refuses the run, saying why, while its cwd or an ancestor under `/workspace` holds what its
 * engine would read beside its definition, or instructions past what it reads
 * (`definitionRefusal`). Checked before each start of the CLI, so a file the agent wrote
 * mid-run never reaches a resumed one. Root follows no link of the agent's: a link counts as
 * itself (the sync carries none, so the owner's files are measured whole).
 */
function definitionHeld(definition: Definition, cwd: string, outbox: Outbox): void {
  const refusal = definitionRefusal(definition, SANDBOX.workspace, cwd, (path) =>
    lstatSync(path, { throwIfNoEntry: false })?.size ?? null);
  if (refusal !== null) {
    outbox.push({ type: "ta.refused", ...refusal });
    throw new RunRefused(refusal.code);
  }
}

/**
 * The env files a CLI would load: its home's (but the run's own config files, `own`, which
 * root wrote), its cwd's, and each ancestor's of its cwd.
 */
function envFiles(home: string, cwd: string, own: ReadonlyMap<string, string>):
    { home: Map<string, string>; project: Map<string, string>; above: Map<string, string> } {
  const read = (base: string, rel: string) => safeRead(base, join(base, rel))?.toString("utf8");
  const out = { home: new Map<string, string>(), project: new Map<string, string>(),
                above: new Map<string, string>() };
  for (const rel of sortedWalk(home)) {
    const text = homeEnvFile(rel) === null || own.has(join(home, rel)) ? undefined
      : read(home, rel);
    if (text !== undefined) {
      out.home.set(rel, text);
    }
  }
  const beyond = (rel: string) => !envScanReach(rel);
  for (const rel of sortedWalk(cwd, beyond)) {
    const text = projectEnvFile(rel) === null ? undefined : read(cwd, rel);
    if (text !== undefined) {
      out.project.set(rel, text);
    }
  }
  for (let dir = dirname(cwd); ; dir = dirname(dir)) {
    for (const rel of sortedWalk(dir, beyond)) {
      const text = ancestorEnvFile(rel) === null ? undefined : read(dir, rel);
      if (text !== undefined) {
        out.above.set(`${dir}/${rel}`, text);
      }
    }
    if (dir === dirname(dir)) {
      break;
    }
  }
  return out;
}

/**
 * A full disk: ext4 keeps root's own blocks (probed: root still wrote at 0 free), but a run's
 * end copies its changed sessions back and stages the unsent ones, and the sync agent is its
 * own user, so the runner's reserve goes first when the disk is short of it, and both have
 * their room (`scratch.ts`).
 */
function roomForEnd(): void {
  if (diskOf(STATE).free_bytes < RESERVE_BYTES) {
    rmSync(RESERVE, { force: true });
  }
}

/** This run's start and every other live run's, as each one's job holds it. */
function liveStarts(start: StartDoc, run: string): StartDoc[] {
  return [start, ...liveRuns().filter((each) => each.id !== run).flatMap((each) => {
    try {
      return [readJson<StartDoc>(`${jobDir("run", each.id)}/${JOB_FILES.start}`)];
    } catch {
      return [];
    }
  })];
}

/**
 * The run's agent's scratch (`scratch.ts`): made (root's at the top, group `ta`'s below), old
 * scratch let go first (least recently used while the disk is low, never a `live` run's
 * agent), and the agent's marked used now. What went, in plain words for the agent and the
 * user, or null.
 */
function scratchFor(start: StartDoc, live: readonly StartDoc[]):
    { dir: string; notice: ScratchCleared | null } {
  const dir = `${SCRATCH}/${start.agent}`;
  safeDirs("/", SCRATCH, 0o755);
  const index = readIndex(SCRATCH_INDEX);
  const pruned = pruneScratch(SCRATCH, index, Date.now(),
                              new Set(live.map((each) => each.agent)));
  safeDirs(SCRATCH, dir, 0o2775, { uid: 0, gid: shared() });
  writeOrRelease(() => markUsed(index, start.agent, Date.now()), RESERVE);
  keepReserve(RESERVE);
  return { dir, notice: scratchCleared(pruned) };
}

/**
 * The disk still low after scratch (`scratch.ts`): the engines' stores' copies of sessions the
 * owner's files hold as they are (`known`, the mirror's hashes) let go, least recently changed
 * first, never one a live run resumes (a resume fetches its own again); still low, what the
 * run says of it, with the stores' bytes left, or null. The let-go holds every store's lock,
 * the live runs read again under it and each copy still the one hashed: a run that began
 * since, or a home kept since (a newer copy, not sent yet), keeps its files.
 */
async function sessionsRoom(start: StartDoc, run: string,
                            known: (paths: readonly string[]) =>
                              Promise<Record<string, Held>>): Promise<DiskLow | null> {
  if (!low(diskOf(STATE))) {
    return null;
  }
  const { sessions, seen } = storeSessions(SANDBOX, start.authority);
  keepSeen(SANDBOX, seen);
  const held = sessions.length === 0 ? {} : await known(sessions.map((each) => each.path));
  const local = (session: StoreSession) => join(STORE, session.rec.id, session.rel);
  const freed = await withStores([...served().values()], () => {
    const live = liveStarts(start, run);
    const resumed = (session: StoreSession) => live.some((each) =>
      each.engine === session.rec.id
      && isKept(resumePaths(session.rec, each.session_id), session.rel));
    return letGoSessions(STATE, sessions.filter((each) => synced(each, held[each.path])
      && stillHashed(local(each), each) && !resumed(each)).map((each) => ({
      local: local(each), size: each.size, mtime_ms: each.mtime_ms })));
  });
  return diskLow(sessions.reduce((sum, each) => sum + each.size, 0) - freed, diskOf(STATE));
}

/** `act` holding every store's lock in `recs`, each taken in their order. */
async function withStores<T>(recs: readonly Served[], act: () => T): Promise<T> {
  return recs.length === 0 ? act()
    : await withStore(SANDBOX, recs[0]!, async () => await withStores(recs.slice(1), act));
}

/** Each shared hook file's policy generation, as the start that last wrote it asked it. */
const HOOK_GENERATIONS = `${STATE}/hooks`;

/**
 * The hook file every run of an engine shares (`Invocation.shared`): written root's, readable
 * by every user, or removed when the owner's rules name no tool it matches, under one lock,
 * and only by a start whose rules are as new as the last writer's (`generation`): two starts
 * at once around a policy write never leave the older rules there.
 */
async function writeShared(engine: string, shared: Invocation["shared"],
                           generation: number): Promise<void> {
  if (shared === null) {
    return;
  }
  const locks = locksDir(SANDBOX);
  safeDirs("/", locks, 0o700);
  await withLock(`${locks}/hooks.lock`, COMMAND_MS, () => new Error(
    `the shared hook files stayed locked past ${COMMAND_MS} ms`), () => {
    const mark = `${HOOK_GENERATIONS}/${engine}`;
    const last = Number(safeRead(STATE, mark)?.toString("utf8") ?? "0");
    if (last > generation) {
      return;
    }
    if (shared.text === null) {
      remove(shared.path);
    } else {
      safeWrite("/", shared.path, new TextEncoder().encode(shared.text), 0o644, undefined,
                0o755);
    }
    safeWrite(STATE, mark, new TextEncoder().encode(String(generation)), 0o600);
  });
}

/**
 * The hook's start check, the hook run as its CLI runs it (`runs`), in the CLI's own
 * environment: an `http` hook's post of the door's check, by the credential its header takes
 * from that environment; the helper's command line through the CLI's shell, as the run's
 * user; or the helper's argv as the record's own file starts it, with only what that file
 * hands it. Any failure fails the run loudly.
 */
async function startCheck(as: { uid: number; gid: number }, call: Invocation,
                          decide: Exclude<Decide, { unsupported: string }>, url: string):
    Promise<void> {
  const runs = decide.runs;
  if ("http" in runs) {
    await hookTools(url, call.env[DECIDE_ENV] ?? "").catch((error: unknown) => {
      throw new Error(`the CLI's hook could not reach the owner's rules: ${String(error)}`);
    });
    return;
  }
  const argv = "shell" in runs
    ? [...runs.shell, `${helperCommand(SANDBOX, ownDigest(), url)} check`]
    : [...helperArgv(SANDBOX, ownDigest(), url), "check"];
  const env = "shell" in runs ? { ...call.env }
    : Object.fromEntries([DECIDE_ENV, "NODE_EXTRA_CA_CERTS"].flatMap((name) =>
      call.env[name] === undefined ? [] : [[name, call.env[name]!]]));
  await checkAs(as, argv, call.cwd, env, "the CLI's hook could not reach the owner's rules");
}

/**
 * The agent's hooks' start check (D5): the dispatcher's `check` run as its CLI runs the
 * dispatcher, past `dispatcherCommand`'s skip, which no `check` would pass
 * (`definition.hooks.runs`: through the CLI's shell, or by its argv as the record's own file
 * starts it), as the run's user, in the CLI's own environment, so a hook whose program is not
 * there, or a dispatcher that cannot read the run's hooks, fails the run loudly before its CLI.
 */
async function hooksCheck(as: { uid: number; gid: number }, call: Invocation,
                          hooks: Exclude<DefinitionHooks, { unsupported: string }>,
                          system: string): Promise<void> {
  const argv = [...dispatcherArgv(SANDBOX, ownDigest()), system, "check"];
  await checkAs(as, "shell" in hooks.runs ? [...hooks.runs.shell, argv.map(shellWord).join(" ")]
    : argv, call.cwd, { ...call.env }, "the agent's hooks cannot run");
}

/** `argv` run as the run's user, in `cwd` and `env`, bounded; any exit but 0 throws `what`. */
async function checkAs(as: { uid: number; gid: number }, argv: readonly string[], cwd: string,
                       env: Record<string, string>, what: string): Promise<void> {
  const check = spawnBounded(asUser(as, [shared()], argv), {
    cwd, env, stdio: ["ignore", "ignore", "pipe"] }, DECIDE_MS * 2);
  let stderr = "";
  check.child.stderr!.on("data", (data: Buffer) => {
    stderr = (stderr + data.toString("utf8")).slice(-FRAME_UNITS_MAX);
  });
  const code = await check.exit;
  if (code !== 0) {
    throw new Error(`${what} (exit ${code}): ${stderr}`);
  }
}

async function runCommand(run: string, recovering: boolean): Promise<number> {
  const dir = jobDir("run", run);
  const start = readJson<StartDoc>(`${dir}/${JOB_FILES.start}`);
  const lease = readJson<LeaseFile>(LEASE_FILE);
  const rec = record(start.engine);
  const cli = rec.cli;
  const prior = jobState<RunState>("run", run);
  const state: RunState = { pid: process.pid, cli_pid: null, seq: prior?.seq ?? 0,
                            session_id: prior?.session_id ?? start.session_id,
                            last_kind: null, ended: false, renewing: false };
  // A full disk never stops the runner: its reserve goes first, and a write that still
  // fails leaves the state in memory, the run going on and reporting its end.
  const save = () => {
    writeOrRelease(() => writeJson(`${dir}/${JOB_FILES.state}`, state), RESERVE);
  };
  const work = new Job("run", run, start.urls.events, lease, state.seq);
  const { outbox, poster } = work;
  /** Whether the CLI was running when the sandbox's renewal ended. */
  let renewed = false;
  // The channel first, so a renewal told early is heard.
  work.listen(VERB.renewing.length + 1, async (verb) => {
    if (verb === VERB.renewing) {
      outbox.push({ type: "ta.renewing" });
      // Held at once, so no post starts; the one in flight and what waits are posted, then
      // the answer: nothing is in flight when the sandbox pauses.
      poster.holding = true;
      await poster.drain();
      state.renewing = true;
      save();
    } else if (verb === VERB.renewed) {
      poster.holding = false;
      state.renewing = false;
      renewed = work.cli !== null && work.cli.child.exitCode === null;
      outbox.push({ type: "ta.renewed" });
      save();
    }
  });
  if (work.cancelled()) {
    work.stop();  // cancelled before its runner was up
  }
  // The run's first heartbeat, before anything slow: a run with no post within the lease's
  // TTL of its admission is settled lost.
  await work.begin();
  let exitCode = 1;
  const job = (direction: SyncJob["direction"], secrets: readonly string[] = []): SyncJob => ({
    direction, origin: new URL(start.urls.events).origin, token: lease.tokens.sync_token,
    lease: lease.lease, authority: start.authority, agent: start.agent, engine: start.engine,
    run, atoms: secrets });
  const known = async (paths: readonly string[]) =>
    ((await syncAgent({ ...job("known"), paths }, work.poster.lapse)).report?.["known"]
      ?? {}) as Record<string, Held>;
  let synced = false;
  try {
    if (recovering) {
      outbox.push({ type: "ta.recovered" });
    }
    await reportSignins(start, lease);
    if ((await syncAgent(job("in"), work.poster.lapse)).code === FENCED) {
      throw new SyncFenced("the sync door fenced the lease");
    }
    synced = true;
    const agentDir = `${AGENTS_DIR}/${start.agent}`;
    if (!existsSync(`${agentDir}/agent.json`)) {
      throw new Error(`the agent ${start.agent} has no definition in the sandbox`);
    }
    const live = liveStarts(start, run);
    const scratch = scratchFor(start, live);
    if (scratch.notice !== null) {
      outbox.push(scratch.notice);
    }
    const pressed = await sessionsRoom(start, run, known);
    if (pressed !== null) {
      outbox.push(pressed);
    }
    await storeResume(rec, run, start.authority, start.session_id, (part) =>
      syncAgent({ ...job(part.direction), session: start.session_id!, ...part },
                work.poster.lapse));
    const home = homeOf(SANDBOX, run);
    const system = systemOf(SANDBOX, run);
    // The tools the owner's rules name that the CLI's own hook matches, asked first: its
    // file is written only for those.
    const decide = "unsupported" in cli.decide ? null : cli.decide;
    const door = decide === null ? null : decideDoor(start.urls.mcp);
    const asked = door === null ? null : await hookTools(door.url, door.credential);
    const hook = asked === null ? {} : { hook: { tools: asked.tools, digest: ownDigest() } };
    const hooked = asked !== null && asked.tools.length > 0;
    const skills = [...skillsOf(WORKSPACE, start.agent).values()];
    writeHookProgram();
    let call = invocation(rec, start, process.env, {
      layout: SANDBOX, home, system, skills, ...hook,
      ...(recovering ? { prompt: CONTINUE_PROMPT } : {}) });
    await writeShared(rec.id, call.shared, asked?.generation ?? 0);
    if (recovering && !call.resumed) {
      throw new RunRefused("recover_unresumable: the run's session is unknown, so the " +
                           "rebooted sandbox cannot continue it");
    }
    await withRunUser(rec, run, { signedIn: start.credential === "vendor_login",
                                  resumes: start.session_id, keeps: true, files: call.files },
                      async ({ as }) => {
      try {
        // Before each start of the CLI, a resume's too: the env files it would load, never
        // one that sets what the run's own environment does not take, nor, for a hooked run,
        // the decide credential or a variable that loads code, which would reach the hook;
        // and nothing beside the agent's definition.
        const forbid = [...cli.per_credential?.[start.credential]?.forbid_env ?? [],
                        ...(hooked ? [DECIDE_ENV, ...CODE_LOADING_ENV] : [])];
        const held = () => {
          const found = envFiles(home, call.cwd, call.files);
          const refusal = projectEnvRefusal(found.home, forbid, homeEnvFile)
            ?? projectEnvRefusal(found.project, forbid)
            ?? projectEnvRefusal(found.above, forbid, () => "dotenv");
          if (refusal !== null) {
            outbox.push({ type: "ta.refused", ...refusal });
            throw new RunRefused(refusal.code);
          }
          definitionHeld(cli.definition, call.cwd, outbox);
        };
        held();
        if (hooked) {
          await startCheck(as, call, decide!, door!.url);
        }
        if (Object.values(start.hooks).some((hooks) => hooks.length > 0)
            && !("unsupported" in cli.definition.hooks)) {
          await hooksCheck(as, call, cli.definition.hooks, system);
        }
        const events = cli.engine.events;
        for (let attempt = 0; ; attempt += 1) {
          renewed = false;
          if (work.stopped) {
            exitCode = KILLED_BY_TERM;
            break;
          }
          process.umask(0o002);
          const cliRun = spawnBounded(asUser(as, [shared()], call.argv), {
            cwd: call.cwd, env: { ...call.env, TMPDIR: join(home, "tmp"),
                                  ...scratchEnv(scratch.dir) },
            stdio: [call.stdin === null ? "ignore" : "pipe", "pipe", "pipe"] },
          Number.POSITIVE_INFINITY);
          const { child } = cliRun;
          work.cli = cliRun;
          state.cli_pid = child.pid ?? null;
          save();
          if (call.stdin !== null) {
            child.stdin!.end(call.stdin);
          }
          let stderr = "";
          child.stderr!.on("data", (data: Buffer) => {
            // Its tail, as much as one frame shows (`FRAME_UNITS_MAX`; the frame cuts the rest).
            stderr = (stderr + data.toString("utf8")).slice(-FRAME_UNITS_MAX);
          });
          createInterface({ input: child.stdout! }).on("line", (line) => {
            if (line.trim() === "") {
              return;
            }
            const event = lineEvent(line);
            outbox.push(event);
            const read = readEvent(events, event);
            if (read.session_id !== null) {
              state.session_id = read.session_id;
            }
            state.last_kind = read.kind;
            state.seq = outbox.seq;
            save();
          });
          exitCode = await cliRun.exit;
          if (exitCode !== 0 && stderr !== "") {
            outbox.push({ type: "ta.stderr", text: stderr });
          }
          state.cli_pid = null;
          save();
          // A CLI that failed across a renewal (its model call cut by the pause) is resumed
          // from its session, once; a cancel never is, nor a hooked run's: its CLI would load
          // again what the agent wrote since the start's refusals (its project's settings, its
          // home's), so it ends, and its conversation goes on in a run checked afresh.
          if (exitCode === 0 || attempt > 0 || work.stopped || work.cancelled() || !renewed
              || hooked) {
            break;
          }
          await killAll(as);
          call = invocation(rec, { ...start, session_id: state.session_id }, process.env, {
            layout: SANDBOX, home, system, prompt: CONTINUE_PROMPT, skills, ...hook });
          if (!call.resumed) {
            break;
          }
          held();
          outbox.push({ type: "ta.resumed", after: "renewal" });
        }
      } finally {
        roomForEnd();
      }
    });
  } catch (error) {
    if (error instanceof SyncFenced) {
      outbox.push({ type: "ta.sync_fenced" });
    } else if (!(error instanceof RunRefused)) {
      outbox.push({ type: "ta.runner_error", message: String(error) });
    }
    exitCode = exitCode === 0 ? 1 : exitCode;
  } finally {
    try {
      roomForEnd();
      if (synced) {
        const secrets = atoms();
        const refused = await stageSessions(SANDBOX, start.authority, run, secrets, known);
        for (const path of refused) {
          outbox.push({ type: "ta.sync_refused", path, code: "secret_bytes" });
        }
        const startedAt = Date.now();
        const done = await syncAgent(job("out", secrets), work.poster.lapse);
        remove(sessionsOut(SANDBOX, run));
        if (done.code === FENCED) {
          outbox.push({ type: "ta.sync_fenced" });
        } else {
          reportSync(outbox, done.report as SyncReport | null, startedAt);
        }
      }
    } catch (error) {
      outbox.push({ type: "ta.runner_error", message: String(error) });
      exitCode = exitCode === 0 ? 1 : exitCode;
    } finally {
      // The heartbeat went on through sync-out, so a long sync kept its lease.
      await work.finish(exitCode);
      state.ended = true;
      state.seq = outbox.seq;
      save();
      work.unlisten();
    }
  }
  return OK;
}

async function reportSignins(start: StartDoc, lease: LeaseFile): Promise<void> {
  const signins: { engine: string; signed_in: boolean }[] = [];
  for (const rec of [...served().values()].filter(signsIn)) {
    signins.push({ engine: rec.id, signed_in: await safeSignedIn(rec) });
  }
  await postSignins(start.urls.signin, lease, signins);
}

/** The engines' presence, posted to the sign-in report door (presence only, no credential). */
async function postSignins(url: string, lease: LeaseFile,
                           signins: readonly { engine: string; signed_in: boolean }[]):
    Promise<void> {
  try {
    await fetch(url, {
      method: "POST", body: JSON.stringify({ signins }),
      headers: { "content-type": "application/json",
                 [RUNNER_HEADER]: lease.tokens.runner_token } });
  } catch {
    // a report that did not land is made again at the next start
  }
}

async function safeSignedIn(rec: Served): Promise<boolean> {
  try {
    return await signedIn(rec);
  } catch {
    return false;
  }
}


// -- the vendor's own sign-in --------------------------------------------------------


/**
 * A pasted code the Worker left in the inbox: read once and deleted at once, then handed to
 * the live sign-in's runner on its channel, which writes it to the CLI's stdin alone.
 */
async function loginInput(id: string): Promise<number> {
  const state = jobState("signin", id);
  const inbox = inboxCode(id);
  if (!living(state)) {
    remove(inbox);
    return NO;
  }
  let code: string;
  try {
    code = readFileSync(inbox, "utf8");
  } finally {
    remove(inbox);
  }
  return await send(channelOf("signin", id), VERB.code, code) === "sent" ? OK : NO;
}

/** A pasted code the Worker left that was never handed over, gone. */
function loginDrop(id: string): number {
  jobDir("signin", id);  // its id checked
  remove(inboxCode(id));
  return OK;
}

/**
 * The sign-in's own runner: the record's login run as a pool user, its prompt relayed, a
 * pasted code to its stdin; then its kept paths into the engine's store, its presence
 * reported, and the sign-in's end posted (`signed_in`, `failed`, `cancelled`, `refused`,
 * `expired`, `signed_out`). Its frames carry only a sign-in's fixed states, the record's own
 * URL and code, and a refusal's fixed reason (`SIGNIN_REFUSALS`): no text the VM chose.
 */
async function loginRun(id: string): Promise<number> {
  const dir = jobDir("signin", id);
  const doc = readJson<SigninDoc>(`${dir}/${JOB_FILES.start}`);
  const lease = readJson<LeaseFile>(LEASE_FILE);
  const rec = record(doc.engine);
  const login = rec.cli.login;
  const work = new Job("signin", id, doc.urls.events, lease, 0);
  const { outbox } = work;
  await work.begin();  // the sign-in's first heartbeat: it holds the lease
  let end = "failed";
  let reason: SigninRefusal | null = null;
  let watch: ReturnType<typeof setInterval> | null = null;
  let expiry: ReturnType<typeof setTimeout> | null = null;
  let expired = false;
  try {
    if (login === undefined) {
      throw new Error(`engine ${rec.id} has no vendor sign-in`);
    }
    if (doc.mode === "out") {
      // The store's generation moved on first, so no run live now writes its secret back
      // afterwards; and each such run stopped, so none keeps using the login signed out.
      await withStore(SANDBOX, rec, () => nextGeneration(SANDBOX, rec));
      for (const { id: run } of liveRuns()) {
        if (readJson<StartDoc>(`${jobDir("run", run)}/${JOB_FILES.start}`).engine === rec.id) {
          cancelJob("run", run);
        }
      }
      // The vendor's own sign-out first, which may revoke the login on the vendor's side.
      const logout = login.logout_argv;
      if (logout !== undefined) {
        await withRunUser(rec, id, { signedIn: true, resumes: null, keeps: false },
                          async ({ as, home }) => {
          const argv = asUser(as, [shared()], logout.map((arg) =>
            arg.replaceAll("{bin}", binPath(rec)).replaceAll("{home}", home)));
          await spawnBounded(argv, { env: engineEnv(rec, home), cwd: home, stdio: "ignore" },
                             COMMAND_MS).exit;
        });
      }
      // Its secrets gone from the store: no later run's home carries the sign-in.
      const store = `${STORE}/${rec.id}`;
      await withStore(SANDBOX, rec, () => {
        for (const rel of existsSync(store) ? sortedWalk(store) : []) {
          if (isKept(keptPaths(rec).secrets, rel)) {
            remove(join(store, rel));
          }
        }
      });
      end = "signed_out";
    } else {
      end = await withRunUser(rec, id, { signedIn: true, resumes: null, keeps: false },
                              async (session) => {
        const { as, home } = session;
        loginFiles(rec, session);
        const command = loginArgv(login, binPath(rec));
        const secrets = atoms();
        let shown: Prompt = { url: null, code: null };
        let text = "";
        let complete = false;
        // Always on a terminal of its own: some CLIs prompt only on one.
        const cliRun = spawnBounded(asUser(as, [shared()], onTerminal(command)), {
          env: engineEnv(rec, home), cwd: home, stdio: ["pipe", "pipe", "pipe"] },
        Number.POSITIVE_INFINITY);
        const { child } = cliRun;
        work.cli = cliRun;
        // Only the record's patterns' groups leave the VM, and none credential-shaped.
        const read = (data: Buffer) => {
          // Its tail, as much as one frame shows: a prompt is a line of it.
          text = (text + plain(data.toString("utf8"))).slice(-FRAME_UNITS_MAX);
          const next = prompted(login, text, shown);
          if (next.url === shown.url && next.code === shown.code) {
            return;
          }
          // Only the record's own shapes leave the VM (its login hosts, a device code); a
          // credential-shaped value is refused as a second line.
          const why = signinShape(rec, next.url, next.code)
            ?? ([next.url, next.code].some((value) => value !== null
              && credentialShaped(value, secrets)) ? "credential" : null);
          if (why !== null) {
            reason = why;
            work.stop();
            return;
          }
          shown = next;
          outbox.push({ type: "ta.signin", state: "open", url: shown.url, code: shown.code,
                        accepts_code: login.accepts_code === true });
        };
        child.stdout!.on("data", read);
        child.stderr!.on("data", read);
        child.stdin!.on("error", () => undefined);
        // A pasted code comes on the sign-in's channel, a socket in its root-only directory,
        // straight to the CLI's stdin: never on disk, never logged. Open while the CLI runs.
        work.listen(VERB.code.length + 1 + SIGNIN_PASTE_MAX + 2, (verb, pasted) => {
          const code = pasted.trim();
          // Only a sign-in that takes a pasted code, shown its prompt, gets one: one line,
          // at most a terminal line's length.
          if (verb !== VERB.code || login.accepts_code !== true
              || (shown.url === null && shown.code === null)
              || code === "" || code.length > SIGNIN_PASTE_MAX || /[\r\n]/.test(code)) {
            return;
          }
          child.stdin!.write(`${code}\n`);
          outbox.push({ type: "ta.signin", state: "code_sent" });
        });
        // The vendor's code's lifetime (`expires`, cited), past which its prompt is dead.
        expiry = setTimeout(() => {
          expired = true;
          work.stop();
        }, login.expires.s * 1000);
        watch = setInterval(() => {
          if (work.cancelled()) {
            work.stop();
          }
          if (login.complete_on_state === true && !complete && statesHold(login, (path) =>
            safeRead(home, path.replaceAll("{home}", home))?.toString("utf8") ?? null)) {
            complete = true;  // signed in: a CLI that stays up after is stopped
            work.stop();
          }
        }, FLUSH_MS);
        const exit = await cliRun.exit;
        clearInterval(watch);
        watch = null;
        work.unlisten();
        clearTimeout(expiry);
        await killAll(as);
        // Only a sign-in that completed keeps what it wrote, as the owner's new login (which
        // moves the store's generation on); one refused, stopped, expired or failed keeps
        // nothing, so it never discards a live run's refresh.
        const stopped = reason !== null || (work.cancelled() && !complete)
          || (expired && !complete);
        if (!stopped && (exit === 0 || complete)) {
          await keepHome(SANDBOX, home, rec, true);
        }
        return reason !== null ? "refused"
          : work.cancelled() && !complete ? "cancelled"
            : expired && !complete ? "expired"
              : (exit === 0 || complete) && await safeSignedIn(rec) ? "signed_in" : "failed";
      });
    }
  } catch (error) {
    // Its why stays in the VM (this sign-in's own root-only log), never in a frame.
    console.error(`the sign-in failed: ${String(error)}`);
    end = "failed";
    reason = null;
  } finally {
    if (watch !== null) {
      clearInterval(watch);
    }
    if (expiry !== null) {
      clearTimeout(expiry);
    }
    work.unlisten();
    // A pasted code that came after the login ended is never left at rest.
    remove(inboxCode(id));
  }
  await postSignins(doc.urls.signin, lease, [{ engine: rec.id,
                                               signed_in: await safeSignedIn(rec) }]);
  outbox.push({ type: "ta.signin", state: end,
                ...(end === "refused" && reason !== null ? { reason } : {}) });
  await work.finish(end === "signed_in" || end === "signed_out" ? 0 : 1);
  writeJson(`${dir}/${JOB_FILES.state}`, { pid: process.pid, ended: true });
  return OK;
}

// -- main -----------------------------------------------------------------------------

/** What a run's runner restarted after a reboot (`recover`) is started with. */
const RECOVERING = "--recover";

/**
 * Each protocol command's handler, by its name: one for every command but the hook program's
 * (`hook-entry.ts`), and no other.
 */
type Handler = (args: readonly string[]) => number | Promise<number>;
const HANDLERS: { readonly [C in Exclude<Command, HookCommand>]: Handler } = {
  [COMMAND.prepare]: (args) => prepare(args),
  [COMMAND.adopt]: () => adopt(),
  [COMMAND.signinCheck]: async (args) => await signedIn(record(args[0] ?? "")) ? OK : NO,
  [COMMAND.launch]: (args) => launchJob("run", args[0] ?? ""),
  [COMMAND.cancel]: (args) => cancelJob("run", args[0] ?? ""),
  [COMMAND.state]: () => stateCommand(),
  [COMMAND.quietWait]: (args) => quietWait(Number(args[0])),
  [COMMAND.renewWait]: (args) => renewWait(Number(args[0])),
  [COMMAND.renewed]: async () => {
    await told(VERB.renewed, Date.now() + COMMAND_MS);
    return OK;
  },
  [COMMAND.recover]: () => recover(),
  [COMMAND.loginLaunch]: (args) => launchJob("signin", args[0] ?? ""),
  [COMMAND.loginInput]: (args) => loginInput(args[0] ?? ""),
  [COMMAND.loginDrop]: (args) => loginDrop(args[0] ?? ""),
  [COMMAND.loginCancel]: (args) => cancelJob("signin", args[0] ?? ""),
  [COMMAND.run]: (args) => runCommand(args[0] ?? "", args[1] === RECOVERING),
  [COMMAND.loginRun]: (args) => loginRun(args[0] ?? ""),
  [COMMAND.sync]: () => syncCommand(),
  [COMMAND.carryOut]: (args) => carryOutCommand(args[0] ?? "", args[1] ?? ""),
  [COMMAND.carryIn]: (args) => carryInCommand(args[0] ?? "", args[1] ?? ""),
  [COMMAND.carryDrop]: () => carryDropCommand(),
};

export async function main(argv: readonly string[]): Promise<number> {
  const [command, ...args] = argv;
  if (command === undefined || !Object.hasOwn(HANDLERS, command)) {
    process.stderr.write(`ta-runner: no command ${String(command)}\n`);
    return EXIT.usage;
  }
  return HANDLERS[command as keyof typeof HANDLERS](args);
}

if (process.argv[1] !== undefined && /runner\.(?:mjs|ts|js)$/.test(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error: unknown) => {
    process.stderr.write(`ta-runner: ${String(error)}\n`);
    process.exit(1);
  });
}
