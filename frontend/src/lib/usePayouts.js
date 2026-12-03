import { useEffect, useState } from "react";
import api from "./api";

let cache = null;
let inflight = null;

export function usePayouts() {
  const [p, setP] = useState(cache);
  useEffect(() => {
    if (cache) return;
    inflight = inflight || api.get("/games/payouts").then((r) => { cache = r.data; return cache; }).finally(() => { inflight = null; });
    inflight.then(setP).catch(() => {});
  }, []);
  return p;
}
