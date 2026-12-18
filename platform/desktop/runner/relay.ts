/**
 * The pipe between the protected install's helper and the runner it starts (fd 3, the
 * runner's alone: it closes at every exec, which the runner checks at its start, `helped.ts`),
 * one JSON object a line (`docs/decisions/untangle-2026-11/device-root-install.md` §7). The
 * helper holds the device's key and its link; the runner holds neither. Each of the runner's
 * calls to the doors goes up the pipe with `KEY_STAND_IN` where the key goes, and the helper
 * sends it on with the key put in, only if it is one of the device's own calls (`helper.ts`
 * `deviceCall`), so no process of the user's ever reads the key.
 *
 * - down: `open` first (with the owner's runs at once, null for off, and the folders they
 *   granted, none empty), then the link's `frame`s and `link` states, the owner's runs at once
 *   as they set it again (`capacity`), the folders as they grant or withdraw one (`folders`),
 *   the owner's asks of a sign-in here (`SigninAsk`: `login`, `code`, `cancel-login`,
 *   `logout`), each call's answer (`head`, its body's `chunk`s, `end`; or `fail`), and at the
 *   end `stop`, its runs ended, then its exit (`stop.ts` `exitStopped`), each of its calls
 *   still answered until then;
 * - up: `ready` once the runner is open, `reattach`, how many runs it holds at each launch and
 *   each end (`runs`), each engine as the window shows it (`engines`) once open and at each
 *   sign-in's or sign-out's end, each report of one (`signin`), and each `fetch`.
 */
import type { Readable } from "node:stream";

import type { InstallState } from "../../contract/src/device.ts";
import type { Fetch } from "../../sandbox/runner/core/send.ts";

import type { SigninAsk, Told } from "./device.ts";
import type { Frame, LinkState } from "./link.ts";

/** What the runner puts where the device's key goes; the helper puts the key in its place. */
export const KEY_STAND_IN = "ta_key_held_by_the_helper";

/** What the helper says down the pipe. */
export type Down =
  | { readonly type: "open"; readonly claimed_at: number; readonly install: InstallState;
      readonly engines: string; readonly capacity: number | null;
      readonly folders: readonly string[] }
  | { readonly type: "capacity"; readonly capacity: number | null }
  | { readonly type: "folders"; readonly folders: readonly string[] }
  | { readonly type: "stop" }
  | SigninAsk
  | { readonly type: "frame"; readonly frame: Frame }
  | { readonly type: "link"; readonly state: LinkState }
  | { readonly type: "head"; readonly id: number; readonly status: number;
      readonly headers: readonly (readonly [string, string])[] }
  | { readonly type: "chunk"; readonly id: number; readonly data: string }
  | { readonly type: "end"; readonly id: number }
  | { readonly type: "fail"; readonly id: number; readonly said: string };

/** A call the runner asks the helper to send: its body whole, in base64. */
export interface Call {
  readonly type: "fetch";
  readonly id: number;
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | null;
  readonly redirect: NonNullable<RequestInit["redirect"]>;
}

/** What the runner says up the pipe. */
export type Up =
  | { readonly type: "ready" }
  | { readonly type: "reattach" }
  | { readonly type: "runs"; readonly live: number }
  | Told
  | Call;

/** Each whole line of `stream`, parsed, to `heard`; a line that is not JSON ends it. */
export function lines(stream: Readable, heard: (message: unknown) => void): void {
  let buffered = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    buffered += chunk;
    for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
      const line = buffered.slice(0, at);
      buffered = buffered.slice(at + 1);
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        stream.destroy();
        return;
      }
      heard(message);
    }
  });
}

/** Statuses whose answer has no body (Fetch: a null body status). */
const NO_BODY = new Set([101, 103, 204, 205, 304]);

/**
 * The runner's `fetch` by the helper: each call sent up by `send`, its answer read from what
 * `down` is handed, its body as it comes.
 */
export function relayedFetch(send: (up: Up) => void):
    { readonly fetch: Fetch; down(message: Down): void } {
  let next = 0;
  const open = new Map<number, {
    readonly resolve: (answer: Response) => void;
    readonly reject: (error: Error) => void;
    body: ReadableStreamDefaultController<Uint8Array> | null;
  }>();
  return {
    fetch: async (url, init) => {
      const id = next++;
      const body = init.body === undefined || init.body === null ? null
        : Buffer.from(await new Response(init.body).arrayBuffer()).toString("base64");
      return new Promise<Response>((resolve, reject) => {
        open.set(id, { resolve, reject, body: null });
        send({ type: "fetch", id, url, method: init.method ?? "GET",
               headers: Object.fromEntries(new Headers(init.headers).entries()), body,
               redirect: init.redirect ?? "follow" });
      });
    },
    down(message) {
      if (message.type !== "head" && message.type !== "chunk" && message.type !== "end"
          && message.type !== "fail") {
        return;
      }
      const call = open.get(message.id);
      if (call === undefined) {
        return;
      }
      if (message.type === "head") {
        const stream = NO_BODY.has(message.status) ? null
          : new ReadableStream<Uint8Array>({ start: (body) => { call.body = body; } });
        call.resolve(new Response(stream, { status: message.status,
                                            headers: [...message.headers] }));
        if (stream === null) {
          open.delete(message.id);
        }
      } else if (message.type === "chunk") {
        call.body?.enqueue(Buffer.from(message.data, "base64"));
      } else if (message.type === "end") {
        call.body?.close();
        open.delete(message.id);
      } else {
        call.reject(new Error(message.said));
        call.body?.error(new Error(message.said));
        open.delete(message.id);
      }
    },
  };
}
