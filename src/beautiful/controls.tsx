import { GlideMenu } from "./GlideMenu";
import { randomUuid } from "@/lib/random-uuid";
import {
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react";
import {
  IconAttachment,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconLoader,
  IconUpload,
} from "./icons";
import { isImeComposing, usePopupDismiss } from "./popup";
import { renderPortal, useBuiScope, useFloatingPosition, usePortalHost, usePresence } from "./provider";

export interface BuiButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  ref?: Ref<HTMLButtonElement>;
  htmlType?: "button" | "submit" | "reset";
  variant?: "default" | "primary" | "ghost" | "link" | "text";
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
  const lead = loading ? <IconLoader size={14} /> : icon;
  const classes = [
    "bui-btn",
    variant === "default" ? "" : `bui-btn-${variant}`,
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
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
      className={classes}
    >
      {lead ? <>{lead}{children}</> : children}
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
  className = "",
  onClick,
  ...rest
}: BuiSwitchProps) {
  return (
    <button
      {...rest}
      type="button"
      role="switch"
      aria-checked={checked}
      data-switch=""
      className={`bui-switch ${className}`.trim()}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && !rest.disabled) onChange?.(!checked);
      }}
    >
      <span className="bui-switch-knob" aria-hidden="true" />
    </button>
  );
}

/** Retain native form submission, required/indeterminate state and label activation. */
export function BuiCheckbox({ className = "", ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input type="checkbox" className={`bui-checkbox ${className}`.trim()} {...props} />;
}

export function BuiRadio({ className = "", ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input type="radio" className={`bui-radio ${className}`.trim()} {...props} />;
}

export interface BuiChipProps extends Omit<ComponentProps<"button">, "type" | "aria-pressed"> {
  pressed?: boolean;
}

export function BuiChip({ pressed = false, className = "", children, ...rest }: BuiChipProps) {
  return (
    <button type="button" aria-pressed={pressed} className={`bui-chip ${className}`.trim()} {...rest}>
      {children}
    </button>
  );
}

type BuiInputProps = Omit<ComponentProps<"input">, "prefix" | "onChange" | "size"> & {
  onChange?: (value: string, event?: React.ChangeEvent<HTMLInputElement>) => void;
  prefix?: ReactNode;
  suffix?: ReactNode;
  allowClear?: boolean;
  clearLabel?: string;
  unstyled?: boolean;
  dataAttributes?: Record<string, string>;
};

export function BuiInput({
  ref, value, onChange, onKeyDown, prefix, suffix, allowClear = false, clearLabel = "Clear", unstyled = false,
  className = "", type = "text", autoComplete, style, dataAttributes, ...props
}: BuiInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const decorated = Boolean(prefix || suffix || allowClear);
  useImperativeHandle(ref, () => inputRef.current!, [decorated]);
  const baseClass = decorated ? "bui-input-inner"
    : unstyled || type === "file" || type === "color" ? className
    : type === "range" ? `bui-range ${className}`.trim()
    : `bui-input ${className}`.trim();
  const input = (
    <input
      type={type}
      autoComplete={autoComplete ?? (type === "password" ? "new-password" : undefined)}
      {...props}
      {...dataAttributes}
      ref={inputRef}
      style={decorated ? undefined : style}
      className={baseClass || undefined}
      value={value}
      onChange={onChange && (event => onChange(event.target.value, event))}
      onKeyDown={event => {
        if (isImeComposing(event.nativeEvent ?? event)) {
          event.stopPropagation();
          return;
        }
        onKeyDown?.(event);
      }}
    />
  );
  if (!decorated) return input;
  return (
    <span className={`bui-input-wrap ${props.disabled ? "is-disabled" : ""} ${className}`.trim()} style={style}>
      {prefix && <span className="bui-input-prefix">{prefix}</span>}
      {input}
      {allowClear && value != null && value !== "" && onChange && !props.disabled && !props.readOnly && (
        <button
          type="button"
          className="bui-input-clear"
          aria-label={clearLabel}
          onClick={() => { onChange(""); inputRef.current?.focus(); }}
        >
          <IconClose size={12} />
        </button>
      )}
      {suffix && <span className="bui-input-suffix">{suffix}</span>}
    </span>
  );
}

export function BuiTextArea({
  value, onChange, onKeyDown, rows = 3, maxLength, showWordLimit = false, unstyled = false, dir = "auto", className = "", ...props
}: Omit<ComponentProps<"textarea">, "onChange" | "value"> & {
  value?: string;
  onChange?: (value: string, event?: React.ChangeEvent<HTMLTextAreaElement>) => void;
  showWordLimit?: boolean;
  unstyled?: boolean;
}) {
  const textarea = (
    <textarea
      {...props}
      dir={dir}
      className={unstyled ? className || undefined : `bui-textarea bui-scroll ${className}`.trim()}
      value={value}
      onChange={onChange && (event => onChange(event.target.value, event))}
      onKeyDown={event => {
        if (isImeComposing(event.nativeEvent ?? event)) {
          event.stopPropagation();
          return;
        }
        onKeyDown?.(event);
      }}
      rows={rows}
      maxLength={maxLength}
    />
  );
  if (!showWordLimit || !maxLength) return textarea;
  return (
    <div className="bui-textarea-box">
      {textarea}
      <span className="bui-textarea-count">{value?.length ?? 0} / {maxLength}</span>
    </div>
  );
}

export interface SelectOption<T extends string | number = string> {
  value: T;
  label: string;
  heading?: string;
  searchText?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface SelectProps<T extends string | number> {
  id?: string;
  options: readonly SelectOption<T>[];
  disabled?: boolean;
  triggerProps?: Pick<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "aria-describedby" | "aria-invalid" | "aria-required" | "onFocus" | "onBlur" | "name" | "value" | "className">
    & Partial<Record<`data-${string}`, string | boolean | number>>;
  triggerContent?: ReactNode;
  listLabel?: string;
  initialActiveIndex?: () => number;
  pageStep?: number;
  findByPrefix?: (prefix: string) => number;
  showSearch?: boolean;
  searchPlaceholder?: string;
  customOption?: (query: string) => SelectOption<T> | undefined;
  emptyText?: string;
  placeholder?: string;
  placement?: "top" | "bottom";
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
}

type Single<T> = { multiple?: false; value: T; onChange: (value: T) => void };
type Multi<T> = { multiple: true; value: T[]; onChange: (value: T[]) => void; removeLabel: (label: string) => string };

export function BuiSelect<T extends string | number = string>(props: SelectProps<T> & Single<T>) {
  return <SelectControl {...props} />;
}

export function BuiMultiSelect<T extends string | number = string>(props: SelectProps<T> & Omit<Multi<T>, "multiple">) {
  return <SelectControl {...props} multiple />;
}

function SelectControl<T extends string | number>(props: SelectProps<T> & (Single<T> | Multi<T>)) {
  const {
    id,
    options,
    disabled = false,
    triggerProps,
    triggerContent,
    showSearch = false,
    searchPlaceholder = "Search...",
    emptyText = "No matches",
    placeholder,
    placement = "bottom",
    className = "",
    style,
    "aria-label": ariaLabel,
  } = props;
  const { value, onChange, multiple } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();
  const host = usePortalHost();
  const presence = usePresence(open, 150);
  const floating = useFloatingPosition(rootRef, presence.mounted, {
    placement,
    matchWidth: true,
    minWidth: 180,
    estimatedHeight: Math.min(260, options.length * 36 + (showSearch ? 48 : 16)),
  });

  const current = multiple ? undefined : options.find(o => o.value === value);
  const needle = (multiple || showSearch) && query.trim().toLowerCase();
  const filtered = options.filter(option => (!multiple || !value.includes(option.value))
    && (!needle || (option.searchText ?? option.label).toLowerCase().includes(needle)));
  if (needle && props.customOption && !filtered.some(option => option.label.toLowerCase() === needle)) {
    const custom = props.customOption(query.trim());
    if (custom) filtered.unshift(custom);
  }
  const selectedIndex = multiple ? -1 : options.findIndex(o => o.value === value && !o.disabled);
  const show = (index = selectedIndex < 0 ? props.initialActiveIndex?.() ?? -1 : selectedIndex) => {
    setQuery("");
    setActiveIndex(index);
    setOpen(true);
  };
  const activeId = open && filtered[activeIndex] && !filtered[activeIndex].disabled ? `${listId}-${activeIndex}` : undefined;

  const scope = useBuiScope(`bui-menu-popup ${floating.side === "top" ? "bui-menu-popup-top" : ""}`);
  const choose = (opt: SelectOption<T>) => {
    if (opt.disabled || disabled || !open) return;
    if (multiple) {
      if (!value.includes(opt.value)) onChange([...value, opt.value]);
      setQuery("");
      setActiveIndex(-1);
      searchRef.current?.focus({ preventScroll: true });
      if (filtered.length === 1 && !query) setOpen(false);
      return;
    }
    setOpen(false);
    rootRef.current?.querySelector("button")?.focus({ preventScroll: true });
    onChange(opt.value);
  };
  usePopupDismiss(open, rootRef, popupRef, () => setOpen(false), (event) => {
    const search = event.target instanceof HTMLInputElement;
    if (multiple && !search) return;
    if (event.key === "Tab") {
      setOpen(false);
      if (search && !multiple) rootRef.current?.querySelector("button")?.focus({ preventScroll: true });
      return;
    }
    if (event.key === "Enter" || (!search && event.key === " ")) {
      event.preventDefault();
      const picked = filtered[activeIndex] ?? (search && filtered.length === 1 ? filtered[0] : undefined);
      if (picked) choose(picked);
      return;
    }
    const page = props.pageStep && (event.key === "PageUp" || event.key === "PageDown");
    if (!page && !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (event.metaKey || event.ctrlKey) return;
    if (search && (event.key === "Home" || event.key === "End")) return;
    event.preventDefault();
    const indices = filtered.flatMap((opt, i) => opt.disabled ? [] : [i]);
    if (!indices.length) return;
    const at = indices.indexOf(activeIndex);
    if (props.pageStep && !["Home", "End"].includes(event.key)) {
      const delta = (event.key.endsWith("Up") ? -1 : 1) * (page ? props.pageStep : 1);
      setActiveIndex(indices[Math.max(0, Math.min(indices.length - 1, at + delta))]!);
      return;
    }
    const next = event.key === "Home" ? 0 : event.key === "End" ? indices.length - 1 :
      event.key === "ArrowDown" ? (at + 1) % indices.length : (at > 0 ? at : indices.length) - 1;
    setActiveIndex(indices[next]!);
  });
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useLayoutEffect(() => {
    if (open && (showSearch || multiple)) searchRef.current?.focus({ preventScroll: true });
  }, [open, multiple, showSearch, host]);

  useLayoutEffect(() => {
    if (!open) typed.current = { text: "", at: 0 };
  }, [open]);

  return (
    <div ref={rootRef} data-settings-select="" className={`bui-select-root ${className}`.trim()} style={style}>
      {props.multiple ? (
        <div className="bui-multiselect-box" onClick={() => {
          if (disabled) return;
          searchRef.current?.focus();
          setOpen(true);
        }}>
          {props.value.map(item => {
            const option = options.find(o => o.value === item);
            const label = option?.label ?? String(item);
            return (
              <span key={item} className="bui-tag-chip">
                {option?.icon}
                <span className="truncate" dir="auto">{label}</span>
                {!disabled && (
                  <button type="button" className="bui-tag-remove" aria-label={props.removeLabel(label)}
                    onClick={event => {
                      event.stopPropagation();
                      props.onChange(props.value.filter(v => v !== item));
                      searchRef.current?.focus({ preventScroll: true });
                    }}>
                    <IconClose size={12} />
                  </button>
                )}
              </span>
            );
          })}
          <input
            ref={searchRef}
            id={id}
            type="text"
            role="combobox"
            aria-label={ariaLabel}
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            className="bui-multiselect-input"
            value={query}
            disabled={disabled}
            placeholder={placeholder}
            onFocus={() => setOpen(true)}
            onChange={e => { setQuery(e.target.value); setActiveIndex(-1); setOpen(true); }}
            onKeyDown={e => {
              if (isImeComposing(e.nativeEvent) || e.defaultPrevented) return;
              if (e.key === "Backspace" && !query && props.value.length) {
                e.preventDefault();
                props.onChange(props.value.slice(0, -1));
                setActiveIndex(-1);
              } else if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault();
                setOpen(true);
                setActiveIndex(e.key === "ArrowDown" ? 0 : filtered.length - 1);
              }
            }}
          />
        </div>
      ) : (
        <button
          id={id}
          type="button"
          {...triggerProps}
          data-look="select"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-activedescendant={activeId}
          aria-controls={open ? listId : undefined}
          aria-haspopup="listbox"
          disabled={disabled}
          className={triggerProps?.className ?? (triggerContent ? "bui-select-custom" : "bui-select-trigger")}
          onClick={() => open ? setOpen(false) : show()}
          onKeyDown={(e) => {
            if (e.defaultPrevented || isImeComposing(e.nativeEvent) || e.ctrlKey || e.metaKey) return;
            if (!open && ["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
              e.preventDefault();
              show();
            } else if (props.findByPrefix && !e.altKey && e.key.length === 1) {
              const now = Date.now();
              const prefix = (now - typed.current.at < 900 ? typed.current.text : "") + e.key;
              const index = props.findByPrefix(prefix);
              if (index < 0) return;
              e.preventDefault();
              typed.current = { at: now, text: prefix };
              show(index);
            }
          }}
          onKeyUp={event => { if (event.key === " ") event.preventDefault(); }}
        >
          {triggerContent ?? <>
            {current?.icon}
            <span className={current ? "bui-select-value" : "bui-select-value bui-select-placeholder"}>
              {current?.label ?? placeholder ?? ""}
            </span>
            <IconChevronDown size={14} className="bui-select-caret" />
          </>}
        </button>
      )}
      {presence.mounted &&
        renderPortal(
          <div
            ref={popupRef}
            data-state={presence.state}
            {...scope}
            {...presence.exitProps}
            style={floating.style}
          >
            {showSearch && !multiple && (
              <div className="bui-menu-search">
                <BuiInput
                  ref={searchRef}
                  type="text"
                  style={{ height: 28, minHeight: 28, fontSize: 12 }}
                  value={query}
                  onChange={(next) => {
                    setQuery(next);
                    setActiveIndex(-1);
                  }}
                  aria-label={searchPlaceholder}
                  role="combobox"
                  aria-controls={listId}
                  aria-expanded={open}
                  aria-activedescendant={activeId}
                  placeholder={searchPlaceholder}
                />
              </div>
            )}
            <GlideMenu rowSelector="[role=option]" activeId={activeId} firstScroll="center"
              id={listId} aria-label={props.listLabel ?? ariaLabel} role="listbox" className="bui-menu-list bui-scroll">
              {filtered.length === 0 ? (
                <div className="bui-menu-empty">{emptyText}</div>
              ) : (
                filtered.map((opt, idx) => (
                  <div key={`${String(opt.value)}:${idx}`} className="contents">
                    {opt.heading && <div className="bui-menu-group-label">{opt.heading}</div>}
                    <button
                      type="button"
                      role="option"
                      tabIndex={-1}
                      id={`${listId}-${idx}`}
                      data-value={opt.value}
                      data-bui-hint={opt.label}
                      data-hint-truncated=""
                      aria-selected={opt.value === value}
                      data-active={idx === activeIndex ? "true" : undefined}
                      disabled={opt.disabled}
                      className="bui-menu-item"
                      onMouseMove={() => {
                        if (opt.disabled || idx === activeIndex) return;
                        setActiveIndex(idx);
                      }}
                      onClick={() => choose(opt)}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                        {opt.icon}
                        <span data-truncate="" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {opt.label}
                        </span>
                      </span>
                      {opt.value === value && <IconCheck size={14} />}
                    </button>
                  </div>
                ))
              )}
            </GlideMenu>
          </div>,
          host,
        )}
    </div>
  );
}

export type BuiUploadFile = { id: string; file: File };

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
  compact,
  variant,
  directory,
  icon,
  inputTestId,
  inputProps,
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
  compact?: boolean;
  variant?: BuiButtonProps["variant"];
  directory?: boolean;
  icon?: ReactNode;
  inputTestId?: string;
  inputProps?: Record<`data-${string}`, string>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const addFiles = (incoming: FileList | File[] | null) => {
    if (!incoming || disabled) return;
    const list = Array.from(incoming);
    if (!list.length) return;
    const wrapped = list.map((file) => ({ id: randomUuid(), file }));
    onChange(multiple ? [...files, ...wrapped] : wrapped.slice(0, 1));
  };

  const picker = (
    <input
      ref={inputRef}
      type="file"
      data-testid={inputTestId}
      {...inputProps}
      {...(directory && { webkitdirectory: "" })}
      className="bui-upload-input"
      hidden
      multiple={multiple}
      disabled={disabled}
      accept={accept}
      aria-label={ariaLabel ?? label}
      onChange={(e) => {
        addFiles(e.currentTarget.files);
        e.currentTarget.value = "";
      }}
    />
  );
  const open = () => inputRef.current?.click();
  if (compact) return <>
    {picker}
    <BuiButton variant={variant ?? (directory ? "default" : "primary")} size="sm" icon={icon} disabled={disabled} onClick={open}>{label}</BuiButton>
  </>;
  return (
    <div className="bui-upload">
      {picker}
      <BuiButton
        variant="ghost"
        disabled={disabled}
        className="bui-upload-zone"
        data-dragging={dragging || undefined}
        data-disabled={disabled || undefined}
        onClick={open}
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
      </BuiButton>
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
