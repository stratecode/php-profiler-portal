import { reactive, watch } from "vue";
import { filters, type RequestRow } from "./api";

export interface FeedFilter { method: string; url: string; status: string; fn: string }

/** The Live view's own WebSocket: the server applies the filter, so only what the user cares about arrives. */
export const feed = reactive({
  connected: false,
  paused: false,
  rows: [] as RequestRow[],
  filter: { method: "", url: "", status: "", fn: "" } as FeedFilter,
  /** What the server confirmed, to show that a filter is really active. */
  applied: "",
});

let ws: WebSocket | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let wanted = false;

const payload = () => ({ app: filters.app, ...feed.filter });

function query(): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(payload())) if (v) q.set(k, v);
  return q.toString();
}

export function startFeed(): void {
  wanted = true;
  if (ws) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const s = new WebSocket(`${proto}://${location.host}/api/ws?${query()}`);
  ws = s;
  s.onopen = () => (feed.connected = true);
  s.onclose = () => {
    feed.connected = false;
    if (ws === s) ws = undefined;
    clearTimeout(retry);
    if (wanted) retry = setTimeout(startFeed, 2000);
  };
  s.onmessage = (m) => {
    const msg = JSON.parse(m.data as string);
    if (msg.type === "hello" || msg.type === "filter") feed.applied = JSON.stringify(msg.filter);
    if (msg.type !== "request" || feed.paused) return;
    feed.rows.unshift(msg.data as RequestRow);
    if (feed.rows.length > 300) feed.rows.length = 300;
  };
}

export function stopFeed(): void {
  wanted = false;
  clearTimeout(retry);
  ws?.close();
  ws = undefined;
  feed.connected = false;
}

/** Sends the current filter without reconnecting. */
export function pushFilter(): void {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "filter", filter: payload() }));
}

watch(() => filters.app, pushFilter);
