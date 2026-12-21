import { BuiButton } from "@/beautiful";
import { ChevronRight, CircleAlert, X } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";

export function ChatNoticeLine({ warning, headline, detail, detailLabel }: {
  warning?: boolean;
  headline: string;
  detail?: string;
  detailLabel?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const Icon = warning ? CircleAlert : X;
  const label = <>
    <Icon size={13} aria-hidden="true" className="mt-1 shrink-0" />
    <span className="min-w-0 break-words">{headline}</span>
  </>;
  const row = cn("flex items-start gap-2 py-1 text-start font-mono text-[13px] leading-5", warning ? "text-warning" : "text-danger");
  if (!detail) return <div className={row}>{label}</div>;
  return <>
    <BuiButton variant="text" className={cn(row, "justify-start font-normal hover:no-underline")} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
      {label}
      <span className="sr-only">{detailLabel}</span>
      <ChevronRight size={13} aria-hidden="true" className={cn("mt-1 shrink-0 motion-safe:transition-transform motion-safe:duration-200", expanded && "rotate-90")} />
    </BuiButton>
    <div id={id} inert={!expanded} aria-hidden={!expanded} className={cn("grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200 motion-safe:ease-in-out", expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
      <div className="min-h-0 overflow-clip"><p dir="auto" className="ps-5 break-words text-[12px] text-bui-muted">{detail}</p></div>
    </div>
  </>;
}
