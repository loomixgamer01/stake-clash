import { useState } from "react";
import { Link, useNavigate, Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { errorText } from "../lib/api";
import { Swords } from "lucide-react";

export default function Register() {
  const { register, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/lobby" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await register(email, username, password);
      navigate("/lobby");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid-bg flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <Link to="/" className="flex items-center gap-2 mb-10 justify-center">
          <div className="w-9 h-9 rounded-lg bg-yellow-500 flex items-center justify-center text-black"><Swords className="w-5 h-5" /></div>
          <span className="font-heading font-black text-xl">COIN<span className="text-yellow-400">CLASH</span></span>
        </Link>
        <div className="card-surface rounded-2xl p-8">
          <h1 className="font-heading text-3xl font-black mb-1" data-testid="register-title">Enter the arena</h1>
          <p className="text-sm text-slate-400 mb-8">Get 1,000 starter coins on signup.</p>
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Email</label>
              <input type="email" required value={email} onChange={(e)=>setEmail(e.target.value)} data-testid="register-email" className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500" />
            </div>
            <div>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Username</label>
              <input type="text" required minLength={3} maxLength={20} value={username} onChange={(e)=>setUsername(e.target.value)} data-testid="register-username" className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500" placeholder="player1" />
            </div>
            <div>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Password</label>
              <input type="password" required minLength={6} value={password} onChange={(e)=>setPassword(e.target.value)} data-testid="register-password" className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500" />
            </div>
            {err && <p data-testid="register-error" className="text-sm text-red-400 font-mono">{err}</p>}
            <button type="submit" disabled={busy} data-testid="register-submit" className="btn-gold w-full py-3 rounded-lg text-sm">
              {busy ? "Creating account..." : "Create account"}
            </button>
          </form>
          <p className="mt-6 text-sm text-slate-400 text-center">
            Already have an account? <Link to="/login" data-testid="goto-login" className="text-yellow-400 hover:underline">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
