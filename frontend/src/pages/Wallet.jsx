import { useEffect, useState, useCallback, useRef } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import {
  Coins, ShoppingBag, Loader2, Smartphone, Copy, Check, ArrowLeft, Clock, CheckCircle2,
  XCircle, Image as ImageIcon, ScrollText, Wallet as WalletIcon, Banknote, Send, Gift, Sparkles,
  Lock, Bitcoin,
} from "lucide-react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { UsdtOrderFlow } from "../components/wallet/UsdtOrderFlow";

const STAKE_INPUT_CLASS = "w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg outline-none focus:border-yellow-500";

export default function Wallet() {
  const { user, refresh } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get("tab") || "recharge";
  const [tab, setTab] = useState(initialTab);
  const [currency, setCurrency] = useState("inr"); // inr | usdt
  const [channels, setChannels] = useState([]);
  const [activeChannel, setActiveChannel] = useState(null);
  const [packs, setPacks] = useState([]);
  const [myPayments, setMyPayments] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [wdLimits, setWdLimits] = useState({ min: 100, max: 100000, usdt_enabled: false, bank_accounts: [] });
  const [busy, setBusy] = useState(null);
  const loadAllRef = useRef(null);

  const switchTab = (t) => {
    setTab(t);
    setSearchParams({ tab: t });
    setActiveChannel(null);
    if (t === "history" || t === "withdrawals") loadAllRef.current?.();
  };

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
      if (!ch.data.channels.some((c) => c.type === "manual_upi" || c.type === "razorpay")) setCurrency("usdt");
      setPacks(pk.data.packs || []);
      setMyPayments(mp.data.items);
      setWithdrawals(wd.data.items);
      setWdLimits(wl.data);
    } catch (e) { toast.error(errorText(e)); }
  }, []);

  useEffect(() => { loadAllRef.current = loadAll; loadAll(); }, [loadAll]);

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
      <div className="mb-6">
        <h1 className="font-heading text-3xl font-semibold inline-flex items-center gap-2">
          <WalletIcon className="w-7 h-7 text-yellow-400" /> Wallet
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Balance: <span className="font-semibold text-yellow-300" data-testid="wallet-balance">{formatINR(user.coins)}</span>
        </p>
      </div>

      <FirstDepositBonusBanner />
      {/* Tabs */}
      <div className="flex gap-2 border-b border-white/5 mb-6 overflow-x-auto" data-testid="wallet-tabs">
        {[
          { id: "recharge", label: "Recharge" },
          { id: "withdraw", label: "Withdraw" },
          { id: "history", label: "Recharge history" },
          { id: "withdrawals", label: "Withdraw history" },
        ].map((t) => (
          <button key={t.id} onClick={() => switchTab(t.id)} data-testid={`wallet-tab-${t.id}`}
                  className={`px-4 py-2 text-sm whitespace-nowrap uppercase tracking-widest border-b-2 transition-colors ${tab === t.id ? "border-yellow-500 text-yellow-300" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "recharge" && (
        activeChannel && activeChannel.type === "manual_usdt" && activeChannel.usdt_network !== "BEP-20" ? (
          <UsdtOrderFlow
            channel={activeChannel}
            onBack={() => setActiveChannel(null)}
            onCredited={(toHistory) => { loadAll(); refresh(); if (toHistory) { setActiveChannel(null); switchTab("history"); } }}
          />
        ) : activeChannel ? (
          <ManualRechargeForm
            channel={activeChannel}
            onBack={() => setActiveChannel(null)}
            onSubmitted={() => { setActiveChannel(null); switchTab("history"); loadAll(); refresh(); }}
          />
        ) : (
          <>
            {channels.some((c) => c.type === "manual_upi") && (
            <div className="inline-flex gap-2 bg-black/30 border border-white/10 rounded-lg p-1 mb-5" data-testid="recharge-currency-toggle">
              <button onClick={() => setCurrency("inr")} data-testid="recharge-cur-inr"
                      className={`px-4 py-1.5 rounded-md text-xs uppercase tracking-widest ${currency === "inr" ? "bg-yellow-500/15 text-yellow-300" : "text-slate-400"}`}>₹ INR</button>
              <button onClick={() => setCurrency("usdt")} data-testid="recharge-cur-usdt"
                      className={`px-4 py-1.5 rounded-md text-xs uppercase tracking-widest ${currency === "usdt" ? "bg-emerald-500/15 text-emerald-300" : "text-slate-400"}`}>USDT</button>
            </div>
            )}
            <ChannelGrid
              channels={channels.filter((c) => (currency === "usdt" ? (c.type === "manual_usdt" || c.type === "nowpayments") : c.type === "manual_upi"))}
              onPick={setActiveChannel}
              currency={currency}
            />
            {currency === "usdt" && (
              <div className="mt-5 p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-xs text-emerald-200/90">
                <b>+2% bonus on every crypto recharge.</b> Auto-credited the moment your transaction confirms on chain.
                <br />
                After at least one USDT recharge is approved, USDT withdrawals will unlock automatically.
              </div>
            )}
          </>
        )
      )}

      {tab === "history" && <MyRechargeHistory items={myPayments} />}

      {tab === "withdraw" && (
        <WithdrawForm
          limits={wdLimits}
          userCoins={user.coins}
          onSubmitted={() => { switchTab("withdrawals"); loadAll(); refresh(); }}
        />
      )}

      {tab === "withdrawals" && <MyWithdrawals items={withdrawals} />}
    </div>
  );
}

function ChannelGrid({ channels, onPick, currency }) {
  if (channels.length === 0) {
    return <div className="card-surface rounded-xl p-10 text-center text-sm text-slate-500 font-mono">
      No {currency === "usdt" ? "USDT" : "INR"} recharge channels available right now. Please check back soon.
    </div>;
  }
  const typeIcon = {
    manual_upi: <Smartphone className="w-7 h-7 text-yellow-400" />,
    manual_usdt: <Bitcoin className="w-7 h-7 text-emerald-400" />,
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
          className="card-surface rounded-xl p-6 text-left hover:border-yellow-500/40 transition-all group"
        >
          <div className="flex items-start justify-between mb-3">
            {typeIcon[c.type] || typeIcon.manual_upi}
            <span className="text-[10px] uppercase tracking-widest font-mono text-slate-500 px-2 py-1 rounded-full border border-white/10">
              {c.type === "manual_usdt" ? `USDT · ${c.usdt_network || "TRC-20"}` : c.type.replace("_", " ")}
            </span>
          </div>
          <h3 className="font-heading text-xl font-semibold">{c.name}</h3>
          <p className="text-xs text-slate-400 mt-2 font-mono">
            {c.currency === "usdt" || c.type === "nowpayments" ? "$" : "₹"}{c.min_amount.toLocaleString()} – {c.currency === "usdt" || c.type === "nowpayments" ? "$" : "₹"}{c.max_amount.toLocaleString()}
          </p>
          {!(c.type === "manual_upi" || c.type === "manual_usdt") && (
            <p className="text-[10px] text-amber-400 mt-3 font-mono uppercase tracking-widest">Coming soon · admin setup pending</p>
          )}
        </button>
      ))}
    </div>
  );
}

function ManualRechargeForm({ channel, onBack, onSubmitted }) {
  const { user } = useAuth();
  const [amount, setAmount] = useState(channel.fixed_amounts?.[0] || channel.min_amount);
  const [utr, setUtr] = useState("");
  const [note, setNote] = useState("");
  const [screenshot, setScreenshot] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const isUsdt = channel.type === "manual_usdt";
  const network = channel.usdt_network || "TRC-20";
  const isBep = isUsdt && network === "BEP-20";
  const sym = isUsdt ? "$" : "₹";
  const idLabel = isUsdt ? "USDT address" : "UPI ID";
  const idValue = isUsdt ? channel.usdt_address : channel.upi_id;
  const upiRef = `LMX${(user?.username || "").slice(0, 12).toUpperCase()}`;
  const upiUri = !isUsdt && channel.upi_id
    ? `upi://pay?pa=${encodeURIComponent(channel.upi_id)}&pn=${encodeURIComponent(channel.account_name || "Loomix")}&am=${Number(amount) || 0}&cu=INR&tn=${upiRef}`
    : null;

  if (!(channel.type === "manual_upi" || channel.type === "manual_usdt" || channel.type === "nowpayments")) {
    return (
      <div className="card-surface rounded-xl p-8 text-center">
        <button onClick={onBack} className="inline-flex items-center gap-2 text-xs text-slate-400 mb-6"><ArrowLeft className="w-4 h-4" /> back</button>
        <h2 className="font-heading text-2xl font-semibold">{channel.name}</h2>
        <p className="text-amber-400 mt-4 font-mono text-sm">
          This gateway ({channel.type}) is not connected yet. Admin will enable it shortly.
        </p>
      </div>
    );
  }

  if (channel.type === "nowpayments") {
    return <NowPaymentsForm channel={channel} onBack={onBack} onSubmitted={onSubmitted} />;
  }

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(idValue || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!utr.trim()) return toast.error(`Enter the ${isUsdt ? "transaction id (txid)" : "UTR"}`);
    if (amount < channel.min_amount || amount > channel.max_amount) {
      return toast.error(`Amount must be between ${sym}${channel.min_amount} and ${sym}${channel.max_amount}`);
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
        <h2 className="font-heading text-3xl font-semibold mt-1">{channel.name}</h2>

        {upiUri ? (
          <div className="my-6 text-center" data-testid="upi-dynamic-qr">
            <div className="mx-auto w-56 h-56 bg-white rounded-xl p-3"><QRCodeSVG value={upiUri} size={200} /></div>
            <div className="text-[11px] text-slate-400 mt-2 font-mono">QR includes ₹{Number(amount).toLocaleString()} · ref {upiRef}</div>
            <a href={upiUri} data-testid="upi-open-app"
               className="btn-gold inline-flex items-center justify-center gap-2 mt-3 px-5 py-2.5 rounded-md text-sm md:hidden">
              <Smartphone className="w-4 h-4" /> Pay in UPI app
            </a>
          </div>
        ) : isUsdt && channel.usdt_address && !channel.qr_image_url ? (
          <div className="clay-chip mx-auto my-6 w-64 h-64 flex items-center justify-center p-3" data-testid="usdt-qr">
            <div className="bg-white rounded-xl p-3"><QRCodeSVG value={channel.usdt_address} size={208} /></div>
          </div>
        ) : channel.qr_image_url ? (
          <div className="clay-chip mx-auto my-6 w-64 h-64 flex items-center justify-center p-3">
            <img
              src={channel.qr_image_url}
              alt="UPI QR"
              className="w-full h-full object-contain bg-white rounded-xl"
              data-testid="channel-qr"
            />
          </div>
        ) : (
          <div className="clay-chip mx-auto my-6 w-64 h-64 flex flex-col items-center justify-center text-slate-500 text-xs">
            <ImageIcon className="w-10 h-10 mb-2 opacity-50" /> QR not configured
          </div>
        )}

        {idValue && (
          <div className="clay-gold p-5 mb-4" data-testid="upi-clay-card">
            <div className="text-[10px] uppercase tracking-[0.3em] text-yellow-300/80 mb-2">{idLabel}{isUsdt && <span className="ml-2 text-[9px] text-emerald-300" data-testid="usdt-network-badge">{network}</span>}</div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-heading text-yellow-200 text-lg font-bold break-all">{idValue}</span>
              <button onClick={copyId} data-testid="copy-upi"
                      className="clay-chip px-3 py-2 text-xs inline-flex items-center gap-1.5 hover:brightness-110 active:scale-95 transition-all">
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            {channel.account_name && !isUsdt && (
              <div className="mt-3 pt-3 border-t border-yellow-500/15">
                <div className="text-[10px] uppercase tracking-widest text-yellow-300/60">Account</div>
                <div className="text-sm text-yellow-100/90 mt-0.5">{channel.account_name}</div>
              </div>
            )}
          </div>
        )}

        {isUsdt && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 mb-4 text-xs text-amber-100/90 leading-relaxed" data-testid="usdt-network-warning">
            Send only <b>USDT</b> on the <b>{isBep ? "BNB Smart Chain (BEP-20)" : "Tron (TRC-20)"}</b> network to this address.
            Other tokens or networks will be lost. Credited automatically after {isBep ? "15 block confirmations" : "network confirmation"}.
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
      <form onSubmit={submit} className="card-surface rounded-xl p-6 space-y-4" data-testid="manual-form">
        <h3 className="font-heading text-xl font-semibold">Submit your payment</h3>

        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Amount ({isUsdt ? "USDT" : "₹"})</label>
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
                {sym}{amt.toLocaleString()}
              </button>
            ))}
          </div>
          <div className="text-[10px] text-slate-500 font-mono mt-2">
            min {sym}{channel.min_amount.toLocaleString()} · max {sym}{channel.max_amount.toLocaleString()}
          </div>
        </div>

        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">{isUsdt ? "Transaction hash (txid)" : "UTR / Transaction ID"}</label>
          <input
            type="text"
            value={utr}
            onChange={(e) => setUtr(isUsdt ? e.target.value.trim() : e.target.value.toUpperCase())}
            placeholder={isBep ? "0x… (66 characters)" : isUsdt ? "64-character Tron txid" : "e.g. 123456789012"}
            data-testid="manual-utr"
            className={`mt-2 ${STAKE_INPUT_CLASS}`}
          />
          <div className="text-[10px] text-slate-500 font-mono mt-1">
            {isUsdt ? "Copy it from your wallet's transaction details after sending." : "From your payment app — required for verification."}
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
          Submit {sym}{Number(amount).toLocaleString()} request
        </button>
        <p className="text-[10px] text-slate-500 font-mono text-center">
          {isUsdt ? "We verify your txid on-chain and credit automatically — usually within a few minutes." : "Your balance is credited after admin verifies your UTR — usually within 5 minutes."}
        </p>
      </form>
    </div>
  );
}

function MyRechargeHistory({ items }) {
  if (items.length === 0) return (
    <div className="card-surface rounded-xl p-10 text-center text-sm text-slate-500 font-mono">
      <ScrollText className="w-7 h-7 mx-auto mb-3 text-slate-700" />
      No recharge requests yet.
    </div>
  );
  const statusMeta = {
    pending: { icon: <Clock className="w-4 h-4" />, color: "text-amber-300", border: "border-amber-500/30", bg: "bg-amber-500/10" },
    approved: { icon: <CheckCircle2 className="w-4 h-4" />, color: "text-emerald-300", border: "border-emerald-500/30", bg: "bg-emerald-500/10" },
    rejected: { icon: <XCircle className="w-4 h-4" />, color: "text-red-300", border: "border-red-500/30", bg: "bg-red-500/10" },
    awaiting: { icon: <Loader2 className="w-4 h-4 animate-spin" />, color: "text-sky-300", border: "border-sky-500/30", bg: "bg-sky-500/10" },
    expired: { icon: <XCircle className="w-4 h-4" />, color: "text-zinc-400", border: "border-white/10", bg: "bg-white/5" },
  };
  return (
    <div className="card-surface rounded-xl overflow-hidden" data-testid="my-recharges">
      {items.map((p) => {
        const s = statusMeta[p.status] || statusMeta.pending;
        return (
          <div key={p.id} className="grid grid-cols-12 gap-3 px-5 py-4 border-b border-white/5 last:border-b-0 items-center">
            <div className="col-span-12 sm:col-span-3">
              <div className="text-xs font-mono text-slate-400 uppercase">{p.channel_name}</div>
              <div className="text-[10px] font-mono text-slate-600">{new Date(p.created_at).toLocaleString()}</div>
            </div>
            <div className="col-span-6 sm:col-span-3">
              <div className="font-mono text-2xl text-yellow-300 font-bold">{p.currency === "usdt" ? `$${p.pay_amount ? p.pay_amount.toFixed(4) : p.amount}` : formatINR(p.amount)}</div>
              {p.credited_coins ? <div className="text-[10px] font-mono text-emerald-300">credited ₹{p.credited_coins.toLocaleString()}</div> : null}
            </div>
            <div className="col-span-6 sm:col-span-4">
              <div className="text-[10px] uppercase tracking-widest text-slate-500">{p.utr?.startsWith("ORD-") ? "Order" : p.currency === "usdt" ? "Txid" : "UTR"}</div>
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
  const navigate = useNavigate();
  const [method, setMethod] = useState("upi"); // upi | bank | usdt
  const [amount, setAmount] = useState(limits.min);
  const [upiId, setUpiId] = useState("");
  const [accountName, setAccountName] = useState("");
  const [bankId, setBankId] = useState(limits.bank_accounts?.[0]?.id || "");
  const [usdtAddr, setUsdtAddr] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const usdtLocked = !limits.usdt_enabled;

  const submit = async (e) => {
    e.preventDefault();
    if (!accountName.trim()) return toast.error("Enter the account holder name");
    if (method === "upi" && !upiId.trim()) return toast.error("Enter your UPI ID");
    if (method === "bank" && !bankId) return toast.error("Pick a bank account (add one under Bank card)");
    if (method === "usdt") {
      if (usdtLocked) return toast.error("USDT withdraws unlock only after a USDT recharge.");
      if (!usdtAddr.trim()) return toast.error("Enter your TRC-20 USDT address");
    }
    if (amount < limits.min || amount > limits.max) {
      return toast.error(`Amount must be between ₹${limits.min} and ₹${limits.max}`);
    }
    if (amount > userCoins) return toast.error("Not enough balance");
    setBusy(true);
    try {
      await api.post("/withdrawals/submit", {
        amount: Number(amount),
        method,
        currency: method === "usdt" ? "usdt" : "inr",
        upi_id: method === "upi" ? upiId.trim() : null,
        bank_account_id: method === "bank" ? bankId : null,
        usdt_address: method === "usdt" ? usdtAddr.trim() : null,
        account_name: accountName.trim(),
        note: note.trim() || null,
      });
      toast.success("Withdrawal request submitted. Admin will pay within a few hours.");
      onSubmitted?.();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card-surface rounded-xl p-6 space-y-4 max-w-xl" data-testid="withdraw-form">
      <div className="flex items-center gap-2 mb-2">
        <Banknote className="w-5 h-5 text-yellow-400" />
        <h2 className="font-heading text-xl font-semibold">Withdraw funds</h2>
      </div>
      <p className="text-xs text-slate-400">
        The amount is deducted from your balance instantly. Admin pays within a few hours after approval.
        Min ₹{limits.min.toLocaleString()} · Max ₹{limits.max.toLocaleString()}.
      </p>

      {/* Method picker */}
      <div className="grid grid-cols-3 gap-2" data-testid="withdraw-method-picker">
        <button type="button" onClick={() => setMethod("upi")}
                data-testid="wm-upi"
                className={`px-3 py-2 rounded-lg text-xs uppercase tracking-widest border inline-flex items-center justify-center gap-2
                            ${method === "upi" ? "bg-yellow-500/10 text-yellow-300 border-yellow-500/40" : "bg-black/30 text-slate-400 border-white/10"}`}>
          <Smartphone className="w-4 h-4" /> UPI
        </button>
        <button type="button" onClick={() => setMethod("bank")}
                data-testid="wm-bank"
                className={`px-3 py-2 rounded-lg text-xs uppercase tracking-widest border inline-flex items-center justify-center gap-2
                            ${method === "bank" ? "bg-yellow-500/10 text-yellow-300 border-yellow-500/40" : "bg-black/30 text-slate-400 border-white/10"}`}>
          <Banknote className="w-4 h-4" /> Bank
        </button>
        <button type="button" onClick={() => setMethod("usdt")}
                data-testid="wm-usdt"
                className={`px-3 py-2 rounded-lg text-xs uppercase tracking-widest border inline-flex items-center justify-center gap-2 relative
                            ${method === "usdt" ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/40" : "bg-black/30 text-slate-400 border-white/10"}`}>
          {usdtLocked && <Lock className="w-3 h-3 absolute top-1.5 right-1.5 text-slate-500" />}
          <Bitcoin className="w-4 h-4" /> USDT
        </button>
      </div>

      {method === "usdt" && usdtLocked && (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200" data-testid="usdt-lock-banner">
          <b>USDT withdrawals are locked.</b> Recharge with USDT (TRC-20) at least once to unlock USDT payouts.
        </div>
      )}

      {limits.bonus_playthrough && !limits.bonus_playthrough.met && (
        <div className="p-4 rounded-lg border border-white/10 bg-[#1B1D21] text-xs" data-testid="bonus-playthrough-banner">
          <div className="flex items-center justify-between mb-2">
            <span className="text-zinc-200 font-medium">Bonus play-through</span>
            <span className="font-mono tabular-nums text-[#F5C518]" data-testid="bonus-playthrough-pct">{limits.bonus_playthrough.pct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
            <div className="h-full bg-[#F5C518] transition-[width] duration-500" style={{ width: `${limits.bonus_playthrough.pct}%` }} />
          </div>
          <p className="text-zinc-400 mt-2 leading-relaxed">
            Bonuses unlock as you play. Each bet counts by the game's margin — Color Red/Green and single digits clear fastest, Coin Flip and BeadFall slowest.
          </p>
        </div>
      )}
      {limits.deposit && !limits.deposit.met && (
        <div className="p-4 rounded-lg border border-yellow-500/30 bg-yellow-500/10 text-yellow-200 text-xs" data-testid="deposit-lock-banner">
          <b>Recharge required:</b> make at least ₹{limits.deposit.required.toLocaleString()} in total recharges before your first withdrawal
          (so far ₹{limits.deposit.total.toLocaleString()}).
        </div>
      )}
      <WagerLockBanner wager={limits.wager} />
      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Amount (₹)</label>
        <input type="number" min={limits.min} max={limits.max} value={amount}
               onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
               data-testid="withdraw-amount"
               className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 text-lg outline-none focus:border-yellow-500" />
        <div className="text-[10px] text-slate-500 mt-1">balance ₹{userCoins.toLocaleString()}</div>
      </div>

      {method === "upi" && (
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Your UPI ID</label>
          <input type="text" value={upiId} onChange={(e) => setUpiId(e.target.value)}
                 placeholder="yourname@bank"
                 data-testid="withdraw-upi"
                 className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 outline-none focus:border-yellow-500" />
        </div>
      )}

      {method === "bank" && (
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Bank account</label>
          {limits.bank_accounts?.length === 0 ? (
            <div className="mt-2 p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex items-center justify-between">
              <span>No saved bank accounts.</span>
              <button type="button" onClick={() => navigate("/account/bank")}
                      className="text-yellow-300 underline">Add one</button>
            </div>
          ) : (
            <select value={bankId} onChange={(e) => setBankId(e.target.value)} data-testid="withdraw-bank-pick"
                    className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 outline-none focus:border-yellow-500">
              {limits.bank_accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label || a.bank_name || "Bank"} · {a.upi_id || `${a.account_number} (${a.ifsc})`}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {method === "usdt" && !usdtLocked && (
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">USDT TRC-20 address</label>
          <input type="text" value={usdtAddr} onChange={(e) => setUsdtAddr(e.target.value)}
                 placeholder="Txxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                 data-testid="withdraw-usdt-addr"
                 className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono outline-none focus:border-emerald-500" />
        </div>
      )}

      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Account holder name</label>
        <input type="text" value={accountName} onChange={(e) => setAccountName(e.target.value)}
               placeholder="As per bank / wallet records"
               data-testid="withdraw-account-name"
               className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 outline-none focus:border-yellow-500" />
      </div>

      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Note <span className="text-slate-600 font-normal normal-case">(optional)</span></label>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
                  data-testid="withdraw-note"
                  className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 text-sm outline-none focus:border-yellow-500 resize-none" />
      </div>

      <button type="submit" disabled={busy || (method === "usdt" && usdtLocked)} data-testid="withdraw-submit"
              className="btn-gold w-full py-3 rounded-md text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        Withdraw ₹{Number(amount).toLocaleString()}
      </button>
      <p className="text-[10px] text-slate-500 text-center">
        If rejected, the amount is refunded to your balance automatically.
      </p>
    </form>
  );
}

function MyWithdrawals({ items }) {
  if (items.length === 0) return (
    <div className="card-surface rounded-xl p-10 text-center text-sm text-slate-500" data-testid="my-withdrawals">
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
    <div className="card-surface rounded-xl overflow-hidden" data-testid="my-withdrawals">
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
        <div className="font-heading text-lg sm:text-xl font-semibold text-yellow-100 mt-0.5">
          Get +{bonus.percent}% extra <span className="text-yellow-300">— up to ₹{bonus.max_bonus.toLocaleString()}</span>
        </div>
        <div className="text-xs text-yellow-100/70 mt-1">
          Recharge ₹{bonus.min_deposit.toLocaleString()}+ now and we&apos;ll add the bonus instantly on approval.
        </div>
      </div>
      <Sparkles className="w-6 h-6 text-yellow-300 hidden sm:block" />
    </div>
  );
}

function NowPaymentsForm({ channel, onBack }) {
  const [amount, setAmount] = useState(channel.fixed_amounts?.[0] || channel.min_amount);
  const [payCurrency, setPayCurrency] = useState("usdttrc20");
  const [busy, setBusy] = useState(false);

  const start = async () => {
    if (amount < channel.min_amount || amount > channel.max_amount) {
      return toast.error(`Amount must be between $${channel.min_amount} and $${channel.max_amount}`);
    }
    setBusy(true);
    try {
      const r = await api.post("/payments/nowpayments/create", {
        channel_id: channel.id,
        amount: Number(amount),
        pay_currency: payCurrency,
      });
      const url = r.data.invoice_url;
      if (url) {
        window.location.href = url;
      } else {
        toast.success("Invoice created — check your wallet history shortly.");
      }
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-xl mx-auto">
      <button onClick={onBack} data-testid="nowp-back"
              className="inline-flex items-center gap-2 text-xs text-slate-400 mb-5">
        <ArrowLeft className="w-4 h-4" /> all channels
      </button>
      <div className="aurora-card p-7" data-testid="nowp-form">
        <div className="text-xs uppercase tracking-widest text-yellow-400">Pay via</div>
        <h2 className="font-heading text-3xl font-semibold mt-1">{channel.name}</h2>
        <p className="text-slate-400 text-sm mt-2">
          Hosted crypto checkout powered by NOWPayments. <b className="text-emerald-300">+2% bonus</b> auto-applied when your payment confirms.
        </p>

        <div className="mt-5">
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Amount (USD)</label>
          <input type="number" min={channel.min_amount} max={channel.max_amount} value={amount}
                 onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
                 data-testid="nowp-amount"
                 className={`mt-2 ${STAKE_INPUT_CLASS}`} />
          <div className="flex flex-wrap gap-2 mt-2">
            {(channel.fixed_amounts || []).map((amt) => (
              <button key={amt} type="button" onClick={() => setAmount(amt)}
                      className="text-xs font-mono px-3 py-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/5">
                ${amt.toLocaleString()}
              </button>
            ))}
          </div>
          <div className="text-[10px] text-slate-500 font-mono mt-2">
            min ${channel.min_amount.toLocaleString()} · max ${channel.max_amount.toLocaleString()}
          </div>
        </div>

        <div className="mt-5">
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Pay with</label>
          <select value={payCurrency} onChange={(e) => setPayCurrency(e.target.value)}
                  data-testid="nowp-currency"
                  className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 outline-none focus:border-yellow-500">
            <option value="usdttrc20">USDT (TRC-20) · low fees</option>
            <option value="usdterc20">USDT (ERC-20)</option>
            <option value="btc">Bitcoin</option>
            <option value="eth">Ethereum</option>
            <option value="ltc">Litecoin</option>
            <option value="bnbbsc">BNB (BSC)</option>
            <option value="trx">Tron (TRX)</option>
          </select>
        </div>

        <button onClick={start} disabled={busy} data-testid="nowp-pay"
                className="btn-gold w-full mt-6 py-3 rounded-md text-sm inline-flex items-center justify-center gap-2">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bitcoin className="w-4 h-4" />}
          Continue to NOWPayments
        </button>
        <p className="text-[10px] text-slate-500 mt-3 text-center">
          You will be redirected to NOWPayments&apos; secure checkout. Your balance auto-credits when the transaction confirms.
        </p>
      </div>
    </div>
  );
}


function WagerLockBanner({ wager }) {
  if (!wager) return null;
  const progress = wager.progress || 0;
  const required = wager.required || 0;
  if (required <= 0) return null;
  const pct = Math.min(100, Math.round((progress / required) * 100));
  const remaining = wager.remaining || 0;
  const hedgeCount = wager.hedge_bet_count || 0;
  return (
    <div
      className={`p-4 rounded-lg border text-xs space-y-2 ${
        wager.unlocked
          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
          : "bg-yellow-500/10 border-yellow-500/30 text-yellow-200"
      }`}
      data-testid="wager-lock-banner"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="font-bold">
          {wager.unlocked ? "Withdrawal unlocked" : "Withdrawal locked · wager more to unlock"}
        </div>
        <div className="font-mono text-sm" data-testid="wager-progress-text">
          ₹{progress.toLocaleString()} / ₹{required.toLocaleString()}
        </div>
      </div>
      {!wager.unlocked && (
        <>
          <div className="w-full h-2 bg-black/40 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-yellow-400 to-amber-500 transition-all"
              style={{ width: `${pct}%` }}
              data-testid="wager-progress-bar"
            />
          </div>
          <div className="text-[11px] opacity-90">
            Wager <b>₹{remaining.toLocaleString()}</b> more on lottery/dice/flip to unlock withdrawals.
            Signup bonus must be wagered <b>2×</b>, and every recharge and bonus <b>1×</b>, before any payout.
          </div>
        </>
      )}
      {hedgeCount > 0 && wager.hedge_notice && (
        <div className="mt-2 p-2.5 rounded bg-red-500/10 border border-red-500/30 text-red-200 text-[11px] leading-relaxed" data-testid="hedge-notice">
          {wager.hedge_notice}
        </div>
      )}
    </div>
  );
}


