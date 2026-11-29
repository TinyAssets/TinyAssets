/**
 * The object's hibernating sockets: the Agents SDK's `WebSockets` capability, the one
 * catch-all upgrade capability a Lifecycle takes ("`WebSockets` claims every upgrade"), shared
 * by every kind of socket the object holds: the owner app's (`relay.ts`) and a paired device's
 * (`devices.ts`). It speaks no Agents protocol (`protocol: false`): every frame is the kind's.
 *
 * Each socket is accepted as one kind, with the attachment its kind's door made for it
 * (`accept`), and tagged by its kind's name and the kind's own tags; each frame is the kind's
 * whose name the socket is tagged with. Its attachment is its connection's state, which
 * survives hibernation; nothing else is kept per socket on the instance.
 */
import { type WebSocketHandlers, WebSockets } from "agents/websockets";

export const NOT_BINDER_SHAPE = "only the binder's upgrade reaches the object's socket door";

export type Connection = Parameters<NonNullable<WebSocketHandlers["onConnect"]>>[0];

/** A kind of socket: its door, its tags, its attach's sequel and its frames. */
export interface SocketKind {
  /** The one URL the binder's upgrade of this kind names. */
  readonly url: string;
  /** Its upgrade, attached by its kind's checks and accepted through `Sockets.accept`. */
  serve(request: Request, upgrade: (request: Request) => Promise<Response>): Promise<Response>;
  /** The tags beside its kind's name, from its attachment. */
  tags(state: object): readonly string[];
  /** An accepted socket, its attachment set. */
  connected(connection: Connection): Promise<void>;
  /** A frame from the peer. */
  message(connection: Connection, message: string | ArrayBuffer | ArrayBufferView): Promise<void>;
}

const KINDS = Object.freeze(["app", "device"] as const);
export type SocketKindName = (typeof KINDS)[number];

export class Sockets {
  readonly capability: WebSockets;
  readonly #kinds: Readonly<Record<SocketKindName, SocketKind>>;
  /** The kind and attachment of each upgrade being accepted, by its request. */
  readonly #accepting = new WeakMap<Request, { kind: SocketKindName; state: object }>();

  /** The sockets, with the kinds `kinds` builds over them. */
  constructor(kinds: (sockets: Sockets) => Record<SocketKindName, SocketKind>) {
    this.#kinds = Object.freeze(kinds(this));
    this.capability = new WebSockets({
      protocol: false,
      getConnectionTags: (_connection, { request }) => {
        const held = this.#accepting.get(request);
        return held === undefined ? [] : [held.kind, ...this.#kinds[held.kind].tags(held.state)];
      },
      handlers: {
        onConnect: async (connection, { request }) => {
          const held = this.#accepting.get(request);
          if (held === undefined) {
            connection.close(4500, "socket_lost");  // accepted only as a kind's door attached it
            return;
          }
          connection.setState(held.state);
          await this.#kinds[held.kind].connected(connection);
        },
        onMessage: (connection, message) => {
          const kind = KINDS.find((name) => connection.tags.includes(name));
          if (kind === undefined) {
            connection.close(4400, "frame_refused");
            return Promise.resolve();
          }
          return this.#kinds[kind].message(connection, message);
        },
      },
    });
  }

  /**
   * The object's `fetch`: the binder's upgrade, served by the kind whose URL it names; anything
   * else refused before Lifecycle.
   */
  serve(request: Request, upgrade: (request: Request) => Promise<Response>): Promise<Response> {
    const kind = KINDS.find((name) => this.#kinds[name].url === request.url);
    return kind === undefined
      ? Promise.resolve(Response.json({ error: NOT_BINDER_SHAPE }, { status: 400 }))
      : this.#kinds[kind].serve(request, upgrade);
  }

  /** An upgrade accepted as `kind`, with the attachment its door made, through Lifecycle. */
  async accept(request: Request, kind: SocketKindName, state: object,
               upgrade: (request: Request) => Promise<Response>): Promise<Response> {
    this.#accepting.set(request, { kind, state });
    try {
      return await upgrade(request);
    } finally {
      this.#accepting.delete(request);
    }
  }

  /** The open sockets of `kind`, or of one of its tags. */
  connections(kind: SocketKindName, tagged?: string): Connection[] {
    return [...this.capability.getConnections(tagged ?? kind)]
      .filter((connection) => connection.tags.includes(kind));
  }
}
