import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { exportTablesToExcel } from "../../lib/excel";

export const ExportExcelButton = ({ rootSelector, fileName }) => {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const n = await exportTablesToExcel(document.querySelector(rootSelector), fileName);
      if (n) toast.success(`Excel file downloaded (${n} sheet${n > 1 ? "s" : ""})`);
      else toast.error("No table with rows on this page to export");
    } catch { toast.error("Export failed"); }
    finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={run} disabled={busy} data-testid="export-excel-btn"
            style={{ color: "#fff" }}
            className="h-10 px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 transition-colors disabled:opacity-60 shrink-0">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />} Export to Excel
    </button>
  );
};
