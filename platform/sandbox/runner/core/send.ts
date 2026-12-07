/**
 * How a place's shell sends the runner's own calls to the doors (its event posts, its sync):
 * each place's credential is its shell's, never the core's. The sandbox's are the lease's
 * secrets in their headers (`RUNNER_HEADER`, `SYNC_HEADER`), beside the egress token E2B's
 * transform sets outside the VM; a device's are its key and the run's own secret
 * (`DEVICE_HEADER`, `RUN_HEADER`), over the network its app reaches the doors by. So the core
 * names no place's header, and a place's calls all carry what that place's doors admit.
 */

/** One call as the core makes it: a method, a JSON body and its own headers. */
export interface SendInit {
  readonly method: "POST";
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** A call sent with the place's credential put on, answered as `fetch` answers. */
export type Send = (url: string, init: SendInit) => Promise<Response>;

/** Calls by the runtime's own `fetch`, each with `headers` (a credential) put on. */
export function sendWith(headers: Readonly<Record<string, string>>): Send {
  return (url, init) => fetch(url, { ...init, headers: { ...init.headers, ...headers } });
}

/**
 * Why a send threw, by its code alone: the first `code` on the error or its causes (`fetch`
 * wraps the socket's: `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `ECONNREFUSED`, `ENOTFOUND`), else
 * the error's name. Never its message, which may carry the URL, nor anything of the request.
 */
export function failureOf(error: unknown): string {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const code = (at as { code?: unknown }).code;
    if (typeof code === "string" && code !== "") {
      return code;
    }
  }
  return error instanceof Error ? error.name : typeof error;
}
