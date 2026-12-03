import { useEffect, useState } from "react";
import api from "./api";

let cache = null;
let cachedAt = 0;
let inflight = null;

export function usePayouts() {
  const [p, setP] = useState(cache);
  useEffect(() => {
    if (cache && Date.now() - cachedAt < 60000) return;
    inflight = inflight || api.get("/games/payouts").then((r) => { cache = r.data; cachedAt = Date.now(); return cache; }).finally(() => { inflight = null; });
    inflight.then(setP).catch(() => {});
  }, []);
  return p;
}
