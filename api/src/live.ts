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
  http_method?: string;
  http_path?: string;
  http_route_key?: string;
  http_status?: number;
}

/** What a client wants to see. Empty fields do not filter. */
export interface LiveFilter {
  app: string;
  /** HTTP method, exact (case-insensitive). */
  method: string;
  /** Substring of the path or of the route key. */
  url: string;
  /** Status class (`5xx`) or exact code (`404`). */
  status: string;
  /** Substring of any frame of the call paths: a class (`OrderRepository`) or a method (`::find`). */
  fn: string;
}

export const EMPTY_FILTER: LiveFilter = { app: "", method: "", url: "", status: "", fn: "" };

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

export function parseFilter(raw: Record<string, unknown>): LiveFilter {
  const status = str(raw.status, 3);
  return {
    app: str(raw.app),
    method: str(raw.method, 16).toUpperCase(),
    url: str(raw.url),
    status: /^([1-5]xx|[1-5][0-9][0-9])$/.test(status) ? status : "",
    fn: str(raw.fn),
  };
}

/** Everything except `fn`, which needs the call paths (see LiveHub). */
export function matchesRequest(ev: LiveRequest, f: LiveFilter): boolean {
  if (f.app && ev.app !== f.app) return false;
  if (f.method && (ev.http_method ?? "").toUpperCase() !== f.method) return false;
  if (f.url) {
    const u = f.url.toLowerCase();
    if (!(ev.http_path ?? "").toLowerCase().includes(u) && !(ev.http_route_key ?? "").toLowerCase().includes(u)) return false;
  }
  if (f.status) {
    const s = ev.http_status ?? 0;
    if (f.status.endsWith("xx") ? Math.floor(s / 100) !== Number(f.status[0]) : s !== Number(f.status)) return false;
  }
  return true;
}

/** True when a stored call path of the request contains `term` (case-insensitive). */
export type StackMatcher = (ev: LiveRequest, term: string) => Promise<boolean>;

/** Fan-out of freshly ingested requests to WebSocket clients, each with its own filter. */
export class LiveHub {
  private clients = new Map<WebSocket, LiveFilter>();
  private inflight = 0;

  constructor(private readonly stackMatch?: StackMatcher, private readonly maxInflight = 64) {}

  add(ws: WebSocket, filter: LiveFilter = EMPTY_FILTER): void {
    this.clients.set(ws, filter);
    ws.on("close", () => this.clients.delete(ws));
    ws.on("error", () => this.clients.delete(ws));
    // The client can change its filter at any time without reconnecting.
    ws.on("message", (data) => {
      try {
        const m = JSON.parse(String(data)) as { type?: string; filter?: Record<string, unknown> };
        if (m.type === "filter" && m.filter) {
          const f = parseFilter(m.filter);
          this.clients.set(ws, f);
          ws.send(JSON.stringify({ type: "filter", filter: f }));
        }
      } catch {
        /* ignore malformed client messages */
      }
    });
    ws.send(JSON.stringify({ type: "hello", clients: this.clients.size, filter }));
  }

  get size(): number {
    return this.clients.size;
  }

  broadcast(ev: LiveRequest): void {
    const msg = JSON.stringify({ type: "request", data: ev });
    for (const [ws, f] of this.clients) {
      if (ws.readyState !== ws.OPEN || !matchesRequest(ev, f)) continue;
      if (!f.fn) {
        ws.send(msg);
      } else if (this.stackMatch && this.inflight < this.maxInflight) {
        // Call paths are stored a moment after the request summary: the matcher retries briefly.
        this.inflight++;
        void this.stackMatch(ev, f.fn)
          .then((hit) => {
            // The client may have changed its filter or left while we were looking.
            const now = this.clients.get(ws);
            if (hit && now && now.fn === f.fn && ws.readyState === ws.OPEN) ws.send(msg);
          })
          .catch(() => {})
          .finally(() => this.inflight--);
      }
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
