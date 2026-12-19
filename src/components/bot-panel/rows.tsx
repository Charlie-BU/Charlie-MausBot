import { BuiAction, BuiButton, BuiTextField } from "@/beautiful";
import type { ReactNode, Ref } from "react";
import { Check, ChevronLeft, ChevronRight, Trash2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import type { MausColor } from "@/lib/mascot";
import { Switch } from "../SettingsPrimitives";

export const rowCls = "flex min-h-11 items-center gap-2.5 px-3.5 py-2.5";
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

export function LabelAction({ children, onClick, ...rest }: { children: ReactNode; onClick: () => void; "aria-label"?: string; "data-panel-action"?: string; "data-panel-automations"?: string }) {
  return (
    <BuiAction kind="inline" {...rest} onClick={onClick} className="inline-flex shrink-0 items-center gap-0.5 px-1 text-bui-muted hover:text-bui-ink">
      {children}
      <ChevronRight size={12} aria-hidden="true" className="text-bui-muted rtl:-scale-x-100" />
    </BuiAction>
  );
}

export function Card({ label, action, anchor, children }: { label?: ReactNode; action?: ReactNode; anchor?: string; children: ReactNode }) {

  return (
    <section data-panel-card={anchor}>
      {label ? <CardLabel action={action}>{label}</CardLabel> : <div className="h-3.5" />}
      <div data-panel-card-surface="" className="bui-card divide-y divide-bui-soft overflow-hidden">
        {children}
      </div>
    </section>
  );
}

export function RowText({ title, hint }: { title: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <div className={titleCls}>{title}</div>
      {hint && <div className={hintCls}>{hint}</div>}
    </div>
  );
}

export function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center text-bui-muted" aria-hidden="true">
      <Icon size={16} />
    </span>
  );
}

export function BotSwitch({ color: _color, checked, ...props }: Parameters<typeof Switch>[0] & { color: MausColor }) {
  return <Switch {...props} checked={checked} />;
}

export function SwitchRow({ title, hint, icon, checked, onChange, disabled, color, label, tooltip, extra, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  color: MausColor;
  label?: string;
  tooltip?: string;
  extra?: ReactNode;
  "data-panel-row"?: string;
}) {
  return (
    <div {...rest} className={rowCls}>
      {icon && <RowIcon icon={icon} />}
      <RowText title={title} hint={hint} />
      {extra}
      <BotSwitch
        color={color}
        checked={checked}
        disabled={disabled}
        title={tooltip}
        aria-label={label ?? (typeof title === "string" ? title : undefined)}
        onClick={onChange}
        className="disabled:cursor-not-allowed"
      />
    </div>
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
    <BuiAction kind="row"
      {...rest}
      disabled={disabled}
      title={tooltip}
      onClick={onClick}
      className={cn(rowCls, "rounded-none text-start")}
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
    </BuiAction>
  );
}

export function ItemRow({ title, hint, icon, children, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  children?: ReactNode;
  "data-panel-row"?: string;
}) {
  return (
    <div {...rest} className={rowCls}>
      {icon && <RowIcon icon={icon} />}
      <RowText title={title} hint={hint} />
      {children}
    </div>
  );
}

export function ColRow({ children, ...rest }: { children: ReactNode; "data-panel-row"?: string }) {
  return <div {...rest} className={cn(rowCls, "flex-col items-stretch gap-[9px]")}>{children}</div>;
}

export function NoteRow({ children, tone }: { children: ReactNode; tone?: "warn" }) {
  return (
    <div className={rowCls}>
      <div className={cn("text-[13px] leading-[1.35]", tone === "warn" ? "text-bui-warning" : "text-bui-muted")}>{children}</div>
    </div>
  );
}

export function LinkRow({ children, onClick, icon: Icon = ChevronRight, ...rest }: {
  children: ReactNode;
  onClick: () => void;
  icon?: LucideIcon;
  "data-panel-link"?: string;
}) {
  return (
    <BuiAction kind="row" {...rest} onClick={onClick} className="rounded-none px-3.5 py-2.5 text-bui-muted">
      <span className="min-w-0 flex-1">{children}</span>
      <Icon size={14} className="shrink-0" aria-hidden="true" />
    </BuiAction>
  );
}

export interface SegmentOption<V extends string> {
  value: V;
  label: ReactNode;
  disabled?: boolean;
  tooltip?: string;
}

export function Segmented<V extends string>({ options, value, onChange, label, attr }: {
  options: readonly SegmentOption<V>[];
  value: string | null | undefined;
  onChange: (value: V) => void;
  label: string;
  attr: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex w-full gap-0.5 rounded-bui-card bg-bui-inset p-[3px]">
      {options.map((option) => (
        <BuiAction kind="tab"
          key={option.value}
          {...{ [attr]: option.value }}
          aria-pressed={value === option.value}
          disabled={option.disabled}
          title={option.tooltip}
          onClick={() => onChange(option.value)}
          className="min-w-0 flex-auto shrink px-1.5 leading-snug [overflow-wrap:anywhere]"
        >
          {option.label}
        </BuiAction>
      ))}
    </div>
  );
}

export function SegmentedRow<V extends string>({ title, hint, footer, ...segmented }: Parameters<typeof Segmented<V>>[0] & {
  title?: ReactNode;
  hint?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <ColRow data-panel-row={segmented.attr}>
      {(title || hint) && <RowText title={title} hint={hint} />}
      <Segmented {...segmented} />
      {footer}
    </ColRow>
  );
}

export function TrashButton({ label, onClick, disabled, ...rest }: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  "data-panel-action"?: string;
}) {
  return (
    <BuiAction kind="icon"
      {...rest}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="hover:text-bui-danger"
    >
      <Trash2 size={14} aria-hidden="true" />
    </BuiAction>
  );
}

export function RadioRow({ title, hint, checked, onClick, disabled, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
  "data-panel-choice"?: string;
}) {
  return (
    <BuiAction kind="row"
      {...rest}
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={cn(rowCls, "w-full text-left enabled:interaction:bg-bui-hover disabled:cursor-not-allowed disabled:opacity-50")}
    >
      <RowText title={title} hint={hint} />
      <span className="flex w-4 shrink-0 text-bui-ink">{checked && <Check size={16} aria-hidden="true" />}</span>
    </BuiAction>
  );
}

export function TextRow({ value, placeholder, label, action, disabled, onChange, onSubmit, ...rest }: {
  value: string;
  placeholder: string;
  label: string;
  action: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  "data-panel-form"?: string;
}) {
  return (
    <form
      {...rest}
      className={rowCls}
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim() && !disabled) onSubmit();
      }}
    >
      <BuiTextField
        value={value}
        placeholder={placeholder}
        aria-label={label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 min-w-0 flex-1"
      />
      <BuiButton size="sm" htmlType="submit" disabled={disabled || !value.trim()}>{action}</BuiButton>
    </form>
  );
}

export function PageHeader({ back, title, intro, onBack }: { back: string; title: string; intro?: ReactNode; onBack: () => void }) {
  return (
    <div>
      <BuiAction kind="inline"
        data-panel-back
        onClick={onBack}
        className="mt-0.5 inline-flex items-center gap-0.5 rounded-bui-control py-1 pl-0.5 pr-2 text-[13px] text-bui-muted interaction:bg-bui-hover hover:text-bui-ink"
      >
        <ChevronLeft size={15} aria-hidden="true" />
        <span>{back}</span>
      </BuiAction>
      <h3 className="mx-1 mt-1.5 text-[18px] font-semibold text-bui-ink">{title}</h3>
      {intro && <p className="mx-1 mt-1.5 text-[13px] leading-normal text-bui-muted">{intro}</p>}
    </div>
  );
}
