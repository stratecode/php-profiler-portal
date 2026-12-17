import { reactive } from "vue";
import { filters, type RequestRow } from "./api";

export const live = reactive({ connected: false, recent: [] as RequestRow[], paused: false });
let ws: WebSocket | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let debounce: ReturnType<typeof setTimeout> | undefined;

/** One shared WebSocket: feeds the Live view and nudges the other views to refetch. */
export function connectLive(): void {
  if (ws) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/api/ws`);
  ws.onopen = () => (live.connected = true);
  ws.onclose = () => {
    live.connected = false;
    ws = undefined;
    clearTimeout(timer);
    timer = setTimeout(connectLive, 2000);
  };
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data as string);
    if (msg.type !== "request") return;
    const row = msg.data as RequestRow;
    if (filters.app && row.app !== filters.app) return;
    if (!live.paused) {
      live.recent.unshift(row);
      if (live.recent.length > 300) live.recent.length = 300;
    }
    clearTimeout(debounce);
    debounce = setTimeout(() => filters.tick++, 1500);
  };
}
