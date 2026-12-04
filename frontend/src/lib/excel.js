const NO_SUM = /uid|\bid\b|code|utr|date|time|when|phone|level|rank|#|%|rate|ip\b/i;
const NUM = /^[+-]?[₹$]?[\d,]+(\.\d+)?$/;

const cellValue = (td) => {
  const raw = td.dataset.v ?? td.innerText.trim().replace(/\s*\n+\s*/g, " · ");
  const compact = raw.replace(/\s/g, "");
  return NUM.test(compact) ? Number(compact.replace(/[₹$,+]/g, "")) : raw;
};

function tableToSheet(XLSX, table) {
  const heads = [...table.querySelectorAll("thead th")].map((th) => th.innerText.trim());
  const keep = heads.map((h, i) => (!/^actions?$/i.test(h) && h !== "" ? i : -1)).filter((i) => i >= 0);
  const rows = [...table.querySelectorAll("tbody tr")]
    .map((tr) => [...tr.children])
    .filter((tds) => tds.length === heads.length)
    .map((tds) => keep.map((i) => cellValue(tds[i])));
  const aoa = [keep.map((i) => heads[i]), ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (rows.length) {
    const totalRow = rows.length + 1;
    let any = false;
    keep.forEach((hi, c) => {
      const vals = rows.map((r) => r[c]).filter((v) => v !== "" && v !== "—" && v !== "-");
      if (c === 0 || NO_SUM.test(heads[hi]) || !vals.length || !vals.every((v) => typeof v === "number")) return;
      const col = XLSX.utils.encode_col(c);
      ws[`${col}${totalRow + 1}`] = { t: "n", f: `SUM(${col}2:${col}${totalRow})`, v: vals.reduce((a, b) => a + b, 0) };
      any = true;
    });
    if (any) {
      ws[`A${totalRow + 1}`] = { t: "s", v: "TOTAL" };
      ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totalRow, c: keep.length - 1 } });
    }
  }
  ws["!cols"] = keep.map((_, c) => ({ wch: Math.min(40, Math.max(10, ...aoa.map((r) => String(r[c] ?? "").length + 2))) }));
  return ws;
}

export async function exportTablesToExcel(root, fileName) {
  const tables = [...root.querySelectorAll("table")].filter((t) => t.querySelector("tbody tr"));
  if (!tables.length) return 0;
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const used = new Set();
  tables.forEach((t, i) => {
    let name = (t.dataset.sheet || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, " ").slice(0, 28);
    while (used.has(name)) name = `${name.slice(0, 26)} ${i + 1}`;
    used.add(name);
    XLSX.utils.book_append_sheet(wb, tableToSheet(XLSX, t), name);
  });
  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  return tables.length;
}
