import { BuiDatePicker } from "@/beautiful";
import { intlLocale, t } from "@/lib/i18n";
import { fromLocalDateAndTime } from "@/lib/routine-calendar";
import { calendarLabels } from "@/lib/calendar-labels";

export function RoutineDatePicker({ value, onChange, min, label, invalid, describedBy }: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  label: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const at = fromLocalDateAndTime(value, "00:00");
  const dateLabel = Number.isFinite(at)
    ? new Date(at).toLocaleDateString(intlLocale(), { year: "numeric", month: "short", day: "numeric", weekday: "short" })
    : t("routines.miniCalendar.label");
  return (
    <BuiDatePicker displayValue={dateLabel} labels={calendarLabels} minDate={min} value={value}
      locale={intlLocale().startsWith("zh") ? "zh" : "en"} onChange={onChange}
      aria-label={label} aria-invalid={invalid} aria-describedby={describedBy} />
  );
}
