import { useEffect, useState } from "react";
import api from "./api";

let cached = null;
export const getSiteConfig = () => {
  if (!cached) {
    cached = api.get("/site-config").then((r) => {
      const list = r.data.referral_domains || [];
      const domain = list.length ? list[Math.floor(Math.random() * list.length)] : null;
      return { ...r.data, base: domain ? `https://${domain}` : fallbackBase() };
    }).catch(() => { cached = null; return { house_code: "", base: fallbackBase() }; });
  }
  return cached;
};

function fallbackBase() {
  const { hostname, port, origin } = window.location;
  const direct = /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || (port && port !== "3000");
  return direct ? process.env.REACT_APP_BACKEND_URL : origin;
}

export function useInviteBase() {
  const [base, setBase] = useState(fallbackBase());
  useEffect(() => { getSiteConfig().then((c) => setBase(c.base)); }, []);
  return base;
}
