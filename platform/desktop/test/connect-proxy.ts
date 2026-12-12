/**
 * The network's way out as the root trials give it to the installer (`root-trials.ts`,
 * `root-macos.ts`): a proxy on 127.0.0.1 that only a tunnel (`CONNECT`) passes, each tunnel's
 * target kept, so a trial sees the installer's own fetches go by `HTTPS_PROXY`
 * (`docs/decisions/untangle-2026-11/engine-install-one.md`).
 */
import { createConnection, createServer } from "node:net";

/** A running proxy: its URL, the tunnels asked of it (`host:port`), and its close. */
export interface ConnectProxy {
  readonly url: string;
  readonly tunnels: string[];
  close(): void;
}

export async function connectProxy(): Promise<ConnectProxy> {
  const tunnels: string[] = [];
  const server = createServer((socket) => {
    socket.once("data", (head: Buffer) => {
      const [method, target = ""] = head.toString("latin1").split(" ");
      const at = target.lastIndexOf(":");
      if (method !== "CONNECT" || at < 1) {
        socket.end("HTTP/1.1 405 Method Not Allowed\r\n\r\n");
        return;
      }
      tunnels.push(target);
      const out = createConnection(Number(target.slice(at + 1)), target.slice(0, at), () => {
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        out.pipe(socket);
        socket.pipe(out);
      });
      out.on("error", () => socket.destroy());
      socket.on("error", () => out.destroy());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, tunnels,
           close: () => server.close() };
}
