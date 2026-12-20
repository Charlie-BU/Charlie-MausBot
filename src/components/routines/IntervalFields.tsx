import { useId, useState, type ReactNode } from "react";
import { BuiChip, BuiField, BuiInput, BuiSelect } from "@/beautiful";
import { t } from "@/lib/i18n";
import { CALENDAR_SLOT_MINUTES } from "@/lib/routine-calendar";
import { dayName, durationLabel } from "@/lib/schedule-label";
import { ALL_DAYS } from "./recurrence";
import { RoutineDatePicker } from "./RoutineDatePicker";

const PRESETS = [5, 10, 15, 30, 60];

export type IntervalDayChoice = "every-day" | "weekdays" | "custom";
export type IntervalWindowChoice = "all-day" | "custom";
export type IntervalEndChoice = "never" | "on-date";

type Choice<T> = { value: T; onChange: (next: T) => void; invalid?: boolean };

export function WeekdayChoices({ value, onChange, invalid, describedBy, allowEmpty }: Choice<number[]> & {
  describedBy?: string;
  allowEmpty?: boolean;
}) {
  const labels = t("routines.interval.dayChips").split(" ");
  return (
    <div className="bui-weekdays" role="group" aria-label={t("routines.interval.customDays")}
      aria-invalid={invalid} aria-describedby={describedBy}>
      {ALL_DAYS.map(day => {
        const active = value.includes(day);
        const last = active && value.length === 1 && !allowEmpty;
        return (
          <BuiChip key={day} aria-label={dayName(day)} pressed={active} aria-disabled={last || undefined}
            data-bui-hint={dayName(day)} onClick={() => {
              if (!last) onChange(active ? value.filter(current => current !== day) : [...value, day].sort());
            }}>
            {labels[day] || dayName(day)}
          </BuiChip>
        );
      })}
    </div>
  );
}

export function IntervalFields({ repeat, minutes, days, weekdays, hours, start, end, stop, date, minDate }: {
  repeat: ReactNode;
  minutes: Choice<number>;
  days: Choice<IntervalDayChoice>;
  weekdays: Choice<number[]>;
  hours: Choice<IntervalWindowChoice>;
  start: Choice<string>;
  end: Choice<string>;
  stop: Choice<IntervalEndChoice>;
  date: Choice<string>;
  minDate: string;
}) {
  // A typed prefix can be a preset itself, e.g. 5 while entering 55.
  const [custom, setCustom] = useState(() => !PRESETS.includes(minutes.value));
  const id = useId();
  const errors = {
    days: days.invalid ? `${id}-days` : undefined,
    hours: hours.invalid ? `${id}-hours` : undefined,
    end: stop.invalid ? `${id}-end` : undefined,
  };
  return (
    <>
      <div className="bui-schedule-grid">
        {repeat}
        <BuiField label={t("routines.interval.runsEvery")}
          error={minutes.invalid && t("routines.interval.invalidMinutes")}>
          {({ id, ...description }) => (
            <div className="flex min-w-0 flex-wrap gap-2">
              <BuiSelect id={id} className="min-w-24 flex-1" aria-label={t("routines.interval.howOften")}
                value={custom ? "custom" : String(minutes.value)} triggerProps={description}
                options={[
                  ...PRESETS.map(value => ({ value: String(value), label: durationLabel(value) })),
                  { value: "custom", label: t("routines.interval.custom") },
                ]}
                onChange={choice => {
                  setCustom(choice === "custom");
                  if (choice !== "custom") minutes.onChange(Number(choice));
                }} />
              {custom && (
                <BuiInput {...description} className="w-28 flex-1" type="number" autoFocus
                  min={5} max={1440} step={1} value={minutes.value || ""}
                  onFocus={e => e.currentTarget.select()}
                  onChange={value => minutes.onChange(Number(value))}
                  aria-label={t("routines.interval.customMinutes")}
                  suffix={<span className="text-xs text-bui-muted">{t("routines.interval.minutesUnit")}</span>} />
              )}
            </div>
          )}
        </BuiField>
      </div>
      <div className="bui-routine-stack bui-interval-limits">
        <BuiField label={t("routines.interval.on")}>{({ id }) => (
          <BuiSelect<IntervalDayChoice> id={id} aria-label={t("routines.interval.daysLabel")}
            triggerProps={{ "aria-invalid": days.invalid, "aria-describedby": errors.days }}
            value={days.value} onChange={days.onChange} options={[
              { value: "every-day", label: t("routines.repeat.daily") },
              { value: "weekdays", label: t("routines.repeat.weekdays") },
              { value: "custom", label: t("routines.interval.custom") },
            ]} />
        )}</BuiField>
        {days.value === "custom" && (
          <WeekdayChoices {...weekdays} allowEmpty invalid={days.invalid} describedBy={errors.days} />
        )}
        {days.invalid && <p id={errors.days} role="alert" className="bui-schedule-error">{t("routines.interval.invalidDays")}</p>}
        <BuiField label={t("routines.interval.during")}>{({ id }) => (
          <BuiSelect<IntervalWindowChoice> id={id} aria-label={t("routines.interval.hoursLabel")}
            triggerProps={{ "aria-invalid": hours.invalid, "aria-describedby": errors.hours }}
            value={hours.value} onChange={hours.onChange} options={[
              { value: "all-day", label: t("routines.interval.allDay") },
              { value: "custom", label: t("routines.interval.customHours") },
            ]} />
        )}</BuiField>
        {hours.value === "custom" && (
          <div className="bui-schedule-grid">
            <BuiField label={t("routines.interval.windowStart")}>{({ id }) => (
              <BuiInput id={id} type="time" aria-invalid={hours.invalid} aria-describedby={errors.hours}
                step={CALENDAR_SLOT_MINUTES * 60} value={start.value} onChange={start.onChange} />
            )}</BuiField>
            <BuiField label={t("routines.interval.windowEnd")}>{({ id }) => (
              <BuiInput id={id} type="time" aria-invalid={hours.invalid} aria-describedby={errors.hours}
                step={CALENDAR_SLOT_MINUTES * 60} value={end.value} onChange={end.onChange} />
            )}</BuiField>
          </div>
        )}
        {hours.invalid && <p id={errors.hours} role="alert" className="bui-schedule-error">
          {t("routines.interval.invalidWindow", { minutes: minutes.value || 5 })}
        </p>}
        <BuiField label={t("routines.interval.ends")}>{({ id }) => (
          <BuiSelect<IntervalEndChoice> id={id} aria-label={t("routines.interval.endsLabel")}
            triggerProps={{ "aria-invalid": stop.invalid, "aria-describedby": errors.end }}
            value={stop.value} onChange={stop.onChange} options={[
              { value: "never", label: t("routines.interval.never") },
              { value: "on-date", label: t("routines.interval.onDate") },
            ]} />
        )}</BuiField>
        {stop.value === "on-date" && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-bui-muted">
            {t("routines.interval.stopAfter")}
            <RoutineDatePicker label={t("routines.interval.endDate")} invalid={stop.invalid} describedBy={errors.end}
              min={minDate} value={date.value} onChange={date.onChange} />
          </div>
        )}
        {stop.invalid && <p id={errors.end} role="alert" className="bui-schedule-error">{t("routines.interval.endAfterFirstRun")}</p>}
      </div>
    </>
  );
}
