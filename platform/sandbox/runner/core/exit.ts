/**
 * How each of our Node commands ends (`runner-exit-drained.md`): with its code, once what it
 * wrote to stdout and stderr is written. On Linux and macOS a write to a pipe or a socket is
 * asynchronous (Node's "A note on process I/O"), and `process.exit` drops what the reader had
 * not yet taken, so an answer past its pipe's buffer lost its tail.
 */

/**
 * Exits with `code` once every write before this call to stdout and stderr is done: a `""`
 * written to each, whose callback Node calls after the writes before it. A write that failed
 * (its reader gone) exits 1 where `code` was 0, never a success whose answer was lost.
 * `process.exit` still ends the command, so a handle it left open never keeps it alive.
 */
export function exitDrained(code: number): void {
  let left = 2;
  let failed = false;
  for (const stream of [process.stdout, process.stderr]) {
    stream.write("", (error) => {
      failed ||= error !== undefined && error !== null;
      left -= 1;
      if (left === 0) {
        process.exit(failed && code === 0 ? 1 : code);
      }
    });
  }
}
