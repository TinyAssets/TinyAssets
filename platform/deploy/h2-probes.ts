/**
 * H2's live probes, narrowed to code mode (mode `h2`, once the doors are routed and the control
 * record names two canary owners): what workerd cannot show about a `code` script in
 * production. Each probe is a measurement printed as a row, never a pass a mock could fake; a
 * probe whose answer is a transport failure stops the run loudly.
 *
 * Inputs (environment): TA_DOORS_URL (default the doors' `ORIGIN`); the deploy kit's
 * CLOUDFLARE_API_TOKEN and OPERATOR_KEYRING, with which the run mints its own keys through the
 * operator channel (`probe-keys.ts`, `h2-keys.md`): for owner A, the control record's first
 * canary owner, a probe key and a reader key; for owner B, its second, one key. No person mints
 * or stores one: each secret lives in this run's memory alone, and the run revokes every key it
 * minted when it ends. Each owner turns code mode on first, in its owner app: it is off by
 * default until H2 passes.
 *
 * 1. A script past its interrupt budget, against the codemode Worker's `cpu_ms`: when and how
 *    it is stopped.
 * 2. The blocking isolation: A's script computing to its interrupt budget (a loop waiting on
 *    `Date.now()`, which stands still while it computes), and B's one call meanwhile.
 * 3. Whether `exchange` calls count as subrequests: 1,100 tool calls in one script.
 * 4. A script whose caller waits, calling tools back to back for 10 minutes: it ends with its
 *    value, no clock of ours ending it, or the owner object's limit on one invocation shows,
 *    should a script's calls count as one.
 * 5. While A's script loops tool calls: a read of A's object by A's reader key (another client,
 *    as the owner app is), timed, and a revoke's reach: A's probe key revoked through the
 *    operator channel (`canary.revoke`), the same revoke as the owner's own, its row naming
 *    when the object revoked it, and the script's next call refused. The alarm's reach is read
 *    from the owner Worker's logs for that minute.
 * 6. The VM memory cap against the isolate's 128 MB (run before 5, which revokes A's key):
 *    eight of A's scripts at once, each holding just under its cap, and B's one call
 *    meanwhile. Each ends with its own value or its own `out of memory`, never another's
 *    reset, or the cap is too high for how many VMs an isolate holds.
 * 7. A script whose caller leaves (run before 5): its fetch aborted after 5 s, the script
 *    endless. The owner Worker's log for that minute holds its line "code mode: the script's
 *    caller stopped waiting", with its calls, and no call of it after.
 */
import { fileURLToPath } from "node:url";

import { closedToAll } from "../contract/src/control.ts";
import { ORIGIN } from "../contract/src/identity.ts";
import { exitDrained } from "../sandbox/runner/core/exit.ts";
import {
  controlOf, mintProbeKey, platformOf, type ProbeWorld, revokeProbeKey,
} from "./probe-keys.ts";

interface Answer {
  readonly status: number;
  readonly ms: number;
  readonly body: unknown;
}

/** One `/api` tool call: with a key, its name, its args, and a signal that stops it. */
type Call = (key: string, name: string, args: unknown, signal?: AbortSignal) => Promise<Answer>;

/** `world`'s `/api` tool calls, each timed, at the doors `TA_DOORS_URL` names, else `ORIGIN`. */
function caller(world: ProbeWorld): Call {
  const base = (world.env["TA_DOORS_URL"] ?? ORIGIN).replace(/\/$/, "");
  return async (key, name, args, signal) => {
    const started = Date.now();
    const response = await world.fetch(`${base}/api/tools/${name}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(args), ...signal === undefined ? {} : { signal } });
    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // a non-JSON answer is reported as its text
    }
    return { status: response.status, ms: Date.now() - started, body };
  };
}

/**
 * A script started now and awaited later: should an await between throw first, its own
 * failure is already handled, so it never ends the process while the run's keys are revoked.
 */
function started(answer: Promise<Answer>): Promise<Answer> {
  answer.catch(() => undefined);
  return answer;
}

function row(probe: string, answer: Answer): void {
  const detail = JSON.stringify(answer.body).slice(0, 160);
  console.log(`| ${probe} | ${answer.status} | ${answer.ms} ms | ${detail} |`);
}

/** The probes' keys: A's probe key, A's reader key, B's key, and A's probe key's revoke. */
interface ProbeKeys {
  readonly a: string;
  readonly reader: string;
  readonly b: string;
  readonly revokeA: () => Promise<{ revokedAt: number }>;
}

/** The probes, in `world`, with `keys`. */
async function probes(world: ProbeWorld, { a, reader, b, revokeA }: ProbeKeys): Promise<void> {
  const call = caller(world);
  const code = (key: string, script: string, signal?: AbortSignal) =>
    call(key, "code", { script }, signal);
  console.log("| probe | status | time | answer |\n|---|---|---|---|");
  row("1 interrupt budget vs cpu_ms", await code(a, "let i = 0; for (;;) { i++; }"));
  const busy = started(code(a,
    "const t = Date.now(); while (Date.now() - t < 10000) {} return 1;"));
  await world.sleep(500);
  row("2 another owner's call during A's compute", await code(b, "return 1;"));
  row("2 A's script, to its interrupt budget", await busy);
  row("3 1,100 tool calls in one script", await code(a,
    "let n = 0; for (let i = 0; i < 1100; i++) { await tools.agents_list({}); n++; } return n;"));
  row("4 tool calls back to back for 10 minutes, the caller waiting", await code(a,
    "const t = Date.now(); let n = 0; while (Date.now() - t < 600000) " +
    "{ await tools.agents_list({}); n++; } return { n, ms: Date.now() - t };"));
  const held = Array.from({ length: 8 }, () => started(code(a,
    "const kept = []; for (let i = 0; i < 30; i++) { kept.push(new Uint8Array(1 << 20)); } " +
    "for (let i = 0; i < 20; i++) { await tools.agents_list({}); } return kept.length;")));
  await world.sleep(1000);
  row("6 another owner's call while eight scripts hold memory", await code(b, "return 1;"));
  for (const [i, answer] of (await Promise.all(held)).entries()) {
    row(`6 the memory script ${i + 1}`, answer);
  }
  const leave = new AbortController();
  const leaving = code(a, "for (;;) { await tools.agents_list({}); }", leave.signal);
  setTimeout(() => leave.abort(), 5000);
  const left = await leaving.then((answer) => JSON.stringify(answer.body).slice(0, 80),
    (error: Error) => error.name);
  console.log(`| 7 a script whose caller left after 5 s | ${left} | | its stop line is in the ` +
              `owner Worker's log at ${new Date().toISOString()} |`);
  const looping = started(code(a, "const t = Date.now(); let n = 0; const errors = []; " +
    "while (Date.now() - t < 60000) { try { await tools.agents_list({}); n++; } " +
    "catch (e) { errors.push([Date.now(), String(e)]); break; } } return { n, errors };"));
  await world.sleep(3000);
  row("5 a read of A's object by another of its clients during the script",
      await call(reader, "agents_list", {}));
  const asked = Date.now();
  const { revokedAt } = await revokeA();
  console.log(`| 5 A's key revoked during the script | asked ${asked} ms epoch | ` +
              `${Date.now() - asked} ms | the object revoked it at ${revokedAt} ms epoch |`);
  row("5 the script after the revoke (its errors at ms epoch)", await looping);
}

/**
 * H2 in `world`: its keys minted for the control record's first two canary owners, the probes
 * run with them, and every key minted revoked, whatever failed. A key left live sets exit code
 * 1; what failed first still ends the run.
 */
export async function main(world: ProbeWorld): Promise<void> {
  const platform = await platformOf(world);
  const control = (await controlOf(platform))?.control ?? null;
  const [ownerA, ownerB] = control === null || closedToAll(control) ? [] : control.canary;
  if (ownerA === undefined || ownerB === undefined) {
    throw new Error("H2 runs as the control record's first two canary owners: the record " +
                    "admits no owner, or names fewer (mode control, canary+=)");
  }
  const live = new Map<string, string>();
  const mint = async (owner: string) => {
    const { key, keyId } = await mintProbeKey(platform, owner);
    live.set(keyId, owner);
    return { key, keyId };
  };
  const revoke = async (keyId: string) => {
    const revoked = await revokeProbeKey(platform, live.get(keyId)!, keyId);
    live.delete(keyId);
    return revoked;
  };
  try {
    const a = await mint(ownerA);
    const reader = await mint(ownerA);
    const b = await mint(ownerB);
    await probes(world, { a: a.key, reader: reader.key, b: b.key, revokeA: () => revoke(a.keyId) });
  } finally {
    // Each key is revoked whatever failed before, and a key left live fails the run, without
    // hiding what failed first.
    for (const keyId of [...live.keys()]) {
      await revoke(keyId).catch((error: Error) => {
        console.error(`H2 left its key ${keyId} live (${error.message}): the owner's next ` +
                      "probe key mint retires it an hour old");
        process.exitCode = 1;
      });
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main({ env: process.env, fetch, now: () => new Date(),
         sleep: (ms) => new Promise((done) => setTimeout(done, ms)) })
    .catch((error: Error) => {
      console.error(`H2 stopped: ${error.message}`);
      exitDrained(1);
    });
}
