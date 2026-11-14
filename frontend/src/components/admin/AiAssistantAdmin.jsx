import { useState } from "react";
import { Loader2, Sparkles, MessageSquareText, PenLine, Copy } from "lucide-react";
import { toast } from "sonner";
import { streamAI } from "@/lib/aiStream";
import { safeCopy } from "@/lib/clipboard";

const FIELD = "w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 outline-none focus:border-amber-500";
const ASK_STARTERS = ["Summarise today's deposits and withdrawals", "Anything risky I should look at?", "Who are the top depositors this week?"];

function useStream() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (path, body, onSession) => {
    setBusy(true); setText("");
    try {
      await streamAI(path, body, (ev) => {
        if (ev.type === "session") onSession?.(ev.session_id);
        else if (ev.type === "delta") setText((t) => t + ev.text);
        else if (ev.type === "error") { toast.error(ev.message); }
      });
    } catch { toast.error("Connection lost"); }
    finally { setBusy(false); }
  };
  return { text, busy, run };
}

function AskPanel() {
  const [q, setQ] = useState("");
  const [sid, setSid] = useState(null);
  const [log, setLog] = useState([]);
  const [pending, setPending] = useState("");
  const s = useStream();
  const ask = async (text) => {
    const msg = (text ?? q).trim();
    if (!msg || s.busy) return;
    if (s.text) setLog((l) => [...l, { q: pending, a: s.text }]);
    setQ(""); setPending(msg);
    await s.run("/admin/ai/ask", { message: msg, session_id: sid }, setSid);
  };
  return (
    <div className="space-y-3" data-testid="ai-admin-ask">
      <p className="text-xs text-slate-500">Answers use a live snapshot of users, deposits, withdrawals and bets. Demo accounts are excluded.</p>
      <div className="flex flex-wrap gap-2">
        {ASK_STARTERS.map((t, i) => (
          <button key={t} type="button" onClick={() => ask(t)} data-testid={`ai-ask-starter-${i}`}
                  className="text-xs px-3 py-1.5 rounded-full border border-slate-300 text-slate-700 hover:border-amber-500 transition-colors">{t}</button>
        ))}
      </div>
      {log.map((e, i) => (
        <div key={i} className="text-sm border border-slate-200 rounded-lg p-3 bg-slate-50">
          <div className="font-semibold text-slate-900">{e.q}</div>
          <div className="whitespace-pre-wrap text-slate-700 mt-1">{e.a}</div>
        </div>
      ))}
      {(s.busy || s.text) && (
        <div className="text-sm border border-amber-300 rounded-lg p-3 bg-amber-50" data-testid="ai-ask-answer">
          <div className="font-semibold text-slate-900">{pending}</div>
          <div className="whitespace-pre-wrap text-slate-800 mt-1">{s.text || <Loader2 className="w-4 h-4 animate-spin" />}</div>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your platform…" data-testid="ai-ask-input" className={FIELD} />
        <button type="submit" disabled={s.busy || !q.trim()} data-testid="ai-ask-send" className="btn-gold px-4 rounded-lg text-sm disabled:opacity-50">
          {s.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Ask"}
        </button>
      </form>
    </div>
  );
}

function WritePanel() {
  const [kind, setKind] = useState("announcement");
  const [tone, setTone] = useState("friendly");
  const [brief, setBrief] = useState("");
  const s = useStream();
  const versions = s.text.split(/\n-{3,}\n/).map((v) => v.trim()).filter(Boolean);
  return (
    <div className="space-y-3" data-testid="ai-admin-write">
      <div className="grid grid-cols-2 gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value)} data-testid="ai-draft-kind" className={FIELD}>
          <option value="banner">Banner</option><option value="announcement">Announcement</option>
          <option value="notice">Service notice</option><option value="message">Short message</option>
        </select>
        <select value={tone} onChange={(e) => setTone(e.target.value)} data-testid="ai-draft-tone" className={FIELD}>
          <option value="friendly">Friendly</option><option value="exciting">Exciting</option><option value="formal">Formal</option>
        </select>
      </div>
      <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={3} maxLength={1500} data-testid="ai-draft-brief"
                placeholder="What is it about? e.g. Weekend 5% USDT deposit bonus, Sat-Sun only" className={FIELD} />
      <button type="button" disabled={s.busy || brief.trim().length < 3} data-testid="ai-draft-generate"
              onClick={() => s.run("/admin/ai/draft", { kind, tone, brief })}
              className="btn-gold w-full py-2.5 rounded-lg text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50">
        {s.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Write it
      </button>
      {versions.map((v, i) => (
        <div key={i} className="border border-slate-200 rounded-lg p-3 bg-white" data-testid={`ai-draft-version-${i}`}>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-widest text-slate-500">Version {i + 1}</span>
            {!s.busy && (
              <button type="button" data-testid={`ai-draft-copy-${i}`}
                      onClick={async () => (await safeCopy(v)) ? toast.success("Copied") : toast.error("Copy failed")}
                      className="text-xs inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"><Copy className="w-3.5 h-3.5" />Copy</button>
            )}
          </div>
          <div className="whitespace-pre-wrap text-sm text-slate-800">{v}</div>
        </div>
      ))}
    </div>
  );
}

export const AiAssistantAdmin = () => {
  const [tab, setTab] = useState("ask");
  const TabBtn = ({ id, icon, label }) => (
    <button type="button" onClick={() => setTab(id)} data-testid={`ai-tab-${id}`}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors ${tab === id ? "bg-amber-400 text-slate-900 font-semibold" : "text-slate-600 hover:bg-slate-100"}`}>
      {icon}{label}
    </button>
  );
  return (
    <div className="card-surface rounded-xl p-5 sm:p-6 max-w-3xl" data-testid="admin-ai-section">
      <div className="flex gap-2 mb-5">
        <TabBtn id="ask" icon={<MessageSquareText className="w-4 h-4" />} label="Ask" />
        <TabBtn id="write" icon={<PenLine className="w-4 h-4" />} label="Write copy" />
      </div>
      {tab === "ask" ? <AskPanel /> : <WritePanel />}
    </div>
  );
};
