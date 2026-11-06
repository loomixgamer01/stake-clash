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

function noiseBurst({ duration = 180, volume = 0.18, filterFreq = 3500, delay = 0 } = {}) {
  if (!enabled) return;
  const ac = getCtx();
  if (!ac) return;
  const start = ac.currentTime + delay / 1000;
  const bufSize = Math.floor(ac.sampleRate * (duration / 1000));
  const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  const f = ac.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = filterFreq;
  const g = ac.createGain();
  g.gain.setValueAtTime(volume, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration / 1000);
  src.connect(f); f.connect(g); g.connect(ac.destination);
  src.start(start);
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
  // ----- new effects ---------------------------------------------------
  // Place-bet confirm — short rising chirp
  bet: () => {
    tone({ freq: 600, duration: 60, type: "triangle", volume: 0.18 });
    tone({ freq: 880, duration: 60, type: "triangle", volume: 0.18, delay: 60 });
  },
  // Per-second countdown tick (last seconds of a lottery)
  // Pass `intense=true` for the last 5s where we want an alarming higher pitch
  tick: (intense = false) => {
    tone({ freq: intense ? 1320 : 880, duration: 70, type: "square", volume: intense ? 0.25 : 0.10 });
    if (intense) tone({ freq: 660, duration: 50, type: "square", volume: 0.16, delay: 70 });
  },
  // Mines: gem reveal chime (pitch rises with streak), bomb boom
  gem: (streak = 0) => {
    const f = 660 * Math.pow(1.06, Math.min(streak, 20));
    tone({ freq: f, duration: 90, type: "sine", volume: 0.14 });
    tone({ freq: f * 1.5, duration: 140, type: "sine", volume: 0.08, delay: 50 });
  },
  boom: () => {
    noiseBurst({ duration: 420, volume: 0.32, filterFreq: 900 });
    tone({ freq: 120, freq2: 40, duration: 450, type: "sine", volume: 0.25 });
  },
  cashout: () => {
    noiseBurst({ duration: 60, volume: 0.08, filterFreq: 6000 });
    tone({ freq: 988, duration: 90, type: "triangle", volume: 0.16, delay: 40 });
    tone({ freq: 1319, freq2: 1760, duration: 220, type: "triangle", volume: 0.18, delay: 120 });
  },
  // BeadFall: soft peg tick, slot land
  peg: () => tone({ freq: 1500 + Math.random() * 500, duration: 25, type: "sine", volume: 0.035 }),
  // Spin wheel: pointer click
  wheelTick: () => tone({ freq: 2200, duration: 18, type: "square", volume: 0.035 }),
  // Coin flip spinning — fast metallic ping
  coinSpin: () => tone({ freq: 1800, duration: 50, type: "sine", volume: 0.10 }),
  // Dice clattering roll (3 quick noise bursts)
  diceRoll: () => {
    for (let i = 0; i < 5; i++) {
      noiseBurst({ duration: 80, volume: 0.13, filterFreq: 4500, delay: i * 60 });
    }
  },
  diceLand: () => {
    noiseBurst({ duration: 220, volume: 0.18, filterFreq: 1400 });
    tone({ freq: 180, duration: 100, type: "sine", volume: 0.15 });
  },
  // Tier-up celebratory chord
  tierUp: () => {
    [523.25, 659.25, 783.99].forEach((f, i) => tone({ freq: f, duration: 220, type: "triangle", volume: 0.25, delay: i * 60 }));
    tone({ freq: 1568, duration: 450, type: "sine", volume: 0.20, delay: 280 });
  },
};
