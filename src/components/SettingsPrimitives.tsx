import { createContext, useContext, useId, useState, type ComponentProps, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronRight, Copy, X } from "lucide-react";
import {
  BuiBadge,
  BuiButton,
  BuiCollapse,
  BuiSwitch,
  IconCheck,
  IconChevronRight,
  IconClose,
  IconCopy,
  IconExternalLink,
  SegmentedControl,
} from "@/beautiful";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export const SettingsLook = createContext(false);

const InCard = createContext(false);

export const SIMPLE_CARD =
  "settings-card relative rounded-[10px] bg-[var(--b-surface,var(--color-menu))] shadow-[var(--b-shadow-card,inset_0_0_0_0.5px_var(--settings-edge,var(--color-hairline)))]";

export function Switch({
  checked,
  compact = false,
  className,
  onChange: _onChange,
  ...props
}: Omit<ComponentProps<"button">, "children" | "role" | "aria-checked"> & { checked: boolean; compact?: boolean }) {
  if (useContext(SettingsLook)) {
    return (
      <BuiSwitch
        {...props}
        checked={checked}
        data-look="switch"
        className={className}
      />
    );
  }
  return (
    <button
      {...props}
      onChange={_onChange}
      type="button"
      role="switch"
      aria-checked={checked}
      data-switch=""
      data-look="switch"
      className={cn(
        "relative cursor-pointer shrink-0 rounded-full transition-colors enabled:hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
        compact ? "h-4 w-7" : "h-6 w-11",
        checked ? "bg-accent" : "bg-control",
        className,
      )}
    >
      <span
        className={cn(
          "absolute rounded-full bg-white transition-[left] motion-reduce:transition-none",
          compact ? "top-0.5 size-3" : "top-[3px] size-[18px]",
          checked ? (compact ? "left-3.5" : "left-[21px]") : (compact ? "left-0.5" : "left-[3px]"),
        )}
      />
    </button>
  );
}

export function Card({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  const nested = useContext(InCard);
  const inSettings = useContext(SettingsLook);
  if (inSettings && nested) {
    return (
      <section className="bui-setting-subcard" data-settings-subcard="">
        {title && <h4 className="bui-setting-section-title">{title}</h4>}
        {subtitle && <p className="bui-setting-section-desc">{subtitle}</p>}
        {children}
      </section>
    );
  }
  if (inSettings) {
    return (
      <section className="bui-setting-section">
        {(title || subtitle) && (
          <div className="bui-setting-section-head">
            {title && <h3 className="bui-setting-section-title">{title}</h3>}
            {subtitle && <p className="bui-setting-section-desc">{subtitle}</p>}
          </div>
        )}
        {children && (
          <div className="bui-setting-rows" style={{ padding: 16, gap: 14 }}>
            <InCard.Provider value={true}>{children}</InCard.Provider>
          </div>
        )}
      </section>
    );
  }
  return (
    <div className="rounded-xl bg-card p-4 max-md:rounded-2xl">
      {title && <div className="text-[16px] font-semibold text-ink">{title}</div>}
      {subtitle && <div className={cn(title && "mt-0.5", "text-[13px] leading-relaxed text-ink-secondary")}>{subtitle}</div>}
      {children && <div className={title || subtitle ? "mt-4" : undefined}>{children}</div>}
    </div>
  );
}

export const SLOT = "bui-setting-slot";

export function SettingRow({
  title,
  subtitle,
  children,
  message,
  className,
  tag,
  leading,
  inert,
  inertText,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  message?: ReactNode;
  className?: string;
  tag?: string;
  leading?: ReactNode;
  inert?: ReactNode;
  inertText?: string;
}) {
  const titleId = useId();
  if (useContext(SettingsLook)) {
    const quiet = inert != null && inert !== false;
    return (
      <div
        role="group"
        aria-labelledby={titleId}
        aria-disabled={quiet || undefined}
        data-setting-row=""
        data-settings-inert={quiet ? "" : undefined}
        title={quiet && typeof inertText === "string" ? inertText : undefined}
        className={cn("bui-setting-row", className)}
      >
        {leading !== undefined && (
          <span data-settings-slot="" className="bui-setting-slot">
            {leading}
          </span>
        )}
        <div className="bui-setting-body">
          <div className="bui-setting-copy">
            <div id={titleId} className={cn("bui-setting-title", quiet && "is-quiet")}>
              {title}
              {tag && <SettingsTag>{tag}</SettingsTag>}
            </div>
            {subtitle && <div className="bui-setting-subtitle">{subtitle}</div>}
            {message && <div className="bui-setting-meta">{message}</div>}
            {quiet && (
              <div data-settings-reason="" className="bui-setting-meta">
                {inert}
              </div>
            )}
          </div>
          {children != null && children !== false && (
            <div
              data-settings-control=""
              className={cn("bui-setting-control", quiet && "is-quiet")}
              {...(quiet ? { inert: true } : {})}
            >
              {children}
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div role="group" aria-labelledby={titleId} className={cn("px-4", className)}>
      <div className="grid min-w-0 grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6">
        <div className="min-w-0">
          <div id={titleId} className="text-[14px] font-medium text-ink">{title}</div>
          {subtitle && <div className="mt-1 text-[12px] leading-relaxed text-pretty text-ink-secondary">{subtitle}</div>}
        </div>
        <div className="min-w-0 sm:max-w-[240px]">{children}</div>
      </div>
      {(message || inert) && <div className="mt-2 text-[12px]">{message}{inert}</div>}
    </div>
  );
}

export function SettingsTag({ children }: { children: ReactNode }) {
  if (useContext(SettingsLook)) {
    return (
      <BuiBadge data-settings-tag="" tone="neutral">
        {children}
      </BuiBadge>
    );
  }
  return (
    <span
      data-settings-tag=""
      className="inline-flex h-4 shrink-0 items-center rounded-full bg-ink/[0.06] px-1.5 text-[11px] font-medium leading-4 text-ink-secondary"
    >
      {children}
    </span>
  );
}

export function SettingsGroup({
  label,
  block,
  actions,
  footnote,
  description,
  children,
}: {
  label?: string;
  block?: string;
  actions?: ReactNode;
  footnote?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <section
      data-settings-block={block}
      aria-labelledby={label ? labelId : undefined}
      className="bui-setting-section"
    >
      {(label || actions || description) && (
        <div className="bui-setting-section-head">
          {(label || actions) && (
            <div className="bui-setting-section-bar">
              {label && (
                <h3 id={labelId} className="bui-setting-section-title">
                  {label}
                </h3>
              )}
              {actions && (
                <div data-settings-actions="" className="bui-setting-section-actions">
                  {actions}
                </div>
              )}
            </div>
          )}
          {description && <p className="bui-setting-section-desc">{description}</p>}
        </div>
      )}
      {children}
      {footnote && <p className="bui-setting-section-foot">{footnote}</p>}
    </section>
  );
}

export function SettingsRows({
  children,
  icons = false,
  selectWidth,
}: {
  children: ReactNode;
  icons?: boolean;
  selectWidth?: number;
}) {
  const inSettings = useContext(SettingsLook);
  return (
    <div
      data-settings-rows=""
      data-settings-icons={icons ? "" : undefined}
      className={inSettings ? "bui-setting-rows" : cn(SIMPLE_CARD, "flex flex-col overflow-hidden")}
      style={selectWidth ? { ["--settings-select-width" as string]: `${selectWidth}px` } : undefined}
    >
      <InCard.Provider value={true}>{children}</InCard.Provider>
    </div>
  );
}

export function SettingsFormFoot({ status, children }: { status?: ReactNode; children: ReactNode }) {
  return (
    <div data-settings-form-foot="" className="bui-setting-form-foot">
      {status && <div className="bui-setting-form-status">{status}</div>}
      {children}
    </div>
  );
}

export function SettingsLinkRow({
  title,
  subtitle,
  value,
  badge,
  leading,
  external = false,
  onClick,
  data,
}: {
  title: string;
  subtitle?: ReactNode;
  value?: ReactNode;
  badge?: ReactNode;
  leading?: ReactNode;
  external?: boolean;
  onClick: () => void;
  data?: Record<string, string>;
}) {
  const inSettings = useContext(SettingsLook);
  if (!inSettings) {
    return (
      <button
        type="button"
        onClick={onClick}
        {...data}
        className="group flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors interaction:bg-raised/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none"
      >
        {leading !== undefined && (
          <span data-settings-slot="" className="flex size-8 shrink-0 items-center justify-center">
            {leading}
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[14px] leading-5 text-ink">{title}</span>
          {subtitle && <span className="text-[13px] leading-[18px] text-pretty text-ink-secondary">{subtitle}</span>}
        </span>
        <span className="ms-3 flex shrink-0 items-center gap-1.5 text-[13px] leading-5 text-ink-secondary">
          {badge}
          {value}
          {external ? (
            <ArrowUpRight size={12} aria-hidden="true" className="text-ink-tertiary" />
          ) : (
            <ChevronRight size={14} aria-hidden="true" className="-me-1 text-ink-tertiary rtl:-scale-x-100" />
          )}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      {...data}
      className="bui-setting-row-btn"
    >
      {leading !== undefined && (
        <span data-settings-slot="" className="bui-setting-slot">
          {leading}
        </span>
      )}
      <span className="bui-setting-copy">
        <span className="bui-setting-title">{title}</span>
        {subtitle && <span className="bui-setting-subtitle">{subtitle}</span>}
      </span>
      <span className="bui-setting-trailing">
        {badge}
        {value}
        {external ? (
          <IconExternalLink size={13} className="bui-setting-chevron" />
        ) : (
          <IconChevronRight size={14} className="bui-setting-chevron rtl:-scale-x-100" />
        )}
      </span>
    </button>
  );
}

export function SettingsFoldRow({
  id,
  title,
  subtitle,
  value,
  leading,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  subtitle?: ReactNode;
  value?: ReactNode;
  leading?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const panelId = useId();
  return (
    <>
      <div data-settings-disclosure={id} data-settings-fold="">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={onToggle}
          className="bui-setting-row-btn"
        >
          {leading !== undefined && (
            <span data-settings-slot="" className="bui-setting-slot">
              {leading}
            </span>
          )}
          <span className="bui-setting-copy">
            <span className="bui-setting-title">{title}</span>
            {subtitle && <span className="bui-setting-subtitle">{subtitle}</span>}
          </span>
          <span className="bui-setting-trailing">
            {value}
            <IconChevronRight
              size={14}
              className={cn("bui-setting-chevron rtl:-scale-x-100", open && "is-open")}
            />
          </span>
        </button>
      </div>
      <BuiCollapse open={open} id={panelId} lazy>
        <div className="bui-fold-stack">{children}</div>
      </BuiCollapse>
    </>
  );
}

export function SettingsDisclosureRow({
  id,
  title,
  subtitle,
  trailing,
  block,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  block?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section data-settings-block={block} className="bui-setting-section">
      <SettingsRows>
        <SettingsFoldRow
          id={id}
          title={title}
          subtitle={subtitle}
          value={trailing}
          open={open}
          onToggle={onToggle}
        >
          {children}
        </SettingsFoldRow>
      </SettingsRows>
    </section>
  );
}

export function SettingsMark({ children }: { children: ReactNode }) {
  if (useContext(SettingsLook)) {
    return (
      <span aria-hidden="true" className="bui-setting-mark">
        {children}
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-ink/[0.05] text-ink-secondary [&_img]:size-[18px] [&_svg]:size-[18px]">
      {children}
    </span>
  );
}

export function StatusDot({ tone }: { tone: "success" | "warning" | null }) {
  const inSettings = useContext(SettingsLook);
  if (!tone) return null;
  if (inSettings) {
    return (
      <span
        aria-hidden="true"
        className={cn("bui-status-dot", tone === "success" ? "is-success" : "is-warning")}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mr-1.5 inline-block size-1.5 shrink-0 rounded-full align-middle",
        tone === "success" ? "bg-success" : "bg-warning",
      )}
    />
  );
}

export function SettingsEmptyRow({ children }: { children: ReactNode }) {
  if (useContext(SettingsLook)) {
    return (
      <div data-settings-empty="" className="bui-setting-empty">
        {children}
      </div>
    );
  }
  return (
    <div data-settings-empty="" className="flex min-h-11 items-center px-4 py-3 text-[13px] leading-[18px] text-ink-secondary">
      {children}
    </div>
  );
}

export function SettingsField({
  label,
  children,
  hint,
}: {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
}) {
  if (useContext(SettingsLook)) {
    return (
      <div className="bui-setting-field" data-settings-field="">
        <label className="bui-setting-field-label">
          <span className="bui-setting-field-name">{label}</span>
          {children}
        </label>
        {hint && <div className="bui-setting-field-hint">{hint}</div>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5" data-settings-field="">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium leading-[18px] text-ink">{label}</span>
        {children}
      </label>
      {hint && <div className="text-[12px] leading-4 text-ink-secondary">{hint}</div>}
    </div>
  );
}

export const FIELD_EDGE =
  "border-0 shadow-[var(--b-shadow-input,inset_0_0_0_0.5px_var(--settings-edge,var(--color-hairline)))]";
export const SETTINGS_INPUT = `bui-input-compat h-8 w-full rounded-lg ${FIELD_EDGE} bg-[var(--b-surface,var(--color-app))] px-2 text-[13px] leading-5 text-[var(--b-ink,var(--color-ink))] outline-none placeholder:text-[var(--b-ink-3,var(--color-ink-tertiary))] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:opacity-40`;
export const SETTINGS_INLINE_INPUT = `bui-input-compat !h-[30px] !min-h-[30px] !w-20 rounded-lg ${FIELD_EDGE} bg-[var(--b-surface,var(--color-app))] !px-2 text-right text-[13px] leading-5 tabular-nums text-[var(--b-ink,var(--color-ink))] outline-none focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:opacity-40`;

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled = false,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}) {
  if (useContext(SettingsLook)) {
    return (
      <SegmentedControl
        label={label}
        value={value}
        options={options}
        onChange={onChange}
        size="sm"
        roleMode="group"
        disabled={disabled}
      />
    );
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-settings-segmented=""
      className={cn("inline-flex h-7 items-center rounded-full bg-ink/[0.05] p-0.5", disabled && "opacity-40")}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-6 cursor-pointer rounded-full px-3 text-[13px] leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default",
            value === option.value
              ? "bg-menu font-medium text-ink shadow-[inset_0_0_0_0.5px_var(--settings-edge)]"
              : "text-ink-secondary hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function MoreText({ short, long }: { short: ReactNode; long: ReactNode }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <span className="bui-fade-swap inline">{long}</span>
  ) : (
    <>
      {short} <LearnMore onClick={() => setOpen(true)} />
    </>
  );
}

export function LearnMore({ onClick, href, label }: { onClick?: () => void; href?: string; label?: string }) {
  const text = label ?? t("settings.learnMore");
  const inSettings = useContext(SettingsLook);
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className={inSettings ? "bui-setting-link" : "text-accent-text hover:underline focus-visible:underline"}
      >
        {text}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={inSettings ? "bui-setting-link" : "cursor-pointer text-accent-text hover:underline focus-visible:underline"}
    >
      {text}
    </button>
  );
}

export function CommandLine({
  command,
  copyLabel = t("engineSetup.copyCommand"),
}: {
  command: string;
  copyLabel?: string;
}) {
  const { state, copy } = useCopyFeedback(command);
  const settings = useContext(SettingsLook);

  if (settings) {
    return (
      <div className="bui-command-line">
        <code className="bui-command-code">{command}</code>
        <BuiButton
          variant="ghost"
          size="xs"
          onClick={copy}
          aria-label={state === "failed" ? t("common.copyFailed") : copyLabel}
          icon={
            state === "copied" ? (
              <IconCheck size={13} style={{ color: "var(--b-green)" }} />
            ) : state === "failed" ? (
              <IconClose size={13} style={{ color: "var(--b-red)" }} />
            ) : (
              <IconCopy size={13} />
            )
          }
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-lg bg-inset px-3 py-2">
      <code className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap font-mono text-[12px] text-ink">
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={state === "failed" ? t("common.copyFailed") : copyLabel}
        className="ui-icon-button shrink-0"
      >
        {state === "copied" ? (
          <Check size={13} className="text-success" />
        ) : state === "failed" ? (
          <X size={13} className="text-danger" />
        ) : (
          <Copy size={13} />
        )}
      </button>
    </div>
  );
}
