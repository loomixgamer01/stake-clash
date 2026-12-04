import { useEffect, useRef, useState } from "react";
import { Send, Loader2, Sparkles, UserRound, RotateCcw, ReceiptText } from "lucide-react";
import api from "@/lib/api";
import { streamAI } from "@/lib/aiStream";

const STARTERS = ["My deposit isn't showing", "How do I deposit USDT?", "When can I withdraw?"];

function Bubble({ role, text, testid }) {
  const mine = role === "user";
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div data-testid={testid}
           className={`max-w-[85%] whitespace-pre-wrap text-[13px] leading-relaxed px-3 py-2 rounded-xl ${mine ? "bg-[#F5C518] text-black rounded-br-sm" : "bg-[#1E2025] text-zinc-100 border border-white/5 rounded-bl-sm"}`}>
        {text || <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />}
      </div>
    </div>
  );
}

export const SupportChat = ({ human }) => {
  const [msgs, setMsgs] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const [orders, setOrders] = useState(null);

  useEffect(() => {
    api.get("/ai/support/history").then((r) => { setSessionId(r.data.session_id); setMsgs(r.data.messages); }).catch(() => {});
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs]);

  const toggleOrders = async () => {
    if (orders) return setOrders(null);
    try { setOrders((await api.get("/ai/support/orders")).data.orders); } catch { setOrders([]); }
  };
  const pickOrder = (o) => {
    setOrders(null);
    send(`Check my ${o.type} ${o.code}`, { order_type: o.type, order_id: o.id });
  };

  const send = async (text, order) => {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    setMsgs((m) => [...m, { role: "user", text: q }, { role: "assistant", text: "" }]);
    const patchLast = (fn) => setMsgs((m) => { const c = [...m]; c[c.length - 1] = { ...c[c.length - 1], ...fn(c[c.length - 1]) }; return c; });
    try {
      await streamAI("/ai/support/chat", { message: q, session_id: sessionId, ...order }, (ev) => {
        if (ev.type === "session") setSessionId(ev.session_id);
        else if (ev.type === "delta") patchLast((l) => ({ text: l.text + ev.text }));
        else if (ev.type === "error") patchLast(() => ({ text: ev.message, error: true }));
      });
    } catch { patchLast(() => ({ text: "Connection lost. Please try again." })); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col h-full" data-testid="ai-support-chat">
      {msgs.length > 0 && (
        <button type="button" disabled={busy} onClick={() => { setMsgs([]); setSessionId(null); }} data-testid="ai-new-chat"
                className="self-end mb-1 inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white transition-colors">
          <RotateCcw className="w-3 h-3" /> New chat
        </button>
      )}
      <div className="flex-1 overflow-y-auto space-y-2 pr-1" data-testid="ai-chat-messages">
        {msgs.length === 0 && (
          <div className="text-center py-4">
            <Sparkles className="w-6 h-6 text-[#F5C518] mx-auto" />
            <div className="text-sm text-zinc-300 mt-2">Hi! I'm the Loomix assistant. Ask me anything.</div>
            <div className="flex flex-wrap justify-center gap-1.5 mt-3">
              {STARTERS.map((s, i) => (
                <button key={s} type="button" onClick={() => send(s)} data-testid={`ai-starter-${i}`}
                        className="text-[11px] px-2.5 py-1.5 rounded-full border border-white/10 text-zinc-300 hover:border-[#F5C518]/50 transition-colors">{s}</button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => <Bubble key={i} role={m.role} text={m.text} testid={`ai-msg-${i}`} />)}
        <div ref={endRef} />
      </div>
      {orders && (
        <div className="mt-2 max-h-40 overflow-y-auto space-y-1" data-testid="ai-orders-list">
          {orders.length === 0 && <div className="text-[11px] text-zinc-500 text-center py-2">No recharges or withdrawals yet.</div>}
          {orders.map((o) => (
            <button key={o.id} type="button" disabled={busy} onClick={() => pickOrder(o)} data-testid={`ai-order-${o.id}`}
                    className="w-full flex items-center justify-between gap-2 text-left text-[11px] px-2.5 py-2 rounded-lg border border-white/10 hover:border-[#F5C518]/50 transition-colors">
              <span className="min-w-0">
                <span className="block text-zinc-200 capitalize">{o.type} · {o.currency === "usdt" ? `${o.amount} USDT` : `₹${Number(o.amount).toLocaleString("en-IN")}`}</span>
                <span className="block text-zinc-500 font-mono truncate">{o.code}</span>
              </span>
              <span className="text-[#F5C518] capitalize shrink-0">{o.status}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" onClick={toggleOrders} data-testid="ai-my-orders"
              className="mt-2 flex items-center justify-center gap-2 text-xs py-2 rounded-lg border border-[#F5C518]/30 text-[#F5C518] hover:bg-[#F5C518]/5 transition-colors">
        <ReceiptText className="w-3.5 h-3.5" /> {orders ? "Hide my orders" : "Check a recharge or withdrawal"}
      </button>
      {human && (
        <a href={human} target="_blank" rel="noopener noreferrer" data-testid="ai-talk-to-person"
           className="mt-2 flex items-center justify-center gap-2 text-xs py-2 rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5 transition-colors">
          <UserRound className="w-3.5 h-3.5" /> Talk to a person
        </a>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="mt-2 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1500} placeholder="Type your question…"
               data-testid="ai-chat-input"
               className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#F5C518]" />
        <button type="submit" disabled={busy || !input.trim()} data-testid="ai-chat-send"
                className="btn-gold w-10 rounded-lg flex items-center justify-center disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </form>
    </div>
  );
};
