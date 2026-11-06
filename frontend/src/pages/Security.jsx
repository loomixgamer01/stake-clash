import { useState } from "react";
import { ArrowLeft, KeyRound } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { toast } from "sonner";

export default function Security() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ current_password: "", new_password: "", confirm: "" });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (form.new_password !== form.confirm) {
      toast.error("New passwords do not match"); return;
    }
    setBusy(true);
    try {
      await api.post("/account/change-password", {
        current_password: form.current_password,
        new_password: form.new_password,
      });
      toast.success("Password updated");
      navigate("/account");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-md mx-auto pb-10" data-testid="security-page">
      <Link to="/account" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-yellow-300 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to account
      </Link>
      <div className="mb-6">
        <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// security</span>
        <h1 className="font-heading text-3xl font-semibold mt-2 inline-flex items-center gap-3">
          <KeyRound className="w-6 h-6 text-yellow-300" /> Change password
        </h1>
      </div>
      <form onSubmit={submit} className="card-surface rounded-xl p-5 space-y-4">
        <div>
          <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold mb-1.5 block">Current password</label>
          <input type="password" value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })}
                 required minLength={4} data-testid="sec-current"
                 className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500" />
        </div>
        <div>
          <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold mb-1.5 block">New password</label>
          <input type="password" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })}
                 required minLength={6} data-testid="sec-new"
                 className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500" />
        </div>
        <div>
          <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold mb-1.5 block">Confirm new password</label>
          <input type="password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })}
                 required minLength={6} data-testid="sec-confirm"
                 className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500" />
        </div>
        <button type="submit" disabled={busy} data-testid="sec-submit"
                className="btn-gold w-full py-3 rounded-md text-xs uppercase tracking-widest">
          {busy ? "Updating…" : "Update password"}
        </button>
      </form>
    </div>
  );
}
