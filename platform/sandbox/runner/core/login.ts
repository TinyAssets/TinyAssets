/**
 * The vendor's own sign-in, as data (ADR-039 decision 2.20, ADR-034): each record's
 * `cli.login` names the command (`argv`, `{bin}` filled), what of its output
 * the owner sees (`url_pattern`, `code_pattern`: each pattern's first group, and nothing else
 * of the output, then held to the record's pinned page, `signinShape`), whether it takes a
 * pasted code on its stdin (`accepts_code`), and how it is known done (its exit, or
 * `state_checks` met when `complete_on_state`). Every login runs on a terminal of its own, by
 * its system's `script` (`onTerminal`). No vendor's name is in this module; the sandbox's
 * runner and a device's (`desktop/runner/signin.ts`) each drive one by it.
 *
 * What is relayed is the vendor's own prompt, a URL to open in the owner's browser or a code
 * to type there, never a token: a value holding a secret file's atom, or credential-shaped
 * (`credentialLike`, checked again on the trusted side), is refused, and the sign-in ends.
 */
import { SIGNIN_PASTE_MAX } from "../../../contract/src/limits";
import type { LoginSpec } from "../../../sources/src/schema";
import { credentialLike } from "../../../sources/src/signin";

import { heldSecret } from "./guards";

/** What a login's output showed the owner so far. */
export interface Prompt {
  readonly url: string | null;
  readonly code: string | null;
}

/** A terminal's escape sequences and carriage returns taken out of its text. */
export function plain(text: string): string {
  // CSI and OSC sequences, then any lone escape and its next character; carriage returns.
  return text.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b./g, "").replace(/\r/g, "");
}

/** The record's patterns' first groups in `text`, as far as each has matched. */
export function prompted(login: LoginSpec, text: string, before: Prompt): Prompt {
  const first = (pattern: string | undefined): string | null =>
    pattern === undefined ? null : new RegExp(pattern).exec(text)?.[1] ?? null;
  return { url: before.url ?? first(login.url_pattern),
           code: before.code ?? first(login.code_pattern) };
}

/**
 * Whether `value` may not be relayed: it holds a secret file's atom (`atoms`, from the
 * engines' stores, which only the VM holds) or is credential-shaped (`credentialLike`).
 */
export function credentialShaped(value: string, atoms: readonly string[]): boolean {
  return heldSecret(value, atoms) !== null || credentialLike(value);
}

/** The login's argv: `{bin}` the engine's binary. */
export function loginArgv(login: LoginSpec, bin: string): string[] {
  return login.argv.map((arg) => arg.replaceAll("{bin}", bin));
}

/** One argument for a POSIX shell, single-quoted. */
function quoted(arg: string): string {
  return `'${arg.replaceAll("'", "'\\''")}'`;
}

/**
 * How each system's `script` runs a command on a terminal of its own, its typescript
 * discarded: util-linux's (the sandbox's, a Linux device's) takes the command as one shell
 * line, its exit the command's (`-e`), each write flushed (`-f`); BSD's (macOS's) takes the
 * file, then the command's own argv. macOS's refuses a stdin that is a socket
 * (`tcgetattr/ioctl: Operation not supported on socket`, the package check's step 8), and a
 * Node child's piped stdin is a socketpair there, so `cat` hands it the stdin over a pipe of
 * the shell's own, the command's argv passed whole as the shell's arguments; once `script`
 * ends, its `cat` is ended too (a pipeline waits for both), and the shell exits as `script`
 * did. Every process of either is in the group its runner starts and stops
 * (`spawnBounded`). A device's system names its own (`desktop/install/system.ts`).
 */
const TERMINALS = Object.freeze({
  "util-linux": (argv: readonly string[]) =>
    ["script", "-qfec", argv.map(quoted).join(" "), "/dev/null"],
  bsd: (argv: readonly string[]) =>
    ["/bin/sh", "-c", "/bin/cat | { /usr/bin/script -q /dev/null \"$@\"; s=$?; " +
     "/usr/bin/pkill -PIPE -P $$ -x cat; exit $s; }", "sh", ...argv],
});
export type Terminal = keyof typeof TERMINALS;

/** A command run on a terminal of its own (every sign-in: some CLIs prompt only on one). */
export function onTerminal(argv: readonly string[], terminal: Terminal): string[] {
  return TERMINALS[terminal](argv);
}

/**
 * The line a pasted code is written to the CLI's stdin as, or null when it is dropped: only a
 * sign-in that takes one (`accepts_code`), its prompt shown, gets one, a single line of at
 * most `SIGNIN_PASTE_MAX` characters, never empty. It is written nowhere else.
 */
export function pastedLine(login: LoginSpec, shown: Prompt, pasted: string): string | null {
  const code = pasted.trim();
  return login.accepts_code !== true || (shown.url === null && shown.code === null)
    || code === "" || code.length > SIGNIN_PASTE_MAX || /[\r\n]/.test(code) ? null
    : `${code}\n`;
}

/** A dotted path's value in a parsed JSON document, or undefined. */
function at(document: unknown, dotted: string): unknown {
  let value = document;
  for (const key of dotted.split(".")) {
    if (typeof value !== "object" || value === null || !(key in value)) {
      return undefined;
    }
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/**
 * Whether the record's `state_checks` hold for files read by `read` (a path with `{home}`
 * filled; null when absent): each file present as JSON with every named field a non-empty
 * value. No checks, false.
 */
export function statesHold(login: LoginSpec, read: (path: string) => string | null): boolean {
  const checks = login.state_checks;
  if (checks === undefined || checks.length === 0) {
    return false;
  }
  return checks.every((check) => {
    const text = read(check.path);
    if (text === null) {
      return false;
    }
    try {
      const document: unknown = JSON.parse(text);
      return check.present.every((field) => {
        const value = at(document, field);
        return value !== undefined && value !== null && value !== "";
      });
    } catch {
      return false;
    }
  });
}
