/**
 * The owner's clock: now, in seconds since the epoch, as every owner row keeps its times and
 * the schedule compares them, and a call bounded in time. One module, so every module reads
 * the same time the same way.
 */
export function clock(): number {
  return clockMs() / 1000;
}

/**
 * The same now in whole milliseconds, for what keeps or compares milliseconds: Lifecycle's job
 * times, a manifest root's `at`, a credential's lease. Never `clock() * 1000`, which past 2³¹
 * seconds (2038) is often not the whole number it was.
 */
export function clockMs(): number {
  return Date.now();
}

/** The UTC day `ms` falls in, as `YYYY-MM-DD`: its ISO time's date part. */
export function utcDate(ms: number): string {
  return new Date(ms).toISOString().split("T")[0]!;
}

/** The UTC day `ms` falls in, as `YYYYMMDD`, as the owner's day rows key it. */
export function utcDay(ms: number): string {
  return utcDate(ms).replaceAll("-", "");
}

/** The start of `day` (`YYYYMMDD`, `utcDay`'s), UTC, in milliseconds. */
export function utcDayStartMs(day: string): number {
  return Date.parse(day.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"));
}

/**
 * When a bounded pass takes no more work (a lane's `until`, a restore's call): made only
 * `afterMs` from now and read only by `passed` and `leftMs`, so no caller builds or compares
 * one in a unit of its own.
 */
export class Deadline {
  readonly #at: number;

  private constructor(at: number) {
    this.#at = at;
  }

  static afterMs(ms: number): Deadline {
    return new Deadline(clockMs() + ms);
  }

  /** Whether the owner's clock has reached it. */
  passed(): boolean {
    return clockMs() >= this.#at;
  }

  /** The milliseconds left before it: 0 or less once passed. */
  leftMs(): number {
    return this.#at - clockMs();
  }
}

/**
 * `run`'s result if it settles within `ms`, else "late": how a pass bounds a row's outside
 * call. `run` is never cancelled, so a late caller keeps the row fenced (a mark, a state).
 */
export async function inTime<T>(run: Promise<T>, ms: number): Promise<T | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), Math.max(0, ms));
  });
  try {
    return await Promise.race([run, late]);
  } finally {
    clearTimeout(timer);
  }
}
