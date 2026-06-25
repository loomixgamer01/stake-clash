import { Minus, Plus } from "lucide-react";
import { formatINR } from "../lib/format";
import { sounds } from "../lib/sound";

const PRESETS = [10, 100, 1000, 10000];
const STEPS = [1, 10, 100, 1000, 10000];

/**
 * Reusable stake amount input with preset chips, +/- step buttons, ½ / Max
 * helpers and a sound effect on every tap.
 */
export default function StakeInput({ value, onChange, max = Infinity, testid = "stake" }) {
  const set = (v) => {
    sounds.coinTick();
    onChange(Math.max(0, Math.min(max, Math.floor(v))));
  };
  const inc = (step) => set((Number(value) || 0) + step);

  return (
    <div data-testid={testid + "-wrap"}>
      <div className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-2">Stake</div>
      <div className="flex items-stretch gap-1 mb-3">
        <button type="button" onClick={() => inc(-100)} data-testid={testid + "-dec100"}
                className="px-2 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 text-[10px] font-mono">
          -100
        </button>
        <button type="button" onClick={() => inc(-10)} data-testid={testid + "-dec10"}
                className="px-2 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 text-[10px] font-mono">
          -10
        </button>
        <button type="button" onClick={() => inc(-1)} data-testid={testid + "-dec1"}
                className="px-2 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 inline-flex items-center">
          <Minus className="w-3.5 h-3.5" />
        </button>
        <input
          type="number" min={1} value={value}
          onChange={(e) => set(Number(e.target.value) || 0)}
          data-testid={testid}
          className="flex-1 bg-black/40 border border-white/10 rounded-lg px-3 py-3 font-mono text-lg outline-none focus:border-yellow-500 text-center"
        />
        <button type="button" onClick={() => inc(1)} data-testid={testid + "-inc1"}
                className="px-2 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 inline-flex items-center">
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => inc(10)} data-testid={testid + "-inc10"}
                className="px-2 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 text-[10px] font-mono">
          +10
        </button>
        <button type="button" onClick={() => inc(100)} data-testid={testid + "-inc100"}
                className="px-2 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 text-[10px] font-mono">
          +100
        </button>
      </div>
      {/* Step buttons row */}
      <div className="grid grid-cols-5 gap-1.5 mb-3">
        {STEPS.map((s) => (
          <button key={s} type="button" onClick={() => inc(s)}
                  data-testid={testid + "-step-" + s}
                  className="text-[10px] font-mono px-2 py-1.5 rounded border border-yellow-500/30 bg-yellow-500/5 text-yellow-300 hover:bg-yellow-500/15">
            +{s.toLocaleString()}
          </button>
        ))}
      </div>
      {/* Preset chips + half / max */}
      <div className="grid grid-cols-6 gap-1.5">
        {PRESETS.map((amt) => (
          <button key={amt} type="button" onClick={() => set(amt)}
                  data-testid={testid + "-preset-" + amt}
                  className={`text-xs font-mono px-2 py-1.5 rounded border ${
                    Number(value) === amt
                      ? "border-yellow-500 bg-yellow-500/20 text-yellow-200"
                      : "border-white/10 text-slate-300 hover:bg-white/5"
                  }`}>
            {formatINR(amt)}
          </button>
        ))}
        {isFinite(max) && max > 0 && (
          <>
            <button type="button" onClick={() => set(Math.floor(max / 2))}
                    data-testid={testid + "-half"}
                    className="text-[10px] font-mono px-2 py-1.5 rounded border border-violet-500/40 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20">
              ½
            </button>
            <button type="button" onClick={() => set(max)}
                    data-testid={testid + "-max"}
                    className="text-[10px] font-mono px-2 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20">
              Max
            </button>
          </>
        )}
      </div>
    </div>
  );
}
