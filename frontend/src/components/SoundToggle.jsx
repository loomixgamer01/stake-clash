import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { isSoundEnabled, setSoundEnabled, onSoundChange } from "../lib/sound";

export default function SoundToggle() {
  const [on, setOn] = useState(isSoundEnabled());

  useEffect(() => onSoundChange(setOn), []);

  const toggle = () => setSoundEnabled(!on);

  return (
    <button
      onClick={toggle}
      data-testid="sound-toggle"
      aria-label={on ? "Mute sound" : "Enable sound"}
      title={on ? "Mute sound" : "Enable sound"}
      className="p-2 rounded-md text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
    >
      {on ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
    </button>
  );
}
