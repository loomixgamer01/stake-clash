import { useEffect, useState, useCallback } from "react";
import api, { errorText } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import useLiveEvents from "../hooks/useLiveEvents";
import { formatINR } from "../lib/format";
import { Users, UserPlus, Swords, Check, X, Loader2, Clock } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";

const STAKES = [10, 50, 100, 500, 1000];
const GAMES = [
  { id: "coinflip", label: "Coin Flip" },
  { id: "dice", label: "Dice Duel" },
  { id: "numberguess", label: "Number Duel" },
];

export default function Friends() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [addUsername, setAddUsername] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [challenge, setChallenge] = useState(null); // friend object
  const [chGame, setChGame] = useState("coinflip");
  const [chStake, setChStake] = useState(100);
  const [chBusy, setChBusy] = useState(false);

  const load = useCallback(async () => {
    try { const { data } = await api.get("/friends"); setData(data); }
    catch { /* ignore */ }
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveEvents((ev) => { if (["friend_request", "friend_accepted"].includes(ev.type)) load(); });

  const sendRequest = async (e) => {
    e?.preventDefault?.();
    if (!addUsername.trim()) return;
    setAddBusy(true);
    try {
      const res = await api.post("/friends/request", { username: addUsername.trim() });
      toast.success(res.data.accepted ? "Friend added!" : "Request sent");
      setAddUsername(""); load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setAddBusy(false); }
  };

  const accept = async (id) => {
    try { await api.post("/friends/accept", { request_id: id }); toast.success("Accepted"); load(); }
    catch (e) { toast.error(errorText(e)); }
  };
  const reject = async (id) => {
    try { await api.post("/friends/reject", { request_id: id }); load(); }
    catch (e) { toast.error(errorText(e)); }
  };

  const sendChallenge = async () => {
    if (!challenge) return;
    setChBusy(true);
    try {
      const r = await api.post("/friends/challenge", { username: challenge.username, game: chGame, stake: Number(chStake) });
      toast.success(`Challenge sent to @${challenge.username}!`);
      setChallenge(null);
      await refresh();
      navigate(`/bet/${r.data.bet_id}`);
    } catch (e) { toast.error(errorText(e)); }
    finally { setChBusy(false); }
  };

  if (!data) return <div className="text-slate-400 font-mono">Loading…</div>;

  return (
    <div data-testid="friends-page">
      <div className="mb-8">
        <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// social</span>
        <h1 className="font-heading text-4xl sm:text-5xl font-semibold mt-2 inline-flex items-center gap-3">
          <Users className="w-8 h-8 text-yellow-400" /> Friends
        </h1>
        <p className="text-slate-400 mt-2 text-sm">Add friends by username and challenge them to private 1v1 duels.</p>
      </div>

      {/* Add */}
      <form onSubmit={sendRequest} className="card-surface rounded-xl p-5 mb-6 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[200px]">
          <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Add friend by username</label>
          <input
            type="text"
            value={addUsername}
            onChange={(e) => setAddUsername(e.target.value)}
            placeholder="@player1"
            data-testid="friends-add-input"
            className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-2.5 font-mono text-sm outline-none focus:border-yellow-500"
          />
        </div>
        <button type="submit" disabled={addBusy} data-testid="friends-add-submit" className="btn-gold px-6 py-2.5 rounded-md text-sm inline-flex items-center gap-2">
          {addBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
          Send request
        </button>
      </form>

      {/* Pending */}
      {data.pending.length > 0 && (
        <div className="card-surface rounded-xl p-5 mb-6" data-testid="friends-pending">
          <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-3">Pending requests</div>
          <div className="space-y-2">
            {data.pending.map((r) => (
              <div key={r.id} className="flex items-center justify-between p-3 rounded-md border border-white/5 bg-black/20">
                <div className="text-sm">@{r.from_username}</div>
                <div className="flex gap-2">
                  <button onClick={() => accept(r.id)} data-testid={`accept-${r.from_username}`} className="px-3 py-1.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs inline-flex items-center gap-1.5 hover:bg-emerald-500/25">
                    <Check className="w-3.5 h-3.5" /> Accept
                  </button>
                  <button onClick={() => reject(r.id)} className="px-3 py-1.5 rounded-md bg-red-500/15 text-red-300 border border-red-500/30 text-xs inline-flex items-center gap-1.5 hover:bg-red-500/25">
                    <X className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sent */}
      {data.sent.length > 0 && (
        <div className="card-surface rounded-xl p-5 mb-6" data-testid="friends-sent">
          <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-3">Sent requests</div>
          <div className="space-y-2">
            {data.sent.map((r) => (
              <div key={r.id} className="flex items-center justify-between p-3 rounded-md border border-white/5 bg-black/20">
                <div className="text-sm">@{r.to_username}</div>
                <div className="text-xs font-mono text-slate-500 inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" /> waiting
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Friends list */}
      <div className="card-surface rounded-xl p-5" data-testid="friends-list">
        <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-3 flex items-center justify-between">
          <span>My friends</span>
          <span className="text-slate-600">{data.friends.length} total</span>
        </div>
        {data.friends.length === 0 && (
          <div className="text-sm text-slate-500 font-mono py-6 text-center">No friends yet. Add one to start challenging.</div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {data.friends.map((f) => (
            <div key={f.id} className="flex items-center justify-between p-3 rounded-md border border-white/5 bg-black/20">
              <div className="flex items-center gap-3">
                <span className={`w-2 h-2 rounded-full ${f.online ? "bg-emerald-400 animate-pulse" : "bg-slate-600"}`} />
                <div>
                  <div className="text-sm">@{f.username}</div>
                  <div className="text-[10px] font-mono text-slate-500">W {f.wins} · L {f.losses}</div>
                </div>
              </div>
              <button onClick={() => setChallenge(f)} data-testid={`challenge-${f.username}`}
                      className="px-3 py-1.5 rounded-md text-xs inline-flex items-center gap-1.5 border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 hover:bg-yellow-500/20">
                <Swords className="w-3.5 h-3.5" /> Challenge
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Challenge modal */}
      {challenge && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur flex items-center justify-center p-4" onClick={() => setChallenge(null)}>
          <div className="card-surface rounded-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()} data-testid="challenge-modal">
            <div className="text-xs uppercase tracking-widest text-slate-500 mb-1">Challenge</div>
            <h2 className="font-heading text-2xl font-semibold">@{challenge.username}</h2>
            <div className="mt-5">
              <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-2">Game</div>
              <div className="grid grid-cols-3 gap-2">
                {GAMES.map((g) => (
                  <button key={g.id} onClick={() => setChGame(g.id)}
                          className={`px-3 py-2 rounded-md border text-xs font-mono uppercase ${chGame === g.id ? "border-yellow-500 bg-yellow-500/10 text-yellow-300" : "border-white/10 text-slate-300"}`}>
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4">
              <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-2">Stake</div>
              <input type="number" min={1} value={chStake} onChange={(e) => setChStake(Math.max(0, Number(e.target.value) || 0))}
                     data-testid="challenge-stake"
                     className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-2.5 font-mono outline-none focus:border-yellow-500" />
              <div className="flex flex-wrap gap-2 mt-2">
                {STAKES.map((amt) => (
                  <button key={amt} onClick={() => setChStake(amt)} className="text-xs font-mono px-3 py-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/5">
                    {formatINR(amt)}
                  </button>
                ))}
              </div>
            </div>
            <button onClick={sendChallenge} disabled={chBusy} data-testid="challenge-send"
                    className="btn-gold w-full mt-5 py-3 rounded-md text-sm inline-flex items-center justify-center gap-2">
              {chBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Swords className="w-4 h-4" />}
              Send challenge — {formatINR(chStake)}
            </button>
            <button onClick={() => setChallenge(null)} className="block w-full mt-2 text-xs text-slate-500 hover:text-slate-300">cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
