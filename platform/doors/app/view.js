// The owner app's DOM helpers. Every node is built with createElement and text nodes: the
// page's CSP closes the DOM's script sinks (Trusted Types with no policy), so no HTML string
// is ever parsed here.

/** An element with its properties and children; `on<event>` props are listeners. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (key.startsWith("on") && typeof value === "function") {
      el.addEventListener(key.slice(2), value);
    } else if (key === "class") {
      el.className = value;
    } else if (["value", "checked", "disabled", "selected"].includes(key)) {
      el[key] = value;
    } else {
      el.setAttribute(key, value === true ? "" : String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) {
      continue;
    }
    el.append(child instanceof Node ? child : String(child));
  }
}

/** Replace `el`'s children. */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/** A time in seconds since the epoch, in the viewer's own words. */
export function when(seconds) {
  if (typeof seconds !== "number") {
    return "";
  }
  return new Date(seconds * 1000).toLocaleString();
}

/** Bytes, in plain units. */
export function bytes(n) {
  if (typeof n !== "number") {
    return "";
  }
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let value = n;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return unit === 0 ? `${value} bytes` : `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** A labelled field: the label wraps its input. */
export function field(label, input, hint) {
  return h("label", { class: "field" }, h("span", {}, label), input,
           hint ? h("small", {}, hint) : null);
}

/** A button that runs `act`, disabled while it runs, its failure shown by `report`. */
export function action(text, act, report, props = {}) {
  const button = h("button", { type: "button", ...props }, text);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await act();
    } catch (error) {
      report(error);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

/**
 * A button for what cannot be undone: it asks `question` first, and its `sure` button runs
 * `act` (`props` its).
 */
export function confirmed(text, question, sure, act, report, props = {}) {
  const box = h("div", { class: "row" });
  fill(box, action(text, async () => fill(box, h("span", {}, question),
                                          action(sure, act, report, props)),
                   report, { class: "quiet" }));
  return box;
}

// -- the runner's events, in words ----------------------------------------------------
// The sandbox's runner sends its own events as codes and facts, never the words a person
// reads: these are those words, so a wording change ships with the
// app, not a runner. Each event is shown with its words in their place; any other event, or
// one whose facts are not of their shape, as it came. The VM is untrusted (round 8, R8-1), so
// the words are the app's alone: what it wrote (a path, a name, a command) stays in its own
// field beside them, the run's own data, never inside them.

/** Why the sync agent skipped or refused a file, by its code. */
const SKIPPED = Object.freeze({
  changed: "changed while syncing; the next sync sends it",
  gone: "gone before it was sent",
  held_back: "held back by a sync-ignore line: your files keep the version they have",
});
const REFUSED = Object.freeze({ secret_bytes: "holds a secret's bytes" });

function whole(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function texts(value) {
  return Array.isArray(value) && value.every((each) => typeof each === "string");
}

/** Bytes as a person reads them, decimal (as storage is sold), as the disk's notices say. */
function diskBytes(n) {
  const gb = n / 1e9;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`;
}

function unappliedWords(event) {
  const { lines, list_bytes_past: past, automaton_states: states, list_bytes: max } = event;
  if (!Array.isArray(lines) || !whole(past) || !whole(states) || !whole(max)) {
    return null;
  }
  const over = lines.filter((each) => each?.reason === "states").length;
  const said = [
    over === 0 ? null : `${over} line${over === 1 ? "" : "s"} past the ${
      states.toLocaleString("en")} automaton states the lines with *, ? or [ ] ` +
      "may take together",
    past === 0 && lines.every((each) => each?.reason !== "bytes") ? null
      : `the list past its ${max.toLocaleString("en")} bytes (${
        past.toLocaleString("en")} more bytes)`,
  ].filter((each) => each !== null);
  return `In /workspace/.ta/sync-ignore, ${said.join(", and ")} ${
    said.length === 1 && over === 1 ? "is" : "are"} not applied, in file ` +
    "order: the files they name go on syncing.";
}

/** The most of a sync's unnamed paths an event shows. */
const UNNAMED_SHOWN = 5;

function unnamedWords(count, shown) {
  const one = count === 1;
  return `${count} file${one ? "" : "s"} or folder${one ? "" : "s"} in your sandbox ${
    one ? "has a name" : "have names"} that ${one ? "is" : "are"} not UTF-8, so ${
    one ? "it does" : "they do"} not sync to your files; ${shown === count
      ? `the paths name ${one ? "it" : "them"}` : `the paths name ${shown} of them`}. Rename ${
    one ? "it" : "them"} to sync ${one ? "it" : "them"}.`;
}

function scratchWords({ evicted, freed_bytes, free_bytes, total_bytes }) {
  if (!texts(evicted) || !whole(freed_bytes) || !whole(free_bytes) || !whole(total_bytes)) {
    return null;
  }
  return "The sandbox's working disk was running low, so old scratch was cleared (the " +
    `agents in evicted; ${diskBytes(freed_bytes)} freed; ${diskBytes(free_bytes)} of ${
    diskBytes(total_bytes)} free now). Scratch is a temporary cache: a cleared repository ` +
    "is cloned again when needed. Your storage is unaffected.";
}

function diskLowWords({ store_bytes, free_bytes, total_bytes }) {
  if (!whole(store_bytes) || !whole(free_bytes) || !whole(total_bytes)) {
    return null;
  }
  return `The sandbox's working disk is nearly full (${diskBytes(free_bytes)} of ${
    diskBytes(total_bytes)} free), with old scratch and the session copies your files already ` +
    `hold cleared; the engines' sessions left here take ${diskBytes(store_bytes)}. A run may ` +
    "stop for lack of room until some of its agent's scratch is cleared. The working disk is " +
    "the same on every plan.";
}

/** A runner's refusal of a run, its facts beside its words; null if not of its shape. */
function refusedShown({ code, path, paths, helper, sets, bytes, max_bytes }) {
  if (code === "project_env_refused" && typeof path === "string" && typeof helper === "string") {
    return { code, path, helper,
             reason: "project_env_refused: the file at path names a credential helper" };
  }
  if (code === "project_env_refused" && typeof path === "string" && typeof sets === "string") {
    return { code, path, sets, reason: "project_env_refused: the file at path sets a variable " +
      "(sets) a run's environment never takes from the agent's files" };
  }
  if (code === "instructions_shadowed" && typeof path === "string") {
    return { code, path, reason: "instructions_shadowed: the engine would read the file at " +
      "path instead of the agent's AGENTS.md; move what it says into AGENTS.md and remove it" };
  }
  if (code === "engine_settings_refused" && typeof path === "string") {
    return { code, path, reason: "engine_settings_refused: the file at path is the engine's " +
      "own, which no run loads beside the agent's definition (agent.json, AGENTS.md, skills, " +
      "mcp.json, hooks.json); move what it does there and remove it" };
  }
  if (code === "instructions_too_large" && texts(paths) && whole(bytes) && whole(max_bytes)) {
    return { code, paths, reason: `instructions_too_large: the files at paths hold ${
      bytes.toLocaleString("en-US")} bytes of instructions, and the engine reads ${
      max_bytes.toLocaleString("en-US")}; shorten them, or move detail into skills` };
  }
  return null;
}

/** A runner's event as a person is shown it: its words in their place. */
export function eventShown(event) {
  if (typeof event !== "object" || event === null || Array.isArray(event)) {
    return event;
  }
  const { type } = event;
  if (type === "ta.sync_ignore_unapplied") {
    const message = unappliedWords(event);
    return message === null ? event : { type, lines: event.lines, count: event.count,
                                        list_bytes_past: event.list_bytes_past, message };
  }
  if (type === "ta.sync_unnamed" && whole(event.count) && texts(event.paths)) {
    const paths = [...new Set(event.paths)].slice(0, Math.min(UNNAMED_SHOWN, event.count));
    return { type, paths, count: event.count, message: unnamedWords(event.count, paths.length) };
  }
  if (type === "ta.sync_ignore_slow" && whole(event.match_ms)) {
    return { type, match_ms: event.match_ms, message: `Matching /workspace/.ta/sync-ignore took ${
      Math.round(event.match_ms / 1000)} s of this sync; its lines with * or ? cost the most.` };
  }
  if (type === "ta.scratch_cleared") {
    const text = scratchWords(event);
    return text === null ? event : { type, evicted: event.evicted, text };
  }
  if (type === "ta.disk_low") {
    const text = diskLowWords(event);
    return text === null ? event : { type, text };
  }
  if (type === "ta.refused") {
    const shown = refusedShown(event);
    return shown === null ? event : { type, ...shown };
  }
  if (type === "ta.sync_refused" && Object.hasOwn(REFUSED, event.code)) {
    return { type, path: event.path, reason: REFUSED[event.code] };
  }
  if (type === "ta.sync_skipped" && Array.isArray(event.skipped)
      && event.skipped.every((each) => Object.hasOwn(SKIPPED, each?.code))) {
    return { type, files: event.files,
             skipped: event.skipped.map((each) => ({ path: each.path,
                                                    reason: SKIPPED[each.code] })) };
  }
  if (type === "ta.cli_refused" && event.code === "runner_type") {
    return { type, text: event.text,
             reason: "a CLI's line may not carry the runner's own event type (ta.…)" };
  }
  return event;
}
