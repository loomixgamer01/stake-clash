import axios from "axios";

// When the app is loaded on the SECURED admin port (e.g. http://VPS_IP:9000),
// API calls must go to that SAME origin — NOT to the public domain
// (which blocks /api/admin/* with 404). For all other origins, use the configured
// REACT_APP_BACKEND_URL.
const PUBLIC_BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

function _resolveBackendUrl() {
  if (typeof window === "undefined") return PUBLIC_BACKEND_URL;
  try {
    const { protocol, hostname, port } = window.location;
    // Heuristic: if running on a non-standard port (e.g. 9000) OR the host is an
    // IP address (admin direct-IP access), call the API on this same origin.
    const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(":");
    const customPort = port && port !== "80" && port !== "443" && port !== "3000";
    if (isIp || customPort) {
      return `${protocol}//${window.location.host}`;
    }
  } catch { /* noop */ }
  return PUBLIC_BACKEND_URL;
}

const BACKEND_URL = _resolveBackendUrl();
export const API_BASE = `${BACKEND_URL}/api`;

const TOKEN_KEY = "coinclash_token";

export const setStoredToken = (token) => {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch { /* noop */ }
};

export const getStoredToken = () => {
  try { return window.localStorage.getItem(TOKEN_KEY); } catch { return null; }
};

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

// Belt-and-suspenders auth: send Bearer token from localStorage if available.
// Cookie may be blocked in some cross-origin / third-party contexts.
api.interceptors.request.use((config) => {
  const t = getStoredToken();
  if (t) {
    config.headers = config.headers || {};
    if (!config.headers.Authorization) config.headers.Authorization = `Bearer ${t}`;
  }
  return config;
});

// Auto-redirect on 401 (except for the /auth/me probe used on app load).
api.interceptors.response.use(
  (r) => r,
  (err) => {
    const status = err?.response?.status;
    const url = (err?.config?.url || "").toLowerCase();
    if (status === 401 && !url.endsWith("/auth/me") && !url.endsWith("/auth/login") && !url.endsWith("/auth/register")) {
      setStoredToken(null);
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login?next=${next}`;
      }
    }
    return Promise.reject(err);
  }
);

export default api;

export function errorText(e) {
  const d = e?.response?.data?.detail;
  if (d == null) return e?.message || "Something went wrong";
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => (x?.msg || JSON.stringify(x)).replace(/^Value error, /, "")).join(" ");
  if (typeof d?.msg === "string") return d.msg;
  return JSON.stringify(d);
}
