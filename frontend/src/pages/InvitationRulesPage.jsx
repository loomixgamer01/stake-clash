import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../lib/api";
import { ArrowLeft, BookOpen, Copy, Check, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useInviteBase } from "../lib/referral";

export default function InvitationRulesPage() {
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);
  const base = useInviteBase();

  useEffect(() => {
    api.get("/promotions/invitation-rules").then((r) => setData(r.data)).catch(() => {});
  }, []);

  if (!data) return <div className="text-slate-400 font-mono text-xs">Loading…</div>;

  const shareUrl = `${base}/register?ref=${data.code}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(shareUrl); setCopied(true); setTimeout(() => setCopied(false), 1400); toast.success("Link copied"); }
    catch { toast.error("Copy failed"); }
  };
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "Join Loomix", text: `Use my code ${data.code} for a bonus!`, url: shareUrl });
      else await copy();
    } catch { /* cancel */ }
  };

  return (
    <div data-testid="invitation-rules-page">
      <Link to="/promotions" className="inline-flex items-center gap-1.5 text-xs text-slate-400 mb-3">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Agency
      </Link>
      <div className="flex items-center gap-2 mb-4">
        <BookOpen className="w-5 h-5 text-yellow-400" />
        <h1 className="text-xl font-semibold text-slate-100">Invitation rules</h1>
      </div>

      {/* Referral card */}
      <div className="rounded-xl p-4 mb-4 border border-yellow-500/40 bg-gradient-to-br from-yellow-500/15 via-amber-500/10 to-transparent">
        <div className="text-[11px] tracking-wide text-yellow-300/80 font-semibold">Your invitation code</div>
        <div className="text-3xl font-bold text-yellow-300 tracking-wider mt-1 break-all tabular-nums">{data.code}</div>
        <div className="flex gap-2 mt-3">
          <button onClick={copy} data-testid="rules-copy" className="flex-1 py-2 rounded-md text-xs font-semibold border border-yellow-500/40 bg-yellow-500/10 text-yellow-300 inline-flex items-center justify-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? "Copied" : "Copy link"}
          </button>
          <button onClick={share} data-testid="rules-share" className="flex-1 py-2 rounded-md text-xs font-semibold btn-gold inline-flex items-center justify-center gap-1.5">
            <Share2 className="w-3.5 h-3.5" /> Share
          </button>
        </div>
      </div>

      {/* Rules */}
      <div className="card-surface rounded-xl p-4">
        <div className="text-xs tracking-wide text-slate-400 font-semibold mb-2">How the referral system works</div>
        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-300 marker:text-yellow-400/70 marker:font-semibold">
          {data.rules.map((r, i) => <li key={i} className="leading-relaxed">{r}</li>)}
        </ol>
      </div>

      <div className="rounded-xl border border-white/5 bg-black/30 p-3 mt-3">
        <div className="text-xs tracking-wide text-yellow-400 font-semibold mb-1">Note</div>
        <p className="text-sm text-slate-400 leading-relaxed">
          Commission is a share of the house edge on every bet — you earn whether your friend wins or loses.
        </p>
      </div>
    </div>
  );
}
