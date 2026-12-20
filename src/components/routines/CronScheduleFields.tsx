import { BuiField, BuiInput, BuiSelect } from "@/beautiful";
import { useMemo } from "react";
import { nextCronRuns, type RoutineCronSchedule } from "../../../shared/routine-schedule";
import type { CronChoice, CronDraft } from "./cron-editor";
import { intlLocale, t } from "@/lib/i18n";

const monthNames = (locale: string) => Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, index, 1))));
const TIME_ZONES = ["UTC", ...(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [])];

const timeZones = TIME_ZONES.map(value => ({ value, label: value, searchText: value + " " + value.replaceAll("_", " ") }));

// Intl accepts historical names and aliases that supportedValuesOf does not list.
function customZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return { value, label: value };
  } catch {
    return undefined;
  }
}

export function CronRunDates({ runs, timeZone, paused = false }: { runs: number[]; timeZone: string; paused?: boolean }) {
  if (!runs.length) return null;
  const format = new Intl.DateTimeFormat(intlLocale(), { timeZone, weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return <div className="space-y-1 text-[12px] leading-relaxed text-bui-muted" aria-label={t(paused ? "routines.cron.pausedPreviewLabel" : "routines.cron.nextRunsLabel")}>
    <div className="font-medium">{t(paused ? "routines.cron.pausedPreview" : "routines.cron.nextRuns")} · {timeZone}</div>
    {runs.map((at) => <div key={at}><time dateTime={new Date(at).toISOString()}>{format.format(at)}</time></div>)}
    <div className="pt-1">{t("routines.cron.clockChanges")}</div>
  </div>;
}

export function CronSchedulePreview({ schedule, paused = false }: { schedule: RoutineCronSchedule; paused?: boolean }) {
  const runs = useMemo(() => {
    try { return nextCronRuns(schedule, Date.now(), 3); } catch { return []; }
  }, [schedule]);
  return <CronRunDates runs={runs} timeZone={schedule.timeZone} paused={paused} />;
}

export function CronScheduleFields({ choice, value, onChange, runs, error }: {
  choice: CronChoice; value: CronDraft; onChange: (draft: CronDraft) => void; runs: number[]; error: string;
}) {
  const update = (patch: Partial<CronDraft>) => onChange({ ...value, ...patch });
  const locale = intlLocale();
  const months = useMemo(() => monthNames(locale).map((label, i) => ({ label, value: String(i + 1) })), [locale]);
  const days = Array.from({ length: 31 }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }));
  days.push({ value: "L", label: t("routines.cron.lastDay") });
  const zones = TIME_ZONES.includes(value.timeZone) ? timeZones : [{ value: value.timeZone, label: value.timeZone }, ...timeZones];
  return <div className="bui-routine-stack">
    {choice === "cron" ? (
      <BuiField label={t("routines.cron.expression")} hint={t("routines.cron.expressionHelp")}>
        {attrs => <BuiInput {...attrs} value={value.expression} onChange={expression => update({ expression })}
          placeholder="0 9 1 * *" spellCheck={false} autoComplete="off" aria-invalid={Boolean(error)} className="font-mono" />}
      </BuiField>
    ) : (
      <>
        <div className={choice === "yearly" ? "bui-schedule-grid bui-schedule-limits" : "bui-schedule-grid"}>
          {choice === "yearly" && (
            <BuiField label={t("routines.cron.month")}>
              {({ id }) => <BuiSelect id={id} options={months} value={value.month} onChange={month => update({ month })} />}
            </BuiField>
          )}
          <BuiField label={t("routines.cron.dayOfMonth")}>
            {({ id }) => <BuiSelect id={id} options={days} value={value.day} onChange={day => update({ day })} />}
          </BuiField>
          <BuiField label={t("routines.cron.time")}>
            {attrs => <BuiInput {...attrs} type="time" required step={60} value={value.time} onChange={time => update({ time })} />}
          </BuiField>
        </div>
        {Number(value.day) > 28 && <p className="bui-meta">{t("routines.cron.skippedMonths")}</p>}
      </>
    )}
    <BuiField label={t("routines.cron.timeZone")}>
      {({ id }) => <BuiSelect id={id} value={value.timeZone} options={zones} showSearch customOption={customZone}
        searchPlaceholder="America/New_York" emptyText={t("chat.find.noResults")} onChange={timeZone => update({ timeZone })}
        triggerProps={{ "aria-invalid": Boolean(error), "aria-describedby": error ? "routine-cron-error" : undefined }} />}
    </BuiField>
    {error ? <p id="routine-cron-error" role="alert" className="bui-schedule-error">{error}</p>
      : <CronRunDates runs={runs} timeZone={value.timeZone.trim()} />}
  </div>;
}
