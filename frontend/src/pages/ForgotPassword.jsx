import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Swords, KeyRound, Mail, Loader2 } from "lucide-react";
import api, { errorText } from "../lib/api";
import { toast } from "sonner";

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [step, setStep] = useState("request"); // request | verify
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState("");

  const requestOtp = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      const r = await api.post("/auth/forgot-password/request", { email: email.trim().toLowerCase() });
      setInfo(r.data.message || "If that email is registered, a 6-digit code has been sent.");
      setStep("verify");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  const verifyOtp = async (e) => {
    e.preventDefault();
    if (newPwd !== confirmPwd) return toast.error("Passwords do not match");
    if (newPwd.length < 8) return toast.error("Password must be at least 8 characters");
    setBusy(true);
    try {
      await api.post("/auth/forgot-password/verify", {
        email: email.trim().toLowerCase(),
        otp: otp.trim(),
        new_password: newPwd,
      });
      toast.success("Password updated. Sign in with your new password.");
      navigate("/login");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen grid-bg flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <Link to="/" className="flex items-center gap-2 mb-10 justify-center">
          <div className="w-9 h-9 rounded-lg bg-yellow-500 flex items-center justify-center text-black"><Swords className="w-5 h-5" /></div>
          <span className="font-heading font-semibold text-xl">LOOM<span className="text-yellow-400">IX</span></span>
        </Link>
        <div className="card-surface rounded-xl p-8" data-testid="forgot-password-page">
          <h1 className="font-heading text-3xl font-semibold mb-1 inline-flex items-center gap-2">
            <KeyRound className="w-6 h-6 text-yellow-300" /> Reset password
          </h1>
          <p className="text-sm text-slate-400 mb-6">
            {step === "request"
              ? "Enter your email and we'll send you a 6-digit code."
              : "Enter the 6-digit code from your email and choose a new password."}
          </p>

          {step === "request" ? (
            <form onSubmit={requestOtp} className="space-y-4">
              <div>
                <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Email</label>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                       data-testid="forgot-email"
                       placeholder="you@example.com"
                       className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500" />
              </div>
              <button type="submit" disabled={busy} data-testid="forgot-send-otp"
                      className="btn-gold w-full py-3 rounded-lg text-sm inline-flex items-center justify-center gap-2">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                Send code
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-4">
              {info && <div data-testid="forgot-info" className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3">{info}</div>}
              <div>
                <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">6-digit code</label>
                <input type="text" required minLength={4} maxLength={10} pattern="\d+" value={otp}
                       onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                       data-testid="forgot-otp"
                       placeholder="123456"
                       className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg tracking-[0.4em] text-center outline-none focus:border-yellow-500" />
              </div>
              <div>
                <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">New password</label>
                <input type="password" required minLength={8} value={newPwd} onChange={(e) => setNewPwd(e.target.value)}
                       data-testid="forgot-new-pwd"
                       className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500" />
              </div>
              <div>
                <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">Confirm new password</label>
                <input type="password" required minLength={8} value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)}
                       data-testid="forgot-confirm-pwd"
                       className="mt-2 w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm outline-none focus:border-yellow-500" />
              </div>
              <button type="submit" disabled={busy} data-testid="forgot-submit"
                      className="btn-gold w-full py-3 rounded-lg text-sm inline-flex items-center justify-center gap-2">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                Set new password
              </button>
              <button type="button" onClick={() => { setStep("request"); setOtp(""); setNewPwd(""); setConfirmPwd(""); }}
                      data-testid="forgot-restart"
                      className="block w-full text-xs text-slate-500 hover:text-yellow-300">
                Didn&apos;t get the code? Send again
              </button>
            </form>
          )}

          <p className="mt-6 text-sm text-slate-400 text-center">
            Remembered it?{" "}
            <Link to="/login" className="text-yellow-400 hover:underline">Back to sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
