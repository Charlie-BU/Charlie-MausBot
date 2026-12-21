import type { ButtonHTMLAttributes, ReactNode } from "react";
import { BuiButton } from "@/beautiful";
import { cn } from "@/lib/cn";

export function ComposerMenuRow({
  icon,
  name,
  description,
  kind,
  selected = false,
  className,
  type = "button",
  ...rest
}: {
  icon: ReactNode;
  name: string;
  description?: string;
  kind: string;
  selected?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <BuiButton
      variant="ghost"
      htmlType={type}
      {...rest}
      className={cn(
        "flex h-auto w-full items-center justify-start gap-2.5 rounded-[8px] px-2.5 py-2 text-start font-normal whitespace-normal",
        selected && "bg-bui-hover",
        className,
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-bui-ink">{name}</span>
        {description ? (
          <span dir="auto" className="block truncate text-xs text-bui-muted">
            {description}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-end text-xs text-bui-faint">{kind}</span>
    </BuiButton>
  );
}
