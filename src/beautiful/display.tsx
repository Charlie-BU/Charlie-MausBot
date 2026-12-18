import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { IconChevronDown } from "./icons";
import { isReducedMotion, isTestDom } from "./provider";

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
  const ref = useRef<HTMLDivElement>(null);
  const instant = isTestDom || isReducedMotion();
  const [mounted, setMounted] = useState(() => !lazy || open);
  const [expanded, setExpanded] = useState(() => open);

  if (open && !mounted) {
    setMounted(true);
    setExpanded(instant);
  }

  useEffect(() => {
    const el = ref.current;
    if (el) {
      if (!open) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    }
    if (instant) {
      setExpanded(open);
      if (lazy && !open) setMounted(false);
      return;
    }
    if (open) {
      let frame2 = 0;
      const frame1 = window.requestAnimationFrame(() => {
        frame2 = window.requestAnimationFrame(() => setExpanded(true));
      });
      return () => {
        window.cancelAnimationFrame(frame1);
        if (frame2) window.cancelAnimationFrame(frame2);
      };
    }
    setExpanded(false);
    if (!lazy) return;
    const timer = window.setTimeout(() => setMounted(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [open, lazy, durationMs, instant]);

  if (instant && lazy && !open) return null;
  if (!mounted) return null;

  const isExpanded = instant ? open : expanded;
  return (
    <div
      ref={ref}
      id={id}
      className={`bui-collapse ${className}`.trim()}
      data-open={isExpanded ? "true" : "false"}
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
  className = "",
  children,
}: {
  summary: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={className}>
      <button
        type="button"
        className="bui-disclosure-trigger"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <IconChevronDown size={13} className="bui-disclosure-chevron" />
        <span>{summary}</span>
      </button>
      <BuiCollapse open={open} id={id}>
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
}

export function BuiCard({
  title,
  extra,
  size = "md",
  interactive = false,
  bodyStyle,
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
      <div className="bui-card-body" style={bodyStyle}>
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
  style,
}: {
  type?: "neutral" | "info" | "warning" | "error" | "success";
  title?: ReactNode;
  content: ReactNode;
  action?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const typeClass = type === "neutral" ? "" : `bui-alert-${type}`;
  return (
    <div
      role={type === "error" || type === "warning" ? "alert" : "status"}
      className={`bui-alert ${typeClass} ${className}`.trim()}
      style={style}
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

export function BuiEmpty({ description, className = "" }: { description: ReactNode; className?: string }) {
  return (
    <div className={`bui-empty ${className}`.trim()}>
      <span>{description}</span>
    </div>
  );
}
