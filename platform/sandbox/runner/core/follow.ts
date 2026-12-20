/**
 * An engine's CLI's stdout as a file the runner follows, at every place a CLI runs
 * (`docs/decisions/untangle-2026-11/cli-stdout-file.md`). Node writes its stdout to a file
 * synchronously and to a pipe asynchronously on POSIX, so a CLI that ends by `process.exit`
 * (Gemini's) drops what a pipe had no room for, while a file holds every byte it wrote. The
 * runner reads the file on the frames' cadence (`FLUSH_MS`), from one position, each whole
 * line as it comes, and the rest once the CLI has closed.
 */
import type { SpawnOptions } from "node:child_process";
import { closeSync, constants, openSync, readSync, rmSync } from "node:fs";
import { dirname } from "node:path";

import { FLUSH_MS } from "./frames";
import { safeDirs } from "./fsafe";
import type { Layout } from "./layout";
import { type Bounded, spawnBounded } from "./spawn";

/** One read's most: a read that fills it is followed by another at once, to the file's end. */
const READ_BYTES = 64 * 1024;

/**
 * Where the CLI of the run (or the probe's turn) named `name` writes its stdout: the
 * runner's own state, outside the owner's files (so never synced) and outside every run's
 * reach (its CLI writes it by the descriptor it is handed).
 */
export function stdoutOf(layout: Pick<Layout, "state">, name: string): string {
  return `${layout.state}/stdout/${name}`;
}

/** A file followed (`follow`). */
export interface Followed {
  /** The rest read, the last line handed on even with no newline, the file closed. */
  end(): void;
}

/**
 * The file at `path`, made before its writer starts, followed: read from one position on
 * `FLUSH_MS`, each line handed to `line` once its newline is read, decoded only then, its
 * `\r` before the newline dropped.
 */
export function follow(path: string, line: (text: string) => void): Followed {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  let at = 0;
  let pending: Buffer[] = [];
  const hand = (bytes: Buffer) => {
    const text = bytes.toString("utf8");
    line(text.endsWith("\r") ? text.slice(0, -1) : text);
  };
  const read = () => {
    for (;;) {
      const room = Buffer.allocUnsafe(READ_BYTES);
      const got = readSync(fd, room, 0, READ_BYTES, at);
      if (got === 0) {
        return;
      }
      at += got;
      const piece = room.subarray(0, got);
      let start = 0;
      for (let end = piece.indexOf("\n"); end !== -1; end = piece.indexOf("\n", start)) {
        hand(Buffer.concat([...pending, piece.subarray(start, end)]));
        pending = [];
        start = end + 1;
      }
      if (start < got) {
        pending.push(piece.subarray(start));
      }
    }
  };
  const timer = setInterval(read, FLUSH_MS);
  return {
    end() {
      clearInterval(timer);
      try {
        read();
        if (pending.length > 0) {
          hand(Buffer.concat(pending));
          pending = [];
        }
      } finally {
        closeSync(fd);
      }
    },
  };
}

/**
 * `argv` started as `spawnBounded` starts it, its stdout the file `out`, made fresh (one a
 * runner that died left there removed first) and followed (`follow`), its stderr a pipe. Its
 * `exit` comes once it closed (exited, its stdin and stderr closed), its file read to the end
 * and removed: every line it wrote has been handed to `line` by then.
 */
export function spawnFollowed(argv: readonly string[],
                              opts: Omit<SpawnOptions, "stdio"> & { stdin: "ignore" | "pipe" },
                              ms: number, out: string, line: (text: string) => void): Bounded {
  rmSync(out, { force: true });
  safeDirs("/", dirname(out), 0o700);
  const fd = openSync(out, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL
                      | constants.O_NOFOLLOW, 0o600);
  const { stdin, ...rest } = opts;
  let followed: Followed;
  let cli: Bounded;
  try {
    followed = follow(out, line);
    try {
      cli = spawnBounded(argv, { ...rest, stdio: [stdin, fd, "pipe"] }, ms);
    } catch (error) {
      followed.end();
      throw error;
    }
  } catch (error) {
    rmSync(out, { force: true });
    throw error;
  } finally {
    closeSync(fd);
  }
  return {
    child: cli.child,
    stop: cli.stop,
    exit: cli.exit.finally(() => {
      try {
        followed.end();
      } finally {
        rmSync(out, { force: true });
      }
    }),
  };
}
