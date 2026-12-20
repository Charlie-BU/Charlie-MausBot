import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type WheelEventHandler,
} from "react";
import { nextChoiceIndex } from "@/lib/menu-keys";
import { GlideMenu } from "./GlideMenu";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  disabled?: boolean;
  dataAttributes?: Record<string, string | undefined>;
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
  ...track
}: {
  label: string;
  options: readonly SegmentOption<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
  size?: "sm" | "md";
  roleMode?: "group" | "tabs" | "buttons";
  vertical?: boolean;
  disabled?: boolean;
  className?: string;
  onWheel?: WheelEventHandler<HTMLDivElement>;
  "data-theme"?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const [thumb, setThumb] = useState<{ x: number; y: number; width: number; height: number; animated: boolean } | null>(null);

  const measure = useCallback(
    (animate: boolean) => {
      const btn = value == null ? null : btnRefs.current.get(value);
      if (!btn) {
        setThumb(null);
        return;
      }
      const { offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height } = btn;
      setThumb((prev) => {
        if (prev && prev.x === x && prev.y === y && prev.width === width && prev.height === height) return prev;
        return { x, y, width, height, animated: animate && prev !== null };
      });
    },
    [value],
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
    if (disabled || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const enabled = options.filter(option => !option.disabled);
    if (!enabled.length) return;
    const focused = enabled.findIndex(option => btnRefs.current.get(option.value) === event.target);
    const current = focused === -1 ? Math.max(0, enabled.findIndex(option => option.value === value)) : focused;
    const rtl = typeof getComputedStyle === "function" && getComputedStyle(event.currentTarget).direction === "rtl";
    const useVerticalKeys = vertical || roleMode !== "tabs";
    const next = nextChoiceIndex(event.key, current, enabled.length, rtl, useVerticalKeys);
    if (next === null) return;
    event.preventDefault();
    const picked = enabled[next]!;
    onChange(picked.value);
    btnRefs.current.get(picked.value)?.focus();
  };

  const isTabs = roleMode === "tabs";
  const pressed = roleMode === "buttons";
  const selectedIndex = options.findIndex(o => o.value === value && !o.disabled);
  const tabStop = selectedIndex < 0 ? options.findIndex(o => !o.disabled) : selectedIndex;
  return (
    <GlideMenu
      {...track}
      ref={trackRef}
      role={isTabs ? "tablist" : pressed ? "group" : "radiogroup"}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : undefined}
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
                width: thumb.width,
                height: thumb.height,
                transform: `translate3d(${thumb.x}px, ${thumb.y}px, 0)`,
                opacity: 1,
              }
            : { opacity: 0 }
        }
      />
      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              if (node) btnRefs.current.set(opt.value, node);
              else btnRefs.current.delete(opt.value);
            }}
            type="button"
            role={isTabs ? "tab" : pressed ? undefined : "radio"}
            tabIndex={!disabled && idx === tabStop ? 0 : -1}
            disabled={disabled || opt.disabled}
            data-glide-row=""
            aria-selected={isTabs ? isSelected : undefined}
            aria-pressed={pressed ? isSelected : undefined}
            aria-checked={roleMode === "group" ? isSelected : undefined}
            onClick={event => {
              if (disabled || opt.disabled) return;
              const group = trackRef.current;
              if (group && group.scrollWidth > group.clientWidth) {
                event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
              }
              onChange(opt.value);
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
    </GlideMenu>
  );
}
