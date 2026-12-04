import { Link } from "react-router-dom";

const TONES = {
  coral: "linear-gradient(160deg,#FF9A8B 0%,#F0503C 100%)",
  blue: "linear-gradient(160deg,#7FC4FF 0%,#2B7BE4 100%)",
  orange: "linear-gradient(160deg,#FFC24D 0%,#F07A12 100%)",
  green: "linear-gradient(160deg,#6FE7B5 0%,#12A873 100%)",
  gold: "linear-gradient(160deg,#F7D774 0%,#C8922A 100%)",
  red: "linear-gradient(160deg,#F2707A 0%,#B9303C 100%)",
};

export const IconTile = ({ icon: Icon, tone = "gold", size = 44 }) => (
  <span className="inline-flex items-center justify-center rounded-xl shrink-0"
        style={{ width: size, height: size, background: TONES[tone], boxShadow: "inset 0 1px 0 rgba(255,255,255,.35)" }}>
    <Icon style={{ width: size * 0.5, height: size * 0.5 }} className="text-white" strokeWidth={2.2} />
  </span>
);

export const TileLink = ({ to, onClick, icon, tone, label, testid, size }) => {
  const body = (
    <>
      <IconTile icon={icon} tone={tone} size={size} />
      <span className="text-[12px] leading-tight text-zinc-300 text-center">{label}</span>
    </>
  );
  const cls = "flex flex-col items-center gap-2 py-1 active:opacity-70 transition-opacity";
  return to
    ? <Link to={to} data-testid={testid} className={cls}>{body}</Link>
    : <button type="button" onClick={onClick} data-testid={testid} className={cls}>{body}</button>;
};
