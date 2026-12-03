import { useEffect, useRef, useState } from "react";
import { formatINRCompact } from "../lib/format";

export const BalanceChip = ({ coins }) => {
  const prev = useRef(coins);
  const [delta, setDelta] = useState(null);
  useEffect(() => {
    const d = Math.round((coins || 0) - (prev.current || 0));
    prev.current = coins;
    if (!d) return undefined;
    setDelta({ d, k: Date.now() });
    const t = setTimeout(() => setDelta(null), 1200);
    return () => clearTimeout(t);
  }, [coins]);
  return (
    <div data-testid="header-balance" className="relative flex items-center bg-[#1B1D21] border border-white/10 rounded-lg px-2.5 h-8 shrink-0">
      <span className="font-mono font-semibold text-[#F5C518] text-xs tabular-nums whitespace-nowrap" data-testid="header-coins">{formatINRCompact(coins)}</span>
      {delta && (
        <span key={delta.k} data-testid="header-coins-delta"
              className={`absolute -bottom-4 right-1 text-[10px] font-mono font-semibold animate-in fade-in slide-in-from-top-1 duration-200 ${delta.d > 0 ? "text-emerald-400" : "text-red-400"}`}>
          {delta.d > 0 ? "+" : "−"}₹{Math.abs(delta.d).toLocaleString()}
        </span>
      )}
    </div>
  );
};
