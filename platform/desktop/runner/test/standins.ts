/**
 * What a test stands in for the app's own, tests only, with nothing of Vitest in it, so a runner
 * a test bundles into a process of its own takes them too: a confinement that holds on any
 * system, and the app's network sent to the fake doors.
 */
import { EGRESS_ORIGIN } from "../../../contract/src/egress.ts";
import { ORIGIN } from "../../../contract/src/identity.ts";

import type { Confinement } from "../confine.ts";

/**
 * A confinement that holds, as a Mac's does, in a test on any system: each command it keeps is
 * started by `env` naming the reach it is kept to (`TA_REACH`), which a fake CLI prints.
 */
export const HELD: Confinement = { state: "held", wrap: (reach, argv) =>
  ["/usr/bin/env", `TA_REACH=${JSON.stringify(reach)}`, ...argv] };

/** The app's network, in a test: the doors' and the egress host's origins are `origin`. */
export function doorsFetch(origin: string): (url: string, init: RequestInit) =>
    Promise<Response> {
  return (url, init) => fetch(url.replace(EGRESS_ORIGIN, origin).replace(ORIGIN, origin), init);
}
