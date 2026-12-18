import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type FocusEventHandler,
  type KeyboardEventHandler,
  type ReactNode,
} from "react";
import {
  IconAttachment,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconLoader,
  IconUpload,
} from "./icons";
import { renderPortal, useFloatingPosition, usePortalHost, usePresence } from "./provider";

export interface BuiButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  htmlType?: "button" | "submit" | "reset";
  variant?: "default" | "primary" | "ghost";
  danger?: boolean;
  size?: "md" | "sm" | "xs";
  icon?: ReactNode;
  loading?: boolean;
  block?: boolean;
}

export function BuiButton({
  htmlType = "button",
  variant = "default",
  danger = false,
  size = "md",
  icon,
  loading = false,
  block = false,
  disabled,
  className = "",
  children,
  ...rest
}: BuiButtonProps) {
  const iconOnly = !children && (icon || loading);
  const classes = [
    "bui-btn",
    variant === "primary" ? "bui-btn-primary" : variant === "ghost" ? "bui-btn-ghost" : "",
    danger ? "bui-btn-danger" : "",
    size === "sm" ? "bui-btn-sm" : size === "xs" ? "bui-btn-xs" : "",
    iconOnly ? "bui-btn-icon" : "",
    block ? "bui-btn-block" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type={htmlType}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <IconLoader size={14} /> : icon}
      {children}
    </button>
  );
}

export interface BuiSwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onChange"> {
  checked: boolean;
  onChange?: (checked: boolean) => void;
}

export function BuiSwitch({
  checked,
  onChange,
  disabled = false,
  className = "",
  onClick,
  ...rest
}: BuiSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-switch=""
      disabled={disabled}
      className={`bui-switch ${className}`.trim()}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && !disabled) onChange?.(!checked);
      }}
      {...rest}
    >
      <span className="bui-switch-knob" aria-hidden="true" />
    </button>
  );
}

export function BuiInput({
  value,
  onChange,
  placeholder,
  prefix,
  suffix,
  allowClear = false,
  clearLabel = "Clear",
  disabled = false,
  readOnly = false,
  autoFocus = false,
  maxLength,
  min,
  max,
  step,
  inputMode,
  autoComplete,
  spellCheck,
  dir,
  name,
  className = "",
  style,
  id,
  type = "text",
  onBlur,
  onFocus,
  onKeyDown,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedby,
  dataAttributes,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  type?: "text" | "password" | "url" | "email" | "search" | "number";
  allowClear?: boolean;
  clearLabel?: string;
  disabled?: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number;
  inputMode?: "none" | "text" | "tel" | "url" | "email" | "numeric" | "decimal" | "search";
  autoComplete?: string;
  spellCheck?: boolean;
  dir?: "ltr" | "rtl" | "auto";
  name?: string;
  className?: string;
  style?: CSSProperties;
  id?: string;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  onFocus?: FocusEventHandler<HTMLInputElement>;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  dataAttributes?: Record<string, string>;
}) {
  return (
    <span className={`bui-input-wrap ${disabled ? "is-disabled" : ""} ${className}`.trim()} style={style}>
      {prefix && <span className="bui-input-prefix">{prefix}</span>}
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete ?? (type === "password" ? "new-password" : undefined)}
        spellCheck={spellCheck}
        dir={dir}
        min={min}
        max={max}
        step={step}
        inputMode={inputMode}
        autoFocus={autoFocus}
        className="bui-input-inner"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        onBlur={onBlur}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedby}
        {...dataAttributes}
      />
      {allowClear && value && !disabled && !readOnly && (
        <button
          type="button"
          className="bui-input-clear"
          aria-label={clearLabel}
          onClick={() => onChange("")}
        >
          <IconClose size={12} />
        </button>
      )}
      {suffix && <span className="bui-input-suffix">{suffix}</span>}
    </span>
  );
}

export function BuiTextArea({
  value,
  onChange,
  onBlur,
  placeholder,
  disabled = false,
  readOnly = false,
  rows = 3,
  maxLength,
  showWordLimit = false,
  spellCheck,
  dir = "auto",
  id,
  name,
  className = "",
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange?: (value: string) => void;
  onBlur?: FocusEventHandler<HTMLTextAreaElement>;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  rows?: number;
  maxLength?: number;
  showWordLimit?: boolean;
  spellCheck?: boolean;
  dir?: "ltr" | "rtl" | "auto";
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <div className="bui-textarea-box">
      <textarea
        id={id}
        name={name}
        dir={dir}
        spellCheck={spellCheck}
        className={`bui-textarea bui-scroll ${className}`.trim()}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        rows={rows}
        maxLength={maxLength}
        aria-label={ariaLabel}
      />
      {showWordLimit && maxLength && (
        <span className="bui-textarea-count">
          {value.length} / {maxLength}
        </span>
      )}
    </div>
  );
}

export interface SelectOption<T extends string | number = string> {
  value: T;
  label: string;
  heading?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export function BuiSelect<T extends string | number = string>({
  id,
  value,
  onChange,
  options,
  disabled = false,
  showSearch = false,
  searchPlaceholder = "Search...",
  emptyText = "No matches",
  placeholder,
  placement = "bottom",
  className = "",
  style,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  disabled?: boolean;
  showSearch?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  placeholder?: string;
  placement?: "top" | "bottom";
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const host = usePortalHost();
  const presence = usePresence(open, 150);
  const floating = useFloatingPosition(rootRef, presence.mounted, {
    placement,
    matchWidth: true,
    estimatedHeight: Math.min(260, options.length * 36 + (showSearch ? 48 : 16)),
  });

  const current = options.find((o) => o.value === value);
  const filtered =
    showSearch && query.trim()
      ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()))
      : options;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !popupRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const enabledIndices = filtered
          .map((opt, idx) => (opt.disabled ? -1 : idx))
          .filter((idx) => idx >= 0);
        if (!enabledIndices.length) return;
        event.preventDefault();
        const pos = enabledIndices.indexOf(activeIndex);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextPos = pos === -1 ? (delta > 0 ? 0 : enabledIndices.length - 1) : (pos + delta + enabledIndices.length) % enabledIndices.length;
        setActiveIndex(enabledIndices[nextPos]!);
      } else if (event.key === "Enter" && activeIndex >= 0 && activeIndex < filtered.length) {
        const picked = filtered[activeIndex];
        if (picked && !picked.disabled) {
          event.preventDefault();
          onChange(picked.value);
          setOpen(false);
        }
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, filtered, activeIndex, onChange]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    popupRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeIndex]);

  return (
    <div ref={rootRef} data-settings-select="" className={`bui-select-root ${className}`.trim()} style={style}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-haspopup="listbox"
        disabled={disabled}
        className="bui-select-trigger"
        onClick={() => {
          setQuery("");
          setActiveIndex(options.findIndex((o) => o.value === value && !o.disabled));
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setQuery("");
            setActiveIndex(options.findIndex((o) => o.value === value && !o.disabled));
            setOpen(true);
          }
        }}
      >
        {current?.icon}
        <span className={`bui-select-value ${!current ? "bui-select-placeholder" : ""}`}>
          {current?.label ?? placeholder ?? ""}
        </span>
        <IconChevronDown size={14} className="bui-select-caret" />
      </button>
      {presence.mounted &&
        renderPortal(
          <div
            ref={popupRef}
            data-state={presence.state}
            className={`bui bui-menu-popup ${floating.side === "top" ? "bui-menu-popup-top" : ""}`}
            style={floating.style}
          >
            {showSearch && (
              <div className="bui-menu-search">
                <input
                  type="text"
                  className="bui-input"
                  style={{ height: 28, minHeight: 28, fontSize: 12 }}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(-1);
                  }}
                  placeholder={searchPlaceholder}
                  autoFocus
                />
              </div>
            )}
            <div id={listId} role="listbox" className="bui-menu-list bui-scroll">
              {filtered.length === 0 ? (
                <div className="bui-menu-empty">{emptyText}</div>
              ) : (
                filtered.map((opt, idx) => (
                  <div key={`${String(opt.value)}:${idx}`} className="contents">
                    {opt.heading && <div className="bui-menu-group-label">{opt.heading}</div>}
                    <button
                      type="button"
                      role="option"
                      aria-selected={opt.value === value}
                      data-active={idx === activeIndex ? "true" : undefined}
                      disabled={opt.disabled}
                      className="bui-menu-item"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        if (opt.disabled) return;
                        onChange(opt.value);
                        setOpen(false);
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                        {opt.icon}
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {opt.label}
                        </span>
                      </span>
                      {opt.value === value && <IconCheck size={14} />}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>,
          host,
        )}
    </div>
  );
}

export type BuiUploadFile = { id: string; file: File };

function makeUploadId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BuiFileUpload({
  files,
  onChange,
  multiple = true,
  disabled = false,
  label,
  hint,
  removeLabel = "Remove",
  accept,
  ariaLabel,
}: {
  files: BuiUploadFile[];
  onChange: (next: BuiUploadFile[]) => void;
  multiple?: boolean;
  disabled?: boolean;
  label: string;
  hint?: string;
  removeLabel?: string;
  accept?: string;
  ariaLabel?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const addFiles = (incoming: FileList | File[] | null) => {
    if (!incoming || disabled) return;
    const list = Array.from(incoming);
    if (!list.length) return;
    const wrapped = list.map((file) => ({ id: makeUploadId(), file }));
    onChange(multiple ? [...files, ...wrapped] : wrapped.slice(0, 1));
  };

  return (
    <div className="bui-upload">
      <input
        ref={inputRef}
        type="file"
        className="bui-upload-input"
        multiple={multiple}
        disabled={disabled}
        accept={accept}
        aria-label={ariaLabel ?? label}
        onChange={(e) => {
          addFiles(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        className="bui-upload-zone"
        data-dragging={dragging || undefined}
        data-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) inputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          if (disabled) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          if (disabled) return;
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <span className="bui-upload-icon">
          <IconUpload size={16} />
        </span>
        <span className="bui-upload-copy">
          <span className="bui-upload-title">{label}</span>
          {hint && <span className="bui-upload-hint">{hint}</span>}
        </span>
      </div>
      {files.length > 0 && (
        <ul className="bui-upload-list">
          {files.map(({ id, file }) => (
            <li key={id} className="bui-upload-item">
              <IconAttachment size={13} className="bui-upload-item-icon" />
              <span className="bui-upload-item-name" title={file.name}>
                {file.name}
              </span>
              <span className="bui-upload-item-size">{formatFileSize(file.size)}</span>
              <button
                type="button"
                className="bui-upload-item-remove"
                aria-label={`${removeLabel} ${file.name}`}
                disabled={disabled}
                onClick={() => onChange(files.filter((f) => f.id !== id))}
              >
                <IconClose size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
