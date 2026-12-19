// The owner's app: a thin surface over the doors' owner routes
// (`/app/api/*`). It builds no feature editor (Direction 3): an agent is its files, which
// the owner reads and writes here as text, and everything else is one door's answer shown
// in plain words. Every request goes to this origin only.
import {
  call, follow, randomText, Refused, signIn, signOut, signedIn, whenSignedOut,
} from "/app/static/api.js";
import {
  action, add, bytes, confirmed, factsShown, field, fill, frameLine, h, w, when,
} from "/app/static/view.js";

/**
 * What the doors answer at an owner-surface path, as they type it (`call`).
 * @template {import("../src/app").AppPath} P
 * @typedef {import("../src/app").AppAnswer<P>} AppAnswer
 */
/**
 * A run as the doors answer it: started, read, stopped or moved.
 * @typedef {AppAnswer<"agent/submit"> | AppAnswer<"agent/status"> | AppAnswer<"agent/cancel">
 *   | AppAnswer<"agent/move">} Run
 */

const main = document.getElementById("main");
const nav = document.getElementById("nav");
const who = document.getElementById("who");
const notice = document.getElementById("notice");

const SECTIONS = Object.freeze([
  ["home", w`Home`], ["agents", w`Agents`], ["history", w`Past runs`], ["rooms", w`Rooms and board`],
  ["sources", w`Model sources`], ["apps", w`Connected apps`], ["devices", w`Your computers`],
  ["keys", w`API keys`], ["data", w`Your data`],
]);

/**
 * The doors this app knows are not on the platform yet: only these say
 * "not here yet", shown before anything is clicked. Any other missing door is a bug, and its
 * refusal is shown as it came. Each entry goes when its door lands.
 */
const MISSING = Object.freeze({
  export: w`Exporting everything you hold is not here yet: its door is being built.`,
});

/** What the Talk section holds: this tab's conversation; the rest is under Past runs. */
const TALK_NOTE = [w`Only this tab's conversation is shown, and it is not kept across reloads: `,
  w`your past runs are under Past runs. Each engine's own transcript is kept in your files.`];

/** The credential of a subscription, signed in where its engine runs (its record's switch). */
const SIGNIN_CREDENTIAL = "vendor_login";

const SESSION_NEEDED = "interactive owner session required";

/**
 * Why a sandbox start (a run's or a sign-in's) did not start, in plain words, by its code
 * (`START_CODES`, `contract/src/sandbox.ts`). Any other code is shown as it came.
 */
const NOT_STARTED = Object.freeze({
  sandbox_waiting: w`every sandbox TinyAssets may run is in use just now; one frees soon`,
  signin_required: [w`nothing is signed in to its engine inside the sandbox: sign in under `,
    w`Model sources`],
  sandbox_unconfigured: [w`TinyAssets cannot start sandboxes yet: its operator has not set `,
    w`them up, and nothing you change here fixes it`],
  sandbox_lost: w`the sandbox it was to join had already gone: start it again`,
});

/**
 * Why a run waits to be placed, in plain words (`owner/src/runs.ts`): every sandbox the
 * owner's plan runs at once is in use (`TIER_SANDBOXES`), or no place it may use can take it
 * now (`PLACE_WAITING`), and the owner's notices say why.
 */
const WAITS = Object.freeze({
  tier_sandboxes: [w`waiting for a free sandbox: every sandbox your plan runs at once is in `,
    w`use, and it starts as soon as one frees`],
  place_waiting: [w`waiting for a place that can run it on what you connected: your notices `,
    w`say what it waits for`],
  key_offered: [w`waiting for a place that can run it: no plan you connected can, and your `,
    w`key could, if you let it`],
  device_busy: [w`waiting for your computer: it runs as many runs at once as you let it, `,
    w`and this one starts there as soon as one ends`],
});

/**
 * Why a device's run ended for its computer (`contract/src/device.ts` `DEVICE_ENDS`, ADR-040
 * decision 7), in plain words: its computer came back without it, was removed, was away past
 * the owner's own bound, or TinyAssets quit there.
 */
const DEVICE_ENDED = Object.freeze({
  device_lost: w`your computer came back without it, so what it did is not known`,
  device_revoked: w`your computer was removed while it ran, so what it did is not known`,
  away_bound: [w`your computer was asleep longer than your policy lets a run wait for it, `,
    w`so what it did is not known`],
  device_quit: [w`TinyAssets quit on your computer, so the run ended there before it `,
    w`finished`],
});

/** Why a run ended failed with no error of its own (`owner/src/runs.ts`), in plain words. */
const RUN_ENDED = Object.freeze({
  no_answer: [w`its engine ended without an answer TinyAssets could read, so it gave you `,
    w`nothing`],
  unfinished: [w`its engine never said its answer finished: the model's output limit `,
    w`stopped it, or its output was cut before its end, so what it gave is only the start `,
    w`of its answer`],
});

/** A code in plain words: a start's, a wait's, a device's run's or a run's end, else as it came. */
function inWords(code) {
  return NOT_STARTED[code] ?? WAITS[code] ?? DEVICE_ENDED[code] ?? RUN_ENDED[code] ?? code;
}

/**
 * A vendor's own agent in the owner's words: never its own name, which its app chose; by its
 * AI app, as an answer names it (`app`, `apps.json`'s, its sign-in's own name when not
 * verified, as Connected apps says), else as their AI app's.
 * @param {{ app: string | null, app_verified: boolean | null }} named
 */
function agentWords({ app, app_verified: verified }) {
  return app === null ? w`your AI app's agent`
    : [w`your ${app} agent`, verified ? null : w` (its own name, not verified)`];
}

/**
 * Where a run is or would be, in the owner's words (its answer's `place`): never a computer's
 * name, which the computer chose; a vendor's own agent by its AI app (`agentWords`).
 * @param {{ place: string | null, app: string | null, app_verified: boolean | null }} placed
 */
function placeWords(placed) {
  const { place } = placed;
  return place === null ? w`not started yet`
    : place === "sandbox" ? w`in your TinyAssets sandbox`
      : place.startsWith("device:") ? w`on your computer`
        : place.startsWith("main:") ? [w`on `, agentWords(placed)]
          : place;
}

/**
 * Whether the vendor's own agent a run is handed to has read it, in the owner's words, while
 * its answer says (`handoff_read`); null when no hand-off stands.
 * @param {{ handoff_read: boolean | null }} run
 */
function handOffWords({ handoff_read: read }) {
  return read === null ? null : read ? w`; it has read it, and not answered yet`
    : w`; it has not read it yet`;
}

/** How a run stands, in the owner's words, by its state (`RunState`). */
const STATE_WORDS = Object.freeze({
  waiting: w`Waiting`, queued: w`Starting`, running: w`Running`, away: w`Paused`,
  succeeded: w`Done`, failed: w`Failed`, unknown: w`Stopped, outcome unknown`,
});

/**
 * A run's state and place, then what runs it, in the owner's words.
 * @param {Run} run
 */
function runLine(run) {
  return [STATE_WORDS[run.state] ?? run.state, run.place === null ? null
    : w` ${placeWords(run)}, with ${run.engine}${run.model ? w` (${run.model})` : ""}`,
    handOffWords(run)];
}

/** Each kind of place (`places`' `kinds`) in the owner's words; any other is shown as it came. */
const KIND_WORDS = Object.freeze({
  main_push: w`Your AI app's agent, when it starts at once`,
  main_pull: w`Your AI app's agent, at its own next pass`,
  device: w`Your computer`,
  sandbox: w`Your TinyAssets sandbox`,
});

/** Each kind of work an order is for (`places`' `orders`), in the owner's words. */
const ORDER_WORDS = Object.freeze({
  attended: w`A run you wait for`,
  unattended: w`A run no one waits for`,
  unattended_due: w`A run no one waits for, with a due time`,
});

const kindWords = (kind) => KIND_WORDS[kind] ?? kind;

/**
 * Each kind of place a run may move to (the door's kinds), in the order the owner's "Move to…"
 * offers them, worded from the move its answer lists (`movable`, `Runs.choices`: the kind, the
 * place the rule would choose given it, and that place's AI app): a vendor's own agent of
 * either kind, the one that starts at once first, is their AI app's, named as the answer
 * names it.
 */
const MOVES = Object.freeze([
  [["main_push", "main_pull"], (move) => [w`Move to `, agentWords(move)]],
  [["device"], () => w`Move to your computer`],
  [["sandbox"], () => w`Move to your TinyAssets sandbox`],
]);

/**
 * The move buttons the owner can tell apart: of two worded alike (two AI apps' agents whose
 * sign-ins named the same app, or none), the first.
 * @param {HTMLElement[]} buttons
 */
function offered(buttons) {
  return buttons.filter((button, at) =>
    buttons.findIndex((other) => other.textContent === button.textContent) === at);
}

/**
 * What a move's answer says (`runMove`, which refuses a place that cannot take the run, saying
 * why): moved once it starts there; else how it stands, and why, in words (a start that failed).
 * @param {Run} moved
 * @returns {[unknown, string]}
 */
function movedSaid(moved) {
  const why = runWhy(moved);
  return moved.state === "queued" || moved.state === "running"
    ? [[w`Moved: it runs `, placeWords(moved), w` now.`], "good"]
    : [[STATE_WORDS[moved.state] ?? moved.state, why === null ? null : [w`: `, why]], "bad"];
}

/**
 * A run's moves and offer, the owner's own choices for that run (ADR-040 decision 2), as its
 * answer carries them (a status, a move or the list; a start's or a Stop's carries none); null
 * when it has none (it runs, waits for its conversation's run, or nothing would take it):
 * - "Move to…" each move that would place it now, named where it would hand it (`movable`),
 *   one of those worded alike;
 * - while a key they connected could run it and nothing lets one (`key_offer`): "this run, or
 *   whenever no plan can?", this run a move onto the key, the other a fallback saved to their
 *   policy, for this agent or for every agent.
 * `agent` is its agent's name; `after` draws the run again once it changed: the run as moved,
 * or null once a fallback was saved.
 * @param {Run} run
 * @param {string} agent
 * @param {object} places the owner's `places` table as the screen read it
 * @param {(moved: Run | null) => Promise<unknown>} after
 */
function runMoves(run, agent, places, after) {
  const movable = run.movable ?? [];
  if (movable.length === 0 && run.key_offer !== true) {
    return null;
  }
  const move = (body) => async () => {
    const moved = await call("agent/move", { run_id: run.run_id, ...body });
    say(...movedSaid(moved));
    await after(moved);
  };
  // The offer saves against the screen's own read, and offers only what that read does not
  // hold yet: a save of this screen's never reads as another tab's.
  const { fallback = null, fallback_agents: named = [] } = places.metered ?? {};
  const saved = (agent) => async () => {
    await writePlaces((held) => agent === null ? everySet(held, true, fallback)
                        : fallbackSet(held, agent, true, named.includes(agent)),
                      agent === null ? w`Saved: your agents use your key whenever no plan can.`
                        : w`Saved: ${agent} uses your key whenever no plan can.`,
                      () => after(null));
  };
  return h("div", { class: "moves" },
    h("div", { class: "row" }, offered(MOVES.flatMap(([kinds, words]) =>
      kinds.flatMap((kind) => movable.filter((one) => one.kind === kind).map((one) =>
        action(words(one), move({ place: one.kind }), report, { class: "quiet" })))))),
    run.key_offer === true ? [
      h("p", {}, [w`No plan you connected can run this now. Use your key for this run, or `,
        w`whenever no plan can?`]),
      h("div", { class: "row" },
        action(w`This run`, move({ key: true }), report),
        fallback === true || named.includes(agent) ? null
          : action(w`Whenever no plan can, for ${agent}`, saved(agent), report,
                   { class: "quiet" }),
        fallback === true ? null
          : action(w`Whenever no plan can, for every agent`, saved(null), report,
                   { class: "quiet" }))] : null);
}

/**
 * The owner's `places` table as `change` makes it from the table held (`{}` when none), written
 * whole in their session, then the screen drawn again (`after`) and `words` said: where their
 * agents run and on what is their policy alone (ADR-040 decisions 2 and 3), and every choice the
 * app offers is one such write. `change` reads the table as it is now, and every place write
 * refuses what a stale screen drew (`unchanged`): then nothing is written, the owner is told, and
 * the screen is drawn again as it stands.
 */
async function writePlaces(change, words, after) {
  const held = await call("policy");
  const { places = {}, ...rest } = held.policy;
  let changed;
  try {
    changed = change(places);
  } catch (error) {
    if (!(error instanceof Changed)) {
      throw error;
    }
    await after();
    say([w`Not saved: that changed since this page was drawn, in another tab or on another `,
      w`device. It is shown again as it stands now.`], "bad");
    return;
  }
  await call("policy/write", { expected_generation: held.generation,
                               policy: { ...rest, places: changed } });
  await after();
  say(words);
}

/**
 * `places` with a key acceptable, or not (`on`), whenever no plan can take a run of `agent`
 * (`metered.fallback_agents`, a list merged by the name), against whether the screen drew it
 * there (`drawn`), as `keyedSet` saves.
 */
function fallbackSet(places, agent, on, drawn) {
  const { fallback_agents: named = [], ...metered } = places.metered ?? {};
  unchanged(named.includes(agent), drawn);
  const agents = [...named.filter((each) => each !== agent), ...on ? [agent] : []];
  return { ...places, metered: { ...metered,
                                 ...agents.length > 0 ? { fallback_agents: agents } : {} } };
}

/**
 * `places` with a key acceptable, or not (`on`), whenever no plan can take a run of any agent
 * (`metered.fallback`), against what the screen drew there (`drawn`, null for off).
 */
function everySet(places, on, drawn) {
  return { ...places, metered: keyedSet(places.metered, "fallback", on ? true : null, drawn) };
}

/**
 * A place choice refused before its write: what the owner's policy holds there now is not what
 * the screen drew (another tab or device saved since), so nothing is written (`writePlaces`).
 */
class Changed extends Error {}

/** A `Changed` refusal unless what the policy holds (`held`) is what the screen drew (`drawn`). */
function unchanged(held, drawn) {
  if (JSON.stringify(held) !== JSON.stringify(drawn)) {
    throw new Changed("the policy changed since this screen was drawn");
  }
}

/**
 * `table` (`{}` when none) with `key` set to `value`, or left out when `value` is null, as the
 * table held at the write (`writePlaces`) has it, against `drawn`, what the screen showed there
 * (null for nothing): a `Changed` refusal when the two differ, as a file saves against its etag.
 * Each override's change, the pin's and the every-agent fallback's (`everySet`) is one; an
 * agent's fallback keeps its list merge (`fallbackSet`), refused by the same rule (`unchanged`).
 */
function keyedSet(table, key, value, drawn) {
  const { [key]: held = null, ...rest } = table ?? {};
  unchanged(held, drawn);
  return value === null ? rest : { ...rest, [key]: value };
}

/** Whether two lists of places name the same kinds: a list of places is a set. */
function sameKinds(a, b) {
  return a.length === b.length && a.every((kind) => b.includes(kind));
}

/** `kinds` with the place every list keeps last (`last`, the `places` route's) last. */
function lastLast(kinds, last) {
  return [...kinds.filter((kind) => kind !== last), ...kinds.includes(last) ? [last] : []];
}

/**
 * One checkbox per kind of place (the `places` route's `facts`, its last place last), ticked as
 * `allowed` holds them (null: every kind); `ticked` reads the ticked kinds in that order.
 */
function placeChecks(facts, allowed) {
  const boxes = lastLast(facts.kinds, facts.last).map((kind) => [kind, h("input", {
    type: "checkbox", checked: allowed === null || allowed.includes(kind) })]);
  return { view: h("div", { class: "checks" }, boxes.map(([kind, box]) =>
             h("label", {}, box, w` `, kindWords(kind)))),
           ticked: () => boxes.filter(([, box]) => box.checked).map(([kind]) => kind) };
}

/**
 * The steer (ADR-040 decision 5): before a run of `agent` on `text` would open the owner's
 * sandbox, the same work offered without it, in `box`. The rule's own preview of that input
 * (`agent/model`, `#pick` as the admission runs it) says whether it would: only a pick of the
 * sandbox is steered, and the run is placed by its admission alone once the owner chose. Offers
 * the owner's connected AI apps (the message copied for one), their computer (paired, or turned
 * on), the work that needs no model, and `sandbox`, the owner's yes. Whether it steered: a
 * preview refused (an agent.json the admission refuses) steers nothing, its submit says why.
 */
async function steered(agent, text, box, sandbox) {
  const preview = await call("agent/model", { agent_id: agent, message: text })
    .catch((error) => {
      if (!(error instanceof Refused)) {
        throw error;
      }
      return null;
    });
  if (preview?.attended.place !== "sandbox") {
    return false;
  }
  const [{ apps: known }, { devices: paired }] = await Promise.all([
    call("tools/agents_list"), call("devices")]);
  const connected = known.filter((app) => app.id !== null && app.connected);
  const computers = paired.filter((d) => d.revoked_at === null);
  const copy = (app) => async () => {
    await navigator.clipboard.writeText(text);
    say([w`Copied. Paste it in ${app.name}: its TinyAssets connector reaches your agents' `,
        w`files and tools.`]);
  };
  fill(box, h("div", { class: "steer" },
    h("p", {}, [w`This would run in your TinyAssets sandbox, which costs. The same work `,
      w`without it:`]),
    h("ul", {},
      connected.length === 0
        ? h("li", {}, h("a", { href: "#sources" }, w`Connect your AI app`),
            w`: its own agent runs this on your plan.`)
        : connected.map((app) => h("li", {},
          action(w`Copy it for ${app.name}`, copy(app), report, { class: "quiet" }))),
      computers.length === 0
        ? h("li", {}, h("a", { href: "#devices" }, w`Pair your computer`),
            w`: it runs this while it is on.`)
        : computers.some((d) => d.present) ? null
          : h("li", {}, w`Turn on your computer, then send it again: it runs there.`),
      h("li", {}, [w`If it needs no model (reading or changing your files, the board or mail), `,
        w`do it under Files below or `, h("a", { href: "#rooms" }, w`Rooms and board`),
        w`, or with your AI app's TinyAssets tools.`])),
    h("div", { class: "row" },
      action(w`Run it in my TinyAssets sandbox`, sandbox, report),
      action(w`Not now`, async () => fill(box), report, { class: "quiet" }))));
  return true;
}

/** A run is live (not settled) in these states; `away` is a device's whose computer sleeps. */
const LIVE_STATES = Object.freeze(["waiting", "queued", "running", "away"]);

/**
 * Why a run stopped short: its code's plain words, the object's, or its own error, which an
 * engine's VM may have written, shown apart from the app's words as a frame's facts are. A
 * device's run's end for its computer leads, its error after it: a CLI stopped mid-call at a
 * quit may write an error, which would otherwise hide why.
 * @param {Run} run
 */
function runWhy(run) {
  const error = run.error ? factsShown([run.error]) : null;
  if (Object.hasOwn(DEVICE_ENDED, run.code ?? "")) {
    return error === null ? DEVICE_ENDED[run.code] : [DEVICE_ENDED[run.code], w`: `, error];
  }
  return error ?? (run.code ? inWords(run.code) : null);
}

// -- Messages -------------------------------------------------------------------------

/** An answer in the notice, held in view until the next screen or the owner puts it away. */
function say(text, kind = "good", ...extra) {
  fill(notice, h("div", { class: `message ${kind}` }, h("span", {}, text), ...extra,
                 h("button", { type: "button", class: "quiet", onclick: () => fill(notice) },
                   w`Dismiss`)));
}

/**
 * Each render's turn, and the place it is for. A screen starts in the turn of the render
 * that drew it, and paints only while that turn is the latest and the owner is still at its
 * place, its section and its argument: a slower earlier screen, one a late event redraws (a
 * sign-in's end redrawing Model sources, a save re-listing its folder), or one still loading
 * when the owner signs out never replaces what the owner now sees. A screen past its turn
 * stops at its paint (`STALE`), said nowhere.
 */
const RENDER = { turn: 0 };
const STALE = new Error("a screen past its turn");

/**
 * How a screen reads again what is about to change, until it settles: every `everyMs`. The
 * agent's page reads a live run's state again; the devices list reads itself again after an
 * approval until the computer approved is listed, on and has said what it installed, for at
 * most `devicesForMs`, as it may never come on. Nothing tells the page when a computer attaches
 * or reports, so it reads.
 */
const SETTLE = Object.freeze({ everyMs: 3_000, devicesForMs: 120_000 });

/**
 * One approval's wait (`SETTLING`): when it ends, the name the approved computer claims (its
 * pairing's, which its claim keeps), the devices listed when it was approved, and, once listed,
 * the computer it approved.
 * @typedef {{ until: number, name: string, before: Set<string>, device: string | null }}
 *   SettleWindow
 */

/**
 * The devices list's reading again (`SETTLE`):
 * - `windows`, one an approval (`SettleWindow`): its computer is the first device listed since
 *   it was approved under its pairing's name that is no other window's, so an approval in
 *   another tab, or a computer of another name, never ends it;
 * - `shown`, the list as last painted, so a read that finds it unchanged paints nothing over
 *   what the owner has open (an inline "Remove …?");
 * - its one `timer`.
 *
 * Every screen drawn, opened or drawn again, clears the timer first (`render`, `redraw`), so
 * leaving the list stops it; a draw of the list sets another only while a window waits.
 * @type {{ windows: SettleWindow[], shown: string | null,
 *          timer: ReturnType<typeof setTimeout> | null }}
 */
const SETTLING = { windows: [], shown: null, timer: null };

/**
 * After approvals, the list read again while a window waits for its computer: to be listed, on,
 * and to have said what it installed. Seen is not on: a computer's attach marks it seen before
 * its socket opens, and a dropped link opens again. Other computers' states hold no window
 * open; a window whose computer is removed, or past its `until`, ends.
 */
function waitAgain(paired) {
  const live = paired.filter((d) => d.revoked_at === null);
  const now = Date.now();
  SETTLING.windows = SETTLING.windows.filter((window) => {
    if (now >= window.until) {
      return false;
    }
    if (window.device === null) {
      window.device = live.find((d) => d.name === window.name
        && !window.before.has(d.device_id))?.device_id ?? null;
      if (window.device === null) {
        return true;
      }
      // That computer is this window's alone.
      for (const other of SETTLING.windows) {
        other.before.add(window.device);
      }
    }
    const its = live.find((d) => d.device_id === window.device);
    return its !== undefined && !(its.present && its.install !== null);
  });
  if (SETTLING.windows.length > 0) {
    SETTLING.timer = setTimeout(() => redraw("devices").catch(report), SETTLE.everyMs);
  }
}

/** The devices list's timer cleared: it reads nothing more until a draw of it sets one. */
function stopSettling() {
  clearTimeout(SETTLING.timer);
  SETTLING.timer = null;
}

/** The turn a screen for `section` at `arg` starts in: the latest, while the owner is there. */
function turnOf(section, arg = null) {
  const at = place();
  return at.section === section && at.arg === (arg ?? null) ? RENDER.turn : -1;
}

/**
 * The screen of `section` drawn again after an act or event of its own, while the owner is at
 * that place, (`section`, `arg`), and only then: a page opened from a link (`#devices/<code>`)
 * redraws as itself, and an act whose place the owner has left draws and fetches nothing. `arg`
 * is the place's own unless the act names one (a save re-lists its own folder). It takes a turn
 * of its own, so of two quick acts only the later one's answer paints, whichever comes back
 * first. Taking the turn stops a screen still loading there; so a redraw that fails, other than
 * by being past its turn, draws the place again whole (`render`), never leaving it loading.
 * Every redraw comes here, never by a call of a screen's own (`guards/app-redraw.test.ts`).
 */
async function redraw(section, arg = place().arg) {
  const at = place();
  if (at.section !== section || at.arg !== (arg ?? null)) {
    return;
  }
  RENDER.turn += 1;
  const turn = RENDER.turn;
  stopSettling();
  try {
    await SCREENS[section](arg);
  } catch (error) {
    if (error !== STALE && turn === RENDER.turn) {
      render();
    }
    throw error;
  }
}

/** `children` as the main screen, in turn `turn` only. */
function paint(turn, ...children) {
  if (turn !== RENDER.turn) {
    throw STALE;
  }
  fill(main, ...children);
}

/**
 * A failure: the app's words, then its message as a fact, since a refusal can quote what an
 * agent's own files hold (`agent_file_invalid`); a change that needs a fresh sign-in offers one.
 */
function report(error) {
  if (error === STALE) {
    return;
  }
  if (error instanceof Refused && error.message === SESSION_NEEDED) {
    say(w`To change this, sign in again: changes need a sign-in from the last 8 hours.`, "bad",
        h("button", { type: "button", onclick: () => signIn() }, w`Sign in again`));
    return;
  }
  say(error instanceof Refused && error.status === 503
    ? w`TinyAssets is down for maintenance right now:` : w`That did not go through:`, "bad",
      factsShown([error instanceof Error ? error.message : String(error)]));
}

// -- Routing --------------------------------------------------------------------------

/** Where the hash points; a hash that is not one of ours is home. */
function place() {
  const [section, ...rest] = location.hash.slice(1).split("/");
  const known = SECTIONS.some(([id]) => id === section);
  let arg = null;
  try {
    arg = rest.length > 0 ? decodeURIComponent(rest.join("/")) : null;
  } catch {
    return { section: "home", arg: null };
  }
  return { section: known ? section : "home", arg };
}

function signedOutView() {
  fill(nav);
  fill(who);
  fill(main,
       h("h1", {}, w`Your TinyAssets`),
       h("section", {},
         h("p", {}, w`Sign in to see your agents, connect a model source and watch your runs.`),
         h("button", { type: "button", onclick: () => signIn() }, w`Sign in`)));
}

async function render() {
  // Every render takes a turn, the signed-out view's too: no screen still loading paints
  // over it.
  RENDER.turn += 1;
  const turn = RENDER.turn;
  stopSettling();
  SETTLING.shown = null;
  fill(notice);
  if (!signedIn()) {
    signedOutView();
    return;
  }
  const { section, arg } = place();
  fill(nav, SECTIONS.map(([id, label]) =>
    h("a", { href: `#${id}`, "aria-current": id === section ? "page" : null }, label)));
  fill(who, action(w`Sign out`, async () => {
    await signOut();
    render();
  }, report, { class: "quiet" }));
  fill(main, h("p", { class: "muted" }, w`Loading…`));
  try {
    await SCREENS[section](arg);
  } catch (error) {
    if (error === STALE || turn !== RENDER.turn) {
      return;
    }
    fill(main, h("h1", {}, SECTIONS.find(([id]) => id === section)[1]));
    report(error);
  }
}

// -- Home: the plan, honestly, and what the platform told the owner -------------------

function planLine(name, numbers) {
  return h("tr", {}, h("td", {}, name), h("td", {}, String(numbers.sandboxes)),
           h("td", {}, bytes(numbers.storage_bytes)));
}

async function home(arg = null) {
  const turn = turnOf("home", arg);
  if (arg !== null) {
    return waitingOne(arg);
  }
  const [account, { notices }, cards] = await Promise.all([call("account"), call("notices"),
                                                           waitingCards()]);
  const names = await namesFor(cards);
  const used = account.usage.chunk_bytes + account.usage.inline_bytes;
  const mine = account.tiers?.[account.tier] ?? null;
  const upgrade = new URLSearchParams(location.search).get("upgrade") === "1";
  paint(turn,
       h("h1", {}, w`Home`),
       h("section", {},
         h("h2", {}, w`Waiting for you`),
         h("p", { class: "muted" }, [w`What your agents and connected apps ask you to answer. `,
           w`Nothing here happens until you say yes.`]),
         cards.length === 0 ? h("p", { class: "muted" }, w`Nothing is waiting for your answer.`)
           : cards.map((card) => asking(card, names, () => redraw("home")))),
       h("section", {},
         h("h2", {}, w`Your plan: ${account.tier === "paid" ? w`Paid` : w`Free`}`),
         mine === null
           ? h("p", { class: "message bad" }, [w`The plan numbers cannot be read right now, so `,
               w`no run can start until they can.`])
           : [h("p", {}, w`Sandboxes at once: ${mine.sandboxes}.`),
              h("p", {}, w`Storage: ${bytes(used)} used of ${bytes(mine.storage_bytes)}.`)],
         account.tiers === null ? null : h("div", { class: "scroll" }, h("table", {},
           h("thead", {}, h("tr", {}, h("th", {}, w`Plan`), h("th", {}, w`Sandboxes at once`),
                            h("th", {}, w`Storage`))),
           h("tbody", {}, planLine(w`Free`, account.tiers.free),
             planLine(w`Paid`, account.tiers.paid)))),
         h("p", { class: "muted" }, [w`Every plan has the same app and the same security. Plans `,
           w`differ only in how many sandboxes run at once and how much you can store. Your `,
           w`own work shares one sandbox, and each app you let run your agents gets its own.`]),
         upgrade ? h("p", { class: "message bad" }, w`Changing plan is not open yet.`) : null),
       h("section", {},
         h("h2", {}, w`Notices`),
         notices.length === 0 ? h("p", { class: "muted" }, w`Nothing to tell you.`)
           : h("ul", {}, notices.slice().reverse().map((n) =>
             h("li", {}, h("b", {}, n.type.replace(/_/g, " ")), w` `, n.detail, w` `,
               n.said === null ? null : [factsShown([n.said]), w` `],
               h("small", {}, when(n.at)))))));
}

// -- Waiting for you: every card an agent or an app asks the owner to answer ----------

/** What the asking app is called: its connected app's name, else "an app". */
function appOf(client, names) {
  const app = names.clients.find((c) => c.client === client);
  return app === undefined ? w`an app` : appName(app, names.known);
}

/**
 * One answer to a card: the route its id and digest are posted to, the button's words, and
 * what is said once it answered, from the route's answer and the card.
 * @template {import("../src/app").AppPath} P
 * @param {P} route
 * @param {string} words
 * @param {(answer: AppAnswer<P>, card: any) => string} said
 */
function answering(route, words, said) {
  return { route, words, said };
}

/**
 * The kinds of card that wait on the owner's answer, as data: the route listing a kind's
 * pending cards (each with its id, the digest shown and when it was filed), what its card
 * shows, and its two answers (`answering`). A kind's yes is in the owner's session.
 */
const KINDS = Object.freeze(/** @type {const} */ ([
  { list: "registrations",
    title: (card) => card.request.display_name,
    asker: (card, names) => appOf(card.client, names),
    lines: (card, names) => {
      const client = names.clients.find((c) => c.client === card.client);
      return [w`Gets its mail by: ${card.request.delivery_method}`,
              w`What its app may do: ${client === undefined ? w`nothing now` : access(client)}`];
    },
    note: () => w`Applying gives this app its own mailbox and rooms with you.`,
    yes: answering("registrations/apply", w`Apply`,
                   (agent) => w`Applied: ${agent.display_name} has its mailbox and rooms.`),
    no: answering("registrations/decline", w`Decline`,
                  (_, card) => w`Declined: ${card.request.display_name} is not registered.`) },
  { list: "actions",
    title: (card) => card.says,
    asker: (card, names) => card.agent === null ? appOf(card.client, names)
      : card.client === null ? card.agent
      : w`${card.agent}, started by ${appOf(card.client, names)}`,
    lines: (card) => [w`Act: ${card.act}`, w`At: ${card.door}`,
                      card.conversation === null ? null : w`In conversation: ${card.conversation}`,
                      h("pre", {}, card.request),
                      card.cut ? w`The call asks more than is shown here.` : null],
    note: (card) => card.conversation === null
      ? w`Allowing it lets this one call through, once, the next time its agent makes it.`
      : w`Allowing it lets this one call through, once, and resumes its run.`,
    yes: answering("actions/approve", w`Allow once`, (answer) => answer.run === null
      ? w`Allowed once: its agent's next try of this call goes through.`
      : w`Allowed once: its run resumes (${answer.run}).`),
    no: answering("actions/refuse", w`Deny`, () => w`Denied: the call is not made.`) },
  { list: "policy/proposals",
    title: () => w`A change to your settings`,
    asker: (card, names) => card.client === null ? w`your own agent` : appOf(card.client, names),
    lines: (card) => [[w`Proposed: `, h("pre", {}, JSON.stringify(card.change, null, 2))]],
    note: () => [w`Applying makes only these changes, once, to your settings as they stand: the `,
      w`settings it sets (null puts one back to its default, a limit off), the rules and hosts `,
      w`it adds or removes. Nothing else changes. One that no longer applies is refused, and `,
      w`waits for you to decline it.`],
    yes: answering("policy/apply", w`Apply`, () => w`Applied: your settings have the changes.`),
    no: answering("policy/decline", w`Decline`, () => w`Declined: your settings are unchanged.`) },
]));

/** Every pending card of every kind, oldest first, each with its kind. */
async function waitingCards() {
  const lists = await Promise.all(KINDS.map((kind) => call(kind.list)));
  return lists.flatMap(({ cards }, at) => cards.map((card) => ({ card, kind: KINDS[at] })))
    .sort((a, b) => a.card.filed_at - b.card.filed_at);
}

/**
 * What the cards are shown with: the connected apps and the apps TinyAssets knows, which name
 * their askers.
 */
async function namesFor(cards) {
  if (cards.length === 0) {
    return { clients: [], known: [] };
  }
  const [{ clients }, { apps: known }] = await Promise.all([
    call("grants"), call("tools/agents_list")]);
  return { clients, known };
}

/**
 * One waiting card, as its kind shows it, with the owner's two answers, each posting the
 * card's id and the digest shown; `after` shows the screen again.
 */
function asking({ card, kind }, names, after) {
  const answer = { card_id: card.card_id, digest: card.digest };
  const reply = (side, props) => action(side.words, async () => {
    say(side.said(await call(side.route, answer), card));
    await after();
  }, report, props);
  return h("div", { class: "card" },
    h("b", {}, kind.title(card)), w` `,
    h("small", {}, w`asked by ${kind.asker(card, names)}, ${when(card.filed_at)}`),
    h("ul", {}, kind.lines(card, names).filter((line) => line !== null)
      .map((line) => h("li", {}, line))),
    h("p", { class: "muted" }, kind.note(card)),
    h("div", { class: "row" }, reply(kind.yes), reply(kind.no, { class: "danger" })));
}

/** Why a card's page shows no card: nothing waits under its id any more. */
const NOT_WAITING = [w`This is not waiting for your answer any more: it was answered, it was `,
  w`asked again since, or what it was asked under changed (the asking app's access, or your `,
  w`rules). If it is still wanted, its agent or app can ask again.`];

/** One card's page, where a refusal and an `approve_url` lead. */
async function waitingOne(cardId) {
  const turn = turnOf("home", cardId);
  const cards = (await waitingCards()).filter(({ card }) => card.card_id === cardId);
  const names = await namesFor(cards);
  paint(turn,
       h("p", {}, h("a", { href: "#home" }, w`Everything waiting`)),
       h("h1", {}, w`Waiting for your answer`),
       h("section", {}, cards.length === 0 ? h("p", { class: "muted" }, NOT_WAITING)
         : asking(cards[0], names, () => redraw("home"))));
}

// -- Agents ---------------------------------------------------------------------------

const agentDir = (name) => `/workspace/agents/${name}`;

async function ensureDir(path) {
  const { entry } = await call("tools/file_stat", { path });
  if (entry === null) {
    await call("tools/file_mkdir", { path, expected_etag: null });
  }
}

/**
 * New agent (founder call 8): a pick of the owner's packages as the `packages` route lists
 * them, main first and chosen, and a name; making it is `tools/package_copy`, the one write.
 * The name is the platform's rule alone, shown as its refusal (`report`).
 */
function newAgent({ packages, refused }) {
  const notRead = refused.length === 0 ? null : h("ul", {}, refused.map(({ path, why }) =>
    h("li", {}, w`Not read: `, path, w`: `, why)));
  if (packages.length === 0) {
    return [h("p", { class: "muted" }, [w`You have no package to copy. A package is an agent's `,
      w`folder holding its agent.json and a manifest.json that says what it is.`]), notRead];
  }
  const choices = packages.map(({ package: folder, description }, at) =>
    h("label", {},
      h("input", { type: "radio", name: "package", value: folder, checked: at === 0 }),
      h("b", {}, folder.slice(folder.lastIndexOf("/") + 1)), w` `, h("small", {}, description)));
  const name = h("input", { type: "text", autocomplete: "off" });
  const create = async () => {
    const { agent: made } = await call("tools/package_copy", {
      package: choices.map((c) => c.firstChild).find((c) => c.checked).value,
      agent: name.value });
    location.hash = `#agents/${encodeURIComponent(made)}`;
  };
  return [h("div", { class: "checks" }, choices), notRead, field(w`Name`, name),
          action(w`Make the agent`, create, report)];
}

async function agents(arg) {
  const turn = turnOf("agents", arg);
  if (arg !== null) {
    return agent(arg);
  }
  const [{ owner_agents: owned }, listed, { policy }, facts] =
    await Promise.all([call("tools/agents_list"), call("packages"), call("policy"),
                       call("places")]);
  const live = owned.filter((a) => a.retired_at === null);
  paint(turn,
       h("h1", {}, w`Agents`),
       h("section", {},
         live.length === 0 ? h("p", { class: "muted" }, w`You have no agents yet.`)
           : h("ul", {}, live.map((a) =>
             h("li", {}, h("a", { href: `#agents/${encodeURIComponent(a.agent)}` }, a.agent),
               h("small", {}, w`Since ${when(a.created_at)}`))))),
       placesShown(policy.places ?? {}, facts),
       h("section", {},
         h("h2", {}, w`New agent`),
         h("p", { class: "muted" }, [w`An agent is a folder of files. A new one is a copy of `,
           w`a package, an agent's folder holding its agent.json and a manifest.json, such `,
           w`as your main: its files whole, its engine and what its runs may do among them. `,
           w`You change the copy later as files.`]),
         newAgent(listed)));
}

/**
 * Where the owner's agents run (ADR-040 decision 3), each the owner's policy, saved on its own:
 * the default places (`defaultsShown`), each kind of work's order (`orderShown`), and
 * `warm_first` (`warmShown`). Each is a card of its own (`cardShown`), so a save draws its card
 * alone again and another card's unsaved changes stay. `facts` is the `places` route's answer.
 */
function placesShown(places, facts) {
  return h("section", {},
    h("h2", {}, w`Where your agents run`),
    h("p", { class: "muted" }, [w`A run goes to the first place in its order that can take it, `,
      w`among the places its agent may use. Your TinyAssets sandbox costs, so it is only ever `,
      w`last, and you can leave it out.`]),
    cardShown(places, (held, saved) => defaultsShown(held, facts, saved)),
    facts.orders.map(({ name, places: platform }) => cardShown(places, (held, saved) =>
      orderShown(name, held.order?.[name] ?? null, platform, facts, saved))),
    cardShown(places, (held, saved) => warmShown(held.order ?? {}, facts, saved)));
}

/**
 * One card of `placesShown`, drawn by `card` from the owner's `places` table and given `saved`:
 * each of its saves is one `writePlaces`, after which this card alone is drawn again from the
 * table as it stands then, as the agent page's sections are (`showWhere`).
 */
function cardShown(places, card) {
  const box = h("div", {});
  const show = (held) => fill(box, card(held, (change, words) => () =>
    writePlaces(change, words, async () => show((await call("policy")).policy.places ?? {}))));
  show(places);
  return box;
}

/** The default places (`places.default_places`) of an agent with no places of its own. */
function defaultsShown(places, facts, saved) {
  const defaults = placeChecks(facts, places.default_places ?? null);
  return h("div", { class: "card" },
    h("h3", {}, w`Default places`),
    h("p", { class: "muted" }, w`Where an agent with no places of its own may run.`),
    defaults.view,
    h("div", { class: "row" },
      // Only a change from what is shown is written, and every kind is no list at all, so a
      // kind of place added later is one an agent may use too.
      action(w`Set the default places`, () => {
        const ticked = defaults.ticked();
        const value = sameKinds(ticked, facts.kinds) ? null : ticked;
        const stored = places.default_places ?? null;
        return (value === null ? stored === null : stored !== null && sameKinds(value, stored))
          ? say(w`Nothing changed.`)
          : saved((held) => keyedSet(held, "default_places", value, stored),
                  value === null ? w`Saved: an agent with no places of its own may use every place.`
                    : [w`Saved: an agent with no places of its own runs only at the places `,
                      w`ticked.`])();
      }, report),
      places.default_places === undefined ? null : action(w`Every place`, saved(
        (held) => keyedSet(held, "default_places", null, places.default_places),
        w`Saved: an agent with no places of its own may use every place.`), report,
        { class: "quiet" })));
}

/** `warm_first` within one kind of place: the owner's (`order.warm_first`), else the platform's. */
function warmShown(order, facts, saved) {
  const shown = order.warm_first ?? facts.warm_first;
  const warm = h("input", { type: "checkbox", checked: shown });
  return h("div", { class: "card" },
    h("h3", {}, w`The place that ran it last`),
    h("p", { class: "muted" }, order.warm_first === undefined
      ? w`TinyAssets' choice, until you save your own` : w`Your choice`),
    h("label", {}, warm, w` Within one kind of place, prefer the one that ran the `,
      w`conversation last`),
    h("div", { class: "row" },
      // Only a change from what is shown is written: TinyAssets' choice stays its own.
      action(w`Save`, () => warm.checked === shown ? say(w`Nothing changed.`) : saved(
        (held) => ({ ...held, order: keyedSet(held.order, "warm_first", warm.checked,
                                              order.warm_first ?? null) }),
        w`Saved: that choice is yours now.`)(), report),
      order.warm_first === undefined ? null : action(w`Use TinyAssets' choice`, saved(
        (held) => ({ ...held, order: keyedSet(held.order, "warm_first", null,
                                              order.warm_first) }),
        w`Saved: that choice is TinyAssets' again.`), report, { class: "quiet" })));
}

/**
 * One kind of work's order (`name`): the owner's (`own`), else the platform's (`platform`),
 * drawn as the list it is, changed here and saved whole as the owner's (`saved`), or put back
 * to the platform's. The place every list keeps last (`facts.last`) is never moved earlier,
 * and a place added goes before it.
 */
function orderShown(name, own, platform, facts, saved) {
  let list = [...own ?? platform];
  const box = h("div", {});
  const set = (next) => () => {
    list = next;
    draw();
  };
  const draw = () => fill(box,
    h("ol", {}, list.map((kind, at) => h("li", {}, h("span", {}, kindWords(kind)), w` `,
      at === 0 || kind === facts.last ? null : action(w`Earlier`, set([
        ...list.slice(0, at - 1), kind, list[at - 1], ...list.slice(at + 1)]), report,
        { class: "quiet" }),
      action(w`Leave out`, set(list.filter((each) => each !== kind)), report,
             { class: "quiet" })))),
    h("div", { class: "row" }, facts.kinds.filter((kind) => !list.includes(kind)).map((kind) =>
      action([w`Add: `, kindWords(kind)], set(lastLast([...list, kind], facts.last)), report,
             { class: "quiet" }))));
  draw();
  return h("div", { class: "card" },
    h("h3", {}, ORDER_WORDS[name] ?? name),
    h("p", { class: "muted" }, own === null ? w`TinyAssets' order, until you save your own`
      : w`Your order`),
    box,
    h("div", { class: "row" },
      // Only a change from what is shown is written: TinyAssets' order stays its own.
      action(w`Save this order`, () => JSON.stringify(list) === JSON.stringify(own ?? platform)
        ? say(w`Nothing changed.`) : saved(
          (held) => ({ ...held, order: keyedSet(held.order, name, list, own) }),
          w`Saved: that order is yours now.`)(), report),
      own === null ? null : action(w`Use TinyAssets' order`, saved(
        (held) => ({ ...held, order: keyedSet(held.order, name, null, own) }),
        w`Saved: that order is TinyAssets' again.`), report, { class: "quiet" })));
}

/**
 * What `who`, a run of an agent, would be given now (`agent/model`): what and where, why it
 * would wait, or why it, or its read, would be refused.
 */
function modelLine(who, preview) {
  // A refusal can name a file of the agent's (`agent_file_invalid`), and a wait names the
  // agent and the owner's keys, so each is drawn apart.
  return h("p", { class: "muted" }, "refused" in preview
    ? [w`${who}: refused: `, factsShown([preview.refused])]
    : "waits" in preview ? [w`${who}: waits. `, factsShown([preview.waits])]
      : w`${who}: ${preview.engine} (${preview.model}) on ${preview.source}, ${
        placeWords(preview)}.`);
}

/**
 * This page's conversation with one agent: its id once started, its live socket, its run, what
 * was said each way, the run's frames, the view showing them, the next read of the run, and
 * whether the owner chose their sandbox for it over the steer's offers.
 * @typedef {{ conversation: string | null, socket: { close(): void, readyState: number } | null,
 *   run: Run | null, said: [string, string | (string | Node | Node[])[]][], frames: object[],
 *   listener: (frame: any) => void, sandbox: boolean,
 *   timer?: ReturnType<typeof setTimeout> }} Talk
 */
/**
 * The live conversation with each agent this page talks to.
 * @type {Map<string, Talk>}
 */
const talks = new Map();

function talkOf(name) {
  if (!talks.has(name)) {
    talks.set(name, { conversation: null, socket: null, run: null, said: [], frames: [],
                      listener: () => undefined, sandbox: false });
  }
  return talks.get(name);
}

async function agent(name) {
  const turn = turnOf("agents", name);
  const talk = talkOf(name);
  clearTimeout(talk.timer);
  const said = h("div", {});
  const frames = h("div", { class: "log", "aria-label": w`Live run` });
  const state = h("p", { class: "muted" });
  const moves = h("div", {});
  // The run and state its moves were drawn for: a read that finds them so redraws nothing.
  let movesFor = null;
  // The owner's `places` table as this page last read it (none until its first read), which
  // its run's moves draw from: each section's read renews it and draws them again.
  let places = null;
  const cancel = h("span", {});
  const message = h("textarea", { placeholder: w`Say something to ${name}` });

  const showSaid = () => fill(said, talk.said.map(([from, text]) =>
    h("div", { class: `said ${from}` }, text)));
  const showRun = () => {
    const run = talk.run;
    const why = run === null ? null : runWhy(run);
    fill(state, run === null ? w`` : run.state === "away"
      ? w`Your computer is asleep: this run is paused. It goes on when your computer wakes.`
      : runLine(run), why === null ? null : [w`: `, why]);
    const now = run === null ? null
      : JSON.stringify([run.run_id, run.state, run.code, run.movable, run.key_offer]);
    if (now !== movesFor) {
      movesFor = now;
      fill(moves, run === null || places === null ? null
        : runMoves(run, name, places, async (moved) => {
          if (moved !== null) {
            talk.run = moved;
          } else {
            // The offer's yes is the owner's policy: the sections that draw it, as their saves.
            await showSource();
            await showModel();
          }
          await settle();
        }));
    }
    const live = run !== null && LIVE_STATES.includes(run.state);
    fill(cancel, live ? action(w`Stop this run`, async () => {
      talk.run = await call("agent/cancel", { run_id: run.run_id });
      showRun();
    }, report, { class: "danger" }) : null);
  };
  const settle = async () => {
    if (talk.run === null) {
      return;
    }
    const run = await call("agent/status", { run_id: talk.run.run_id });
    const was = talk.run.state;
    talk.run = run;
    if (["succeeded", "failed", "unknown"].includes(run.state)
        && !["succeeded", "failed", "unknown"].includes(was)) {
      // The answer of a run that did not succeed (failed, or `unknown`: its end not known) is
      // said with why after it, never as if it were whole.
      const why = runWhy(run) ?? w`the run ${run.state}`;
      talk.said.push(["agent", run.result === null ? [w`(`, why, w`)`]
        : run.state !== "succeeded" ? [run.result, w` (`, why, w`)`] : run.result]);
      showSaid();
    }
    showRun();
    clearTimeout(talk.timer);
    if (LIVE_STATES.includes(run.state)) {
      // Frames show the run as it goes; its state is read again until it settles.
      talk.timer = setTimeout(() => settle().catch(report), SETTLE.everyMs);
    }
  };
  const watch = async (conversation) => {
    if (talk.socket !== null && talk.socket.readyState <= 1) {
      return;
    }
    talk.socket = await follow(conversation, (frame) => {
      talk.frames.push(frame);
      talk.listener(frame);
    }, () => {
      talk.socket = null;
    }, () => {
      settle().catch(report);
    });
  };
  // The socket outlives this view: its frames go to whichever view of this agent is shown.
  talk.listener = (frame) => {
    add(frames, frameLine(frame));
    frames.scrollTop = frames.scrollHeight;
    if (frame.kind === "result" || frame.kind === "error") {
      settle().catch(report);
    }
  };
  const steer = h("div", {});
  const send = async () => {
    const text = message.value.trim();
    fill(steer);
    if (text === "" || (!talk.sandbox && await steered(name, text, steer, async () => {
      talk.sandbox = true;
      fill(steer);
      await submit(text);
    }))) {
      return;
    }
    await submit(text);
  };
  const submit = async (text) => {
    const run = await call("agent/submit", {
      agent_id: name, message: text, client_send_id: randomText(16), wait_ms: 0,
      ...(talk.conversation === null ? {} : { conversation_id: talk.conversation }) });
    message.value = "";
    talk.said.push(["me", text]);
    talk.run = run;
    talk.conversation = run.conversation_id;
    showSaid();
    showRun();
    await watch(run.conversation_id);
    await settle();
  };

  const files = h("div", {});
  const editor = h("div", {});
  const listFiles = async () => {
    const { entries } = await call("tools/file_list", { dir: agentDir(name), limit: 200 });
    fill(files, entries.length === 0 ? h("p", { class: "muted" }, w`No files.`)
      : h("ul", {}, entries.map((entry) => h("li", {},
        entry.kind === "file"
          ? h("a", { href: "#", onclick: (event) => {
              event.preventDefault();
              edit(editor, entry.path, shown).catch(report);
            } }, entry.path.slice(agentDir(name).length + 1))
          : w`${entry.path.slice(agentDir(name).length + 1)}/`,
        h("small", {}, w`${bytes(entry.size)}, changed ${new Date(entry.mtime_ms).toLocaleString()}`)))));
  };
  const newFile = h("input", { type: "text", placeholder: w`skills/notes/SKILL.md` });
  const model = h("div", {});
  const showModel = async () => {
    // The read is the admission's: an agent it refuses (its agent.json not one) is refused
    // to both runs, and the page stays, its files there to fix it.
    const { attended, unattended } = await call("agent/model", { agent_id: name })
      .catch((error) => {
        if (!(error instanceof Refused)) {
          throw error;
        }
        return { attended: { refused: error.message }, unattended: { refused: error.message } };
      });
    // An outside client's run picks by its own sandbox's sign-ins: not these.
    fill(model, modelLine(w`A run you start now`, attended),
         modelLine(w`A run on your schedule, now`, unattended));
  };
  const readPlaces = async () => {
    places = (await call("policy")).policy.places ?? {};
    movesFor = null;
    showRun();
    return places;
  };
  const source = h("div", {});
  const showSource = async () => {
    fill(source, await sourceChoices(name, await readPlaces(), async () => {
      await showSource();
      await showModel();
    }));
  };
  const where = h("div", {});
  const showWhere = async () => {
    fill(where, await placeChoices(name, await readPlaces(), async () => {
      await showWhere();
      await showModel();
    }));
  };
  // A saved agent.json can change the model its runs are given.
  const shown = () => Promise.all([listFiles(), showModel(), showSource(), showWhere()]);

  paint(turn,
       h("p", {}, h("a", { href: "#agents" }, w`All agents`)),
       h("h1", {}, name),
       model,
       source,
       where,
       h("section", {},
         h("h2", {}, w`Talk`),
         h("p", { class: "muted" }, TALK_NOTE),
         said, field(w`Message`, message),
         h("div", { class: "row" }, action(w`Send`, send, report), cancel),
         steer, state, moves,
         h("h2", {}, w`Live run`),
         frames),
       h("section", {},
         h("h2", {}, w`Files`),
         h("p", { class: "muted" }, w`What this agent is and can do lives in these files.`),
         files,
         h("div", { class: "row" }, newFile, action(w`New file`, async () => {
           const path = `${agentDir(name)}/${newFile.value.trim().replace(/^\/+/, "")}`;
           await edit(editor, path, shown, true);
         }, report, { class: "quiet" })),
         editor));
  showSaid();
  showRun();
  for (const frame of talk.frames) {
    add(frames, frameLine(frame));
  }
  if (talk.conversation !== null) {
    watch(talk.conversation).catch(report);
  }
  await shown();
}

/** Whether a source record is a plan: a CLI the owner signs in to with their subscription. */
function isPlan(record) {
  return record.connect.includes("cli") && record.credentials.includes(SIGNIN_CREDENTIAL)
    && record.signin !== null;
}

/**
 * The connections that are keys for a model source, as each says (`model_key`): an MCP server's
 * key (`connections/connector`) serves no model, so it is never shown or offered as a key a run
 * can use.
 */
function modelKeys(connections) {
  return connections.filter((c) => c.model_key);
}

/**
 * `agent`'s two choices of a source, the owner's policy keyed by its name, shown apart as
 * ADR-040 decision 2 has them: a pin ("Always use this key for this agent", `places.sources`),
 * which holds whatever else is connected, and its own fallback ("Use my key whenever no plan
 * can, for <agent>", `places.metered.fallback_agents`), which lets a key run only when no plan
 * can. Each saved on its own, drawn from `places`, the owner's table as the page read it;
 * `after` draws what they change again.
 */
async function sourceChoices(agent, places, after) {
  const [{ connections }, { sources: records }] = await Promise.all([
    call("connections/list"), call("sources")]);
  const pin = places.sources?.[agent] ?? null;
  const keys = modelKeys(connections.filter((c) => c.status === "active"));
  const plans = records.filter(isPlan);
  const choices = [
    ...plans.map((record) => [{ source: record.id },
                              w`Always use your ${record.display_name} plan for this agent`]),
    ...keys.map((c) => [{ source: c.source, connection: c.connection },
                        w`Always use this key for this agent: ${c.display_name}`])];
  const same = (a, b) => a.source === b.source && a.connection === b.connection;
  // A pin to a source no longer connected stays the owner's until they change it.
  if (pin !== null && !choices.some(([each]) => same(each, pin))) {
    choices.push([pin, w`Pinned to ${pin.source}${pin.connection === undefined ? ""
      : ` (${pin.connection})`}, which is not connected now`]);
  }
  const chosen = h("select", {},
    h("option", { value: "" }, w`No pin: your strongest plan, and a key only when you let it`),
    choices.map(([each, words], at) => h("option", {
      value: String(at), selected: pin !== null && same(each, pin) }, words)));
  const named = (places.metered?.fallback_agents ?? []).includes(agent);
  const own = h("input", { type: "checkbox", checked: named });
  return h("section", {},
    h("h2", {}, w`Which source it runs on`),
    field(w`Pin`, chosen, [w`A pin holds whatever else you connect: this agent runs on that `,
      w`source, or waits for it. A key bills you at its provider.`]),
    action(w`Set the pin`, async () => {
      const at = chosen.value === "" ? null : choices[Number(chosen.value)][0];
      await writePlaces((held) => ({ ...held, sources: keyedSet(held.sources, agent, at, pin) }),
                        at === null ? w`Saved: ${agent} runs on your strongest plan.`
                          : w`Saved: ${agent} always runs on that source.`, after);
    }, report),
    h("label", {}, own, w` Use my key whenever no plan can, for ${agent}`),
    h("p", { class: "muted" }, places.metered?.fallback === true
      ? w`Every agent uses your keys whenever no plan can: you set that under Model sources.`
      : [w`Only when no plan you connected can take its run, at any place: a key never runs `,
        w`for it otherwise.`]),
    action(w`Set the fallback`, async () => {
      await writePlaces((held) => fallbackSet(held, agent, own.checked, named),
                        own.checked ? w`Saved: ${agent} uses your key whenever no plan can.`
                          : w`Saved: ${agent} uses your key only when you choose.`, after);
    }, report, { class: "quiet" }));
}

/**
 * Where `agent` may run, the owner's policy keyed by its name (ADR-040 decision 3): its own
 * places (`places.agents.<name>.places`), which stay with the name through a delete or a rename
 * until the owner changes them, else the owner's default places, drawn from `places`, the
 * owner's table as the page read it. `after` draws what they change.
 */
async function placeChoices(agent, places, after) {
  const facts = await call("places");
  const drawn = places.agents?.[agent] ?? null;
  const own = drawn?.places ?? null;
  const checks = placeChecks(facts, own ?? places.default_places ?? null);
  const saved = (value, words) => () => writePlaces(
    (held) => ({ ...held, agents: keyedSet(held.agents, agent, value(), drawn) }), words, after);
  return h("section", {},
    h("h2", {}, w`Where it runs`),
    h("p", { class: "muted" }, own === null
      ? [w`It may use your default places, set under Agents. Tick fewer to hold it to those`,
        // More than the default places is only its own places: it no longer follows them.
        sameKinds(places.default_places ?? facts.kinds, facts.kinds) ? w`.`
          : w`, or more to give it places of its own.`]
      : [w`Only the places ticked. They stay with the name ${agent} if the agent is deleted or `,
        w`renamed, until you change them.`]),
    checks.view,
    h("div", { class: "row" },
      // Only a change from what is shown is written: an agent following the default places
      // keeps following them.
      action(w`Set its places`, () => sameKinds(checks.ticked(),
                                                own ?? places.default_places ?? facts.kinds)
        ? say(w`Nothing changed.`)
        : saved(() => ({ places: checks.ticked() }),
                w`Saved: ${agent} runs only at the places ticked.`)(), report),
      own === null ? null : action(w`Use your default places`, saved(() => null,
        w`Saved: ${agent} uses your default places.`), report, { class: "quiet" })));
}

/** A file's text in an editor, saved against the etag it was read at. */
async function edit(box, path, after, fresh = false) {
  let etag = "";
  let text = "";
  const kept = h("div", {});
  if (!fresh) {
    const read = await call("files/read", { path });
    if (read.text === null) {
      fill(box, h("p", { class: "muted" }, w`Not shown here, ${read.why}: `,
                  factsShown([path])), kept);
      await versions(kept, path);
      return;
    }
    etag = read.entry.etag;
    text = read.text;
  }
  const area = h("textarea", { class: "editor", value: text, spellcheck: "false" });
  const heading = h("h2", {}, factsShown([path]));
  fill(box, heading, area, h("div", { class: "row" }, action(w`Save`, async () => {
    const parent = path.slice(0, path.lastIndexOf("/"));
    if (etag === "") {
      await ensureDirs(parent);
    }
    const written = await call("files/write", { path, expected_etag: etag, text: area.value });
    if (!("entry" in written)) {
      throw new Error("The file changed since you opened it. Open it again to see the new text.");
    }
    etag = written.entry.etag;
    say(w`Saved.`, "good", factsShown([path]));
    await Promise.all([after(), versions(kept, path)]);
  }, report)), kept);
  if (!fresh) {
    await versions(kept, path);
  }
}

/**
 * A file's kept versions, newest first: an older one's content removed (a secret written by
 * mistake), or every older one at once. Neither can be undone, and nothing else removes them
 * while you keep every version.
 */
async function versions(box, path) {
  const { changes, next } = await call("tools/file_history", { path, limit: 50 });
  const [current, ...older] = changes;
  const again = () => versions(box, path);
  fill(box, h("h3", {}, w`Kept versions`),
       h("ul", {}, changes.map((c) => h("li", {}, w`${when(c.at)}: ${c.op} by ${c.writer} `,
         c === current ? h("span", { class: "muted" }, w`(current)`)
           : c.content_id === null ? h("span", { class: "muted" }, w`(no content kept)`)
             : confirmed(w`Remove its content`, [w`Remove this version's content? It cannot be `,
                 w`read or restored from this version again; another version with the same `,
                 w`content keeps its own. This cannot be undone.`], w`Remove it`, async () => {
               await call("files/redact", { path, version: c.version });
               say(w`Removed that version's content from the file:`, "good", factsShown([path]));
               await again();
             }, report, { class: "danger" })))),
       next === null ? null : h("p", { class: "muted" }, w`Older versions are not listed here.`),
       older.length === 0 ? null : confirmed(w`Remove older versions`, [[w`Remove every version `,
         w`of the file but the current one, listed or not? This cannot be undone. `],
                                                                       factsShown([path])],
       w`Remove them`, async () => {
         await call("files/purge", { path });
         say(w`Removed every older version of the file:`, "good", factsShown([path]));
         await again();
       }, report, { class: "danger" }));
}

async function ensureDirs(dir) {
  const parts = dir.split("/").filter(Boolean);
  for (let i = 2; i <= parts.length; i++) {
    await ensureDir(`/${parts.slice(0, i).join("/")}`);
  }
}

/**
 * A main agent's wake-up: the address and token its vendor showed the owner (the kinds
 * whose records have the owner paste them), sealed by the gateway, never shown again.
 */
function doorbell(agent, kinds) {
  if (kinds.length === 0) {
    return [h("p", { class: "muted" }, w`No main agent's app takes a pasted wake-up.`)];
  }
  const kind = h("select", {}, kinds.map((k) => h("option", { value: k.id }, k.agents)));
  const url = h("input", { type: "text", placeholder: w`The address your app showed you`, autocomplete: "off" });
  const secret = h("input", { type: "password", autocomplete: "off" });
  return [
    h("p", { class: "muted" }, [w`Paste the address and token its app showed you to wake it `,
      w`when something changes for it. TinyAssets seals the token and never shows it again.`]),
    field(w`Its app`, kind), field(w`Address`, url), field(w`Token`, secret),
    action(w`Save the wake-up`, async () => {
      await call("agent/doorbell", { agent_id: agent.agent_id, kind: kind.value,
                                     url: url.value.trim(), secret: secret.value });
      secret.value = "";
      say(w`Saved. ${agent.display_name} is woken when something changes for it.`);
    }, report)];
}

/**
 * A main agent: its wake-up while it is on; turning it off, which keeps its mail with you
 * and frees what it had not read; and deleting it, its rooms' mail with it.
 */
function mainAgent(agent, kinds) {
  const name = agent.display_name;
  const on = agent.disabled_reason === null;
  return h("div", { class: "card" },
    h("b", {}, name),
    on ? doorbell(agent, kinds)
      : h("p", { class: "muted" }, [w`Turned off. It comes back when its app asks to join `,
          w`again and you apply it.`]),
    on ? action(w`Turn off`, async () => {
      await call("agent/disable", { agent_id: agent.agent_id, reason: "turned off by the owner" });
      say(w`Turned off ${name}. Its mail stays with you.`);
      await redraw("apps");
    }, report, { class: "quiet" }) : null,
    confirmed(w`Delete`, [w`Delete ${name} and all its mail with you and your agents? Its app `,
      w`stays connected until you disconnect it. This cannot be undone.`], w`Delete ${name}`,
    async () => {
      await call("agent/delete", { agent_id: agent.agent_id });
      say(w`Deleted ${name} and all its mail.`);
      await redraw("apps");
    }, report, { class: "danger" }));
}

// -- Rooms and board ------------------------------------------------------------------

function heads(rows) {
  return rows.length === 0 ? h("p", { class: "muted" }, w`Nothing here yet.`)
    : h("ul", {}, rows.map((row) => h("li", {},
      h("b", {}, w`${row.collection} · ${row.row_id}`), w` `,
      row.deleted ? h("span", { class: "muted" }, w`deleted`) : row.head,
      row.deleted ? null : h("small", {}, w`by ${row.writer}`))));
}

async function rooms(arg = null) {
  const turn = turnOf("rooms", arg);
  const [inbox, board, { owner_agents: owned }] = await Promise.all([
    call("tools/inbox_digest", { limit: 100 }),
    call("tools/board_digest", { limit: 100 }), call("tools/agents_list")]);
  const room = h("select", {}, owned.filter((a) => a.retired_at === null).map((a) =>
    h("option", { value: a.room_id }, w`You and ${a.agent}`)));
  const body = h("textarea", {});
  const mail = inbox.mail.messages;
  paint(turn,
       h("h1", {}, w`Rooms and board`),
       h("section", {},
         h("h2", {}, w`Mail to you`),
         mail.length === 0 ? h("p", { class: "muted" }, w`No new mail.`)
           : h("ul", {}, mail.map((m) => h("li", {},
             h("b", {}, m.room_id), w` ${m.body ?? w`(too long to show here)`} `,
             h("small", {}, w`from ${m.sender_id}, ${when(m.created_at)}`)))),
         mail.length === 0 ? null : action(w`Mark all read`, async () => {
           await call("tools/mailbox_ack", { through: mail.at(-1).seq });
           await redraw("rooms");
         }, report, { class: "quiet" })),
       h("section", {},
         h("h2", {}, w`Post`),
         owned.length === 0 ? h("p", { class: "muted" }, w`Make an agent first.`)
           : [field(w`Room`, room), field(w`Message`, body),
              action(w`Post`, async () => {
                await call("tools/room_post", { room_id: room.value,
                  client_message_id: randomText(16), body: body.value, parent_id: null });
                body.value = "";
                say(w`Posted. Mail to your own agent starts its run; its reply comes here.`);
              }, report)]),
       h("section", {}, h("h2", {}, w`Rooms`), heads(inbox.rooms.rows)),
       h("section", {}, h("h2", {}, w`Board`), heads(board.rows)));
}

// -- Model sources --------------------------------------------------------------------

// The vendor's own sign-in inside your sandbox: TinyAssets starts the
// vendor's own CLI's login there and shows only what it prints for you to do: a link to the
// vendor's own sign-in page, which opens in your browser (TinyAssets never sees your
// password), a code to type there, and a box for the code the vendor's page gives back.

/** The live socket of the sign-in in progress, if any (one at a time in your sandbox). */
let signinSocket = null;

/** Why a sign-in was refused, in the words the platform's records give (`SIGNIN_REFUSALS`). */
const SIGNIN_REFUSED = Object.freeze({
  url: w`it showed a link that is not the vendor's own sign-in page`,
  code: w`it showed a code that is not the vendor's kind of code`,
  credential: w`it showed something that looked like a credential`,
  state: w`it reported something a sign-in never reports`,
});

/** The states that end a sign-in. */
const SIGNIN_ENDS = Object.freeze(["signed_in", "signed_out", "failed", "cancelled", "refused",
                                   "expired"]);

/** What the owner is told at a sign-in's end. */
function signinEnded(record, event) {
  switch (event.state) {
    case "signed_in": return w`Signed in to ${record.display_name}.`;
    case "signed_out": return w`Signed out of ${record.display_name}.`;
    case "cancelled": return w`The sign-in was stopped.`;
    case "expired": return w`The code expired; start again.`;
    case "refused": return [w`The sign-in was stopped: ${SIGNIN_REFUSED[event.reason]
      ?? w`it showed something TinyAssets does not pass on`}. TinyAssets never passes such `,
      w`a thing on.`];
    default: return w`The sign-in did not finish. Try again.`;
  }
}

function signinPanel(record, present, live) {
  const box = h("div", { class: "signin" });
  /** @param {AppAnswer<"signin/start"> | null} view */
  const show = (view) => {
    if (view === null && !record.signin.enabled) {
      // Off: no sign-in is offered, but a login already here can always be removed.
      fill(box, h("p", { class: "muted" },
                  [w`Signing in with your ${record.display_name} subscription is off for now: `,
                  w`the vendor's terms for a platform hosting its sign-in are `,
                  w`${record.signin.use.sandbox.verdict}. `],
                  h("small", {}, record.signin.use.sandbox.citation)),
           present?.signed_in ? h("div", { class: "row" }, action(w`Sign out`,
             () => begin("out"), report, { class: "danger" })) : null);
      return;
    }
    if (view === null) {
      fill(box,
           h("p", { class: "muted" }, present?.signed_in
             ? w`Signed in with your ${record.display_name} subscription inside your sandbox.`
             : [w`Use your ${record.display_name} subscription: sign in inside your sandbox, `,
               w`on the vendor's own page.`]),
           h("div", { class: "row" },
             action(present?.signed_in ? w`Sign in again` : w`Sign in to ${record.display_name}`,
                    () => begin("in"), report),
             present?.signed_in ? action(w`Sign out`, () => begin("out"), report,
                                         { class: "danger" }) : null));
      return;
    }
    const code = h("input", { type: "text", autocomplete: "off", placeholder: w`Code` });
    fill(box,
         h("p", {}, view.state === "starting" ? w`Starting the sign-in in your sandbox…`
           : view.state === "code_sent" ? w`Code sent. Finishing the sign-in…`
             : w`Finish signing in on ${record.display_name}'s own page.`),
         view.url === null ? null : h("p", {}, h("a", {
           href: view.url, target: "_blank", rel: "noopener noreferrer" },
           w`Open ${record.display_name}'s sign-in page`),
           w` You'll sign in on ${view.host ?? new URL(view.url).hostname}.`),
         view.code === null ? null : h("p", {}, w`Type this code there: `,
                                       h("code", { class: "signin-code" }, view.code)),
         view.accepts_code ? h("div", { class: "row" }, code, action(w`Send code`, async () => {
           await call("signin/code", { id: view.id, code: code.value.trim() });
           code.value = "";
         }, report)) : null,
         action(w`Stop`, () => call("signin/cancel", { id: view.id }), report, { class: "quiet" }));
  };
  /** @param {AppAnswer<"signin/start">} view */
  const watch = async (view) => {
    show(view);
    signinSocket?.close();
    let current = view;
    // What came before a socket attached, the first one or one after a drop: the sign-in's
    // row as it stands; none, it ended meanwhile, and the panel offers a new one.
    const reread = async () => {
      const { signins } = await call("signin/list");
      const now = signins.find((each) => each.id === view.id);
      if (now !== undefined) {
        current = now;
        show(now);
      } else if (signinSocket !== null) {
        signinSocket.close();
        signinSocket = null;
        say(w`The sign-in ended before it could be shown. Start it again.`, "bad");
        redraw("sources").catch(report);
      }
    };
    signinSocket = await follow(view.id, (frame) => {
      const event = frame.event ?? {};
      if (event.type !== "ta.signin") {
        return;
      }
      if (SIGNIN_ENDS.includes(event.state)) {
        say(signinEnded(record, event), event.state.startsWith("signed") ? "good" : "bad");
        signinSocket?.close();
        signinSocket = null;
        redraw("sources").catch(report);
        return;
      }
      current = event.state === "open"
        ? { ...current, state: "open", url: event.url, code: event.code,
            accepts_code: event.accepts_code }
        : { ...current, state: event.state };
      show(current);
    }, () => undefined, () => {
      reread().catch(report);
    });
    await reread();
  };
  const begin = async (mode) => {
    const view = await call("signin/start", {
      engine: record.id, ...(mode === "out" ? { mode } : {}) });
    if (view.started === false) {
      say(w`The sign-in could not start: ${inWords(view.code)}.`, "bad");
      return;
    }
    await watch(view);
  };
  if (live === null) {
    show(null);
  } else {
    watch(live).catch(report);
  }
  return box;
}

/**
 * Decision 2's one question at a key's connect (ADR-040), asked only of an owner none of whose
 * plans can run one of their agents now while a key could: the rule's own reading,
 * `key_offered`, in each live agent's preview, so the app works out nothing the rule knows. An
 * owner who already lets keys run for every agent is not asked. A yes is `metered.fallback`
 * on; "Not now" stores nothing. `lead` is said before it (the connect's own answer), or alone.
 */
async function askKeyOnly(lead) {
  const [{ policy }, { owner_agents: owned }] = await Promise.all([
    call("policy"), call("tools/agents_list")]);
  const previews = policy.places?.metered?.fallback === true ? []
    : await Promise.all(owned.filter((a) => a.retired_at === null).map((a) =>
      call("agent/model", { agent_id: a.agent }).catch((error) => {
        if (!(error instanceof Refused)) {
          throw error;
        }
        return null;
      })));
  if (!previews.some((preview) => preview !== null
      && [preview.attended, preview.unattended].some((one) => one.code === "key_offered"))) {
    if (lead !== null) {
      say(lead);
    }
    return;
  }
  say([lead === null ? null : [lead, w` `], w`Use this key when no plan can?`], "good",
      action(w`Yes`, async () => {
        await writePlaces((places) => everySet(places, true,
                                               policy.places?.metered?.fallback ?? null),
                          w`Saved: your agents use your key whenever no plan can.`,
                          () => redraw("sources"));
      }, report),
      action(w`Not now`, async () => fill(notice), report, { class: "quiet" }));
}

/**
 * Model sources, in ADR-040 decision 2's order: the owner's plans first (each AI app's own
 * connect, and each plan's sign-in), then API keys, which bill the owner and run only by their
 * choice, with the fallback switch on its own. `arg` is `connected` on the way back from a
 * key's connect on its provider's page (`connected.html`), which asks the key's question.
 */
async function sources(arg = null) {
  const turn = turnOf("sources", arg);
  const [{ sources: records, refused, owner_dir: ownerDir }, { connections },
         { signins: live, engines }, { apps: known }, { policy }] = await Promise.all([
    call("sources"), call("connections/list"), call("signin/list"), call("tools/agents_list"),
    call("policy")]);
  const presence = new Map(engines.map((engine) => [engine.engine, engine]));
  const shown = connections.filter((c) => c.status !== "revoked");
  const keys = modelKeys(shown);
  const servers = shown.filter((c) => !keys.includes(c));
  const table = (listed) => listed.length === 0
    ? h("p", { class: "muted" }, w`Nothing connected yet.`)
    : h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, [w`Source`, w`State`, w`Models`, w`Since`, ""].map((t) =>
        h("th", {}, t)))),
      h("tbody", {}, listed.map((c) => h("tr", {},
        h("td", {}, c.display_name),
        h("td", {}, c.status, c.pays === false
          ? h("div", { class: "muted" }, w`Free models only: this key has no credit.`)
          : null),
        h("td", {}, String(c.models.length)), h("td", {}, when(c.created_at)),
        h("td", {}, action(w`Disconnect`, async () => {
          await call("connections/revoke", { connection: c.connection });
          say(c.provider_revocable ? w`Disconnected ${c.display_name}.`
            : w`Disconnected ${c.display_name}. Delete the key at the provider too.`);
          await redraw("sources");
        }, report, { class: "danger" })))))));
  const apps = known.filter((app) => app.id !== null);
  const plans = records.filter(isPlan);
  const keyed = records.filter((record) => !isPlan(record) && record.origin === null
    && (["api_key", "oauth"].some((kind) => record.connect.includes(kind))
        || record.credentials.includes("api_key")))
    .sort((a, b) => Number(b.suggested) - Number(a.suggested)
                    || a.display_name.localeCompare(b.display_name));
  const owned = records.filter((record) => record.origin !== null);
  const card = (record, ways) => h("div", { class: "card" }, h("b", {}, record.display_name),
    record.help_url ? [w` `, h("a", { href: record.help_url, rel: "noreferrer",
                                      target: "_blank" }, w`Where to get one`)] : null,
    ways);
  const keyWays = (record) => {
    const ways = [];
    if (record.connect.includes("api_key")) {
      const key = h("input", { type: "password", autocomplete: "off", placeholder: w`API key` });
      // The owner's own record: its file names where the key goes, and the owner's agents can
      // write it, so only the owner's tick sends that origin; unticked, the door refuses.
      const confirm = record.origin === null ? null : h("input", { type: "checkbox" });
      if (confirm !== null) {
        ways.push(h("p", { class: "muted" }, w`Its file sends the key to ${record.origin}.`),
                  h("label", {}, confirm, w` Send my key to ${record.origin}`));
      }
      ways.push(h("div", { class: "row" }, key, action(w`Connect with a key`, async () => {
        const view = await call("connections/key", {
          source: record.id, key: key.value.trim(),
          ...(confirm?.checked === true ? { origin: record.origin } : {}) });
        key.value = "";
        await askKeyOnly(w`Connected ${view.display_name}.`);
        await redraw("sources");
      }, report)));
    }
    if (record.connect.includes("oauth")) {
      ways.push(action(w`Sign in to ${record.display_name}`, async () => {
        const { authorize_url: url } = await call("connections/oauth", { source: record.id });
        location.assign(url);
      }, report));
    }
    if (record.connect.includes("cli")) {
      ways.push(h("p", { class: "muted" }, [w`An engine for your agents: it runs on an API key `,
        w`you connect here.`]));
    }
    return ways;
  };
  const metered = policy.places?.metered ?? {};
  const every = h("input", { type: "checkbox", checked: metered.fallback === true });
  paint(turn,
       h("h1", {}, w`Model sources`),
       h("p", { class: "muted" }, [w`Your plans come first: your agents run on them at no cost `,
         w`beyond the plan. A key bills you at its provider, and your agents use it only when `,
         w`you choose.`]),
       h("section", {},
         h("h2", {}, w`Your plans`),
         h("h3", {}, w`Your AI apps`),
         h("p", { class: "muted" }, [w`Your AI app's own agent takes your agents' work on your `,
           w`plan, and is the first place they run.`]),
         h("ul", { class: "apps" }, apps.map((app) => h("li", {}, app.connected
           ? w`${app.name}: connected`
           : h("a", { href: app.connect_url, target: "_blank", rel: "noopener noreferrer" },
               w`Connect ${app.name}`)))),
         h("h3", {}, w`Sign in with your plan`),
         h("p", { class: "muted" }, [w`Sign in here to use a plan in your sandbox. On `,
           h("a", { href: "#devices" }, w`your computer`),
           w`, sign in to its own app there, and your computer runs it while it is on.`]),
         plans.map((record) => card(record, signinPanel(record, presence.get(record.id) ?? null,
           live.find((each) => each.engine === record.id && each.authority === "owner")
             ?? null)))),
       h("section", {},
         h("h2", {}, w`API keys`),
         h("p", { class: "muted" }, [w`A key bills you at its provider. Your agents use it only `,
           w`when you choose: for one waiting run, whenever no plan can (below), or always for `,
           w`one agent (the pin on its page).`]),
         h("h3", {}, w`Connected`),
         table(keys),
         h("h3", {}, w`Connect a key`),
         keyed.map((record) => card(record, keyWays(record))),
         h("h3", {}, w`Your own endpoints`),
         h("p", { class: "muted" }, [w`An endpoint you declare, one record a file named by its `,
           w`id, in `, h("a", { href: `#data/${encodeURIComponent(ownerDir)}` }, ownerDir),
           w`. Your agents can write those files too, so you confirm where each key goes.`]),
         owned.map((record) => card(record, keyWays(record))),
         refused.length === 0 ? null : h("ul", {}, refused.map(({ path, why }) =>
           h("li", {}, w`Not read: `, path, w`: `, why))),
         h("h3", {}, w`When no plan can`),
         h("label", {}, every, w` Use your key whenever no plan can, for every agent`),
         h("p", { class: "muted" }, [w`Only when no plan you connected can take a run, at any `,
           w`place. Each agent's page sets this for that agent alone.`]),
         (metered.fallback_agents ?? []).length === 0 ? null
           : h("p", { class: "muted" }, w`Set for these agents alone: `,
             metered.fallback_agents.map((agent, at) => [at === 0 ? null : w`, `,
               h("a", { href: `#agents/${encodeURIComponent(agent)}` }, agent)])),
         action(w`Save`, async () => {
           await writePlaces((places) => everySet(places, every.checked,
                                                  metered.fallback ?? null),
             every.checked ? w`Saved: your agents use your key whenever no plan can.`
               : w`Saved: your agents use your key only when you choose.`,
             () => redraw("sources"));
         }, report)),
       h("section", {},
         h("h2", {}, w`An MCP server's key`),
         h("p", { class: "muted" }, [w`A key for one of your agents' MCP servers, by the server's `,
           w`URL exactly as its mcp.json names it. Its runs reach that server through TinyAssets, `,
           w`which puts the key in; your agents never see it. Disconnect it here to stop it.`]),
         table(servers),
         serverKey()));
  if (arg === "connected") {
    await askKeyOnly(null);
  }
}

/** The connector door's form: the server's URL, how it takes its key, and the key. */
function serverKey() {
  const url = h("input", { type: "url", placeholder: w`The server's URL` });
  // The MCP authorization spec's own way; a server that reads another header says so.
  const header = h("input", { type: "text", value: "authorization", "aria-label": w`Header` });
  const scheme = h("input", { type: "text", value: "Bearer", "aria-label": w`Scheme` });
  const key = h("input", { type: "password", autocomplete: "off", placeholder: w`Key` });
  return h("div", { class: "card" }, h("div", { class: "row" }, url, header, scheme, key,
    action(w`Save the key`, async () => {
      const view = await call("connections/connector", {
        url: url.value.trim(), key: key.value.trim(), header: header.value.trim(),
        scheme: scheme.value.trim() });
      key.value = "";
      say(w`Saved a key for ${view.display_name}.`);
      await redraw("sources");
    }, report)));
}

// -- Connected apps: code mode, each client's tools, revokes --------------------------

/** An app by the vendor its sign-in named (`apps.json`), unless the owner renamed it. */
function appName(client, known) {
  return client.name || known.find((app) => app.id === client.vendor)?.name
    || client.client.slice(0, 12);
}

/** What a client's grant lets it do, in words: everything, or each scope. */
function access(client) {
  return client.mode === "full" ? w`Everything`
    : client.scopes.map((s, at) => w`${at === 0 ? "" : w`; `}${s.capability} as ${s.agent}`);
}

async function apps(arg = null) {
  const turn = turnOf("apps", arg);
  const [policy, { clients }, { tools }, { agents: mains, owner_agents: owned, apps: known },
         { kinds }] = await Promise.all([
    call("policy"), call("grants"), call("tools"), call("tools/agents_list"),
    call("agent/doorbell/kinds")]);
  const document_ = policy.policy;
  const codemode = h("input", { type: "checkbox", checked: policy.codemode.on });
  const custom = document_.tools?.custom ?? null;
  const every = h("input", { type: "checkbox", checked: custom === null });
  const picks = tools.map((tool) => h("label", {},
    h("input", { type: "checkbox", value: tool.name,
                 checked: custom === null || custom.includes(tool.name) }), tool.title));
  // While "Every tool" is on, the picks are all on and fixed: no choice is silently dropped.
  const held = () => {
    for (const pick of picks.map((p) => p.firstChild)) {
      pick.disabled = every.checked;
      if (every.checked) {
        pick.checked = true;
      }
    }
  };
  every.addEventListener("change", held);
  held();
  const write = async (changed) => {
    await call("policy/write", { expected_generation: policy.generation, policy: changed });
    say(w`Saved.`);
    await redraw("apps");
  };
  const outside = clients.filter((c) => c.source !== "api_key" && c.mode !== "revoked");
  const disconnected = clients.filter((c) => c.source !== "api_key" && c.mode === "revoked");
  const named = (c) => appName(c, known);
  paint(turn,
       h("h1", {}, w`Connected apps`),
       h("section", {},
         h("h2", {}, w`Code mode`),
         h("label", {}, codemode, w` Let connected apps run one script of many tool calls`),
         h("p", { class: "muted" }, w`Each call in a script is held to what that app may do.`),
         action(w`Save`, () => write({ ...document_, codemode: {
                                        ...(document_.codemode ?? {}), on: codemode.checked } }),
                report)),
       h("section", {},
         h("h2", {}, w`Tools your connected apps see`),
         h("label", {}, every, w` Every tool, including ones added later`),
         h("div", { class: "checks" }, picks),
         action(w`Save`, () => {
           const { tools: _tools, ...rest } = document_;
           const chosen = picks.map((p) => p.firstChild).filter((c) => c.checked).map((c) => c.value);
           return write(every.checked ? rest : { ...rest, tools: { custom: chosen } });
         }, report)),
       h("section", {},
         h("h2", {}, w`Your main agents`),
         h("p", { class: "muted" }, [w`A main agent is an app's own agent (a Claude scheduled `,
           w`task, ChatGPT, a Grok routine) that joined your rooms and board.`]),
         mains.length === 0 ? h("p", { class: "muted" }, w`No main agent has joined yet.`)
           : mains.map((a) => mainAgent(a, kinds))),
       h("section", {},
         h("h2", {}, w`Connect another assistant`),
         h("p", { class: "muted" }, [w`Every assistant you connect shares this same workspace: `,
           w`what you tell one, the others know. Connect one under `,
           h("a", { href: "#sources" }, w`Model sources`), w`, beside your other plans.`])),
       h("section", {},
         h("h2", {}, w`Apps you connected`),
         outside.length === 0 ? h("p", { class: "muted" }, w`No app is connected.`)
           : h("div", { class: "scroll" }, h("table", {},
             h("thead", {}, h("tr", {}, [w`App`, w`Access`, w`Tools`, w`Agent`, w`Last used`, ""]
               .map((t) => h("th", {}, t)))),
             h("tbody", {}, outside.map((c) => {
               const profile = h("select", {},
                 h("option", { value: "custom", selected: c.profile === "custom" }, w`Your choice above`),
                 h("option", { value: "directory", selected: c.profile === "directory" },
                   w`The public directory's set (no code mode)`));
               // Its own agent always among the choices, so a save never moves it unasked.
               const agent = h("select", {}, [...new Set([c.agent, ...owned
                 .filter((a) => a.retired_at === null).map((a) => a.agent)])].map((a) =>
                 h("option", { value: a, selected: a === c.agent },
                   a === c.agent && !c.agent_live ? w`${a} (deleted)` : a)));
               return h("tr", {}, h("td", {}, named(c),
                 c.vendor !== null && c.vendor_verified === 0 && c.name === ""
                   ? h("span", { class: "muted" }, w` (its own name, not verified)`) : null),
                 h("td", {}, c.mode === "full" ? w`Everything` : w`${c.scopes.length} scopes`),
                 h("td", {}, profile),
                 h("td", {}, agent, c.agent_live ? null : h("p", { class: "muted" },
                   [w`This agent was deleted, so the app cannot read its instructions. Choose `,
                   w`another, or put its agent.json back.`])),
                 h("td", {}, when(c.last_seen)),
                 h("td", {}, action(w`Save`, async () => {
                   await call("grants/set", { client: c.client, source: c.source, mode: c.mode,
                     scopes: c.scopes, expected_revision: c.revision, name: c.name,
                     profile: profile.value, agent: agent.value });
                   say(w`Saved.`);
                   await redraw("apps");
                 }, report, { class: "quiet" }), action(w`Disconnect`, async () => {
                   await call("grants/revoke", { client: c.client });
                   say(w`Disconnected ${named(c)}.`);
                   await redraw("apps");
                 }, report, { class: "danger" })));
             })))),
         disconnected.length === 0 ? null : [
           h("h2", {}, w`Apps you disconnected`),
           h("p", { class: "muted" }, [w`A disconnected app cannot connect again until you let `,
             w`it. It comes back with everything; narrow it above once it is back.`]),
           h("ul", {}, disconnected.map((c) => h("li", {}, named(c), w` `,
             action(w`Let it connect again`, async () => {
               await call("grants/set", { client: c.client, source: c.source, mode: "full",
                 scopes: [], expected_revision: c.revision, name: c.name, profile: c.profile,
                 agent: c.agent });
               say(w`${named(c)} may connect again: connect it from the app itself.`);
               await redraw("apps");
             }, report, { class: "quiet" }))))]));
}

// -- API keys -------------------------------------------------------------------------

/**
 * The owner's API keys, and a new one: named, and made for one of their AI apps or for none.
 * A key made for an app (any of theirs, typically one that connects by a key) is that app's
 * connection, so the app reads connected while the key is live.
 */
async function keys(arg = null) {
  const turn = turnOf("keys", arg);
  const [{ clients }, { apps: known }] = await Promise.all([call("grants"),
                                                           call("tools/agents_list")]);
  const listed = clients.filter((c) => c.source === "api_key" && c.mode !== "revoked");
  const apps = known.filter((app) => app.id !== null);
  const name = h("input", { type: "text", placeholder: w`laptop` });
  const app = h("select", {}, h("option", { value: "" }, w`No app: my own use`),
                apps.map((each) => h("option", { value: each.id }, each.name)));
  const minted = h("div", {});
  const appOf = (c) => apps.find((each) => each.id === c.vendor)?.name;
  paint(turn,
       h("h1", {}, w`API keys`),
       h("section", {},
         h("h2", {}, w`Your keys`),
         listed.length === 0 ? h("p", { class: "muted" }, w`No keys.`)
           : h("ul", {}, listed.map((c) => h("li", {}, h("b", {}, c.name),
             appOf(c) === undefined ? null : w` for ${appOf(c)}`, w` `,
             h("small", {}, w`Made ${when(c.first_seen)}; ${
               c.mode === "full" ? w`everything` : w`${c.scopes.length} scopes`}`),
             action(w`Turn off`, async () => {
               await call("grants/revoke", { client: c.client });
               say(w`Turned off ${c.name}.`);
               await redraw("keys");
             }, report, { class: "danger" }))))),
       h("section", {},
         h("h2", {}, w`New key`),
         h("p", { class: "muted" }, [w`A key does what a connected app may: everything but `,
           w`what needs you signed in here. Turn it off when you no longer use it.`]),
         field(w`Name`, name),
         field(w`For`, app, w`The app this key is for, if any: typically one that uses a key.`),
         action(w`Make the key`, async () => {
           const key = await call("keys", { name: name.value.trim(), scopes: [],
                                            ...app.value === "" ? {} : { app: app.value } });
           fill(minted, h("p", {}, w`Copy this key now. It is not shown again.`),
                h("p", { class: "secret" }, key.key));
         }, report),
         minted));
}

// -- Your computers -------------------------------------------------------------------

/** A device's system, in plain words. */
const SYSTEMS = Object.freeze({ macos: w`macOS`, windows: w`Windows`, linux: w`Linux` });

/**
 * Why a computer holds none of your rules, by where its protected install stands (the device's
 * report, `InstallState`): only a proven protected copy holds them.
 */
const INSTALL_SAID = Object.freeze({
  missing: w`Its protected copy of TinyAssets isn't installed: the desktop app offers it.`,
  tampered: w`Its protected copy of TinyAssets was changed after it was installed.`,
  unprotected: w`It lets any program of its user's reach into TinyAssets' runner (ptrace scope 0).`,
});

/**
 * Why a computer takes no runs, by its report's `confined` (`ConfinedState`): only one that
 * keeps each run to its own folders takes any (`device-confine.md`).
 */
const CONFINED_SAID = Object.freeze({
  seatbelt_missing: w`This Mac has no sandbox-exec, which keeps a run to its own folders.`,
  profile_failed: w`When TinyAssets started there, its check that a run stays in its own folders failed.`,
  launcher_missing: w`TinyAssets can't keep a run to its own folders on Linux yet.`,
  runner_outdated: w`Its TinyAssets is older than runs kept to their own folders: update it.`,
});

/**
 * The owner's paired computers and every pairing not yet claimed: those waiting for an answer,
 * and those approved that their computer has yet to claim, which the owner can withdraw. A
 * pairing is the desktop app's, and its code is shown here beside what it named itself, so the
 * owner pairs only the computer in front of them (RFC 8628 §5.4). `arg` is the code the
 * desktop app's link carries, which picks its pairing out.
 */
async function devices(arg = null) {
  const turn = turnOf("devices", arg);
  const { devices: paired, pairings: all } = await call("devices");
  const drawn = JSON.stringify([arg, paired, all]);
  const pairings = all.filter((p) => p.state === "pending");
  const approved = all.filter((p) => p.state === "approved");
  if (drawn === SETTLING.shown && turn === RENDER.turn) {
    // Read again and found as painted: nothing is painted over what the owner has open.
    waitAgain(paired);
    return;
  }
  paint(turn,
       h("h1", {}, w`Your computers`),
       h("p", { class: "muted" }, [w`A paired computer runs your agents with the apps and `,
         w`sign-ins on it, while it is on. A run there reaches your TinyAssets files, its `,
         w`engine's own folder, the folders you grant it in the TinyAssets app on that `,
         w`computer, and the network, and none of your other folders. Your rule `,
         w`files are among your TinyAssets files, so you and what runs there can edit them. `,
         w`Everything else works with none paired.`]),
       h("section", {},
         h("h2", {}, w`Waiting for you`),
         pairings.length === 0 ? h("p", { class: "muted" }, w`No computer is asking to pair.`)
           : h("ul", {}, pairings.map((p) => h("li", {},
             p.user_code === arg
               ? h("p", { class: "message good" }, [w`This is the code from the link you opened. `,
                   w`Pair it only if the computer in front of you shows it.`]) : null,
             w`A computer calling itself `, h("b", {}, p.name), [w` (${SYSTEMS[p.os] ?? p.os}) `,
               w`shows the code `], h("code", {}, p.user_code), w` `,
             h("small", {}, w`asked ${when(p.created_at)}`), w` `,
             // A pairing asked as a protected copy, by its key's fingerprint, which the owner
             // matches on that computer: any program there could ask with a key of its own
             // (`device-root-install.md` §12). The root-owned file that computer keeps it in
             // is the owner's to say, by its system: only one with such a file pairs a helper.
             p.fingerprint === null ? null : h("p", {}, [
               w`It asks as its protected copy of TinyAssets, with the key `,
               h("code", {}, p.fingerprint),
               w`. Pair it only if that computer shows the same key: in its TinyAssets window, `,
               w`or in `, h("code", {}, p.fingerprint_file),
               w` there, a file only its administrator can write.`,
               p.replaces === null ? null : [w` It replaces ${p.replaces}, whose key a program `,
                 w`on that computer could have copied; that key stops working when you pair `,
                 w`this.`]]),
             action(w`Pair it`, async () => {
               await call("devices/answer", { user_code: p.user_code, approve: true });
               // The list reads itself again until this computer is listed, on, and has said
               // what it installed (`SETTLE`).
               SETTLING.windows.push({ until: Date.now() + SETTLE.devicesForMs, name: p.name,
                                       device: null,
                                       before: new Set(paired.map((d) => d.device_id)) });
               say(w`Paired ${p.name}. It connects in a few seconds.`);
               await redraw("devices");
             }, report),
             action(w`Not mine`, async () => {
               await call("devices/answer", { user_code: p.user_code, approve: false });
               say(w`Refused ${p.name}.`);
               await redraw("devices");
             }, report, { class: "danger" }))))),
       approved.length === 0 ? null : h("section", {},
         h("h2", {}, w`Approved, not yet claimed`),
         h("ul", {}, approved.map((p) => h("li", {},
           w`You approved `, h("b", {}, p.name), [w` (${SYSTEMS[p.os] ?? p.os}) with the code `],
           h("code", {}, p.user_code), w` `, h("small", {}, w`asked ${when(p.created_at)}`),
           h("p", { class: "muted" }, [w`It pairs when that computer next asks. If it never `,
             w`will, withdraw it.`]),
           action(w`Withdraw`, async () => {
             await call("devices/answer", { user_code: p.user_code, approve: false });
             say(w`Withdrew ${p.name}'s pairing.`);
             await redraw("devices");
           }, report, { class: "danger" }))))),
       h("section", {},
         h("h2", {}, w`Paired`),
         paired.length === 0 ? h("p", { class: "muted" }, w`No computer is paired.`)
           : h("ul", {}, paired.map((d) => h("li", {},
             h("b", {}, d.name), w` (${SYSTEMS[d.os] ?? d.os}) `,
             h("small", {}, d.revoked_at !== null
               ? w`must pair again: your account was restored, which signed it out`
               : d.present ? w`on now`
                 : d.seen_at === null ? w`not seen yet`
                   : w`off now, last seen ${when(d.seen_at)}`), w` `,
             d.install === "proven" ? h("small", {}, w`Protected: your rules hold on it. `)
               : d.install !== null
                 ? h("small", {}, [INSTALL_SAID[d.install] ?? INSTALL_SAID.missing,
                                   w` So runs with rules or hooks go to your sandbox. `]) : null,
             d.confined !== null && d.confined !== "held"
               ? h("small", {}, [CONFINED_SAID[d.confined] ?? CONFINED_SAID.runner_outdated,
                                 w` So it takes no runs: they go to your sandbox. `]) : null,
             confirmed(w`Remove`, [w`Remove ${d.name}? What it is running now stops, and it `,
                         w`must pair again to come back.`], w`Remove it`, async () => {
               await call("devices/revoke", { device_id: d.device_id });
               say(w`Removed ${d.name}.`);
               await redraw("devices");
             }, report, { class: "danger" }))))));
  SETTLING.shown = drawn;
  waitAgain(paired);
}

// -- Your data ------------------------------------------------------------------------

async function data(arg) {
  const turn = turnOf("data", arg);
  const dir = arg ?? "/workspace";
  const [{ entries }, account] = await Promise.all([
    call("tools/file_list", { dir, limit: 200 }), call("account")]);
  const editor = h("div", {});
  const parent = dir.slice(0, dir.lastIndexOf("/")) || null;
  paint(turn,
       h("h1", {}, w`Your data`),
       h("section", {},
         h("h2", {}, w`Export`),
         h("p", {}, [w`You hold ${bytes(account.usage.chunk_bytes + account.usage.inline_bytes)} `,
           w`in ${account.usage.entries} files and folders.`]),
         h("p", { class: "muted" }, MISSING.export)),
       h("section", {},
         h("h2", {}, w`Files in `, factsShown([dir])),
         parent !== null && dir !== "/workspace"
           ? h("p", {}, h("a", { href: `#data/${encodeURIComponent(parent)}` }, w`Up a folder`)) : null,
         entries.length === 0 ? h("p", { class: "muted" }, w`Empty.`)
           : h("ul", {}, entries.map((entry) => h("li", {},
             entry.kind === "file"
               ? h("a", { href: "#", onclick: (event) => {
                   event.preventDefault();
                   edit(editor, entry.path, () => redraw("data", arg)).catch(report);
                 } }, entry.path.split("/").at(-1))
               : h("a", { href: `#data/${encodeURIComponent(entry.path)}` },
                   w`${entry.path.split("/").at(-1)}/`),
             h("small", {}, bytes(entry.size))))),
         editor));
}

// -- Past runs: newest first, a page at a time ---------------------------------------

/** A mail chain from one of its messages, oldest first, a page at a time, in `box`. */
async function chain(box, messageId, after = 0) {
  const { messages, more } = await call("mail/chain", { message_id: messageId, limit: 50,
                                                        after });
  fill(box, h("h2", {}, w`The mail`),
       h("ul", {}, messages.map((m) => h("li", {},
         h("b", {}, m.sender_id), w` ${m.body ?? w`(too long to show here)`} `,
         m.truncated ? h("span", { class: "muted" }, w`(cut here) `) : null,
         h("small", {}, when(m.created_at))))),
       more ? action(w`Read on`, () => chain(box, messageId, messages.at(-1).seq), report,
                     { class: "quiet" }) : null);
}

async function history(arg) {
  const turn = turnOf("history", arg);
  const before = arg === null ? undefined : Number(arg);
  const [{ runs, next }, { policy }] = await Promise.all([
    call("runs", before === undefined ? {} : { before }), call("policy")]);
  const mail = h("div", {});
  paint(turn,
       h("h1", {}, w`Past runs`),
       h("section", {},
         runs.length === 0 ? h("p", { class: "muted" }, w`No runs yet.`)
           : h("div", { class: "scroll" }, h("table", {},
             h("thead", {}, h("tr", {}, [w`Agent`, w`State`, w`Where`, w`Engine`, w`Started`,
                                         w`Ended`, w`Conversation`, w`Mail`]
               .map((t) => h("th", {}, t)))),
             h("tbody", {}, runs.map((run) => h("tr", {},
               h("td", {}, h("a", { href: `#agents/${encodeURIComponent(run.agent)}` },
                             run.agent)),
               h("td", {}, STATE_WORDS[run.state] ?? run.state,
                 run.code === null ? null : [w`: `, inWords(run.code)],
                 runMoves(run, run.agent, policy.places ?? {},
                          () => redraw("history", arg))),
               h("td", {}, placeWords(run), handOffWords(run)),
               h("td", {}, run.engine),
               h("td", {}, run.started_at === null ? w`—` : when(run.started_at)),
               h("td", {}, run.settled_at === null ? w`—` : when(run.settled_at)),
               h("td", {}, h("code", {}, run.conversation_id)),
               h("td", {}, run.mail === null ? w`—` : action(w`Read the mail`,
                 () => chain(mail, run.mail), report, { class: "quiet" }))))))),
         next === null ? null : h("p", {}, h("a", { href: `#history/${next}` }, w`Older runs`)),
         mail));
}

const SCREENS = Object.freeze({ home, agents, history, rooms, sources, apps, devices, keys,
                                data });

whenSignedOut(() => render());
window.addEventListener("hashchange", () => render());
render();
