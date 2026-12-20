import { BuiCalendarMonth } from "@/beautiful";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { fromLocalDateAndTime, toLocalDateInput } from "@/lib/routine-calendar";
import { intlLocale, t } from "@/lib/i18n";
import { calendarLabels } from "@/lib/calendar-labels";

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
        labels={calendarLabels(visibleMonth.getFullYear(), visibleMonth.getMonth())}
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
