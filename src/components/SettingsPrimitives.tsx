import { createContext, useContext, useId, useState, type ComponentProps, type ReactNode } from "react";
import {
  BuiBadge,
  BuiButton,
  BuiCollapse,
  BuiSwitch,
  useBuiScope,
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
  const scope = useBuiScope(cn(compact && "bui-switch-compact", className));
  return <BuiSwitch {...scope} data-look="switch" {...props} checked={checked} />;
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
  const scope = useBuiScope(nested ? "bui-setting-subcard" : "bui-setting-section");
  if (nested) {
    return (
      <section {...scope} data-settings-subcard="">
        {title && <h4 className="bui-setting-section-title">{title}</h4>}
        {subtitle && <p className="bui-setting-section-desc">{subtitle}</p>}
        {children}
      </section>
    );
  }
  return (
    <section {...scope}>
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
  const quiet = inert != null && inert !== false;
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-disabled={quiet || undefined}
      data-setting-row=""
      data-settings-inert={quiet ? "" : undefined}
      title={quiet && typeof inertText === "string" ? inertText : undefined}
      {...useBuiScope(cn("bui-setting-row", className))}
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

export function SettingsTag({ children }: { children: ReactNode }) {
  return (
    <BuiBadge {...useBuiScope()} data-settings-tag="" tone="neutral">
      {children}
    </BuiBadge>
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
      {...useBuiScope("bui-setting-section")}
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
  return (
    <div
      data-settings-rows=""
      data-settings-icons={icons ? "" : undefined}
      {...useBuiScope("bui-setting-rows")}
      style={selectWidth ? { ["--settings-select-width" as string]: `${selectWidth}px` } : undefined}
    >
      <InCard.Provider value={true}>{children}</InCard.Provider>
    </div>
  );
}

export function SettingsFormFoot({ status, children }: { status?: ReactNode; children: ReactNode }) {
  return (
    <div data-settings-form-foot="" {...useBuiScope("bui-setting-form-foot")}>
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
  return (
    <button
      type="button"
      onClick={onClick}
      {...data}
      {...useBuiScope("bui-setting-row-btn")}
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
          {...useBuiScope("bui-setting-row-btn")}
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
    <section data-settings-block={block} {...useBuiScope("bui-setting-section")}>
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
  return (
    <span aria-hidden="true" {...useBuiScope("bui-setting-mark")}>
      {children}
    </span>
  );
}

export function StatusDot({ tone }: { tone: "success" | "warning" | null }) {
  const scope = useBuiScope(cn("bui-status-dot", tone === "success" ? "is-success" : "is-warning"));
  return tone ? <span aria-hidden="true" {...scope} /> : null;
}

export function SettingsEmptyRow({ children }: { children: ReactNode }) {
  return (
    <div data-settings-empty="" {...useBuiScope("bui-setting-empty")}>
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
  return (
    <div {...useBuiScope("bui-setting-field")} data-settings-field="">
      <label className="bui-setting-field-label">
        <span className="bui-setting-field-name">{label}</span>
        {children}
      </label>
      {hint && <div className="bui-setting-field-hint">{hint}</div>}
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
  return (
    <SegmentedControl
      {...useBuiScope()}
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
  const scope = useBuiScope("bui-setting-link");
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        {...scope}
      >
        {text}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      {...scope}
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
  return (
    <div {...useBuiScope("bui-command-line")}>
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
