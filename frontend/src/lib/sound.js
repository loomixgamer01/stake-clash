// Lightweight Web Audio sound engine. No external assets — synthesized tones.
let ctx = null;
let enabled = true;
try {
  enabled = typeof window !== "undefined" && window.localStorage?.getItem("sound") !== "off";
} catch { enabled = true; }

const listeners = new Set();

const getCtx = () => {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try { ctx = new Ctor(); } catch { return null; }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
};

export const isSoundEnabled = () => enabled;
export const setSoundEnabled = (on) => {
  enabled = !!on;
  try { window.localStorage.setItem("sound", enabled ? "on" : "off"); } catch { /* noop */ }
  listeners.forEach((cb) => cb(enabled));
};
export const onSoundChange = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

function tone({ freq, freq2, duration = 200, type = "sine", volume = 0.15, delay = 0 }) {
  if (!enabled) return;
  const ac = getCtx();
  if (!ac) return;
  const start = ac.currentTime + delay / 1000;
  const end = start + duration / 1000;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (freq2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freq2), end);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

export const sounds = {
  coinTick:    () => tone({ freq: 1400, duration: 35, type: "sine", volume: 0.06 }),
  coinLand:    () => tone({ freq: 220, freq2: 80, duration: 320, type: "triangle", volume: 0.18 }),
  numberTick:  () => tone({ freq: 720, duration: 20, type: "square", volume: 0.04 }),
  numberReveal:() => {
    tone({ freq: 800, freq2: 1600, duration: 280, type: "triangle", volume: 0.15 });
    tone({ freq: 1200, duration: 180, type: "sine", volume: 0.1, delay: 250 });
  },
  win: () => {
    tone({ freq: 523, duration: 140, type: "triangle", volume: 0.2 });
    tone({ freq: 659, duration: 140, type: "triangle", volume: 0.2, delay: 130 });
    tone({ freq: 880, freq2: 1200, duration: 260, type: "triangle", volume: 0.22, delay: 260 });
  },
  loss: () => {
    tone({ freq: 380, freq2: 140, duration: 420, type: "sawtooth", volume: 0.18 });
  },
  draw: () => tone({ freq: 500, duration: 220, type: "sine", volume: 0.14 }),
  notify: () => {
    tone({ freq: 880, duration: 110, type: "sine", volume: 0.13 });
    tone({ freq: 1180, duration: 140, type: "sine", volume: 0.13, delay: 110 });
  },
};
