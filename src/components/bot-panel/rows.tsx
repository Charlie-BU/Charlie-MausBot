import { BuiButton, BuiCard, GlideMenu } from "@/beautiful";
import type { ReactNode, Ref } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

const rowCls = "flex min-h-11 items-center gap-2.5 px-3.5 py-2.5";
const titleCls = "text-[13px] font-medium text-bui-ink";
const hintCls = "mt-0.5 text-[12px] leading-snug text-bui-muted";

export function CardLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-1 mb-2 mt-4 flex min-h-5 items-center justify-between gap-3 text-[13px] font-semibold text-bui-muted">
      <span className="min-w-0 truncate">{children}</span>
      {action}
    </div>
  );
}

export function Card({ label, action, anchor, children }: { label?: ReactNode; action?: ReactNode; anchor?: string; children: ReactNode }) {
  return (
    <section data-panel-card={anchor}>
      {label ? <CardLabel action={action}>{label}</CardLabel> : <div className="h-3.5" />}
      <BuiCard data-panel-card-surface="" bodyStyle={{ padding: 0 }} className="overflow-hidden">
        <GlideMenu className="divide-y divide-bui-soft">
          {children}
        </GlideMenu>
      </BuiCard>
    </section>
  );
}

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center text-bui-muted" aria-hidden="true">
      <Icon size={16} />
    </span>
  );
}

export function NavRow({ title, hint, value, icon, onClick, drill = true, danger = false, disabled, tooltip, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  value?: ReactNode;
  icon?: LucideIcon;
  onClick: () => void;
  drill?: boolean;
  danger?: boolean;
  disabled?: boolean;
  tooltip?: string;
  ref?: Ref<HTMLButtonElement>;
  "data-panel-row"?: string;
  "data-panel-page"?: string;
}) {
  return (
    <BuiButton data-glide-row="" variant="ghost"
      {...rest}
      disabled={disabled}
      data-bui-hint={tooltip}
      onClick={onClick}
      className={cn("bui-menu-item", rowCls, "rounded-none text-start")}
    >
      {icon && <RowIcon icon={icon} />}
      <div className="min-w-[45%] flex-1">
        <div className={cn(titleCls, danger && "text-bui-danger")}>{title}</div>
        {hint && <div className={hintCls}>{hint}</div>}
      </div>
      {value !== undefined && value !== null && value !== "" && (
        <span className="inline-flex min-w-0 max-w-[45%] items-center gap-1 text-[13px] text-bui-muted"><span className="truncate">{value}</span></span>
      )}
      {drill && <ChevronRight size={15} className="shrink-0 text-bui-muted" aria-hidden="true" />}
    </BuiButton>
  );
}
