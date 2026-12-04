import { useState } from "react";
import { Link, useNavigate, Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { errorText } from "../lib/api";
import { Swords } from "lucide-react";

export default function Login() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get("next") || "/games";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Admins land on /admin, managers on /manager, regular users on next
  const roleTarget = (u) => {
    if (!u) return next;
    if (u.role === "admin") return "/admin";
    if (u.role === "manager") return "/manager";
    return next;
  };
  if (user) return <Navigate to={roleTarget(user)} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const u = await login(email, password);
      navigate(roleTarget(u));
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
          <span className="font-heading font-semibold text-xl">LOOM<span className="text-yellow-400">IX</span></span>
        </Link>
        <div className="card-surface rounded-xl p-8">
          <h1 className="font-heading text-3xl font-semibold mb-1" data-testid="login-title">Welcome back</h1>
          <p className="text-sm text-slate-400 mb-8">Sign in to your arena.</p>
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                data-testid="login-email"
                className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                data-testid="login-password"
                className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500"
                placeholder="••••••••"
              />
            </div>
            {err && <p data-testid="login-error" className="text-sm text-red-400 font-mono">{err}</p>}
            <button
              type="submit"
              disabled={busy}
              data-testid="login-submit"
              className="btn-gold w-full py-3 rounded-lg text-sm"
            >
              {busy ? "Signing in..." : "Sign in"}
            </button>
          </form>
          <p className="mt-6 text-sm text-slate-400 text-center">
            No account?{" "}
            <Link to="/register" data-testid="goto-register" className="text-yellow-400 hover:underline">Create one</Link>
          </p>
          <p className="mt-4 text-xs text-slate-500 text-center leading-relaxed" data-testid="login-password-warning">
            Remember your password. If you forget it, only the support team can reset it for you.
          </p>
        </div>
      </div>
    </div>
  );
}
