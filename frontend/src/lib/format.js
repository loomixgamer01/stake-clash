export const formatINR = (n) => {
  if (n == null || isNaN(n)) return "₹0";
  return "₹" + Number(n).toLocaleString("en-IN");
};

// Compact ₹ format for small chips (header balance etc.). Shows K/L/Cr abbreviations.
export const formatINRCompact = (n) => {
  const v = Number(n);
  if (!isFinite(v)) return "₹0";
  const abs = Math.abs(v);
  if (abs >= 1_00_00_000) return "₹" + (v / 1_00_00_000).toFixed(1).replace(/\.0$/, "") + "Cr";
  if (abs >= 1_00_000) return "₹" + (v / 1_00_000).toFixed(1).replace(/\.0$/, "") + "L";
  if (abs >= 10_000) return "₹" + (v / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  return "₹" + Math.round(v).toLocaleString("en-IN");
};

export const RUPEE = "₹";

// ---------------------------------------------------------------------------
// IST datetime formatting — every visible timestamp on the platform should
// render in Asia/Kolkata, in 24-hour DD/MM/YYYY HH:mm:ss IST format.
// ---------------------------------------------------------------------------
const IST_DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  hour12: false,
});
const IST_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  hour12: false,
});
const IST_SHORT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  day: "2-digit", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit",
  hour12: false,
});

const toDate = (v) => {
  if (!v) return null;
  if (v instanceof Date) return v;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

export const formatIST = (v, { showSeconds = true } = {}) => {
  const d = toDate(v);
  if (!d) return "—";
  return (showSeconds ? IST_DATE.format(d) : IST_SHORT.format(d)) + " IST";
};

export const formatISTTime = (v) => {
  const d = toDate(v);
  if (!d) return "—";
  return IST_TIME.format(d) + " IST";
};
