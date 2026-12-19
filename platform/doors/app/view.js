// The owner app's DOM helpers, the one place the app draws text (`guards/app-text.test.ts`).
// Every node is built with createElement and text nodes: the page's CSP closes the DOM's
// script sinks (Trusted Types with no policy), so no HTML string is ever parsed here.
//
// Safe by default (round 8, R8-1): the app's own words reach the page only as `w`'s literal
// parts. Every other value drawn as text, a string or a number, whoever wrote it, is data,
// and looks it: a framed chip (`bdi.data`, `app.css`) cut at `SHOWN`, its format characters,
// controls and line separators written out. Its `bdi` isolates its direction only; the
// chip is what marks it as not the app's words.

/** The words `w` made: frozen records, known by this module alone. */
const WORDS = new WeakSet();

/** `text` as the app's own words (`w`'s parts, and `eventShown`'s words, in this module). */
function own(text) {
  const words = Object.freeze({ text });
  WORDS.add(words);
  return words;
}

/**
 * The app's own words, as a tagged template, `` w`Saved.` ``: its literal parts are the words,
 * and each `${...}` is drawn as data (or as the element or words it is). The only way the app's
 * words reach the page; the guard holds every use of it to a tag.
 */
export function w(strings, ...values) {
  if (!Array.isArray(strings) || !Array.isArray(strings.raw)) {
    throw new TypeError("w is a template tag: w`...`");
  }
  return strings.flatMap((part, at) => [...part === "" ? [] : [own(part)],
                                       ...at < values.length ? [values[at]] : []]);
}

/** Attributes that hold no text a person reads; every other attribute is drawn as text. */
const NOT_TEXT = Object.freeze(["href", "type", "id", "rel", "target", "autocomplete",
                                "spellcheck", "aria-current", "role", "for", "name", "src"]);

/** First-strong isolate and its pop: Fluent's marks around a value no element can hold. */
const FSI = String.fromCodePoint(0x2068);
const PDI = String.fromCodePoint(0x2069);

/** Text where no element can isolate (an attribute, an option): words as they are, data apart. */
function plainText(value) {
  return [value].flat(Infinity)
    .filter((part) => part !== undefined && part !== null && part !== false && part !== "")
    .map((part) => WORDS.has(part) ? part.text : `${FSI}${cutText(String(part))}${PDI}`)
    .join("");
}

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
      // An input's own content and state, which the owner edits: never the app's words.
      el[key] = value;
    } else {
      el.setAttribute(key, value === true ? "" : NOT_TEXT.includes(key) ? String(value)
        : plainText(value));
    }
  }
  append(el, children);
  return el;
}

/** `text` with its format written out, cut at `SHOWN` with a `…`. */
function cutText(text) {
  const points = [...inert(text, DATA_STEERING)];
  return points.length > SHOWN ? `${points.slice(0, SHOWN).join("")}…` : points.join("");
}

/** A value drawn as data: a chip of its own (`bdi.data`), cut, its format written out. */
function data(value) {
  const bdi = document.createElement("bdi");
  bdi.className = "data";
  bdi.append(document.createTextNode(cutText(String(value))));
  return bdi;
}

/** Elements whose text is shown as plain text, never as elements (a select's option). */
const PLAIN = Object.freeze(["OPTION", "TEXTAREA", "TITLE"]);

function append(el, children) {
  const kept = children.flat(Infinity)
    .filter((child) => child !== undefined && child !== null && child !== false && child !== "");
  if (PLAIN.includes(String(el.tagName).toUpperCase())) {
    el.append(document.createTextNode(plainText(kept)));
    return;
  }
  for (const child of kept) {
    el.append(child instanceof Node ? child
      : WORDS.has(child) ? document.createTextNode(child.text) : data(child));
  }
}

/** Append `children` to `el`, drawn as `h` draws them. */
export function add(el, ...children) {
  append(el, children);
  return el;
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
// reads: these are those words, so a wording change ships with the app, not a runner. Any
// other event, or one whose facts are not of their shape, is shown as it came. The VM is
// untrusted (round 8, R8-1), so the words are the app's alone: what it wrote (a path, a name,
// a command) is the run's own data, its facts, shown after the words and apart from them
// (`frameLine`), never inside them.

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

/** The disk a run's scratch is on, by its place (`contract/src/sandbox.ts` `EnginePlace`). */
const SCRATCH_DISK = Object.freeze({ sandbox: "The sandbox's working disk",
                                     device: "This computer's disk" });

/**
 * What scratch went (`evicted`) and what could not (`uncleared`), on which disk; null unless
 * of its shape, one of them named.
 */
function scratchWords({ place, evicted, uncleared, freed_bytes, free_bytes, total_bytes }) {
  if (!Object.hasOwn(SCRATCH_DISK, place) || !texts(evicted) || !texts(uncleared)
      || evicted.length + uncleared.length === 0 || !whole(freed_bytes) || !whole(free_bytes)
      || !whole(total_bytes)) {
    return null;
  }
  const free = `${diskBytes(free_bytes)} of ${diskBytes(total_bytes)} free now`;
  const went = evicted.length === 0
    ? `${SCRATCH_DISK[place]} is running low (${free}).`
    : `${SCRATCH_DISK[place]} was running low, so old scratch was cleared (the agents in ` +
      `evicted; ${diskBytes(freed_bytes)} freed; ${free}). Scratch is a temporary cache: a ` +
      "cleared repository is cloned again when needed.";
  const stuck = uncleared.length === 0 ? ""
    : " The scratch of the agents in uncleared could not be cleared: it holds files the " +
      "runner may not remove, such as a folder another user owns, so it stays until they are " +
      "removed.";
  return `${went}${stuck} Your storage is unaffected.`;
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

/** A runner's refusal of a run, its words and its facts; null if not of its shape. */
function refusedShown({ type, code, path, paths, helper, sets, bytes, max_bytes }) {
  if (code === "project_env_refused" && typeof path === "string" && typeof helper === "string") {
    return { words: "project_env_refused: the file at path names a credential helper",
             facts: { type, code, path, helper } };
  }
  if (code === "project_env_refused" && typeof path === "string" && typeof sets === "string") {
    return { words: "project_env_refused: the file at path sets a variable (sets) a run's " +
      "environment never takes from the agent's files", facts: { type, code, path, sets } };
  }
  if (code === "instructions_shadowed" && typeof path === "string") {
    return { words: "instructions_shadowed: the engine would read the file at path instead of " +
      "the agent's AGENTS.md; move what it says into AGENTS.md and remove it",
             facts: { type, code, path } };
  }
  if (code === "engine_settings_refused" && typeof path === "string") {
    return { words: "engine_settings_refused: the file at path is the engine's own, which no " +
      "run loads beside the agent's definition (agent.json, AGENTS.md, skills, mcp.json, " +
      "hooks.json); move what it does there and remove it", facts: { type, code, path } };
  }
  if (code === "instructions_too_large" && texts(paths) && whole(bytes) && whole(max_bytes)) {
    return { words: `instructions_too_large: the files at paths hold ${
      bytes.toLocaleString("en-US")} bytes of instructions, and a run hands its engine ${
      max_bytes.toLocaleString("en-US")} at most (its record's limit, under the engine's or ` +
      "its model's own); shorten them, or move detail into skills",
             facts: { type, code, paths } };
  }
  // A computer's, when what it takes changed after its report placed the run there.
  if (code === "device_hooks_owed") {
    return { words: "device_hooks_owed: this run carries hooks (the agent's own, or your " +
      "rules on its tool calls), which your computer does not run yet; its next run goes where " +
      "they are held", facts: { type, code } };
  }
  if (code === "engine_not_installed") {
    return { words: "engine_not_installed: the run's engine is not installed on your computer; " +
      "its next run goes to a place that has it", facts: { type, code } };
  }
  if (code === "device_unconfined") {
    return { words: "device_unconfined: your computer can no longer keep a run to its own " +
      "folders, so it runs none; Your computers says why, and its next run goes elsewhere",
             facts: { type, code } };
  }
  if (code === "rules_altered") {
    return { words: "rules_altered: a file this run's rules or hooks are read from changed on " +
      "your computer while it ran, so it was stopped; the rules there are files you, and an " +
      "agent that can edit your files, can change", facts: { type, code } };
  }
  if (code === "skill_refused" && typeof path === "string") {
    return { words: "skill_refused: the skill at path names hooks in its frontmatter, which " +
      "its engine would run outside your rules, or its frontmatter can't be read; move its " +
      "hooks into the agent's hooks.json, or fix it", facts: { type, code, path } };
  }
  if (code === "agent_missing") {
    return { words: "agent_missing: your computer holds no definition of this agent yet; its " +
      "files had not synced there", facts: { type, code } };
  }
  return null;
}

/**
 * A runner's event as a person is shown it: the app's `words` for it (null for an event it
 * has none for), and its `facts`, the run's own data: the event as it came, or what of it the
 * words point at.
 */
export function eventShown(event) {
  const came = { words: null, facts: event };
  if (typeof event !== "object" || event === null || Array.isArray(event)) {
    return came;
  }
  const { type } = event;
  if (type === "ta.sync_ignore_unapplied") {
    const words = unappliedWords(event);
    return words === null ? came : { words, facts: { type, lines: event.lines,
      count: event.count, list_bytes_past: event.list_bytes_past } };
  }
  if (type === "ta.sync_unnamed" && event.count === 0 && Array.isArray(event.paths)
      && event.paths.length === 0) {
    return { words: "This sync found no file or folder name that cannot sync.",
             facts: { type, count: 0 } };
  }
  if (type === "ta.sync_unnamed" && whole(event.count) && event.count >= 1
      && texts(event.paths) && event.paths.length >= 1) {
    const paths = [...new Set(event.paths)].slice(0, Math.min(UNNAMED_SHOWN, event.count));
    return { words: unnamedWords(event.count, paths.length),
             facts: { type, count: event.count, paths } };
  }
  if (type === "ta.sync_collided" && whole(event.count) && event.count >= 1
      && Array.isArray(event.collided) && event.collided.length >= 1
      && event.collided.every((each) => typeof each?.path === "string"
                                        && typeof each.kept === "string")) {
    return { words: "This computer's disk holds these names as one (they differ only in " +
      "letter case or accents), so each path is not on this computer and the kept one beside " +
      "it is; your files keep both. Rename one to have both here.",
             facts: { type, count: event.count, collided: event.collided
               .map((each) => ({ path: each.path, kept: each.kept })) } };
  }
  if (type === "ta.sync_unremoved" && whole(event.count) && event.count >= 1
      && texts(event.paths) && event.paths.length >= 1) {
    return { words: "Where this run ran, the sync tried to remove these paths and may not: each " +
      "holds something it may not remove, such as a folder a run made read-only (Go's module " +
      "cache makes its folders so), and it never changes a mode to force it. Each stays there " +
      "as it was and the run went on. A conversation resumed from one goes on from it while " +
      "neither your files nor another copy of it on that computer holds a newer version; once " +
      "one does, its resume fails, saying so, until that folder is writable. To let one go, " +
      "make it writable and delete it there.",
             facts: { type, count: event.count, paths: event.paths } };
  }
  if (type === "ta.sync_unwritten" && whole(event.count) && event.count >= 1
      && texts(event.paths) && event.paths.length >= 1) {
    return { words: "Where this run ran, the sync tried to write these paths and may not: a " +
      "folder on the way is one it may not write, such as a folder a run made read-only (Go's " +
      "module cache makes its folders so), and it never changes a mode to force it. What is " +
      "there stays as it was and the run went on; it is never sent over your newer version, " +
      "and a change made to it there goes to your files beside yours. Once that folder is " +
      "writable, a later sync puts your files there.",
             facts: { type, count: event.count, paths: event.paths } };
  }
  if (type === "ta.sync_ignore_slow" && whole(event.match_ms)) {
    return { words: `Matching /workspace/.ta/sync-ignore took ${
      Math.round(event.match_ms / 1000)} s of this sync; its lines with * or ? cost the most.`,
             facts: { type, match_ms: event.match_ms } };
  }
  if (type === "ta.scratch_cleared") {
    const words = scratchWords(event);
    return words === null ? came
      : { words, facts: { type, evicted: event.evicted, uncleared: event.uncleared } };
  }
  if (type === "ta.disk_low") {
    const words = diskLowWords(event);
    return words === null ? came : { words, facts: { type } };
  }
  if (type === "ta.refused") {
    return refusedShown(event) ?? came;
  }
  if (type === "ta.sync_refused" && Object.hasOwn(REFUSED, event.code)
      && typeof event.path === "string") {
    return { words: `Not synced: the file at path ${REFUSED[event.code]}.`,
             facts: { type, path: event.path } };
  }
  if (type === "ta.sync_skipped" && whole(event.files) && Array.isArray(event.skipped)
      && event.skipped.every((each) => Object.hasOwn(SKIPPED, each?.code)
                                       && typeof each.path === "string")) {
    const codes = [...new Set(event.skipped.map((each) => each.code))].sort();
    return { words: `Not sent this sync, by the code beside each path: ${
      codes.map((code) => `${code}, ${SKIPPED[code]}`).join("; ")}.`,
             facts: { type, files: event.files, skipped: event.skipped
               .map((each) => ({ path: each.path, code: each.code })) } };
  }
  if (type === "ta.quit") {
    return { words: "TinyAssets quit on this computer: this run stops here.", facts: { type } };
  }
  if (type === "ta.cli_refused" && event.code === "runner_type") {
    return { words: "A CLI's line may not carry the runner's own event type (ta.…).",
             facts: { type, text: event.text } };
  }
  return came;
}

/** The most of any value or of a line's facts shown; the app's words are always shown whole. */
const SHOWN = 600;

/** Format characters (the bidi controls among them), controls and line separators. */
const STEERING = /[\p{Cf}\p{Cc}\p{Zl}\p{Zp}]/gu;
/** As `STEERING`, but a tab and a line break, which data such as a file's text keeps. */
const DATA_STEERING = /[\p{Cf}\p{Zl}\p{Zp}]|(?![\t\n])\p{Cc}/gu;

/** The most combining marks on one letter drawn as marks; past it each is written out. */
const MARKS_KEPT = 4;
/** A run of combining marks longer than `MARKS_KEPT`, which would paint a stack over lines. */
const MARK_STACK = new RegExp(`(\\p{M}{${MARKS_KEPT}})(\\p{M}+)`, "gu");

/** A code point written out as its escape. */
function escaped(point) {
  const hex = point.codePointAt(0).toString(16);
  return hex.length <= 4 ? `\\u${hex.padStart(4, "0")}` : `\\u{${hex}}`;
}

/**
 * `text` inert: each code point `steering` matches written out as its escape, and each
 * combining mark past `MARKS_KEPT` on one letter too, so nothing tall is painted at all.
 */
function inert(text, steering = STEERING) {
  return text.replace(steering, escaped)
    .replace(MARK_STACK, (_, kept, rest) => `${kept}${[...rest].map(escaped).join("")}`);
}

/**
 * Text the run or its VM wrote (a frame's facts, a run's error), as the app shows it after
 * its own words: each part in its own isolated, clipped element (`bdi.fact`, `app.css`),
 * every format character written out, all cut together at `SHOWN`, a `…` ending the
 * last shown whenever any of it is left out. So nothing the VM wrote can reorder, restyle,
 * paint over or push out the app's words (round 8, R8-1).
 */
export function factsShown(parts) {
  const all = parts.map((each) => [...inert(each)]);
  let left = SHOWN;
  const shown = [];
  for (const [at, part] of all.entries()) {
    const rest = part.length >= left;
    const more = part.length > left || (rest && at < all.length - 1);
    const fact = document.createElement("bdi");
    fact.className = "fact";
    fact.append(document.createTextNode(`${part.slice(0, left).join("")}${more ? "…" : ""}`));
    shown.push(fact);
    if (rest) {
      break;
    }
    left -= part.length;
  }
  return shown;
}

/** A run's frame as its line in the app: its kind, the app's words whole, then its facts. */
export function frameLine(frame) {
  const { words, facts } = eventShown(frame.event);
  const parts = typeof facts === "object" && facts !== null && !Array.isArray(facts)
    ? Object.entries(facts).map(([key, value]) => `${key}: ${String(JSON.stringify(value))}`)
    : [typeof facts === "string" ? facts : String(JSON.stringify(facts) ?? "")];
  // The words are `eventShown`'s own, from its closed tables and safe integers alone.
  return h("div", { class: "frame" }, h("b", {}, frame.kind ?? "event"),
           words === null ? null : h("span", { class: "words" }, own(words)),
           factsShown(parts));
}
