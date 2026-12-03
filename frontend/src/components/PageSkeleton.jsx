export const PageSkeleton = ({ full }) => (
  <div className={full ? "min-h-screen bg-[#101114] px-4 py-6 max-w-[430px] mx-auto" : ""} data-testid="page-skeleton">
    <div className="space-y-3 animate-pulse">
      <div className="h-6 w-32 rounded bg-white/[0.06]" />
      <div className="h-40 rounded-xl bg-white/[0.04]" />
      <div className="grid grid-cols-3 gap-2">
        <div className="h-10 rounded-lg bg-white/[0.04]" />
        <div className="h-10 rounded-lg bg-white/[0.04]" />
        <div className="h-10 rounded-lg bg-white/[0.04]" />
      </div>
      <div className="h-12 rounded-lg bg-white/[0.05]" />
    </div>
  </div>
);
