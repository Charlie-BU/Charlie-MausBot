import { BuiCalendarMonth } from "@/beautiful";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fromLocalDateAndTime, toLocalDateInput } from "@/lib/routine-calendar";
import { intlLocale, t } from "@/lib/i18n";
import { namesLocale } from "@/lib/clock-time";

export const weekdayLabels = (): string[] =>
  Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(namesLocale(), { weekday: "narrow", timeZone: "UTC" }).format(Date.UTC(2023, 0, 2 + day)));

function startOfMonth(value: number | Date) {
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), 1);
}
function moveMonth(date: Date, offset: number) {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

export interface MiniMonthProps {
  anchor: number;
  min?: number;
  onSelect: (at: number) => void;
}

export function MiniMonth({ anchor, min, onSelect }: MiniMonthProps) {
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(anchor));
  const pending = useRef<string | null>(null);
  const calendar = useRef<HTMLElement>(null);
  const locale = intlLocale();
  const dayFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "full" }), [locale]);

  useEffect(() => {
    setVisibleMonth(startOfMonth(anchor));
  }, [anchor]);

  useLayoutEffect(() => {
    if (!pending.current) return;
    calendar.current?.querySelector<HTMLButtonElement>(`[data-bui-day="${pending.current}"]`)?.focus();
    pending.current = null;
  }, [visibleMonth]);

  return (
    <section ref={calendar} aria-label={t("routines.miniCalendar.label")} className="select-none">
      <BuiCalendarMonth
        year={visibleMonth.getFullYear()}
        month={visibleMonth.getMonth()}
        locale={locale.startsWith("zh") ? "zh" : "en"}
        labels={{
          month: visibleMonth.toLocaleDateString(locale, { month: "long", year: "numeric" }),
          weekdays: weekdayLabels(),
          previous: t("routines.miniCalendar.previous"),
          next: t("routines.miniCalendar.next"),
          day: (iso) => dayFormat.format(fromLocalDateAndTime(iso, "00:00")),
        }}
        minDate={min === undefined ? undefined : toLocalDateInput(min)}
        selectedStart={toLocalDateInput(anchor)}
        onPrev={() => setVisibleMonth((month) => moveMonth(month, -1))}
        onNext={() => setVisibleMonth((month) => moveMonth(month, 1))}
        onNavigate={(iso) => {
          pending.current = iso;
          setVisibleMonth(startOfMonth(fromLocalDateAndTime(iso, "00:00")));
        }}
        onSelect={(iso) => onSelect(fromLocalDateAndTime(iso, "00:00"))}
      />
    </section>
  );
}
