import {
  useId,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { IconChevronDown } from "./icons";
import { isReducedMotion, isTestDom, usePresence } from "./provider";

export function BuiCollapse({
  open,
  id,
  lazy = false,
  durationMs = 240,
  className = "",
  children,
}: {
  open: boolean;
  id?: string;
  lazy?: boolean;
  durationMs?: number;
  className?: string;
  children: ReactNode;
}) {
  const { mounted } = usePresence(open || !lazy, durationMs);
  if (!mounted || (lazy && !open && (isTestDom || isReducedMotion()))) return null;

  return (
    <div
      inert={!open || undefined}
      id={id}
      className={`bui-collapse ${className}`.trim()}
      data-open={open ? "true" : "false"}
      data-lazy={lazy || undefined}
      aria-hidden={!open || undefined}
      style={!open && isTestDom ? { display: "none" } : undefined}
    >
      <div className="bui-collapse-inner">{children}</div>
    </div>
  );
}

export function BuiDisclosure({
  summary,
  defaultOpen = false,
  open: controlled,
  onOpenChange,
  lazy,
  triggerClassName = "",
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  summary: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  lazy?: boolean;
  triggerClassName?: string;
  children: ReactNode;
}) {
  const [internalOpen, setOpen] = useState(defaultOpen);
  const open = controlled ?? internalOpen;
  const id = useId();
  return (
    <div {...rest} data-disclosure={open ? "open" : "closed"}>
      <button
        type="button"
        className={`bui-disclosure-trigger ${triggerClassName}`.trim()}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (controlled === undefined) setOpen(!open);
          onOpenChange?.(!open);
        }}
      >
        <IconChevronDown size={13} className="bui-disclosure-chevron" />
        <span>{summary}</span>
      </button>
      <BuiCollapse open={open} id={id} lazy={lazy}>
        {children}
      </BuiCollapse>
    </div>
  );
}

export interface BuiCardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  title?: ReactNode;
  extra?: ReactNode;
  size?: "md" | "sm";
  interactive?: boolean;
  bodyStyle?: CSSProperties;
  bodyClassName?: string;
}

export function BuiCard({
  title,
  extra,
  size = "md",
  interactive = false,
  bodyStyle,
  bodyClassName = "",
  className = "",
  children,
  ...rest
}: BuiCardProps) {
  const classes = [
    "bui-card",
    size === "sm" ? "bui-card-sm" : "",
    interactive ? "bui-card-interactive" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={classes} {...rest}>
      {(title !== undefined || extra !== undefined) && (
        <div className="bui-card-header">
          {title !== undefined && <div className="bui-card-title">{title}</div>}
          {extra !== undefined && <div className="bui-card-extra">{extra}</div>}
        </div>
      )}
      <div className={`bui-card-body ${bodyClassName}`.trim()} style={bodyStyle}>
        {children}
      </div>
    </div>
  );
}

export function BuiAlert({
  type = "neutral",
  title,
  content,
  action,
  className = "",
  role,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, "title" | "content" | "children"> & {
  type?: "neutral" | "info" | "warning" | "error" | "success";
  title?: ReactNode;
  content: ReactNode;
  action?: ReactNode;
}) {
  const typeClass = type === "neutral" ? "" : `bui-alert-${type}`;
  return (
    <div
      role={role ?? (type === "error" || type === "warning" ? "alert" : "status")}
      className={`bui-alert ${typeClass} ${className}`.trim()}
      {...rest}
    >
      <div className="bui-alert-body">
        {title && <div className="bui-alert-title">{title}</div>}
        <div>{content}</div>
      </div>
      {action && <div className="bui-alert-action">{action}</div>}
    </div>
  );
}

export type BadgeTone = "neutral" | "green" | "orange" | "brand" | "blue" | "gold" | "red" | "purple";

export interface BuiBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function BuiBadge({ tone = "neutral", className = "", children, ...rest }: BuiBadgeProps) {
  const toneClass = tone === "neutral" ? "" : `bui-badge-${tone}`;
  return (
    <span className={`bui-badge ${toneClass} ${className}`.trim()} {...rest}>
      {children}
    </span>
  );
}

export function BuiSpin({ size = 18, label, className = "" }: { size?: number; label: string; className?: string }) {
  return (
    <div className={`bui-spin-wrap ${className}`.trim()} role="status" aria-label={label}>
      <span className="bui-spinner" style={{ width: size, height: size }} />
    </div>
  );
}

export function BuiEmpty({ description, icon, className = "", ...rest }: HTMLAttributes<HTMLDivElement> & {
  description: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className={`bui-empty ${className}`.trim()} {...rest}>
      {icon}
      <div>{description}</div>
    </div>
  );
}

export function BuiResult({ status, title, subTitle, extra, heading: Heading = "h2", className = "", ...rest }:
  Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
    status?: string;
    title: ReactNode;
    subTitle?: ReactNode;
    extra?: ReactNode;
    heading?: "h1" | "h2";
  }) {
  return (
    <div className={`bui-result ${className}`.trim()} {...rest}>
      {status && <span className="bui-result-code">{status}</span>}
      <Heading className="bui-result-title">{title}</Heading>
      {subTitle && <div className="bui-result-sub">{subTitle}</div>}
      {extra && <div className="bui-result-extra">{extra}</div>}
    </div>
  );
}

export function BuiShimmer({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`bui-shimmer ${className}`.trim()}>{children}</span>;
}

export function BuiEntityChip({
  name,
  color = "var(--b-ink)",
  monogram,
  className = "",
}: {
  name: string;
  color?: string;
  monogram?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`mx-0.5 inline-flex items-center gap-1 rounded-full bg-bui-inset py-px ps-[3px] pe-1.5 align-middle shadow-bui-hairline ${className}`.trim()}
    >
      <span
        className="flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold leading-none text-bui-contrast"
        style={{ background: color }}
      >
        {monogram ?? name.charAt(0)}
      </span>
      <span className="text-[12px] font-medium text-bui-ink">{name}</span>
    </span>
  );
}

export type ValuePillTone = "neutral" | "green" | "orange" | "red" | "brand";

const VALUE_PILL_TONES: Record<ValuePillTone, { cls: string; ring: string }> = {
  neutral: { cls: "bg-bui-inset text-bui-muted", ring: "var(--b-shadow-hairline)" },
  green: { cls: "bg-bui-green-tint text-bui-green", ring: "0 0 0 1px color-mix(in oklch, var(--b-green) 28%, transparent)" },
  orange: { cls: "bg-bui-orange-tint text-bui-orange", ring: "0 0 0 1px color-mix(in oklch, var(--b-orange) 28%, transparent)" },
  red: { cls: "bg-bui-red-tint text-bui-red", ring: "0 0 0 1px color-mix(in oklch, var(--b-red) 28%, transparent)" },
  brand: { cls: "bg-bui-tint text-bui-brand", ring: "0 0 0 1px color-mix(in oklch, var(--b-brand) 28%, transparent)" },
};

export function BuiValuePill({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: ValuePillTone;
  className?: string;
}) {
  const palette = VALUE_PILL_TONES[tone];
  return (
    <span
      className={`mx-0.5 inline-flex items-center rounded-full px-1.5 py-0 align-middle text-[12px] font-medium ${palette.cls} ${className}`.trim()}
      style={{ boxShadow: palette.ring }}
    >
      {children}
    </span>
  );
}

export function BuiDivider({
  children,
  labelClassName,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  labelClassName?: string;
}) {
  const hasLabel = children !== undefined && children !== null && children !== false && children !== "";
  return (
    <div
      {...rest}
      className={cn("flex w-full items-center gap-3 py-1.5 text-[12px] text-bui-muted", className)}
    >
      <span aria-hidden="true" className="h-px flex-1 border-t border-dashed border-bui-line" />
      {hasLabel && (
        <>
          <span className={cn("rounded-full bg-bui-inset px-3 py-0.5 text-center shadow-bui-hairline", labelClassName)}>
            {children}
          </span>
          <span aria-hidden="true" className="h-px flex-1 border-t border-dashed border-bui-line" />
        </>
      )}
    </div>
  );
}
