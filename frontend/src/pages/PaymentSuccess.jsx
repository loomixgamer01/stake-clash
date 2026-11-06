import { useEffect, useState } from "react";
import { useLocation, Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";

export default function PaymentSuccess() {
  const { refresh } = useAuth();
  const loc = useLocation();
  const [state, setState] = useState({ status: "polling", attempts: 0 });
  const sessionId = new URLSearchParams(loc.search).get("session_id");

  useEffect(() => {
    let attempts = 0;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      attempts++;
      try {
        const { data } = await api.get(`/payments/status/${sessionId}`);
        if (data.payment_status === "paid" && data.credited) {
          setState({ status: "paid", coins: data.coins, amount: data.amount });
          refresh();
          return;
        }
        if (data.status === "expired") {
          setState({ status: "expired" });
          return;
        }
      } catch (e) {
        setState({ status: "error", error: errorText(e) });
        return;
      }
      if (attempts >= 10) {
        setState({ status: "timeout" });
        return;
      }
      setTimeout(poll, 2000);
    };
    if (sessionId) poll();
    return () => { cancelled = true; };
  }, [sessionId, refresh]);

  return (
    <div className="max-w-md mx-auto text-center pt-10">
      <div className="card-surface rounded-xl p-10">
        {state.status === "polling" && (
          <>
            <Loader2 className="w-12 h-12 text-yellow-400 mx-auto mb-4 animate-spin" />
            <h1 className="font-heading text-2xl font-semibold">Confirming payment…</h1>
            <p className="text-slate-400 text-sm mt-2">Hang tight, we are checking with Stripe.</p>
          </>
        )}
        {state.status === "paid" && (
          <>
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-4" />
            <h1 className="font-heading text-3xl font-semibold" data-testid="payment-success-title">Payment received</h1>
            <p className="text-slate-300 mt-3">+<span className="font-mono text-yellow-400 font-bold">₹{state.coins}</span> added to your balance.</p>
          </>
        )}
        {state.status === "expired" && (
          <>
            <XCircle className="w-12 h-12 text-red-400 mx-auto mb-4" />
            <h1 className="font-heading text-2xl font-semibold">Session expired</h1>
            <p className="text-slate-400 mt-2 text-sm">Please try again.</p>
          </>
        )}
        {state.status === "timeout" && (
          <>
            <Loader2 className="w-12 h-12 text-slate-500 mx-auto mb-4" />
            <h1 className="font-heading text-2xl font-semibold">Still processing</h1>
            <p className="text-slate-400 mt-2 text-sm">Refresh your wallet in a minute.</p>
          </>
        )}
        {state.status === "error" && (
          <>
            <XCircle className="w-12 h-12 text-red-400 mx-auto mb-4" />
            <h1 className="font-heading text-2xl font-semibold">Something went wrong</h1>
            <p className="text-slate-400 mt-2 text-sm font-mono">{state.error}</p>
          </>
        )}
        <Link to="/wallet" data-testid="back-to-wallet" className="btn-gold inline-block mt-8 px-6 py-2.5 rounded-md text-sm">Back to wallet</Link>
      </div>
    </div>
  );
}
