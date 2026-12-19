import type { ComponentProps, ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

export function BuiListRow({ leading, title, tooltip, description, trailing, className, ...rest }: Omit<ComponentProps<"button">, "title"> & {
  leading?: ReactNode;
  title: ReactNode;
  tooltip?: string;
  description?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <button type="button" title={tooltip} {...rest} className={cn("bui-row", className)}>
      {leading}
      <span className="bui-row-body">
        <span className="bui-row-title" dir="auto">{title}</span>
        {description && <span className="bui-row-description">{description}</span>}
      </span>
      {trailing}
    </button>
  );
}

export function BuiChoiceRow({ checked, multi, ...props }: ComponentProps<typeof BuiListRow> & { checked: boolean; multi?: boolean }) {
  return (
    <BuiListRow role={multi ? "checkbox" : "radio"} aria-checked={checked} data-ask-choice="" className="bui-option"
      leading={<span aria-hidden className="bui-option-mark">{checked && <Check size={11} strokeWidth={3} />}</span>}
      {...props} />
  );
}
