import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  dataAttributes?: Record<string, string>;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  size = "md",
  roleMode = "group",
  vertical = false,
  disabled = false,
  className = "",
  "data-theme": theme,
}: {
  label: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: "sm" | "md";
  roleMode?: "group" | "tabs";
  vertical?: boolean;
  disabled?: boolean;
  className?: string;
  "data-theme"?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const [thumb, setThumb] = useState<{ offset: number; length: number; animated: boolean } | null>(null);

  const measure = useCallback(
    (animate: boolean) => {
      const btn = btnRefs.current.get(value);
      if (!btn) return;
      const offset = vertical ? btn.offsetTop : btn.offsetLeft;
      const length = vertical ? btn.offsetHeight : btn.offsetWidth;
      setThumb((prev) => {
        if (prev && prev.offset === offset && prev.length === length) return prev;
        return { offset, length, animated: animate && prev !== null };
      });
    },
    [value, vertical],
  );

  const optionsKey = options
    .map((o) => `${o.value}:${typeof o.label === "string" ? o.label : ""}:${o.count ?? ""}`)
    .join("|");

  useLayoutEffect(() => {
    measure(true);
  }, [measure, optionsKey]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(el);
    for (const button of btnRefs.current.values()) ro.observe(button);
    return () => ro.disconnect();
  }, [measure, optionsKey]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || options.length === 0) return;
    const current = Math.max(0, options.findIndex((o) => o.value === value));
    const rtl =
      trackRef.current && typeof getComputedStyle === "function"
        ? getComputedStyle(trackRef.current).direction === "rtl"
        : false;
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (current + (rtl ? -1 : 1) + options.length) % options.length;
    else if (event.key === "ArrowLeft") nextIndex = (current + (rtl ? 1 : -1) + options.length) % options.length;
    else if (event.key === "ArrowDown") nextIndex = (current + 1) % options.length;
    else if (event.key === "ArrowUp") nextIndex = (current - 1 + options.length) % options.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = options.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const picked = options[nextIndex]!;
    onChange(picked.value);
    btnRefs.current.get(picked.value)?.focus();
  };

  const isTabs = roleMode === "tabs";
  const selectedIndex = options.findIndex((o) => o.value === value);
  return (
    <div
      ref={trackRef}
      role={isTabs ? "tablist" : "radiogroup"}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : undefined}
      data-theme={theme}
      aria-disabled={disabled || undefined}
      data-settings-segmented=""
      onKeyDown={onKeyDown}
      className={`${size === "sm" ? "bui-segments bui-segments-sm" : "bui-segments"} ${disabled ? "is-disabled" : ""} ${className}`.trim()}
      style={disabled ? { opacity: 0.48, pointerEvents: "none" } : undefined}
    >
      <span
        aria-hidden="true"
        className={`bui-segments-thumb${thumb?.animated ? " is-animated" : ""}`}
        style={
          thumb
            ? {
                [vertical ? "height" : "width"]: `${thumb.length}px`,
                transform: vertical ? `translate3d(0, ${thumb.offset}px, 0)` : `translate3d(${thumb.offset}px, 0, 0)`,
                opacity: 1,
              }
            : { opacity: 0 }
        }
      />
      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        const tabIndex = isSelected || (selectedIndex === -1 && idx === 0) ? 0 : -1;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              if (node) btnRefs.current.set(opt.value, node);
              else btnRefs.current.delete(opt.value);
            }}
            type="button"
            role={isTabs ? "tab" : "radio"}
            tabIndex={disabled ? -1 : tabIndex}
            disabled={disabled}
            aria-selected={isTabs ? isSelected : undefined}
            aria-checked={!isTabs ? isSelected : undefined}
            onClick={() => {
              if (!disabled) onChange(opt.value);
            }}
            {...opt.dataAttributes}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span style={{ marginInlineStart: 5, opacity: 0.55, fontVariantNumeric: "tabular-nums" }}>
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
