// A probe's temporary folder, gone when its process ends, however it ends: at its exit
// (`process.exit`, the end of its work, or an uncaught throw) and at SIGINT, SIGTERM or SIGHUP,
// after which the signal is raised again, so the process still ends as it would have. A probe
// that only removed its folder at the end of its work left it behind at every failure or
// interruption, and one that never removed it left a ~400 MB copy of the pinned CLI a run
// (`claude-fake.mjs` `pinned`): together they filled a shared host's disk.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const made = new Set();
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];
let armed = false;

function removeAll() {
  for (const dir of made) {
    rmSync(dir, { recursive: true, force: true });
  }
  made.clear();
}

function onSignal(signal) {
  removeAll();
  for (const each of SIGNALS) {
    process.removeListener(each, onSignal);
  }
  process.kill(process.pid, signal);
}

/** A new folder under the system's temporary folder, `<prefix>XXXXXX`, removed at the end. */
export function temporaryFolder(prefix) {
  if (!armed) {
    armed = true;
    process.once("exit", removeAll);
    for (const signal of SIGNALS) {
      process.on(signal, onSignal);
    }
  }
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.add(dir);
  return dir;
}

/**
 * Every folder `temporaryFolder` made, removed now: a test's `afterAll`, where its worker may
 * be stopped without an exit.
 */
export function removeTemporaryFolders() {
  removeAll();
}
