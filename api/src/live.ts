import type { WebSocket } from "ws";

export interface LiveRequest {
  ts: string;
  app: string;
  host: string;
  pid: number;
  req: number;
  rid: string;
  wall_ns: number;
  datagrams: number;
}

/** Fan-out of freshly ingested requests to WebSocket clients (optionally filtered by app). */
export class LiveHub {
  private clients = new Map<WebSocket, string | undefined>();

  add(ws: WebSocket, app?: string): void {
    this.clients.set(ws, app || undefined);
    ws.on("close", () => this.clients.delete(ws));
    ws.on("error", () => this.clients.delete(ws));
    ws.send(JSON.stringify({ type: "hello", clients: this.clients.size }));
  }

  get size(): number {
    return this.clients.size;
  }

  broadcast(ev: LiveRequest): void {
    const msg = JSON.stringify({ type: "request", data: ev });
    for (const [ws, app] of this.clients) {
      if ((app === undefined || app === ev.app) && ws.readyState === ws.OPEN) ws.send(msg);
    }
  }

  /** Keeps idle connections alive through proxies. */
  startHeartbeat(ms = 25_000): NodeJS.Timeout {
    const t = setInterval(() => {
      for (const ws of this.clients.keys()) if (ws.readyState === ws.OPEN) ws.ping();
    }, ms);
    t.unref();
    return t;
  }
}
