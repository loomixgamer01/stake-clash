/**
 * Safe clipboard copy that works on:
 *  - HTTPS pages (navigator.clipboard)
 *  - HTTP pages incl. http://VPS_IP:9000 (falls back to legacy execCommand)
 *  - Insecure contexts (Safari mobile, older browsers)
 *
 * Usage:  await safeCopy(text)  →  returns true if copied, false otherwise
 */
export async function safeCopy(text) {
  const str = String(text ?? "");
  // 1. Modern Clipboard API (only works in secure contexts: HTTPS or localhost)
  try {
    if (navigator?.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch { /* fall through */ }

  // 2. Legacy fallback — works on HTTP too
  try {
    const ta = document.createElement("textarea");
    ta.value = str;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, str.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
