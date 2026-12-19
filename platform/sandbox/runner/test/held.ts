/**
 * A FIFO a test's hook holds open (`exec 3>"$HELD"`, it and its child) and says `started` on: a
 * hook's tests wait on it, never on a time, for the hook's start and for its whole tree's end.
 */
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";

/** `fifo` made, and read: when it is first written, and its text once every holder is gone. */
export function held(fifo: string): { started: Promise<unknown>; ended: Promise<string> } {
  execFileSync("mkfifo", [fifo]);
  const stream = createReadStream(fifo, "utf8");
  const started = new Promise((resolve) => stream.once("data", resolve));
  const ended = new Promise<string>((resolve, reject) => {
    let text = "";
    stream.on("data", (chunk) => {
      text += String(chunk);
    });
    stream.on("end", () => resolve(text));
    stream.on("error", reject);
  });
  return { started, ended };
}

/**
 * A hook's body that waits until it is stopped, once it read its input whole (the dispatcher
 * writes it once it has told its watcher of the hook), holding `$HELD` open, it and its child.
 */
export const WAITS = 'cat > /dev/null; exec 3>"$HELD"; echo started >&3; sleep 1000 & wait';
