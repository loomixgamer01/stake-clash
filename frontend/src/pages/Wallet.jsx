import { useEffect, useState } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { formatINR } from "../lib/format";
import { Coins, ShoppingBag, Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function Wallet() {
  const { user } = useAuth();
  const [packs, setPacks] = useState([]);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    api.get("/coin-packs").then((r) => setPacks(r.data.packs)).catch((e)=>toast.error(errorText(e)));
  }, []);

  const buy = async (packId) => {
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
    <div>
      <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// wallet</span>
      <h1 className="font-heading text-4xl sm:text-5xl font-black mt-2">Top up</h1>
      <p className="text-slate-400 mt-2 text-sm mb-10">Purchase coin packs via Stripe to keep clashing.</p>

      <div className="card-surface rounded-2xl p-8 mb-10 relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-56 h-56 bg-yellow-500/10 blur-3xl rounded-full" />
        <div className="text-xs uppercase tracking-widest text-slate-400 font-bold">Current balance</div>
        <div className="font-mono text-6xl text-yellow-400 font-bold flex items-center gap-3 mt-2" data-testid="wallet-balance">
          <Coins className="w-10 h-10" /> {formatINR(user.coins)}
        </div>
        <div className="mt-5 grid grid-cols-3 gap-4 max-w-md">
          <div>
            <div className="text-xs uppercase tracking-widest text-slate-500">Wins</div>
            <div className="font-mono text-2xl text-emerald-400 mt-1">{user.wins}</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-widest text-slate-500">Losses</div>
            <div className="font-mono text-2xl text-red-400 mt-1">{user.losses}</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-widest text-slate-500">Win rate</div>
            <div className="font-mono text-2xl text-slate-200 mt-1">
              {user.wins + user.losses > 0 ? Math.round((user.wins / (user.wins + user.losses)) * 100) : 0}%
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5" data-testid="coin-packs">
        {packs.map((p) => (
          <div key={p.id} className="card-surface rounded-2xl p-6 hover:border-yellow-500/30 transition-colors">
            <div className="text-xs uppercase tracking-widest text-slate-500">{p.label}</div>
            <div className="font-mono text-3xl text-yellow-400 mt-2 font-semibold flex items-center gap-2">
              <Coins className="w-5 h-5" /> {p.coins.toLocaleString()}
            </div>
            <div className="text-sm text-slate-400 mt-1 font-mono">{formatINR(p.amount)} INR</div>
            <button
              onClick={() => buy(p.id)}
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
  );
}
