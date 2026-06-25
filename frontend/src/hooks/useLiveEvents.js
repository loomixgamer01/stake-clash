import { useEffect, useRef } from "react";
import { API_BASE } from "../lib/api";

/**
 * Subscribe to server-sent events. Calls `onEvent({type, payload, ts})`.
 * Auto-reconnects on disconnect (1.5s backoff).
 */
export default function useLiveEvents(onEvent, enabled = true) {
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    let es = null;
    let reconnectTimer = null;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      es = new EventSource(`${API_BASE}/events`, { withCredentials: true });
      es.onmessage = (e) => {
        if (!e.data || e.data.startsWith(":")) return;
        try {
          const data = JSON.parse(e.data);
          cbRef.current?.(data);
        } catch { /* ignore */ }
      };
      es.onerror = () => {
        es?.close();
        if (stopped) return;
        reconnectTimer = setTimeout(connect, 1500);
      };
    };
    connect();

    return () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [enabled]);
}
