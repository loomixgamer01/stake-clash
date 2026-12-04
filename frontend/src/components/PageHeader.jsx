import { useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";

export const PageHeader = ({ title }) => {
  const navigate = useNavigate();
  const back = () => (window.history.length > 1 ? navigate(-1) : navigate("/games"));
  return (
    <div className="-mx-4 -mt-5 mb-4 h-12 px-2 grid grid-cols-[40px_1fr_40px] items-center bg-[#1B1D21] border-b border-white/5" data-testid="page-header">
      <button type="button" onClick={back} data-testid="page-back" aria-label="Back" className="h-10 w-10 flex items-center justify-center text-zinc-200">
        <ChevronLeft className="w-6 h-6" />
      </button>
      <h1 className="text-center text-[17px] text-zinc-100 truncate" data-testid="page-title">{title}</h1>
      <span />
    </div>
  );
};
