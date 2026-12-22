import { BuiButton } from "@/beautiful";
import type { HTMLAttributes, ReactNode } from "react";
import { Check, ChevronLeft, Cloud } from "lucide-react";
import { cn } from "@/lib/cn";
import { cloudColorFill } from "@/lib/cloud-look";
import { t } from "@/lib/i18n";

export const SHEET = "rounded-bui-window bg-bui-surface text-bui-ink shadow-bui-modal";
export const SCREEN = "flex flex-col gap-5 px-6 pb-6 pt-5";
/** The close button over a night card: light ink on the sky. */
export const ON_NIGHT = "group-has-[[data-night-card]]/sheet:[color-scheme:var(--code-color-scheme)] group-has-[[data-night-card]]/sheet:text-(--cloud-night-ink-quiet) group-has-[[data-night-card]]/sheet:hover:bg-[rgb(255_255_255/0.15)] group-has-[[data-night-card]]/sheet:hover:text-(--cloud-night-ink)";
/** A tag on a night card: a faint wash of the card's own ink. */
export const TAG_ON_NIGHT = "bg-[rgb(255_255_255/0.12)] text-(--cloud-night-ink-quiet)";
export const CLOSE = "size-8 rounded-full text-bui-muted hover:bg-bui-hover hover:text-bui-ink motion-reduce:transition-none";
export const PRIMARY = "rounded-full";
export const QUIET = "rounded-full";
export const PRIMARY_WIDE = "min-h-9 w-full justify-center rounded-full";
export const QUIET_WIDE = "min-h-9 w-full justify-center rounded-full";
export const ACTIONS = "flex flex-wrap items-center justify-end gap-2";
export const LINK = "rounded-sm text-[13px] font-medium text-bui-ink underline decoration-bui-line-strong underline-offset-[3px] hover:decoration-bui-ink disabled:opacity-50";
export const FIELD = "h-9 w-full";
const TAG = "inline-flex min-h-5 items-center gap-1 rounded-full bg-bui-inset px-2 text-[12px] font-medium leading-4 text-bui-muted shadow-bui-hairline";

export function Heading({ title, sub }: { title: string; sub?: ReactNode }) {
  return <div className="flex flex-col gap-1 pe-10">
    <h2 id="cloud-add-title" tabIndex={-1} className="text-[17px] font-semibold leading-6 tracking-[-0.012em] text-bui-ink outline-none! [text-wrap:balance]">{title}</h2>
    {sub && <p className="text-[14px] leading-5 text-bui-muted [text-wrap:pretty]">{sub}</p>}
  </div>;
}

export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return <BuiButton variant="ghost" size="sm" onClick={onClick}
    className="-ms-1.5 gap-0.5 self-start rounded-full py-1 pe-2.5 ps-1 text-[13px] leading-[18px] text-bui-muted hover:text-bui-ink">
    <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" className="rtl:-scale-x-100" />{label}
  </BuiButton>;
}

export function Tag({ children, className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span {...props} className={cn(TAG, className)}>{children}</span>;
}

/** A step of a short checklist: done (a tick), now (turning, still in reduced motion), or next (an empty ring). */
export function StepMark({ state, size = 20 }: { state: "done" | "now" | "next"; size?: number }) {
  if (state === "done") return <span aria-hidden="true" style={{ width: size, height: size }}
    className="grid shrink-0 place-items-center rounded-full bg-bui-ink text-bui-contrast"><Check size={Math.round(size * 0.6)} strokeWidth={2.4} /></span>;
  return <span aria-hidden="true" style={{ width: size, height: size }}
    className={cn("block shrink-0 rounded-full border-[1.5px]", state === "now" ? "animate-spin border-bui-line border-t-bui-ink motion-reduce:animate-none" : "border-bui-line-strong")} />;
}

export function Checklist({ items, label }: { label?: string; items: Array<{ key: string; state: "done" | "now" | "next"; title: string; detail?: string | null }> }) {
  return <ol aria-label={label} className="flex flex-col gap-0.5">
    {items.map(item => <li key={item.key} aria-current={item.state === "now" ? "step" : undefined}
      className={cn("grid grid-cols-[20px_minmax(0,1fr)] items-start gap-3 rounded-[12px] px-3 py-2.5", item.state === "now" && "bg-bui-inset")}>
      <StepMark state={item.state} />
      <span className="min-w-0">
        <span className={cn("block text-[14px] leading-5", item.state === "next" ? "text-bui-muted" : "text-bui-ink")}>{item.title}</span>
        {item.detail && <span className="block break-words text-[13px] leading-[18px] text-bui-muted">{item.detail}</span>}
      </span>
    </li>)}
  </ol>;
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1 overflow-hidden rounded-full bg-bui-inset">
    <div className="h-full rounded-full bg-bui-ink transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${percent}%` }} />
  </div>;
}

/** A saved server's colour as the switcher draws it: a rounded tile with the Cloud mark. */
export function CloudTile({ color, size = 22 }: { color: unknown; size?: number }) {
  return <span aria-hidden="true" style={{ width: size, height: size, background: cloudColorFill(color) }}
    className="grid shrink-0 place-items-center rounded-[8px] text-[rgb(255_255_255)]"><Cloud size={Math.round(size * 0.62)} strokeWidth={2.2} /></span>;
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className={cn(TAG, "min-h-6 self-start px-2.5")}>
    <Check size={13} strokeWidth={2.2} aria-hidden="true" />{children}
  </span>;
}

/** On the staging Admin (OMB_CLOUD_STAGING=1) the sheet and Settings say so, so nobody takes it for the real one. */
export function StagingMark({ className }: { className?: string }) {
  return <span data-cloud-staging title={t("cloudBuy.stagingHint")}
    className={cn("inline-flex items-center rounded-full border border-bui-warning/40 bg-bui-warning/10 px-2 py-0.5 text-[11px] font-semibold tracking-[0.02em] text-bui-warning", className)}>
    {t("cloudBuy.staging")}<span className="sr-only">: {t("cloudBuy.stagingHint")}</span>
  </span>;
}
