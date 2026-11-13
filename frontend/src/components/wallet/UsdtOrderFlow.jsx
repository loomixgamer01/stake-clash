import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ArrowLeft, Copy, Check, Loader2, CheckCircle2, Clock, AlertTriangle, Zap } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../../lib/api";
import { safeCopy } from "../../lib/clipboard";

const INPUT = "w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg outline-none focus:border-yellow-500";

function CopyRow({ label, value, testid, big }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    if (await safeCopy(value)) { setOk(true); setTimeout(() => setOk(false), 1400); }
    else toast.error("Copy failed, long-press to copy");
  };
  return (
    <div className="rounded-lg border border-white/10 bg-[#16181C] p-3">
      <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">{label}</div>
      <div className="flex items-center justify-between gap-3 mt-1">
        <span className={`font-mono break-all ${big ? "text-2xl text-[#F5C518] tabular-nums" : "text-sm text-zinc-200"}`} data-testid={testid}>{value}</span>
        <button type="button" onClick={copy} data-testid={`${testid}-copy`}
                className="shrink-0 px-3 py-2 rounded-md text-xs border border-white/10 bg-white/5 inline-flex items-center gap-1.5 active:scale-95 transition-transform">
          {ok ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}{ok ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

const secsLeft = (iso) => Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));

function useCountdown(iso) {
  const [left, setLeft] = useState(() => (iso ? secsLeft(iso) : 0));
  useEffect(() => {
    if (!iso) return undefined;
    const tick = () => setLeft(secsLeft(iso));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [iso]);
  return left;
}

function AmountStep({ channel, onCreate, busy }) {
  const [amount, setAmount] = useState(channel.fixed_amounts?.[0] || channel.min_amount);
  return (
    <div className="space-y-4" data-testid="usdt-amount-step">
      <div>
        <label className="text-xs uppercase tracking-[0.18em] text-zinc-400">Amount (USDT)</label>
        <input type="number" min={channel.min_amount} max={channel.max_amount} value={amount}
               onChange={(e) => setAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
               data-testid="usdt-order-amount" className={`mt-2 ${INPUT}`} />
        <div className="flex flex-wrap gap-2 mt-2">
          {(channel.fixed_amounts || []).map((a) => (
            <button key={a} type="button" onClick={() => setAmount(a)} data-testid={`usdt-quick-${a}`}
                    className={`text-xs font-mono px-3 py-1.5 rounded-md border transition-colors ${amount === a ? "border-[#F5C518] text-[#F5C518]" : "border-white/10 text-zinc-300"}`}>
              ${a}
            </button>
          ))}
        </div>
        <div className="text-[10px] text-zinc-500 font-mono mt-2">min ${channel.min_amount} · max ${channel.max_amount}</div>
      </div>
      <button type="button" disabled={busy} onClick={() => onCreate(amount)} data-testid="usdt-order-create"
              className="btn-gold w-full py-3 rounded-md text-sm inline-flex items-center justify-center gap-2">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />} Get payment details
      </button>
      <p className="text-[11px] text-zinc-500 leading-relaxed">
        You'll get an exact amount to send. Your balance is credited automatically once it's confirmed on the network. You don't need to paste a txid.
      </p>
    </div>
  );
}

function TxidFallback({ channel, amount, onDone }) {
  const [txid, setTxid] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!/^[0-9a-fA-F]{64}$/.test(txid.trim())) return toast.error("Enter the 64-character Tron txid");
    setBusy(true);
    try {
      const r = await api.post("/payments/manual/submit", { channel_id: channel.id, amount, utr: txid.trim(), note: null, screenshot_url: null });
      toast.success(r.data.status === "approved" ? "Found on-chain, balance credited" : "Txid saved, we'll credit it as soon as it confirms");
      onDone(r.data.status);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  return (
    <details className="rounded-lg border border-white/10 bg-[#16181C] p-3" data-testid="usdt-txid-fallback">
      <summary className="text-xs text-zinc-400 cursor-pointer">Sent a different amount, or paid late? Paste your txid</summary>
      <div className="flex gap-2 mt-3">
        <input value={txid} onChange={(e) => setTxid(e.target.value.trim())} placeholder="64-character txid"
               data-testid="usdt-txid-input" className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-lg px-3 py-2 font-mono text-xs outline-none focus:border-yellow-500" />
        <button type="button" onClick={submit} disabled={busy} data-testid="usdt-txid-submit" className="btn-gold px-4 rounded-md text-xs">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Verify"}
        </button>
      </div>
    </details>
  );
}

function PayStep({ order, channel, onNew, onFinished }) {
  const [status, setStatus] = useState(order.status);
  const [credited, setCredited] = useState(null);
  const left = useCountdown(order.expires_at);

  useEffect(() => {
    if (status !== "awaiting") return undefined;
    const t = setInterval(async () => {
      try {
        const r = await api.get(`/payments/manual/${order.id}`);
        if (r.data.status !== "awaiting") { setStatus(r.data.status); setCredited(r.data.credited_coins); }
      } catch { /* keep polling */ }
    }, 5000);
    return () => clearInterval(t);
  }, [status, order.id]);

  useEffect(() => { if (status === "approved") onFinished?.(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (status === "approved") {
    return (
      <div className="text-center py-8" data-testid="usdt-order-success">
        <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
        <div className="font-heading text-2xl mt-3">Deposit credited</div>
        {credited ? <div className="text-[#F5C518] font-mono text-lg mt-1">+₹{credited.toLocaleString()}</div> : null}
        <button type="button" onClick={onNew} data-testid="usdt-order-new" className="btn-gold mt-6 px-6 py-2.5 rounded-md text-sm">New deposit</button>
      </div>
    );
  }
  const expired = status === "expired" || left === 0;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div className="space-y-3" data-testid="usdt-pay-step">
      <div className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs border ${expired ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-white/10 bg-[#16181C] text-zinc-300"}`}>
        <span className="inline-flex items-center gap-2">
          {expired ? <AlertTriangle className="w-4 h-4" /> : <Loader2 className="w-4 h-4 animate-spin text-[#F5C518]" />}
          {expired ? "This order timed out" : "Waiting for your payment"}
        </span>
        <span className="font-mono tabular-nums inline-flex items-center gap-1" data-testid="usdt-countdown"><Clock className="w-3.5 h-3.5" />{mm}:{ss}</span>
      </div>
      <div className="mx-auto w-52 h-52 bg-white rounded-xl p-3" data-testid="usdt-order-qr">
        <QRCodeSVG value={order.address} size={184} />
      </div>
      <CopyRow label="Send exactly" value={order.pay_amount.toFixed(4)} testid="usdt-pay-amount" big />
      <CopyRow label="To this TRC-20 address" value={order.address} testid="usdt-pay-address" />
      <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-[11px] text-amber-100/90 leading-relaxed" data-testid="usdt-order-warning">
        Send the <b>exact</b> amount, including the last 4 decimals, so we can match it to you automatically.
        Use only <b>USDT on Tron (TRC-20)</b>. If your exchange deducts a fee from the amount, add the fee on top.
      </div>
      <div className="text-[11px] text-zinc-500 font-mono">
        You get ₹{Math.round(order.amount * order.rate).toLocaleString()} + {order.bonus_percent}% crypto bonus
      </div>
      <TxidFallback channel={channel} amount={order.amount} onDone={(s) => (s === "approved" ? setStatus("approved") : onFinished?.(true))} />
      {expired && (
        <button type="button" onClick={onNew} data-testid="usdt-order-retry" className="btn-gold w-full py-3 rounded-md text-sm">Create a new order</button>
      )}
    </div>
  );
}

export const UsdtOrderFlow = ({ channel, onBack, onCredited }) => {
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const create = async (amount) => {
    if (amount < channel.min_amount || amount > channel.max_amount) return toast.error(`Amount must be between $${channel.min_amount} and $${channel.max_amount}`);
    setBusy(true);
    try { const r = await api.post("/payments/usdt/order", { channel_id: channel.id, amount }); setOrder(r.data); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="max-w-md mx-auto card-surface rounded-xl p-5" data-testid="usdt-order-flow">
      <button type="button" onClick={onBack} data-testid="manual-back" className="inline-flex items-center gap-2 text-xs text-zinc-400 mb-4">
        <ArrowLeft className="w-4 h-4" /> all channels
      </button>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-heading text-xl font-semibold">{channel.name}</h2>
        <span className="text-[10px] font-mono uppercase tracking-widest px-2 py-1 rounded border border-emerald-500/30 text-emerald-300">Auto credit</span>
      </div>
      {order
        ? <PayStep order={order} channel={channel} onNew={() => setOrder(null)} onFinished={onCredited} />
        : <AmountStep channel={channel} onCreate={create} busy={busy} />}
    </div>
  );
};
