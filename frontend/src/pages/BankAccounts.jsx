import { useEffect, useState } from "react";
import { ArrowLeft, Banknote, Plus, Trash2, Smartphone, Wallet as WalletIcon } from "lucide-react";
import { Link } from "react-router-dom";
import api, { errorText } from "../lib/api";
import { toast } from "sonner";

export default function BankAccounts() {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("upi"); // upi | bank
  const [form, setForm] = useState({
    account_name: "", upi_id: "", account_number: "", ifsc: "", bank_name: "", label: "",
  });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const r = await api.get("/account/bank-accounts");
      setItems(r.data.items || []);
    } catch (e) { toast.error(errorText(e)); }
  };
  useEffect(() => { load(); }, []);

  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      const payload = { ...form };
      if (mode === "upi") {
        payload.account_number = undefined; payload.ifsc = undefined; payload.bank_name = undefined;
      } else {
        payload.upi_id = undefined;
      }
      await api.post("/account/bank-accounts", payload);
      toast.success("Account added");
      setOpen(false);
      setForm({ account_name: "", upi_id: "", account_number: "", ifsc: "", bank_name: "", label: "" });
      load();
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };

  const remove = async (id) => {
    if (!window.confirm("Remove this account?")) return;
    try { await api.delete(`/account/bank-accounts/${id}`); toast.success("Removed"); load(); }
    catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="max-w-2xl mx-auto pb-10" data-testid="bank-accounts-page">
      <Link to="/account" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-yellow-300 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to account
      </Link>
      <div className="flex items-center justify-between mb-6">
        <div>
          <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// withdrawals</span>
          <h1 className="font-heading text-3xl sm:text-4xl font-semibold mt-2">Bank card</h1>
          <p className="text-slate-400 text-sm mt-1">Saved UPI / bank accounts used when you withdraw.</p>
        </div>
        <button onClick={() => setOpen(!open)} data-testid="bank-add-btn"
                className="btn-gold px-4 py-2 rounded-md text-xs uppercase tracking-widest inline-flex items-center gap-2">
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>

      {open && (
        <form onSubmit={submit} className="card-surface rounded-xl p-5 mb-6" data-testid="bank-form">
          <div className="grid grid-cols-2 gap-2 mb-4">
            <button type="button" onClick={() => setMode("upi")}
                    className={`px-3 py-2 rounded-lg text-xs uppercase tracking-widest border inline-flex items-center justify-center gap-2
                                ${mode === "upi" ? "bg-yellow-500/10 text-yellow-300 border-yellow-500/40" : "bg-black/30 text-slate-400 border-white/10"}`}>
              <Smartphone className="w-4 h-4" /> UPI
            </button>
            <button type="button" onClick={() => setMode("bank")}
                    className={`px-3 py-2 rounded-lg text-xs uppercase tracking-widest border inline-flex items-center justify-center gap-2
                                ${mode === "bank" ? "bg-yellow-500/10 text-yellow-300 border-yellow-500/40" : "bg-black/30 text-slate-400 border-white/10"}`}>
              <Banknote className="w-4 h-4" /> Bank account
            </button>
          </div>

          <input value={form.account_name} onChange={(e) => setForm({ ...form, account_name: e.target.value })}
                 placeholder="Account holder name" required data-testid="bank-name"
                 className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500 mb-3" />

          {mode === "upi" ? (
            <input value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
                   placeholder="yourname@upi" required data-testid="bank-upi"
                   className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500 mb-3" />
          ) : (
            <>
              <input value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                     placeholder="Bank name (e.g. HDFC Bank)" data-testid="bank-bankname"
                     className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500 mb-3" />
              <input value={form.account_number} onChange={(e) => setForm({ ...form, account_number: e.target.value })}
                     placeholder="Account number" required data-testid="bank-accno"
                     className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500 mb-3" />
              <input value={form.ifsc} onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
                     placeholder="IFSC code" required data-testid="bank-ifsc"
                     className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm uppercase tracking-widest outline-none focus:border-yellow-500 mb-3" />
            </>
          )}

          <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })}
                 placeholder="Label (optional, e.g. Personal SBI)"
                 className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-yellow-500 mb-4" />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} data-testid="bank-save"
                    className="btn-gold flex-1 py-2.5 rounded-md text-xs uppercase tracking-widest">
              {busy ? "Saving…" : "Save account"}
            </button>
            <button type="button" onClick={() => setOpen(false)}
                    className="px-4 py-2.5 rounded-md text-xs uppercase tracking-widest border border-white/10 text-slate-400">
              Cancel
            </button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <div className="card-surface rounded-xl p-8 text-center">
          <Banknote className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <div className="text-sm text-slate-400">No accounts saved yet.</div>
          <div className="text-xs text-slate-500 mt-1">Add one to enable bank/UPI withdrawals.</div>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((a) => (
            <div key={a.id} className="card-surface rounded-xl p-4 flex items-center justify-between gap-3" data-testid={`bank-row-${a.id}`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-yellow-500/10 text-yellow-300 flex items-center justify-center">
                  {a.upi_id ? <Smartphone className="w-5 h-5" /> : <Banknote className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{a.account_name}</div>
                  <div className="text-[11px] text-slate-500 font-mono truncate">
                    {a.upi_id || `${a.bank_name || ""} · ${a.account_number || ""} · ${a.ifsc || ""}`}
                  </div>
                </div>
              </div>
              <button onClick={() => remove(a.id)} data-testid={`bank-remove-${a.id}`}
                      className="text-red-300 hover:text-red-200 p-2">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="text-[10px] text-slate-500 mt-6 text-center font-mono">
        Saved details are only used by you when submitting a withdrawal. Never shared with third parties.
      </div>
    </div>
  );
}
