import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import api from "../../lib/api";

export const useStuckDeposits = () => {
  const [data, setData] = useState({ count: 0, items: [], unmatched_transfers: 0 });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try { const r = await api.get("/admin/payments/stuck?minutes=30"); if (alive) setData(r.data); }
      catch { /* silent */ }
    };
    load();
    const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return data;
};

export const StuckDepositsAlert = ({ data, onOpen }) => {
  if (!data.count && !data.unmatched_transfers) return null;
  return (
    <div className="rounded-xl border border-amber-400 bg-amber-50 p-4 flex items-start gap-3" data-testid="stuck-deposits-alert">
      <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0 text-sm text-amber-900">
        {data.count > 0 && (
          <div data-testid="stuck-deposits-count"><b>{data.count}</b> deposit{data.count > 1 ? "s" : ""} pending for over 30 minutes.</div>
        )}
        {data.unmatched_transfers > 0 && (
          <div className="text-xs text-amber-800 mt-1" data-testid="unmatched-transfers-count">
            {data.unmatched_transfers} USDT transfer{data.unmatched_transfers > 1 ? "s" : ""} received with no matching order. The player can claim it by pasting the txid.
          </div>
        )}
      </div>
      {onOpen && data.count > 0 && (
        <button type="button" onClick={onOpen} data-testid="stuck-deposits-open" className="btn-gold px-3 py-1.5 rounded-md text-xs shrink-0">Review</button>
      )}
    </div>
  );
};
