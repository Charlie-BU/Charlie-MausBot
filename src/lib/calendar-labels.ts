import { intlLocale, t } from "./i18n";
import { fromLocalDateAndTime } from "./routine-calendar";
import { namesLocale } from "./clock-time";

export const weekdayLabels = (): string[] =>
  Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(namesLocale(), { weekday: "narrow", timeZone: "UTC" }).format(Date.UTC(2023, 0, 2 + day)));

export function calendarLabels(year: number, month: number) {
  const locale = intlLocale();
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
  return {
    month: new Date(year, month, 1).toLocaleDateString(locale, { month: "long", year: "numeric" }),
    weekdays: weekdayLabels(),
    previous: t("routines.miniCalendar.previous"),
    next: t("routines.miniCalendar.next"),
    day: (iso: string) => format.format(fromLocalDateAndTime(iso, "00:00")),
  };
}
