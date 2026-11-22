import React from "react";
import { useUpdateInvoiceStatus } from "@/hooks/useInvoicesLogic";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Loader2, MoreHorizontal } from "lucide-react";
import { toast } from "@/hooks/use-toast";

const STATUS_OPTIONS = [
  { label: "Не оплачен", color: "bg-amber-100 text-amber-800" },
  { label: "Оплачен", color: "bg-green-100 text-green-800" },
];

interface Props {
  id: string;
  status: string;
}

const InvoiceStatusDropdown: React.FC<Props> = ({ id, status }) => {
  const { mutate, isPending } = useUpdateInvoiceStatus();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="focus:outline-hidden bg-transparent border-0"
          onClick={(event) => event.stopPropagation()}
        >
          <span
            className={`px-2 py-1 rounded-full text-xs cursor-pointer relative flex items-center gap-2 ${
              STATUS_OPTIONS.find((s) => s.label === status)?.color ||
              "bg-gray-100 text-gray-800"
            }`}
          >
            {isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
            {status}
            <MoreHorizontal className="ml-1 w-3 h-3 text-muted-foreground" />
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="z-50 bg-white"
        onClick={(event) => event.stopPropagation()}
      >
        {STATUS_OPTIONS.map((option) => (
          <DropdownMenuItem
            key={option.label}
            disabled={isPending || status === option.label}
            onSelect={() => {
              if (status !== option.label) mutate({ id, status: option.label });
            }}
          >
            <span className={option.color + " px-2 py-1 rounded-full text-xs"}>
              {option.label}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default InvoiceStatusDropdown;
