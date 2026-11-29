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
