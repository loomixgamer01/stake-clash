import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { sounds } from "../../lib/sound";

const WinCtx = createContext(() => {});
export const useWinBurst = () => useContext(WinCtx);

const COINS = Array.from({ length: 18 }, (_, i) => {
  const a = (i / 18) * Math.PI * 2 + (i % 2) * 0.2;
  const d = 90 + (i % 3) * 38;
  return { x: Math.cos(a) * d, y: Math.sin(a) * d - 30, r: (i * 47) % 360, delay: (i % 4) * 0.03 };
});

function CountUp({ to, ms = 900 }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf;
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return <>{v.toLocaleString("en-IN")}</>;
}

function Burst({ win }) {
  return (
    <div className="fixed inset-0 z-[90] pointer-events-none flex items-center justify-center" data-testid="win-burst">
      <div className="absolute w-72 h-72 rounded-full win-glow" />
      {COINS.map((c, i) => (
        <span key={i} className="absolute w-5 h-5 rounded-full win-coin"
              style={{ "--x": `${c.x}px`, "--y": `${c.y}px`, "--r": `${c.r}deg`, animationDelay: `${c.delay}s` }} />
      ))}
      <div className="relative text-center win-pop">
        {win.mult ? <div className="text-xs font-mono tracking-[0.3em] text-[#F5C518]/80 mb-1">{win.mult}×</div> : null}
        <div className="font-heading text-5xl font-bold text-[#F5C518] tabular-nums win-amount" data-testid="win-burst-amount">
          +₹<CountUp to={win.amount} />
        </div>
        <div className="text-[11px] uppercase tracking-[0.35em] text-white/80 mt-1">You won</div>
      </div>
    </div>
  );
}

export const WinBurstProvider = ({ children }) => {
  const [win, setWin] = useState(null);
  const timer = useRef(null);
  const fire = useCallback((amount, mult) => {
    const a = Math.round(Number(amount) || 0);
    if (a <= 0) return;
    clearTimeout(timer.current);
    setWin({ amount: a, mult: mult ? Number(mult).toFixed(2).replace(/\.00$/, "") : null, k: Date.now() });
    sounds.win();
    timer.current = setTimeout(() => setWin(null), 1700);
  }, []);
  return (
    <WinCtx.Provider value={fire}>
      {children}
      {win && <Burst key={win.k} win={win} />}
    </WinCtx.Provider>
  );
};
