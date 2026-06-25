import { useEffect, useState, useCallback } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  Coins, ShoppingBag, Loader2, Smartphone, Copy, Check, ArrowLeft, Clock, CheckCircle2,
  XCircle, Image as ImageIcon, ScrollText, Wallet as WalletIcon, Banknote, Send, Gift, Sparkles,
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
  const [withdrawals, setWithdrawals] = useState([]);
  const [wdLimits, setWdLimits] = useState({ min: 100, max: 100000 });
  const [busy, setBusy] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [ch, pk, mp, wd, wl] = await Promise.all([
        api.get("/payment-channels"),
        api.get("/coin-packs").catch(() => ({ data: { packs: [] } })),
        api.get("/payments/manual/mine"),
        api.get("/withdrawals/mine"),
        api.get("/withdrawals/limits"),
      ]);
      setChannels(ch.data.channels);
      setPacks(pk.data.packs || []);
      setMyPayments(mp.data.items);
      setWithdrawals(wd.data.items);
      setWdLimits(wl.data);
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
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold">// wallet</span>
          <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2 inline-flex items-center gap-3">
            <WalletIcon className="w-9 h-9 text-yellow-400" /> Top up
          </h1>
        </div>
        <div className="clay-gold px-7 py-5 min-w-[260px]">
          <div className="text-[10px] uppercase tracking-[0.3em] text-yellow-300/80 font-bold">Current balance</div>
          <div className="font-heading text-4xl text-yellow-200 font-black flex items-center gap-2 mt-1" data-testid="wallet-balance">
            {formatINR(user.coins)}
          </div>
        </div>
      </div>

      <FirstDepositBonusBanner />
      {/* Tabs */}
      <div className="flex gap-2 border-b border-white/5 mb-6 overflow-x-auto">
        {[
          { id: "manual", label: "Manual Recharge" },
          { id: "withdraw", label: "Withdraw" },
          { id: "packs", label: "Stripe (cards)" },
          { id: "history", label: "Recharges" },
          { id: "withdrawals", label: "Withdrawals" },
        ].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} data-testid={`wallet-tab-${t.id}`}
                  className={`px-4 py-2 text-sm whitespace-nowrap uppercase tracking-widest border-b-2 transition-colors ${tab === t.id ? "border-yellow-500 text-yellow-300" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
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
              <div className="col-span-full text-sm text-slate-500 py-8 text-center">No top-up packs available right now.</div>
            )}
            {packs.map((p) => (
              <div key={p.id} className="clay p-6 hover:-translate-y-0.5 transition-transform">
                <div className="text-xs uppercase tracking-widest text-slate-500">{p.label}</div>
                <div className="font-heading text-3xl text-yellow-300 mt-2 font-black">
                  {formatINR(p.coins)}
                </div>
                <div className="text-sm text-slate-400 mt-1">Pay {formatINR(p.amount)}</div>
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

      {tab === "withdraw" && (
        <WithdrawForm
          limits={wdLimits}
          userCoins={user.coins}
          onSubmitted={() => { setTab("withdrawals"); loadAll(); refresh(); }}
        />
      )}

      {tab === "withdrawals" && <MyWithdrawals items={withdrawals} />}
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
      {/* Payment instructions — claymorphism */}
      <div className="clay p-6">
        <button onClick={onBack} className="inline-flex items-center gap-2 text-xs text-slate-400 mb-5" data-testid="manual-back">
          <ArrowLeft className="w-4 h-4" /> all channels
        </button>
        <div className="text-xs uppercase tracking-widest text-yellow-400">Pay via</div>
        <h2 className="font-heading text-3xl font-black mt-1">{channel.name}</h2>

        {channel.qr_image_url ? (
          <div className="clay-chip mx-auto my-6 w-64 h-64 flex items-center justify-center p-3">
            <img
              src={channel.qr_image_url}
              alt="UPI QR"
              className="w-full h-full object-contain bg-white rounded-2xl"
              data-testid="channel-qr"
            />
          </div>
        ) : (
          <div className="clay-chip mx-auto my-6 w-64 h-64 flex flex-col items-center justify-center text-slate-500 text-xs">
            <ImageIcon className="w-10 h-10 mb-2 opacity-50" /> QR not configured
          </div>
        )}

        {channel.upi_id && (
          <div className="clay-gold p-5 mb-4" data-testid="upi-clay-card">
            <div className="text-[10px] uppercase tracking-[0.3em] text-yellow-300/80 mb-2">UPI ID</div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-heading text-yellow-200 text-lg font-bold break-all">{channel.upi_id}</span>
              <button onClick={copyUpi} data-testid="copy-upi"
                      className="clay-chip px-3 py-2 text-xs inline-flex items-center gap-1.5 hover:brightness-110 active:scale-95 transition-all">
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            {channel.account_name && (
              <div className="mt-3 pt-3 border-t border-yellow-500/15">
                <div className="text-[10px] uppercase tracking-widest text-yellow-300/60">Account</div>
                <div className="text-sm text-yellow-100/90 mt-0.5">{channel.account_name}</div>
              </div>
            )}
          </div>
        )}

        {channel.instructions && (
          <div className="clay-chip p-4">
            <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
              {channel.instructions}
            </p>
          </div>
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

function WithdrawForm({ limits, userCoins, onSubmitted }) {
  const [amount, setAmount] = useState(limits.min);
  const [upiId, setUpiId] = useState("");
  const [accountName, setAccountName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!upiId.trim()) return toast.error("Enter your UPI ID");
    if (!accountName.trim()) return toast.error("Enter the account holder name");
    if (amount < limits.min || amount > limits.max) {
      return toast.error(`Amount must be between ₹${limits.min} and ₹${limits.max}`);
    }
    if (amount > userCoins) return toast.error("Not enough balance");
    setBusy(true);
    try {
      await api.post("/withdrawals/submit", {
        amount: Number(amount),
        upi_id: upiId.trim(),
        account_name: accountName.trim(),
        note: note.trim() || null,
      });
      toast.success("Withdrawal request submitted. Admin will pay within a few hours.");
      onSubmitted?.();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card-surface rounded-2xl p-6 space-y-4 max-w-xl" data-testid="withdraw-form">
      <div className="flex items-center gap-2 mb-2">
        <Banknote className="w-5 h-5 text-yellow-400" />
        <h2 className="font-heading text-xl font-black">Withdraw to UPI</h2>
      </div>
      <p className="text-xs text-slate-400">
        Coins are deducted instantly and sent to your UPI within a few hours after admin approval.
        Min ₹{limits.min.toLocaleString()} · Max ₹{limits.max.toLocaleString()}.
      </p>

      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Amount (₹)</label>
        <input type="number" min={limits.min} max={limits.max} value={amount}
               onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
               data-testid="withdraw-amount"
               className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 text-lg outline-none focus:border-yellow-500" />
        <div className="text-[10px] text-slate-500 mt-1">balance ₹{userCoins.toLocaleString()}</div>
      </div>

      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Your UPI ID</label>
        <input type="text" value={upiId} onChange={(e) => setUpiId(e.target.value)}
               placeholder="yourname@bank"
               data-testid="withdraw-upi"
               className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 outline-none focus:border-yellow-500" />
      </div>

      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Account holder name</label>
        <input type="text" value={accountName} onChange={(e) => setAccountName(e.target.value)}
               placeholder="As per bank records"
               data-testid="withdraw-account-name"
               className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 outline-none focus:border-yellow-500" />
      </div>

      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Note <span className="text-slate-600 font-normal normal-case">(optional)</span></label>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
                  data-testid="withdraw-note"
                  className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 text-sm outline-none focus:border-yellow-500 resize-none" />
      </div>

      <button type="submit" disabled={busy} data-testid="withdraw-submit"
              className="btn-gold w-full py-3 rounded-md text-sm inline-flex items-center justify-center gap-2">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        Withdraw ₹{Number(amount).toLocaleString()}
      </button>
      <p className="text-[10px] text-slate-500 text-center">
        If rejected, coins are refunded back to your wallet automatically.
      </p>
    </form>
  );
}

function MyWithdrawals({ items }) {
  if (items.length === 0) return (
    <div className="card-surface rounded-2xl p-10 text-center text-sm text-slate-500" data-testid="my-withdrawals">
      <ScrollText className="w-7 h-7 mx-auto mb-3 text-slate-700" />
      No withdrawals yet.
    </div>
  );
  const statusMeta = {
    pending: { icon: <Clock className="w-4 h-4" />, color: "text-amber-300", border: "border-amber-500/30", bg: "bg-amber-500/10" },
    approved: { icon: <CheckCircle2 className="w-4 h-4" />, color: "text-emerald-300", border: "border-emerald-500/30", bg: "bg-emerald-500/10" },
    rejected: { icon: <XCircle className="w-4 h-4" />, color: "text-red-300", border: "border-red-500/30", bg: "bg-red-500/10" },
  };
  return (
    <div className="card-surface rounded-2xl overflow-hidden" data-testid="my-withdrawals">
      {items.map((p) => {
        const s = statusMeta[p.status] || statusMeta.pending;
        return (
          <div key={p.id} className="grid grid-cols-12 gap-3 px-5 py-4 border-b border-white/5 last:border-b-0 items-center">
            <div className="col-span-12 sm:col-span-3">
              <div className="text-xs text-slate-400">to {p.upi_id}</div>
              <div className="text-[10px] text-slate-600">{new Date(p.created_at).toLocaleString()}</div>
            </div>
            <div className="col-span-6 sm:col-span-3">
              <div className="text-2xl text-yellow-300 font-bold">₹{p.amount.toLocaleString()}</div>
            </div>
            <div className="col-span-6 sm:col-span-4 text-xs text-slate-300">
              {p.review_note ? <>note: {p.review_note}</> : null}
              {p.paid_utr ? <><br />UTR: <span className="text-emerald-300">{p.paid_utr}</span></> : null}
            </div>
            <div className="col-span-12 sm:col-span-2 sm:text-right">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs uppercase tracking-widest ${s.bg} ${s.color} border ${s.border}`}>
                {s.icon} {p.status}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}


function FirstDepositBonusBanner() {
  const [bonus, setBonus] = useState(null);
  useEffect(() => {
    (async () => {
      try { const r = await api.get("/promotions/first-deposit-bonus"); setBonus(r.data); }
      catch { /* ignore */ }
    })();
  }, []);
  if (!bonus || !bonus.enabled || bonus.already_received) return null;
  return (
    <div className="clay-gold p-5 mb-6 flex items-center gap-4" data-testid="first-deposit-banner">
      <div className="w-14 h-14 rounded-full bg-yellow-500/20 flex items-center justify-center">
        <Gift className="w-7 h-7 text-yellow-300" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] uppercase tracking-[0.3em] text-yellow-300/70 font-bold">First recharge bonus</div>
        <div className="font-heading text-lg sm:text-xl font-black text-yellow-100 mt-0.5">
          Get +{bonus.percent}% extra <span className="text-yellow-300">— up to ₹{bonus.max_bonus.toLocaleString()}</span>
        </div>
        <div className="text-xs text-yellow-100/70 mt-1">
          Recharge ₹{bonus.min_deposit.toLocaleString()}+ now and we'll add the bonus instantly on approval.
        </div>
      </div>
      <Sparkles className="w-6 h-6 text-yellow-300 hidden sm:block" />
    </div>
  );
}

