import { useEffect, useState } from "react";
import { Headphones, Mail, Send, X, Clock } from "lucide-react";
import { useLocation } from "react-router-dom";
import api from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { SupportChat } from "@/components/support/SupportChat";

/**
 * Bottom-right floating support widget.
 * Reads `/api/support-config` (public). Renders nothing if support_enabled = false
 * or if neither support_email nor telegram_url is configured.
 *
 * Click the headset bubble → expands a card with:
 *   - Email button (mailto:)
 *   - Telegram button (opens t.me link)
 *   - Business hours line
 */
export default function FloatingSupport() {
  const [cfg, setCfg] = useState(null);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const { user } = useAuth();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await api.get("/support-config");
        if (alive) setCfg(r.data);
      } catch { /* noop */ }
      try {
        const a = await api.get("/ai/support/config");
        if (alive) setAiOn(Boolean(a.data.enabled));
      } catch { /* noop */ }
    })();
    return () => { alive = false; };
  }, []);

  if (!cfg) return null;
  if (pathname.startsWith("/admin") || pathname.startsWith("/games/")) return null;
  const email = cfg.support_enabled ? (cfg.support_email || "").trim() : "";
  const tg = cfg.support_enabled ? (cfg.telegram_url || "").trim() : "";
  const showAi = aiOn && Boolean(user);
  if (!showAi && !email && !tg) return null;
  const human = tg || (email ? `mailto:${email}` : null);

  const hours = cfg.support_hours || "24/7";

  return (
    <div className="fixed bottom-24 z-[45] flex flex-col items-end gap-3" style={{right: 'calc(max(0px, (100vw - 430px) / 2) + 12px)'}} data-testid="floating-support">
      {open && showAi && (
        <div className="card-surface rounded-xl p-3 w-[calc(100vw-24px)] max-w-[360px] h-[min(70vh,500px)] flex flex-col border border-white/10 animate-in fade-in slide-in-from-bottom-2 duration-200" data-testid="ai-support-panel">
          <div className="flex items-center justify-between mb-2 px-1">
            <div>
              <div className="font-heading text-base font-semibold">Loomix Support</div>
              <div className="text-[10px] text-zinc-500">AI assistant · replies instantly</div>
            </div>
            <button onClick={() => setOpen(false)} className="text-slate-400 hover:text-white" data-testid="ai-support-close">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0"><SupportChat human={human} /></div>
        </div>
      )}
      {open && !showAi && (
        <div className="card-surface rounded-xl p-4 w-[260px] sm:w-72 border border-white/10 animate-in fade-in slide-in-from-bottom-2 duration-200" data-testid="floating-support-panel">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <div className="text-[11px] text-zinc-400 font-medium">Support</div>
              <div className="font-heading text-lg font-semibold mt-0.5">We&apos;ve got you</div>
            </div>
            <button onClick={() => setOpen(false)} className="text-slate-400 hover:text-white" data-testid="fs-close">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-3">
            <Clock className="w-3 h-3 text-emerald-400" />
            <span>Available <span className="text-emerald-300 font-semibold">{hours}</span></span>
          </div>
          <div className="space-y-2">
            {tg && (
              <a
                href={tg}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 p-3 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 transition-colors"
                data-testid="fs-telegram"
              >
                <div className="w-9 h-9 rounded-full bg-sky-500/20 flex items-center justify-center">
                  <Send className="w-4 h-4 text-sky-300" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-sky-200">Telegram</div>
                  <div className="text-[10px] text-slate-400 truncate">Fastest replies</div>
                </div>
              </a>
            )}
            {email && (
              <a
                href={`mailto:${email}`}
                className="flex items-center gap-3 p-3 rounded-xl bg-yellow-500/10 hover:bg-yellow-500/20 border border-yellow-500/30 transition-colors"
                data-testid="fs-email"
              >
                <div className="w-9 h-9 rounded-full bg-yellow-500/20 flex items-center justify-center">
                  <Mail className="w-4 h-4 text-yellow-300" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-yellow-200">Email</div>
                  <div className="text-[10px] text-slate-400 truncate">{email}</div>
                </div>
              </a>
            )}
          </div>
          <div className="text-[10px] text-slate-500 mt-3 text-center">
            Mention your <span className="text-yellow-300">UID</span> for faster resolution
          </div>
        </div>
      )}

      <button
        onClick={() => setOpen((v) => !v)}
        className="relative w-11 h-11 rounded-full bg-[#1B1D21] border border-white/10 text-zinc-200 flex items-center justify-center hover:bg-[#22252B] active:scale-95 transition-[background-color,transform] duration-150"
        aria-label="Open support"
        data-testid="floating-support-btn"
      >
        {open ? <X className="w-5 h-5" strokeWidth={2} /> : <Headphones className="w-5 h-5" strokeWidth={2} />}
        {!open && (
          <span className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#101114]" />
        )}
      </button>
    </div>
  );
}
