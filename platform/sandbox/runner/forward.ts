/**
 * The sandbox's door forwarder (`core/forwarder.ts`, `door-forwarder.md`): one a sandbox, the
 * detached `ta-runner forward` as root, on the loopback's fixed port (`SANDBOX.doorsPort`),
 * where every run's CLI calls its doors (`DOORS`, by `relocated`). It puts on no credential:
 * E2B's transform sets the egress token on its calls outside the VM, as on the runner's own.
 * It sends by `trustedFetch`, so after a resume onto another node only this process meets that
 * node's proxy CA, and no CLI holds a CA; and a call on a pooled connection that kept an older
 * transform (a re-apply's, or a new lease's on a running sandbox) is sent once more afresh.
 *
 * Its port is below `net.ipv4.ip_unprivileged_port_start`, so only root may hold it. A run's
 * user, or the agent's code it runs, that bound it while the forwarder was down would take
 * every run's calls, their secrets in path or header. So `openForwarder` checks that at every
 * start and refuses otherwise (Fact 8); the door probe opens it the same way on E2B's kernel
 * (`door-probe.ts`).
 */
import { readFileSync } from "node:fs";

import { Forwarder, forwarderOrigin } from "./core/forwarder";
import { trustedFetch } from "./core/send";
import { SANDBOX } from "./sandbox";

/** Where every run's CLI calls its doors in the sandbox. */
export const DOORS = forwarderOrigin(SANDBOX.doorsPort);

/** The first port a user who is not root may bind, in this network. */
const UNPRIVILEGED = "/proc/sys/net/ipv4/ip_unprivileged_port_start";

/** The sandbox's forwarder, open on its fixed port once only root may hold it. */
export async function openForwarder(live: (run: string) => boolean): Promise<Forwarder> {
  const first = Number(readFileSync(UNPRIVILEGED, "utf8").trim());
  if (!Number.isSafeInteger(first) || SANDBOX.doorsPort >= first) {
    throw new Error(`the door forwarder's port ${SANDBOX.doorsPort} is not below this ` +
                    `network's ip_unprivileged_port_start (${first}): a run's user could hold it`);
  }
  return Forwarder.open(SANDBOX.doorsPort, {}, trustedFetch, live);
}
