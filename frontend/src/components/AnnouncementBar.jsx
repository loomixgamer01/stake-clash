import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Megaphone, ChevronRight } from "lucide-react";
import api from "../lib/api";

export const AnnouncementBar = () => {
  const [lines, setLines] = useState([]);
  const [i, setI] = useState(0);
  useEffect(() => { api.get("/bonuses").then((r) => setLines(r.data.announcements || [])).catch(() => {}); }, []);
  useEffect(() => {
    if (lines.length < 2) return undefined;
    const t = setInterval(() => setI((n) => (n + 1) % lines.length), 4000);
    return () => clearInterval(t);
  }, [lines]);
  if (!lines.length) return null;

  return (
    <Link to="/bonuses" data-testid="announcement-bar"
          className="flex items-center gap-2 px-4 h-9 bg-[#F5C518]/10 border-b border-[#F5C518]/15 text-xs text-yellow-200">
      <Megaphone className="w-3.5 h-3.5 text-[#F5C518] shrink-0" />
      <span key={i} className="flex-1 truncate animate-in fade-in slide-in-from-bottom-1 duration-300" data-testid="announcement-text">{lines[i]}</span>
      <ChevronRight className="w-3.5 h-3.5 text-[#F5C518] shrink-0" />
    </Link>
  );
};
