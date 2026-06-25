import { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import useLiveEvents from "../hooks/useLiveEvents";
import { Bell, Check } from "lucide-react";
import { toast } from "sonner";

export default function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = async () => {
    try {
      const { data } = await api.get("/notifications");
      setItems(data.notifications);
      setUnread(data.unread);
    } catch (e) { /* ignore */ }
  };

  useEffect(() => { load(); }, []);

  useLiveEvents((ev) => {
    if (ev.type === "notification") {
      toast(ev.payload.message);
      load();
    }
  });

  useEffect(() => {
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const openNotif = async (n) => {
    if (!n.read) {
      try { await api.post(`/notifications/${n.id}/read`); } catch { /* ignore */ }
    }
    setOpen(false);
    const betId = n.payload?.bet_id;
    if (betId) navigate(`/bet/${betId}`);
    load();
  };

  const markAll = async () => {
    // Optimistic update to avoid race with SSE-triggered reloads
    setUnread(0);
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await api.post("/notifications/read-all");
      load();
    } catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        data-testid="notifications-bell"
        className="relative p-2 rounded-md text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
        aria-label="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span data-testid="notifications-unread-count" className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] rounded-full bg-yellow-400 text-black text-[10px] font-bold flex items-center justify-center px-1">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div data-testid="notifications-panel" className="absolute right-0 mt-2 w-80 glass rounded-xl shadow-2xl overflow-hidden z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/5">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && (
              <button onClick={markAll} data-testid="mark-all-read" className="text-xs text-yellow-400 hover:underline inline-flex items-center gap-1">
                <Check className="w-3 h-3" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No notifications yet.</div>
            ) : items.map((n) => (
              <button
                key={n.id}
                onClick={() => openNotif(n)}
                data-testid={`notif-${n.id}`}
                className={`w-full text-left px-4 py-3 border-b border-white/5 last:border-0 hover:bg-white/[0.03] transition-colors flex gap-3 ${n.read ? "opacity-60" : ""}`}
              >
                <div className={`w-2 h-2 mt-1.5 rounded-full shrink-0 ${n.read ? "bg-slate-700" : "bg-yellow-400"}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-100">{n.message}</div>
                  <div className="text-[10px] uppercase tracking-widest text-slate-500 mt-1 font-mono">{new Date(n.created_at).toLocaleString()}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
