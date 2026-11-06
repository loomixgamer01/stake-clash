import { createContext, useContext, useEffect, useRef, useCallback } from "react";
import { useAuth } from "./AuthContext";
import { API_BASE, getStoredToken } from "../lib/api";

const LiveEventsContext = createContext({ subscribe: () => () => {} });

export function LiveEventsProvider({ children }) {
  const { user } = useAuth();
  const subscribers = useRef(new Set());

  useEffect(() => {
    if (!user) return;
    let es = null;
    let stopped = false;
    let reconnectTimer = null;

    const connect = () => {
      if (stopped) return;
      try {
        const t = getStoredToken();
        es = new EventSource(`${API_BASE}/events${t ? `?token=${encodeURIComponent(t)}` : ""}`, { withCredentials: true });
      } catch {
        reconnectTimer = setTimeout(connect, 2000);
        return;
      }
      es.onmessage = (e) => {
        if (!e.data || e.data.startsWith(":")) return;
        try {
          const data = JSON.parse(e.data);
          subscribers.current.forEach((cb) => {
            try { cb(data); } catch { /* ignore subscriber errors */ }
          });
        } catch { /* malformed */ }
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
  }, [user]);

  const subscribe = useCallback((cb) => {
    subscribers.current.add(cb);
    return () => subscribers.current.delete(cb);
  }, []);

  return <LiveEventsContext.Provider value={{ subscribe }}>{children}</LiveEventsContext.Provider>;
}

export function useLiveEventsSubscribe() {
  return useContext(LiveEventsContext).subscribe;
}
