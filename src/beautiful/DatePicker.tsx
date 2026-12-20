import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { IconCalendar, IconChevronLeft, IconChevronRight } from "./icons";
import { usePopupDismiss } from "./popup";
import { renderPortal, useBuiScope, useFloatingPosition, usePortalHost, usePresence } from "./provider";

export type BuiDateLocale = "zh" | "en";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const base = isValidIsoDate(iso) ? iso : todayIso();
  const [y, m, d] = base.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function detectLocale(explicit?: BuiDateLocale): BuiDateLocale {
  if (explicit) return explicit;
  if (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("zh")) return "zh";
  return "en";
}

function parseYM(dateStr: string): { year: number; month: number } {
  const source = isValidIsoDate(dateStr) ? dateStr : todayIso();
  const [y, m] = source.split("-").map(Number);
  return { year: y!, month: m! - 1 };
}

function inBounds(iso: string, minDate?: string, maxDate?: string): boolean {
  if (minDate && iso < minDate) return false;
  if (maxDate && iso > maxDate) return false;
  return true;
}

function buildMonthGrid(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const startOffset = (first.getUTCDay() + 6) % 7;
  const cells: Array<{ iso: string; day: number; outside: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(Date.UTC(year, month, 1 - startOffset + i));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    cells.push({
      iso: `${y}-${pad(m + 1)}-${pad(day)}`,
      day,
      outside: m !== month,
    });
  }
  return cells;
}

export function BuiCalendarMonth({
  labels,
  onNavigate,
  year,
  month,
  minDate,
  maxDate,
  selectedStart,
  selectedEnd,
  locale,
  onPrev,
  onNext,
  onSelect,
  footer,
}: {
  year: number;
  month: number;
  labels?: {
    month: string;
    weekdays: string[];
    previous: string;
    next: string;
    day: (iso: string) => string;
  };
  onNavigate: (iso: string) => void;
  minDate?: string;
  maxDate?: string;
  selectedStart: string;
  selectedEnd?: string;
  locale: BuiDateLocale;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (iso: string) => void;
  footer?: ReactNode;
}) {
  const isZh = locale === "zh";
  const today = todayIso();
  const cells = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const available = cells.filter(cell => !cell.outside && inBounds(cell.iso, minDate, maxDate));
  const tabStop = available.find(cell => cell.iso === selectedStart) ?? available.find(cell => cell.iso === today) ?? available[0];
  const weekdays = labels?.weekdays ?? (isZh ? ["一", "二", "三", "四", "五", "六", "日"] : ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]);
  const monthLabel = labels?.month ?? (isZh
    ? `${year}年 ${month + 1}月`
    : new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", timeZone: "UTC" }).format(
        new Date(Date.UTC(year, month, 1)),
      ));

  const prevMonthLast = shiftIsoDate(`${year}-${pad(month + 1)}-01`, -1);
  const nextMonthFirst = `${month === 11 ? year + 1 : year}-${pad(month === 11 ? 1 : month + 2)}-01`;
  const prevDisabled = Boolean(minDate && prevMonthLast < minDate);
  const nextDisabled = Boolean(maxDate && nextMonthFirst > maxDate);

  return (
    <>
      <div className="bui-cal-header">
        <span className="bui-cal-title" aria-live="polite">{monthLabel}</span>
        <div className="bui-cal-nav">
          <button
            type="button"
            className="bui-cal-nav-btn"
            aria-label={labels?.previous ?? (isZh ? "上个月" : "Previous month")}
            disabled={prevDisabled}
            onClick={onPrev}
          >
            <IconChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="bui-cal-nav-btn"
            aria-label={labels?.next ?? (isZh ? "下个月" : "Next month")}
            disabled={nextDisabled}
            onClick={onNext}
          >
            <IconChevronRight size={14} />
          </button>
        </div>
      </div>
      <div className="bui-cal-weekdays">
        {weekdays.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="bui-cal-grid" role="group" aria-label={monthLabel}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !(event.target instanceof HTMLButtonElement)) return;
          const iso = event.target.dataset.buiDay;
          if (!iso) return;
          const forward = getComputedStyle(event.target).direction === "rtl" ? -1 : 1;
          const delta = { ArrowLeft: -forward, ArrowRight: forward, ArrowUp: -7, ArrowDown: 7 }[event.key];
          if (!delta) return;
          event.preventDefault();
          event.stopPropagation();
          const target = shiftIsoDate(iso, delta);
          if (inBounds(target, minDate, maxDate)) onNavigate(target);
        }}
      >
        {cells.map((cell) => {
          const disabled = !inBounds(cell.iso, minDate, maxDate);
          const isSelected = cell.iso === selectedStart || Boolean(selectedEnd && cell.iso === selectedEnd);
          const isInRange = Boolean(selectedEnd) && cell.iso > selectedStart && cell.iso < selectedEnd!;
          const isToday = cell.iso === today;
          const cls = [
            "bui-cal-day",
            cell.outside ? "is-outside" : "",
            isToday ? "is-today" : "",
            isInRange ? "is-in-range" : "",
            isSelected ? "is-selected" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={cell.iso}
              type="button"
              className={cls}
              disabled={disabled}
              data-bui-day={cell.iso}
              tabIndex={tabStop === cell ? 0 : -1}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={isSelected}
              aria-label={labels?.day(cell.iso) ?? cell.iso}
              onClick={() => onSelect(cell.iso)}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
      {footer && <div className="bui-cal-footer">{footer}</div>}
    </>
  );
}

export function BuiDatePicker({
  value,
  inputProps,
  className = "",
  calendarLabel,
  todayLabel,
  onChange,
  minDate,
  maxDate,
  locale: explicitLocale,
  disabled = false,
  placeholder = "YYYY-MM-DD",
  "aria-label": ariaLabel,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  displayValue,
  labels,
}: {
  value: string;
  inputProps?: Pick<ComponentProps<"input">, "id" | "name" | "required"> & Partial<Record<`data-${string}`, string>>;
  className?: string;
  calendarLabel?: string;
  todayLabel?: string;
  displayValue?: string;
  labels?: (year: number, month: number) => ComponentProps<typeof BuiCalendarMonth>["labels"];
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  onChange: (date: string) => void;
  minDate?: string;
  maxDate?: string;
  locale?: BuiDateLocale;
  disabled?: boolean;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const locale = detectLocale(explicitLocale);
  const isZh = locale === "zh";
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [cursor, setCursor] = useState(() => parseYM(value));
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const focusDay = useRef<string | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const host = usePortalHost();
  const presence = usePresence(open && !disabled, 150);
  const floating = useFloatingPosition(rootRef, presence.mounted, { popupRef, minWidth: 280, estimatedHeight: 330 });

  useEffect(() => {
    setDraft(value);
    setCursor(parseYM(value));
  }, [value]);

  const scope = useBuiScope("bui-calendar-popup bui-scroll");
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  usePopupDismiss(open && !disabled, rootRef, popupRef, () => setOpen(false));
  useLayoutEffect(() => {
    if (focusDay.current && open) {
      popupRef.current?.querySelector<HTMLButtonElement>(`[data-bui-day="${focusDay.current}"]`)?.focus();
    }
    focusDay.current = null;
  }, [open, cursor]);

  const navigate = (iso: string) => {
    if (!isValidIsoDate(iso) || !inBounds(iso, minDate, maxDate)) return;
    focusDay.current = iso;
    setCursor(parseYM(iso));
    setOpen(true);
  };
  const select = (iso: string) => {
    onChange(iso);
    (triggerRef.current ?? inputRef.current)?.focus({ preventScroll: true });
    setOpen(false);
  };

  const commit = (raw: string) => {
    if (!raw.trim()) {
      onChange("");
      return;
    }
    if (isValidIsoDate(raw) && inBounds(raw, minDate, maxDate)) {
      onChange(raw);
      setCursor(parseYM(raw));
    } else {
      setDraft(value);
    }
  };

  const today = todayIso();
  const canPickToday = inBounds(today, minDate, maxDate);
  const openCalendar = () => {
    const day = isValidIsoDate(draft) ? draft : today;
    navigate(minDate && day < minDate ? minDate : maxDate && day > maxDate ? maxDate : day);
  };
  const trigger = {
    "aria-haspopup": "dialog" as const,
    "aria-controls": open && !disabled ? popupId : undefined,
    "aria-expanded": open && !disabled,
  };

  return (
    <div ref={rootRef} className={`relative inline-flex min-w-0 ${className}`.trim()}>
      {displayValue !== undefined ? (
        <button type="button" ref={triggerRef} {...trigger} disabled={disabled}
          aria-label={ariaLabel ? `${ariaLabel} · ${displayValue}` : displayValue}
          aria-invalid={invalid} aria-describedby={describedBy}
          data-open={open} className="bui-date-trigger w-full min-w-0 text-start text-[13px] aria-invalid:ring-1 aria-invalid:ring-bui-red"
          onClick={() => open ? setOpen(false) : openCalendar()}
          onKeyDown={event => {
            if (event.key !== "ArrowDown" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            openCalendar();
          }}>
          <IconCalendar size={15} className="shrink-0 text-bui-muted" />
          <span className="min-w-0 truncate">{displayValue}</span>
        </button>
      ) : (
      <div className="bui-date-trigger" data-open={open && !disabled ? "true" : "false"}>
        <input
          ref={inputRef}
          {...inputProps}
          {...trigger}
          role="combobox"
          type="text"
          autoComplete="off"
          min={minDate}
          max={maxDate}
          inputMode="numeric"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          value={draft}
          placeholder={placeholder}
          onFocus={() => !disabled && setOpen(true)}
          onClick={() => !disabled && setOpen(true)}
          onChange={(e) => {
            const next = e.target.value.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
            setDraft(next);
            if (!next.trim()) {
              onChange("");
            } else if (isValidIsoDate(next) && inBounds(next, minDate, maxDate)) {
              onChange(next);
              setCursor(parseYM(next));
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              openCalendar();
            } else if (e.key === "Enter") {
              e.preventDefault();
              commit(draft);
              setOpen(false);
            }
          }}
          onBlur={() => setDraft(value)}
        />
        <button
          {...trigger}
          type="button"
          className="bui-date-icon-btn"
          disabled={disabled}
          aria-label={calendarLabel ?? (isZh ? "打开日历" : "Open calendar")}
          onClick={() => !disabled && setOpen((v) => !v)}
        >
          <IconCalendar size={14} />
        </button>
      </div>
      )}
      {presence.mounted &&
        renderPortal(
          <div
            ref={popupRef}
            id={popupId}
            {...scope}
            {...presence.exitProps}
            data-state={presence.state}
            role="dialog"
            onKeyDown={event => {
              if (event.key !== "Tab") return;
              const stops = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"))
                .filter(button => button.tabIndex >= 0);
              if (!stops.length) return;
              event.preventDefault();
              const index = stops.indexOf(event.target as HTMLButtonElement);
              stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
            }}
            aria-label={ariaLabel || (isZh ? "日历" : "Calendar")}
            style={floating.style}
          >
            <BuiCalendarMonth
              labels={labels?.(cursor.year, cursor.month)}
              onNavigate={navigate}
              year={cursor.year}
              month={cursor.month}
              minDate={minDate}
              maxDate={maxDate}
              selectedStart={value}
              locale={locale}
              onPrev={() =>
                setCursor((c) => (c.month === 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: c.month - 1 }))
              }
              onNext={() =>
                setCursor((c) => (c.month === 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: c.month + 1 }))
              }
              onSelect={select}
              footer={displayValue === undefined && (
                <>
                  <span className="bui-meta">
                    {value || placeholder}
                  </span>
                  {canPickToday && (
                    <button
                      type="button"
                      className="bui-cal-preset-btn"
                      onClick={() => select(today)}
                    >
                      {todayLabel ?? (isZh ? "今天" : "Today")}
                    </button>
                  )}
                </>
              )}
            />
          </div>,
          host,
        )}
    </div>
  );
}
