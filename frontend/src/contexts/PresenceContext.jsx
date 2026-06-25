import { createContext, useContext, useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "./AuthContext";
import { useLiveEventsSubscribe } from "./LiveEventsContext";

const PresenceContext = createContext({ onlineIds: new Set(), count: 0 });

export function PresenceProvider({ children }) {
  const { user } = useAuth();
  const subscribe = useLiveEventsSubscribe();
  const [onlineIds, setOnlineIds] = useState(new Set());

  useEffect(() => {
    if (!user) {
      setOnlineIds(new Set());
      return;
    }
    let cancelled = false;
    api.get("/presence").then((r) => {
      if (cancelled) return;
      setOnlineIds(new Set(r.data.online.map((o) => o.user_id)));
    }).catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    return subscribe((ev) => {
      if (ev.type === "hello" && ev.payload?.online) {
        setOnlineIds(new Set(ev.payload.online.map((o) => o.user_id)));
      } else if (ev.type === "presence_join") {
        setOnlineIds((prev) => {
          const next = new Set(prev);
          next.add(ev.payload.user_id);
          return next;
        });
      } else if (ev.type === "presence_leave") {
        setOnlineIds((prev) => {
          const next = new Set(prev);
          next.delete(ev.payload.user_id);
          return next;
        });
      }
    });
  }, [subscribe, user]);

  return (
    <PresenceContext.Provider value={{ onlineIds, count: onlineIds.size }}>
      {children}
    </PresenceContext.Provider>
  );
}

export const usePresence = () => useContext(PresenceContext);
