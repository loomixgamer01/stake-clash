import { useEffect, useState, useCallback } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  Coins, ShoppingBag, Loader2, Smartphone, Copy, Check, ArrowLeft, Clock, CheckCircle2,
  XCircle, Image as ImageIcon, ScrollText, Wallet as WalletIcon,
} from "lucide-react";
import { toast } from "sonner";

const STAKE_INPUT_CLASS = "w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg outline-none focus:border-yellow-500";

export default function Wallet() {
  const { user, refresh } = useAuth();
  const [tab, setTab] = useState("manual"); // manual | packs | history
  const [channels, setChannels] = useState([]);
  const [activeChannel, setActiveChannel] = useState(null);
  const [packs, setPacks] = useState([]);
  const [myPayments, setMyPayments] = useState([]);
  const [busy, setBusy] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [ch, pk, mp] = await Promise.all([
        api.get("/payment-channels"),
        api.get("/coin-packs").catch(() => ({ data: { packs: [] } })),
        api.get("/payments/manual/mine"),
      ]);
      setChannels(ch.data.channels);
      setPacks(pk.data.packs || []);
      setMyPayments(mp.data.items);
    } catch (e) { toast.error(errorText(e)); }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const buyStripe = async (packId) => {
    setBusy(packId);
    try {
      const origin = window.location.origin;
      const { data } = await api.post("/payments/checkout", { pack_id: packId, origin_url: origin });
      window.location.href = data.url;
    } catch (e) {
      toast.error(errorText(e));
      setBusy(null);
    }
  };

  return (
    <div data-testid="wallet-page">
      <div className="flex items-end justify-between flex-wrap gap-4 mb-8">
        <div>
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// wallet</span>
          <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
            <WalletIcon className="w-9 h-9 text-yellow-400" /> Top up
          </h1>
        </div>
        <div className="card-surface rounded-2xl px-6 py-4 min-w-[260px]">
          <div className="text-xs uppercase tracking-widest text-slate-400 font-bold">Current balance</div>
          <div className="font-mono text-4xl text-yellow-400 font-bold flex items-center gap-2 mt-1" data-testid="wallet-balance">
            <Coins className="w-7 h-7" /> {formatINR(user.coins)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-white/5 mb-6">
        {[
          { id: "manual", label: "Manual Recharge" },
          { id: "packs", label: "Coin packs (Stripe)" },
          { id: "history", label: "My recharges" },
        ].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} data-testid={`wallet-tab-${t.id}`}
                  className={`px-4 py-2 text-sm font-mono uppercase tracking-widest border-b-2 transition-colors ${tab === t.id ? "border-yellow-500 text-yellow-300" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "manual" && (
        activeChannel ? (
          <ManualRechargeForm
            channel={activeChannel}
            onBack={() => setActiveChannel(null)}
            onSubmitted={() => { setActiveChannel(null); setTab("history"); loadAll(); refresh(); }}
          />
        ) : (
          <ChannelGrid channels={channels} onPick={setActiveChannel} />
        )
      )}

      {tab === "packs" && (
        <div>
          <p className="text-slate-400 text-sm mb-6">Instant card payment via Stripe (₹ INR).</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5" data-testid="coin-packs">
            {packs.length === 0 && (
              <div className="col-span-full text-sm text-slate-500 font-mono py-8 text-center">No coin packs available right now.</div>
            )}
            {packs.map((p) => (
              <div key={p.id} className="card-surface rounded-2xl p-6 hover:border-yellow-500/30 transition-colors">
                <div className="text-xs uppercase tracking-widest text-slate-500">{p.label}</div>
                <div className="font-mono text-3xl text-yellow-400 mt-2 font-semibold flex items-center gap-2">
                  <Coins className="w-5 h-5" /> {p.coins.toLocaleString()}
                </div>
                <div className="text-sm text-slate-400 mt-1 font-mono">{formatINR(p.amount)} INR</div>
                <button
                  onClick={() => buyStripe(p.id)}
                  disabled={busy === p.id}
                  data-testid={`buy-pack-${p.id}`}
                  className="btn-gold w-full mt-5 py-2.5 rounded-md text-sm inline-flex items-center justify-center gap-2"
                >
                  {busy === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingBag className="w-4 h-4" />}
                  Buy
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "history" && <MyRechargeHistory items={myPayments} />}
    </div>
  );
}

function ChannelGrid({ channels, onPick }) {
  if (channels.length === 0) {
    return <div className="card-surface rounded-2xl p-10 text-center text-sm text-slate-500 font-mono">
      No recharge channels available right now. Please check back soon.
    </div>;
  }
  const typeIcon = {
    manual_upi: <Smartphone className="w-7 h-7 text-yellow-400" />,
    razorpay: <ShoppingBag className="w-7 h-7 text-sky-400" />,
    stripe: <ShoppingBag className="w-7 h-7 text-violet-400" />,
    custom: <Coins className="w-7 h-7 text-emerald-400" />,
  };
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
      {channels.map((c) => (
        <button
          key={c.id}
          onClick={() => onPick(c)}
          data-testid={`channel-${c.id}`}
          className="card-surface rounded-2xl p-6 text-left hover:border-yellow-500/40 transition-all group"
        >
          <div className="flex items-start justify-between mb-3">
            {typeIcon[c.type] || typeIcon.manual_upi}
            <span className="text-[10px] uppercase tracking-widest font-mono text-slate-500 px-2 py-1 rounded-full border border-white/10">
              {c.type.replace("_", " ")}
            </span>
          </div>
          <h3 className="font-heading text-xl font-black">{c.name}</h3>
          <p className="text-xs text-slate-400 mt-2 font-mono">
            ₹{c.min_amount.toLocaleString()} – ₹{c.max_amount.toLocaleString()}
          </p>
          {c.type !== "manual_upi" && (
            <p className="text-[10px] text-amber-400 mt-3 font-mono uppercase tracking-widest">Coming soon · admin setup pending</p>
          )}
        </button>
      ))}
    </div>
  );
}

function ManualRechargeForm({ channel, onBack, onSubmitted }) {
  const [amount, setAmount] = useState(channel.fixed_amounts?.[0] || channel.min_amount);
  const [utr, setUtr] = useState("");
  const [note, setNote] = useState("");
  const [screenshot, setScreenshot] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  if (channel.type !== "manual_upi") {
    return (
      <div className="card-surface rounded-2xl p-8 text-center">
        <button onClick={onBack} className="inline-flex items-center gap-2 text-xs text-slate-400 mb-6"><ArrowLeft className="w-4 h-4" /> back</button>
        <h2 className="font-heading text-2xl font-black">{channel.name}</h2>
        <p className="text-amber-400 mt-4 font-mono text-sm">
          This gateway ({channel.type}) is not connected yet. Admin will enable it shortly.
        </p>
      </div>
    );
  }

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(channel.upi_id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!utr.trim()) return toast.error("Enter the UTR / transaction id");
    if (amount < channel.min_amount || amount > channel.max_amount) {
      return toast.error(`Amount must be between ₹${channel.min_amount} and ₹${channel.max_amount}`);
    }
    setBusy(true);
    try {
      await api.post("/payments/manual/submit", {
        channel_id: channel.id,
        amount: Number(amount),
        utr: utr.trim(),
        note: note.trim() || null,
        screenshot_url: screenshot.trim() || null,
      });
      toast.success("Submitted! Admin will approve within minutes.");
      onSubmitted?.();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
      {/* Payment instructions */}
      <div className="card-surface rounded-2xl p-6">
        <button onClick={onBack} className="inline-flex items-center gap-2 text-xs text-slate-400 mb-5" data-testid="manual-back">
          <ArrowLeft className="w-4 h-4" /> all channels
        </button>
        <div className="text-xs uppercase tracking-widest text-yellow-400 font-mono">Pay via</div>
        <h2 className="font-heading text-3xl font-black mt-1">{channel.name}</h2>

        {channel.qr_image_url ? (
          <img
            src={channel.qr_image_url}
            alt="UPI QR"
            className="w-56 h-56 object-contain mx-auto my-6 bg-white rounded-xl p-2"
            data-testid="channel-qr"
          />
        ) : (
          <div className="w-56 h-56 mx-auto my-6 rounded-xl border-2 border-dashed border-white/10 flex flex-col items-center justify-center text-slate-500 text-xs font-mono">
            <ImageIcon className="w-8 h-8 mb-2" /> QR not configured
          </div>
        )}

        {channel.upi_id && (
          <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/5 p-4 mb-4">
            <div className="text-[10px] uppercase tracking-widest text-slate-400 font-bold mb-1">UPI ID</div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-yellow-300 break-all">{channel.upi_id}</span>
              <button onClick={copyUpi} data-testid="copy-upi" className="px-3 py-1.5 rounded-md text-xs border border-white/10 inline-flex items-center gap-1.5 hover:bg-white/5">
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            {channel.account_name && (
              <div className="text-xs text-slate-500 font-mono mt-2">Account: {channel.account_name}</div>
            )}
          </div>
        )}

        {channel.instructions && (
          <p className="text-sm text-slate-300 leading-relaxed font-mono whitespace-pre-line">
            {channel.instructions}
          </p>
        )}
      </div>

      {/* Submit UTR */}
      <form onSubmit={submit} className="card-surface rounded-2xl p-6 space-y-4" data-testid="manual-form">
        <h3 className="font-heading text-xl font-black">Submit your payment</h3>

        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Amount (₹)</label>
          <input
            type="number"
            min={channel.min_amount}
            max={channel.max_amount}
            value={amount}
            onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
            data-testid="manual-amount"
            className={`mt-2 ${STAKE_INPUT_CLASS}`}
          />
          <div className="flex flex-wrap gap-2 mt-2">
            {(channel.fixed_amounts || []).map((amt) => (
              <button key={amt} type="button" onClick={() => setAmount(amt)} className="text-xs font-mono px-3 py-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/5">
                ₹{amt.toLocaleString()}
              </button>
            ))}
          </div>
          <div className="text-[10px] text-slate-500 font-mono mt-2">
            min ₹{channel.min_amount.toLocaleString()} · max ₹{channel.max_amount.toLocaleString()}
          </div>
        </div>

        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">UTR / Transaction ID</label>
          <input
            type="text"
            value={utr}
            onChange={(e) => setUtr(e.target.value.toUpperCase())}
            placeholder="e.g. 123456789012"
            data-testid="manual-utr"
            className={`mt-2 ${STAKE_INPUT_CLASS}`}
          />
          <div className="text-[10px] text-slate-500 font-mono mt-1">
            From your payment app — required for verification.
          </div>
        </div>

        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Screenshot URL <span className="text-slate-600 font-normal normal-case">(optional)</span></label>
          <input
            type="url"
            value={screenshot}
            onChange={(e) => setScreenshot(e.target.value)}
            placeholder="paste a link to your payment screenshot"
            data-testid="manual-screenshot"
            className={`mt-2 ${STAKE_INPUT_CLASS} text-sm`}
          />
        </div>

        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Note <span className="text-slate-600 font-normal normal-case">(optional)</span></label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="any extra info for admin"
            data-testid="manual-note"
            className={`mt-2 ${STAKE_INPUT_CLASS} text-sm resize-none`}
          />
        </div>

        <button type="submit" disabled={busy} data-testid="manual-submit"
                className="btn-gold w-full py-3 rounded-md text-sm inline-flex items-center justify-center gap-2">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          Submit ₹{Number(amount).toLocaleString()} request
        </button>
        <p className="text-[10px] text-slate-500 font-mono text-center">
          Coins credit after admin verifies your UTR — usually within 5 minutes.
        </p>
      </form>
    </div>
  );
}

function MyRechargeHistory({ items }) {
  if (items.length === 0) return (
    <div className="card-surface rounded-2xl p-10 text-center text-sm text-slate-500 font-mono">
      <ScrollText className="w-7 h-7 mx-auto mb-3 text-slate-700" />
      No recharge requests yet.
    </div>
  );
  const statusMeta = {
    pending: { icon: <Clock className="w-4 h-4" />, color: "text-amber-300", border: "border-amber-500/30", bg: "bg-amber-500/10" },
    approved: { icon: <CheckCircle2 className="w-4 h-4" />, color: "text-emerald-300", border: "border-emerald-500/30", bg: "bg-emerald-500/10" },
    rejected: { icon: <XCircle className="w-4 h-4" />, color: "text-red-300", border: "border-red-500/30", bg: "bg-red-500/10" },
  };
  return (
    <div className="card-surface rounded-2xl overflow-hidden" data-testid="my-recharges">
      {items.map((p) => {
        const s = statusMeta[p.status] || statusMeta.pending;
        return (
          <div key={p.id} className="grid grid-cols-12 gap-3 px-5 py-4 border-b border-white/5 last:border-b-0 items-center">
            <div className="col-span-12 sm:col-span-3">
              <div className="text-xs font-mono text-slate-400 uppercase">{p.channel_name}</div>
              <div className="text-[10px] font-mono text-slate-600">{new Date(p.created_at).toLocaleString()}</div>
            </div>
            <div className="col-span-6 sm:col-span-3">
              <div className="font-mono text-2xl text-yellow-300 font-bold">{formatINR(p.amount)}</div>
            </div>
            <div className="col-span-6 sm:col-span-4">
              <div className="text-[10px] uppercase tracking-widest text-slate-500">UTR</div>
              <div className="font-mono text-xs text-slate-300 break-all">{p.utr}</div>
              {p.review_note && <div className="text-[10px] text-slate-500 mt-1">note: {p.review_note}</div>}
            </div>
            <div className="col-span-12 sm:col-span-2 sm:text-right">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono uppercase tracking-widest ${s.bg} ${s.color} border ${s.border}`}>
                {s.icon} {p.status}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
