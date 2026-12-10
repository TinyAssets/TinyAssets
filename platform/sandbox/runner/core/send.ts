/**
 * How a place's shell sends the runner's own calls to the doors (its event posts, its sync):
 * each place's credential is its shell's, never the core's. The sandbox's are the lease's
 * secrets in their headers (`RUNNER_HEADER`, `SYNC_HEADER`), beside the egress token E2B's
 * transform sets outside the VM; a device's are its key and the run's own secret
 * (`DEVICE_HEADER`, `RUN_HEADER`), over the network its app reaches the doors by. So the core
 * names no place's header, and a place's calls all carry what that place's doors admit.
 */

/** One call as the core makes it: a method, a JSON body, its own headers, and its deadline. */
export interface SendInit {
  readonly method: "POST";
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

/** A call sent with the place's credential put on, answered as `fetch` answers. */
export type Send = (url: string, init: SendInit) => Promise<Response>;

/**
 * A call out, as `fetch` makes one, by any method, its body whole (a string or bytes, never a
 * stream, so it can be sent again): the sandbox's sender's in a sandbox (`../send.ts`), the
 * app's network on a device.
 */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
