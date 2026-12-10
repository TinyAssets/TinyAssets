/**
 * This computer's link as the app opens it (`runner/link.ts`): Chromium's network
 * (`net.WebSocket`), as every other request of the app's (`net.fetch`), so the owner's system
 * proxy, PAC and certificate store apply. It always sends an `Origin`; `origin: ""` sends
 * `null`, which the doors take as no page's. It opens afresh when the system wakes
 * (`powerMonitor`'s `resume`), and the helper's link is asked to (`store.ts`).
 */
import { net, powerMonitor } from "electron";

import { Link as LinkOn, type LinkNet, type LinkSocket } from "../runner/link.ts";

export type { Frame, LinkState } from "../runner/link.ts";

/**
 * Chromium's network for the link, and the system's wake as the app hears it, which the
 * helper's link is told of too (`store.ts` `HelperLink`).
 */
export const CHROMIUM = {
  open: (url, headers) => new net.WebSocket(url, { origin: "", headers }) as unknown as LinkSocket,
  woke: (listener) => {
    powerMonitor.on("resume", listener);
    return () => powerMonitor.off("resume", listener);
  },
} satisfies LinkNet;

/** The link, on Chromium's network. */
export class Link extends LinkOn {
  constructor(key: string, claimedAt: number) {
    super(key, claimedAt, CHROMIUM);
  }
}
