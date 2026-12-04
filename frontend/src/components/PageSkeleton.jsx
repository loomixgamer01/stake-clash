export const PageSkeleton = ({ full }) => (
  <div className={full ? "min-h-screen bg-[#08090B]" : "min-h-[60vh]"} data-testid="page-skeleton" />
);
