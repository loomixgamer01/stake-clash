import { useEffect, useMemo, useState } from "react";
import { Search, Loader2, FlaskConical, Lock } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "../lib/api";

function ProviderChips({ providers, active, onPick }) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-2 -mx-4 px-4 no-scrollbar" data-testid="casino-providers">
      {providers.map((p) => (
        <button key={p.brand_id} type="button" onClick={() => onPick(p.brand_id)} data-testid={`casino-provider-${p.brand_id}`}
                className={`shrink-0 h-9 px-3 rounded-lg border text-xs whitespace-nowrap transition-colors ${active === p.brand_id ? "border-[#F5C518] text-[#F5C518] bg-[#F5C518]/10" : "border-white/10 text-zinc-300 bg-[#16181C]"}`}>
          {p.name}
        </button>
      ))}
    </div>
  );
}

function GameTile({ g, busy, onPlay }) {
  return (
    <button type="button" onClick={() => onPlay(g)} disabled={busy} data-testid={`casino-game-${g.game_uid}`}
            className="group text-left rounded-xl overflow-hidden bg-[#16181C] border border-white/5 active:scale-[0.97] transition-transform">
      <div className="aspect-square bg-black/40 relative">
        {g.img && <img src={g.img} alt={g.name} loading="lazy" className="w-full h-full object-cover" />}
        {busy && <div className="absolute inset-0 bg-black/60 flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#F5C518]" /></div>}
      </div>
      <div className="p-2">
        <div className="text-xs text-zinc-100 truncate">{g.name}</div>
        <div className="text-[10px] text-zinc-500 truncate">{g.category || "Game"}</div>
      </div>
    </button>
  );
}

export default function CasinoLobby() {
  const [providers, setProviders] = useState([]);
  const [brand, setBrand] = useState(null);
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [launching, setLaunching] = useState(null);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    api.get("/casino/status").then((r) => setStatus(r.data)).catch(() => {});
    api.get("/casino/providers").then((r) => {
      setProviders(r.data.providers);
      if (r.data.providers[0]) setBrand(r.data.providers[0].brand_id);
    }).catch((e) => toast.error(errorText(e))).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!brand) return;
    setLoading(true);
    api.get(`/casino/games?brand_id=${brand}`).then((r) => setGames(r.data.games))
      .catch((e) => toast.error(errorText(e))).finally(() => setLoading(false));
  }, [brand]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? games.filter((g) => (g.name || "").toLowerCase().includes(s)) : games;
  }, [games, q]);

  const play = async (g) => {
    if (launching) return;
    setLaunching(g.game_uid);
    try {
      const r = await api.post("/casino/launch", { game_uid: g.game_uid, game_name: g.name });
      window.location.href = r.data.url;
    } catch (e) {
      toast.error(errorText(e));
      setLaunching(null);
    }
  };

  if (status && !status.enabled) {
    return (
      <div className="py-20 text-center" data-testid="casino-closed">
        <Lock className="w-8 h-8 text-zinc-500 mx-auto" />
        <div className="text-lg font-semibold text-slate-100 mt-3">Casino is closed right now</div>
        <p className="text-sm text-zinc-400 mt-1">Please check back later. Loomix games are still open.</p>
      </div>
    );
  }

  return (
    <div data-testid="casino-lobby">
      <div className="flex items-end justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-slate-100">Casino</h1>
          <p className="text-zinc-400 text-sm mt-0.5">Your full balance goes into the game and comes back when you return to Loomix.</p>
        </div>
      </div>
      {status?.mode === "test" && (
        <div className="flex items-center gap-2 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2 mb-3" data-testid="casino-test-banner">
          <FlaskConical className="w-3.5 h-3.5 shrink-0" /> Test mode: games run on the provider's test server.
        </div>
      )}
      <ProviderChips providers={providers} active={brand} onPick={(id) => { setBrand(id); setQ(""); }} />
      <div className="relative my-3">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games" data-testid="casino-search"
               className="w-full bg-[#16181C] border border-white/10 rounded-lg pl-9 pr-3 py-2.5 text-sm outline-none focus:border-[#F5C518]" />
      </div>
      {loading ? (
        <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#F5C518]" /></div>
      ) : shown.length === 0 ? (
        <div className="py-12 text-center text-sm text-zinc-500" data-testid="casino-empty">No games found</div>
      ) : (
        <div className="grid grid-cols-3 gap-2.5" data-testid="casino-games-grid">
          {shown.map((g) => <GameTile key={g.game_uid} g={g} busy={launching === g.game_uid} onPlay={play} />)}
        </div>
      )}
    </div>
  );
}
