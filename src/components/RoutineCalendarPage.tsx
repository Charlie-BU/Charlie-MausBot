import { EventKindControl } from "./routines/EventKindControl";
import { BuiAlert, BuiButton, BuiDisclosure, BuiField, BuiFileUpload, BuiInput, BuiModal, BuiSelect, BuiSwitch, BuiTextArea, SegmentedControl } from "@/beautiful";
import { boatCapableEngine } from "@/lib/remote-desktop";
import { useState } from "react";
import { Target, UserRoundPlus } from "lucide-react";
import { BotPicker } from "./automations/BotPicker";
import { useBotEditor } from "./bot-settings/BotEditorContext";
import { pathForFile } from "@/components/ComposerAttachments";
import { ResultsDestination, resultsOfPlace, RoutineAudience } from "@/components/routines/ResultsDestination";
import { CronScheduleFields } from "@/components/routines/CronScheduleFields";
import { cronChoiceFor, cronDraftFor, cronEditorValue, isCronChoice, type CronChoice } from "@/components/routines/cron-editor";
import { t } from "@/lib/i18n";
import { intakeFilesWithNotice } from "@/lib/attach-notice";
import { useOverlayPhase } from "@/components/ModalPresence";
import type { CalendarCall, CalendarCallAttachment, CalendarCallInput } from "@/lib/calendar-calls";
import { runsOnce } from "../../shared/limit-reset";
import { cn } from "@/lib/cn";
import { imageAttachmentFromFile, type Attachment } from "@/lib/composer-attachments";
import {
  addDays,
  atLocalTime,
  CALENDAR_SLOT_MINUTES,
  fromLocalDateAndTime,
  intervalAnchorForSave,
  nextIntervalForSave,
  startOfDay,
  toLocalDateInput,
  toLocalTimeInput,
  type CallOccurrence,
  type RoutineCalendarItem,
} from "@/lib/routine-calendar";
import { LimitResetFields } from "./routines/LimitResetFields";
import { dayName, durationLabel, niceTime } from "@/lib/schedule-label";
import { Select } from "./Select";
import {
  type Routine,
  type RoutineContextAttachment,
  type RoutineInput,
  type RoutineRunOn,
  type RoutineSchedule,
  type RoutineScheduleInput,
  type RoutineTarget,
} from "@/lib/routines";
import { api, useStore, type Bot, type Group } from "@/state/store";
import { RoutineDatePicker } from "./routines/RoutineDatePicker";
import { RoutineScheduleNote } from "./RoutineScheduleNote";
import { ALL_DAYS, EVENT_DURATION_OPTIONS, WEEKDAYS, type CalendarRecurrenceChoice, makeCalendarSchedule } from "./routines/recurrence";
import { AttachmentChips } from "./routines/AttachmentChips";

import { IntervalFields, WeekdayChoices, type IntervalDayChoice, type IntervalWindowChoice, type IntervalEndChoice } from "./routines/IntervalFields";
import { ExecutionOptions } from "./routines/ExecutionOptions";

export { QuickComposer } from "./routines/QuickComposer";
export { CalendarGrid } from "./routines/CalendarGrid";
export { EventDetails } from "./routines/EventDetails";
export { PausedList } from "./routines/PausedList";

export type EventKind = "routine" | "call";
export type RoutinesLayout = "day" | "week" | "list";

type RecurrenceChoice = CalendarRecurrenceChoice | "interval" | "limit_reset" | CronChoice;

export type CalendarEventItem =
  | ({ kind: "routine" } & RoutineCalendarItem)
  | ({ kind: "call" } & CallOccurrence);

export type EventSeed = {
  kind: EventKind;
  at: number;
  durationMinutes: number;
  botIds: string[];
  name?: string;
  description?: string;
  resultsThreadId?: string | null;
  /** Dropped on an engine's reset marker: it runs when that limit resets, not at `at`. */
  limitReset?: { engine: string };
  anchor?: { x: number; y: number };
  routine?: Routine;
  call?: CalendarCall;
};

/** No group is a goal in one bot's own chat, which any active bot can lead. */
function activeRoomMembers(group: Group | undefined, bots: Bot[]): Bot[] {
  if (!group) return bots.filter((bot) => !bot.hidden);
  return group.memberIds.flatMap((id) => {
    const bot = bots.find((candidate) => candidate.id === id);
    return bot && !bot.hidden ? [bot] : [];
  });
}

function roomCanRunGoal(group: Group): boolean {
  if (group.dm) return false;
  const hasSetupMarker =
    Object.prototype.hasOwnProperty.call(group, "setupCompletedAt") ||
    Object.prototype.hasOwnProperty.call(group, "setupSkippedAt");
  return !hasSetupMarker ||
    group.setupCompletedAt != null ||
    group.setupSkippedAt != null ||
    (group.messages?.length ?? 0) > 0;
}

function preferredRoomLead(group: Group | undefined, bots: Bot[], preferredId?: string): Bot | undefined {
  const members = activeRoomMembers(group, bots);
  const explicitLeadId = group?.defaultResponder.kind === "member" ? group.defaultResponder.botId : undefined;
  return members.find((bot) => bot.id === preferredId)
    ?? members.find((bot) => bot.id === explicitLeadId)
    ?? members.find((bot) => bot.chiefOfStaff)
    ?? members[0];
}

export function nextHour(): number {
  const date = new Date(Date.now() + 60 * 60_000);
  date.setMinutes(0, 0, 0);
  return date.getTime();
}

function sameDays(left: readonly number[] | undefined, right: readonly number[]): boolean {
  return Boolean(left && left.length === right.length && left.every((day, index) => day === right[index]));
}

function intervalDayChoice(schedule: RoutineSchedule | CalendarCall["schedule"]): IntervalDayChoice {
  if (schedule.type !== "interval" || !schedule.weekdays || schedule.weekdays.length === 7) return "every-day";
  return sameDays(schedule.weekdays, WEEKDAYS) ? "weekdays" : "custom";
}

function endOfLocalDate(dateInput: string): number {
  const date = new Date(`${dateInput}T00:00`);
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}
function recurrenceFor(schedule: RoutineSchedule | CalendarCall["schedule"], at: number): RecurrenceChoice {
  if (schedule.type === "once") return "none";
  if (schedule.type === "limit_reset") return "limit_reset";
  if (schedule.type === "interval") return "interval";
  if (schedule.type === "cron") return cronChoiceFor(schedule);
  if (schedule.weekdays.length === 7) return "daily";
  if (schedule.weekdays.join(",") === "1,2,3,4,5") return "weekdays";
  if (schedule.weekdays.length === 1 && schedule.weekdays[0] === new Date(at).getDay()) return "weekly";
  return "custom";
}

function makeRoutineSchedule(
  choice: Exclude<RecurrenceChoice, CronChoice | "limit_reset" | "none">,
  at: number,
  weekdays: number[],
  everyMinutes: number,
  interval: {
    anchorAt: number;
    weekdays: number[] | null;
    window: { start: string; end: string } | null;
    endsAt: number | null;
  },
): RoutineScheduleInput {
  if (choice === "interval") return { type: "interval", everyMinutes, ...interval };
  return makeCalendarSchedule(choice, at, weekdays);
}

function toContextAttachments(attachments: Attachment[]): Array<RoutineContextAttachment | CalendarCallAttachment> {
  return attachments.flatMap((attachment) => attachment.kind === "paste" || attachment.kind === "citation" ? [] : [{
    id: attachment.id,
    kind: attachment.kind,
    name: attachment.name,
    path: attachment.path,
    size: attachment.size,
  }]);
}

export function EventEditor({
  seed,
  bots,
  lockedBotId,
  defaultRunOn,
  routinesOnly = false,
  plain = false, onClose,
  onSavedCall,
}: {
  seed: EventSeed;
  bots: Bot[];
  lockedBotId?: string;
  defaultRunOn?: RoutineRunOn;
  routinesOnly?: boolean; plain?: boolean;
  onClose: () => void;
  onSavedCall: (call: CalendarCall) => void;
}) {
  const { state, dispatch } = useStore();
  const existingRoutine = seed.routine;
  const { request: editorRequest } = useBotEditor();
  const existingCall = seed.call;
  const [kind, setKind] = useState<EventKind>(routinesOnly ? "routine" : seed.kind);
  const [editorOpenedAt] = useState(() => Date.now());
  const [name, setName] = useState(existingRoutine?.name ?? existingCall?.name ?? seed.name ?? "");
  const [description, setDescription] = useState(existingRoutine?.prompt ?? existingCall?.description ?? seed.description ?? "");
  const initialAt = existingRoutine?.schedule.type === "once"
    ? existingRoutine.schedule.at
    : existingRoutine?.schedule.type === "daily"
      ? atLocalTime(seed.at, existingRoutine.schedule.time)
      : existingRoutine?.schedule.type === "interval"
        ? existingRoutine.schedule.anchorAt
      : existingCall?.schedule.type === "once"
        ? existingCall.schedule.at
        : existingCall?.schedule.type === "daily"
          ? atLocalTime(seed.at, existingCall.schedule.time)
          : seed.at;
  const schedule = existingRoutine?.schedule ?? existingCall?.schedule ?? (kind === "routine"
    ? { type: "daily" as const, time: toLocalTimeInput(initialAt), weekdays: ALL_DAYS }
    : { type: "once" as const, at: initialAt });
  const [date, setDate] = useState(toLocalDateInput(initialAt));
  const [startTime, setStartTime] = useState(toLocalTimeInput(initialAt));
  const [durationMinutes, setDurationMinutes] = useState(existingRoutine?.durationMinutes ?? existingCall?.durationMinutes ?? seed.durationMinutes);
  const [timeoutMinutes, setTimeoutMinutes] = useState<number | null>(
    existingRoutine?.timeoutMinutes ?? null,
  );
  const [intervalTimeoutDefaultApplied, setIntervalTimeoutDefaultApplied] = useState(Boolean(existingRoutine));
  const [overlap, setOverlap] = useState<"skip" | "queue">(existingRoutine?.overlap ?? "skip");
  const [continuity, setContinuity] = useState(Boolean(existingRoutine?.continuity));
  const [runOnStartup, setRunOnStartup] = useState(Boolean(existingRoutine?.runOnStartup));
  const [recurrence, setRecurrence] = useState<RecurrenceChoice>(seed.limitReset ? "limit_reset" : recurrenceFor(schedule, initialAt));
  const [resetEngine, setResetEngine] = useState(seed.limitReset?.engine ?? (schedule.type === "limit_reset" ? schedule.engine : ""));
  const [cronDraft, setCronDraft] = useState(() => cronDraftFor(schedule.type === "cron" ? schedule : undefined, initialAt));
  const [cronChanged, setCronChanged] = useState(false);
  const [weekdays, setWeekdays] = useState(schedule.type === "daily" ? schedule.weekdays : [new Date(initialAt).getDay()]);
  const [intervalMinutes, setIntervalMinutes] = useState(schedule.type === "interval" ? schedule.everyMinutes : 15);
  const [intervalDays, setIntervalDays] = useState<IntervalDayChoice>(() => intervalDayChoice(schedule));
  const [intervalWeekdays, setIntervalWeekdays] = useState(() => schedule.type === "interval" && schedule.weekdays?.length
    ? schedule.weekdays
    : [...ALL_DAYS]);
  const [intervalWindow, setIntervalWindow] = useState<IntervalWindowChoice>(schedule.type === "interval" && schedule.window ? "custom" : "all-day");
  const [intervalWindowStart, setIntervalWindowStart] = useState(schedule.type === "interval" ? schedule.window?.start ?? "09:00" : "09:00");
  const [intervalWindowEnd, setIntervalWindowEnd] = useState(schedule.type === "interval" ? schedule.window?.end ?? "17:00" : "17:00");
  const [intervalEnd, setIntervalEnd] = useState<IntervalEndChoice>(schedule.type === "interval" && schedule.endsAt != null ? "on-date" : "never");
  const [intervalEndDate, setIntervalEndDate] = useState(() => schedule.type === "interval" && schedule.endsAt != null
    ? toLocalDateInput(schedule.endsAt)
    : toLocalDateInput(addDays(startOfDay(Math.max(Date.now(), initialAt)), 7)));
  const [botIds, setBotIds] = useState(lockedBotId ? [lockedBotId] : existingRoutine ? [existingRoutine.botId] : existingCall?.botIds ?? seed.botIds);
  const [resultsThreadId, setResultsThreadId] = useState<string | null | undefined>(() => (existingRoutine ? existingRoutine.resultsThreadId : seed.resultsThreadId ?? resultsOfPlace(state, botIds[0])) ?? null);
  const selectBots = (ids: string[]) => {
    if (ids[0] !== botIds[0]) setResultsThreadId(resultsOfPlace(state, ids[0]) ?? null);
    setBotIds(ids);
  };
  const [routineTarget, setRoutineTarget] = useState<RoutineTarget>(existingRoutine?.target ?? "bot");
  const [groupId, setGroupId] = useState(existingRoutine?.groupId ?? "");
  const [runOn, setRunOn] = useState<RoutineRunOn>(existingRoutine?.runOn ?? defaultRunOn ?? "maus");
  const [attachments, setAttachments] = useState<Array<RoutineContextAttachment | CalendarCallAttachment>>(
    existingRoutine?.target === "room-goal" ? [] : existingRoutine?.attachments ?? existingCall?.attachments ?? [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attachmentNotice, setAttachmentNotice] = useState("");
  const [attachmentPendingCount, setAttachmentPendingCount] = useState(0);
  const attachmentPending = attachmentPendingCount > 0;
  const cloudReady = Boolean(state.config?.box.configured && botIds.length > 0 && botIds.every(id => boatCapableEngine(state.instances, bots.find(bot => bot.id === id)?.modelSelection.instanceId)?.snapshot.state === "available"));
  const rooms = state.groups.filter(roomCanRunGoal);
  const selectedRoom = rooms.find((group) => group.id === groupId);
  const roomMembers = selectedRoom ? activeRoomMembers(selectedRoom, state.bots) : bots;
  const isRoomGoal = kind === "routine" && routineTarget === "room-goal";
  const cloudHome = state.config?.cloudHome === true;
  const at = fromLocalDateAndTime(date, startTime, existingRoutine || existingCall ? initialAt : undefined);
  const atTime = recurrence !== "interval" && recurrence !== "limit_reset" && !isCronChoice(recurrence);
  const timeInvalid = atTime && !Number.isFinite(at);
  const endAt = at + durationMinutes * 60_000;
  const selectedBots = botIds.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);
  const open = useOverlayPhase() !== "out";
  const intervalInvalid = recurrence === "interval"
    && (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 1_440);
  const intervalDaysInvalid = recurrence === "interval" && intervalDays === "custom" && intervalWeekdays.length === 0;
  const intervalWindowMinutes = fromLocalDateAndTime("2000-01-01", intervalWindowEnd)
    - fromLocalDateAndTime("2000-01-01", intervalWindowStart);
  const intervalWindowInvalid = recurrence === "interval"
    && intervalWindow === "custom"
    && (!intervalWindowStart
      || !intervalWindowEnd
      || !Number.isFinite(intervalWindowMinutes)
      || intervalWindowMinutes < intervalMinutes * 60_000);
  const existingIntervalSchedule = existingRoutine?.schedule.type === "interval"
    ? existingRoutine.schedule
    : undefined;
  const intervalEndMinimumAt = nextIntervalForSave(
    editorOpenedAt,
    Math.max(5, intervalMinutes || 5),
    existingIntervalSchedule,
  );
  const intervalEndsAt = intervalEnd === "on-date" ? endOfLocalDate(intervalEndDate) : null;
  const intervalEndInvalid = recurrence === "interval"
    && intervalEnd === "on-date"
    && (intervalEndsAt == null || !Number.isSafeInteger(intervalEndsAt) || intervalEndsAt < intervalEndMinimumAt);
  const selectedIntervalWeekdays = intervalDays === "every-day"
    ? undefined
    : intervalDays === "weekdays"
      ? WEEKDAYS
      : intervalWeekdays;
  const selectedIntervalWindow = intervalWindow === "custom"
    ? { start: intervalWindowStart, end: intervalWindowEnd }
    : undefined;
  const cron = isCronChoice(recurrence)
    ? cronEditorValue(recurrence, cronDraft, editorOpenedAt, !cronChanged && schedule.type === "cron" ? schedule : undefined)
    : null;

  const selectRecurrence = (choice: RecurrenceChoice) => {
    if (choice === "interval" && !intervalTimeoutDefaultApplied) {
      setTimeoutMinutes((current) => current ?? 30);
      setIntervalTimeoutDefaultApplied(true);
    }
    if (isCronChoice(choice)) {
      if (choice === "cron" && cron?.schedule) setCronDraft((draft) => ({ ...draft, expression: cron.schedule!.expression }));
      setCronChanged(true);
    }
    setRecurrence(choice);
  };

  const selectIntervalDays = (choice: IntervalDayChoice) => {
    if (choice === "custom" && intervalDays !== "custom") {
      setIntervalWeekdays(intervalDays === "weekdays" ? [...WEEKDAYS] : [...ALL_DAYS]);
    }
    setIntervalDays(choice);
  };

  const selectRoutineTarget = (target: RoutineTarget) => {
    setRoutineTarget(target);
    if (target === "bot") {
      setGroupId("");
      return;
    }
    // The save payload omits attachments and desktop overrides for goals. Keep the draft if the user switches back.
    const room = selectedRoom ?? rooms[0];
    setGroupId(room?.id ?? "");
    const lead = preferredRoomLead(room, state.bots, botIds[0]);
    selectBots(lead ? [lead.id] : []);
  };

  const selectRoom = (nextGroupId: string) => {
    const room = rooms.find((candidate) => candidate.id === nextGroupId);
    setGroupId(nextGroupId);
    const lead = preferredRoomLead(room, state.bots, botIds[0]);
    selectBots(lead ? [lead.id] : []);
  };

  const pickFiles = async (files: File[]) => {
    if (!files.length || isRoomGoal) return;
    setAttachmentPendingCount((count) => count + 1);
    try {
      const result = await intakeFilesWithNotice(files, {
        allowImages: true,
        getPath: pathForFile,
        uploadImage: imageAttachmentFromFile,
      });
      const added = toContextAttachments(result.attachments);
      if (added.length) {
        setAttachments((current) => [...current, ...added].slice(0, 20));
        if (runOn === "cloud") setRunOn("maus");
      }
      if (result.notice) setAttachmentNotice(result.notice);
    } finally {
      setAttachmentPendingCount((count) => Math.max(0, count - 1));
    }
  };

  const save = async () => {
    if (attachmentPending || saving || !valid) return;
    setSaving(true);
    setError("");
    try {
      if (kind === "routine" || routinesOnly) {
        const savedAt = Date.now();
        const intervalAnchorAt = intervalAnchorForSave(savedAt, intervalMinutes, existingIntervalSchedule);
        if (recurrence === "interval" && intervalEndsAt != null && intervalEndsAt < nextIntervalForSave(savedAt, intervalMinutes, existingIntervalSchedule)) {
          throw new Error(t("routines.interval.endAfterFirstRun"));
        }
        if (recurrence === "none") throw new Error(t("routines.error.invalidSchedule"));
        const limitEngine = resetEngine || bots.find((bot) => bot.id === (lockedBotId ?? botIds[0]))?.modelSelection?.instanceId || "";
        const nextSchedule = recurrence === "limit_reset" ? { type: "limit_reset" as const, engine: limitEngine, repeat: "every_reset" as const } : isCronChoice(recurrence) ? cron?.schedule : makeRoutineSchedule(recurrence, at, weekdays, intervalMinutes, {
          anchorAt: intervalAnchorAt,
          weekdays: selectedIntervalWeekdays ? [...selectedIntervalWeekdays].sort() : null,
          window: selectedIntervalWindow ?? null,
          endsAt: intervalEndsAt,
        });
        if (!nextSchedule) throw new Error(cron?.error || t("routines.error.invalidSchedule"));
        const input: RoutineInput = {
          name,
          prompt: description,
          target: routineTarget,
          botId: lockedBotId ?? botIds[0] ?? "",
          groupId: routineTarget === "room-goal" && groupId ? groupId : null,
          runOn: routineTarget === "room-goal" ? "maus" : runOn,
          enabled: existingRoutine ? undefined : true,
          schedule: nextSchedule,
          durationMinutes,
          timeoutMinutes,
          overlap,
          continuity: routineTarget === "bot" && continuity,
          runOnStartup,
          attachments: routineTarget === "room-goal" ? [] : attachments as RoutineContextAttachment[],
          ...(routineTarget === "bot" ? { resultsThreadId } : {}),
        };
        const response = await editorRequest(existingRoutine ? `/api/routines/${existingRoutine.id}` : "/api/routines", { method: existingRoutine ? "PATCH" : "POST", body: JSON.stringify(input) });
        dispatch({ type: "routinePatched", routine: response.routine });
      } else {
        if (recurrence === "interval" || recurrence === "limit_reset" || isCronChoice(recurrence)) throw new Error(t("routines.error.callSchedule"));
        const nextSchedule = makeCalendarSchedule(recurrence, at, weekdays);
        const input: CalendarCallInput = {
          name,
          description,
          botIds,
          schedule: nextSchedule,
          durationMinutes,
          attachments: attachments as CalendarCallAttachment[],
        };
        const response = await api(existingCall ? `/api/calendar-calls/${existingCall.id}` : "/api/calendar-calls", {
          method: existingCall ? "PATCH" : "POST",
          body: JSON.stringify(input),
        });
        onSavedCall(response.call);
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  const valid = Boolean(
    name.trim()
    && (kind === "call" || description.trim())
    && (!lockedBotId || botIds[0] === lockedBotId)
    && (kind === "call"
      ? botIds.length > 0
      : routineTarget === "room-goal"
        ? (!groupId || selectedRoom) && botIds[0] && roomMembers.some((bot) => bot.id === botIds[0])
        : botIds.length > 0)
    && !timeInvalid
    && !intervalInvalid
    && !intervalDaysInvalid
    && !intervalWindowInvalid
    && !intervalEndInvalid
    && !cron?.error,
  );
  const canSwitchKind = !routinesOnly && !existingRoutine && !existingCall && !lockedBotId;
  const advanced = !plain;
  const [moreOpen, setMoreOpen] = useState(() => !(["none", "daily", "weekdays", "weekly"] as RecurrenceChoice[]).includes(recurrence)
    || routineTarget === "room-goal"
    || attachments.length > 0
    || runOn === "cloud"
    || timeoutMinutes != null
    || runOnStartup
    || overlap === "queue");

  const kindSwitchControl = canSwitchKind && (
    <EventKindControl value={kind} onChange={next => {
      setKind(next);
      if (next === "routine") {
        if (recurrence === "none") setRecurrence("daily");
        setBotIds(ids => ids.slice(0, 1));
      } else if (kind !== "call") {
        setRecurrence("none");
      }
    }} />
  );
  const detailed = advanced || moreOpen;
  const routineTypeControl = kind === "routine" && !lockedBotId && (
    <div className="bui-field">
      <span className="font-medium">{t("routines.editor.type")}</span>
      <SegmentedControl<RoutineTarget> label={t("routines.editor.type")} roleMode="buttons" className="bui-segments-fill"
        value={routineTarget} onChange={next => { if (next !== routineTarget) selectRoutineTarget(next); }}
        options={[
          { value: "bot", label: <><UserRoundPlus size={15} aria-hidden />{t("routines.editor.botTask")}</> },
          { value: "room-goal", label: <><Target size={15} aria-hidden />{t("routines.editor.teamGoal")}</> },
        ]} />
      <span className="bui-meta">{t(isRoomGoal ? "routines.editor.teamGoalHelp" : "routines.editor.botTaskHelp")}</span>
    </div>
  );
  const repeatSelect = (
    <BuiField label={t("routines.editor.repeat")}>
      {({ id }) => (
        <Select id={id} className="w-full" aria-label={t("routines.editor.repeat")} value={recurrence}
          onChange={event => selectRecurrence(event.target.value as RecurrenceChoice)}>
          {kind === "call" && <option value="none">{t("routines.repeat.none")}</option>}
          {kind === "routine" && <option value="interval">{t("routines.repeat.interval")}</option>}
          <option value="daily">{t("routines.repeat.dailyOption")}</option>
          <option value="weekdays">{t("routines.repeat.weekdaysOption")}</option>
          <option value="weekly">{t("routines.schedule.weeklyOn", { day: dayName(new Date(`${date}T12:00`).getDay()) })}</option>
          <option value="custom">{t("routines.repeat.selectedWeekdays")}</option>
          {kind === "routine" && <>
            <option value="monthly">{t("routines.repeat.monthly")}</option>
            <option value="yearly">{t("routines.repeat.yearly")}</option>
            <option value="cron">{t("routines.repeat.customCron")}</option>
            <option value="limit_reset">{t("routines.limitReset.option")}</option>
          </>}
        </Select>
      )}
    </BuiField>
  );

  const whenControls = atTime && (
    <>
      {(kind === "call" || recurrence === "weekly") && (
        <div className="bui-field">
          <span className="font-medium">{t("routines.editor.starts")}</span>
          <RoutineDatePicker label={t("routines.miniCalendar.label")} value={date} onChange={setDate} />
        </div>
      )}
      <BuiField label={t("routines.cron.time")} error={timeInvalid && t("routines.error.invalidSchedule")}>
        {attrs => <BuiInput {...attrs} type="time" required step={CALENDAR_SLOT_MINUTES * 60}
          value={startTime} onChange={setStartTime} className="tabular-nums" />}
      </BuiField>
      {kind === "call" && (
        <BuiField label={t("routines.editor.callDuration")}
          hint={Number.isFinite(endAt) ? `${t("routines.editor.to")} ${niceTime(endAt)}` : undefined}>
          {({ id, ...description }) => (
            <BuiSelect id={id} value={durationMinutes} onChange={setDurationMinutes} triggerProps={description}
              options={EVENT_DURATION_OPTIONS.map(value => ({ value, label: durationLabel(value) }))} />
          )}
        </BuiField>
      )}
    </>
  );

  const scheduleFields = (
    <div className="bui-routine-stack">
      {recurrence === "interval" && kind === "routine" ? (
        <IntervalFields repeat={repeatSelect}
          minutes={{ value: intervalMinutes, onChange: setIntervalMinutes, invalid: intervalInvalid }}
          days={{ value: intervalDays, onChange: selectIntervalDays, invalid: intervalDaysInvalid }}
          weekdays={{ value: intervalWeekdays, onChange: setIntervalWeekdays }}
          hours={{ value: intervalWindow, onChange: setIntervalWindow, invalid: intervalWindowInvalid }}
          start={{ value: intervalWindowStart, onChange: setIntervalWindowStart }}
          end={{ value: intervalWindowEnd, onChange: setIntervalWindowEnd }}
          stop={{ value: intervalEnd, onChange: setIntervalEnd, invalid: intervalEndInvalid }}
          date={{ value: intervalEndDate, onChange: setIntervalEndDate }} minDate={toLocalDateInput(intervalEndMinimumAt)} />
      ) : (
        <div className={cn(atTime && detailed && "bui-schedule-grid")}>
          {repeatSelect}
          {detailed && whenControls}
        </div>
      )}
      {recurrence === "limit_reset" && kind === "routine" && (
        <LimitResetFields value={resetEngine} botEngine={selectedBots[0]?.modelSelection?.instanceId} onChange={setResetEngine} />
      )}
      {isCronChoice(recurrence) && kind === "routine" && cron && (
        <CronScheduleFields choice={recurrence} value={cronDraft}
          onChange={draft => { setCronDraft(draft); setCronChanged(true); }} runs={cron.runs} error={cron.error} />
      )}
      {recurrence === "custom" && <WeekdayChoices value={weekdays} onChange={setWeekdays} />}
      {kind === "routine" && <RoutineScheduleNote />}
    </div>
  );

  const attachmentHelp = kind === "routine" ? t("routines.attachment.routineHelp")
    : t(selectedBots.length > 1 ? "routines.attachment.callSharedHelp" : "routines.attachment.callKeptHelp");
  const attachmentsRow = isRoomGoal ? (
    <BuiAlert title={t("routines.editor.groupContext")} content={t("routines.editor.teamGoalAttachments")} />
  ) : (
    <div className="bui-routine-attachments">
      <BuiFileUpload files={[]} onChange={files => void pickFiles(files.map(item => item.file))}
        disabled={attachmentPending} label={t(attachmentPending ? "routines.attachment.attaching" : "routines.attachment.add")}
        hint={attachmentHelp} />
      <AttachmentChips attachments={attachments}
        onRemove={id => setAttachments(current => current.filter(attachment => attachment.id !== id))} />
      {attachmentNotice && <BuiAlert type="warning" content={attachmentNotice} />}
    </div>
  );
  const ownerLabel = kind === "call" ? t("routines.event.addGuests")
    : t(advanced ? "routines.event.assignBot" : "routines.editor.who");
  const resultsControl = kind === "routine" && !isRoomGoal && (
    <ResultsDestination bot={selectedBots[0]} value={resultsThreadId}
      allowCurrent={Boolean(existingRoutine)} onChange={setResultsThreadId} />
  );
  const assignment = isRoomGoal ? (
    <div className="bui-schedule-grid">
      <BuiField label={t("routines.editor.goalWhere")}>
        {({ id }) => (
          <Select id={id} value={groupId} onChange={event => selectRoom(event.target.value)} className="w-full">
            {groupId && !selectedRoom && <option value={groupId} disabled>{t("routines.editor.roomMissing")}</option>}
            <option value="">{t("routines.editor.goalOneOnOne")}</option>
            {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
          </Select>
        )}
      </BuiField>
      <div className="bui-field">
        <span className="font-medium">{selectedRoom ? t("routines.goal.chooseLead") : t("routines.editor.who")}</span>
        {roomMembers.length > 0 ? (
          <>
            <BotPicker label={selectedRoom ? t("routines.goal.chooseLead") : t("routines.editor.who")}
              bots={roomMembers} selected={botIds} multiple={false} onChange={selectBots} />
            <span className="bui-meta">
              {selectedRoom ? t("routines.goal.leadHelp", { name: selectedRoom.name }) : t("routines.editor.goalOneOnOneHelp")}
            </span>
          </>
        ) : <BuiAlert type="warning" content={t("routines.goal.noMembers")} />}
      </div>
    </div>
  ) : (
    <div className={cn(advanced && kind === "routine" && "bui-schedule-grid")}>
      <div className="bui-field">
        <span className="font-medium">{ownerLabel}</span>
        {bots.length > 0 ? (
          <>
            <BotPicker label={ownerLabel} bots={bots} selected={botIds} multiple={kind === "call"}
              locked={Boolean(lockedBotId)} onChange={selectBots} />
            {kind === "call" ? (
              <span className="bui-meta">
                {t(selectedBots.length === 0 ? "routines.event.invitedNone" : selectedBots.length === 1
                  ? "routines.event.invitedOne" : "routines.event.invitedMany", { count: selectedBots.length })}
              </span>
            ) : (
              <RoutineAudience team={state.config?.team} bot={selectedBots[0]} value={resultsThreadId}
                madeIn={existingRoutine?.sourceThreadId} />
            )}
          </>
        ) : (
          <BuiButton onClick={() => { dispatch({ type: "newBot" }); onClose(); }}
            className="block h-auto w-full whitespace-normal rounded-bui-card border border-dashed border-bui-line p-3 text-start">
            <span className="block font-medium">{t("routines.event.createFirstBot")}</span>
            <span className="bui-meta">{t("routines.event.needsBot")}</span>
          </BuiButton>
        )}
      </div>
      {advanced && resultsControl}
    </div>
  );

  const execution = kind === "routine" && (
    <ExecutionOptions roomGoal={isRoomGoal} cloudHome={cloudHome} cloudReady={cloudReady && !attachments.length}
      runOn={runOn} setRunOn={setRunOn} timeoutMinutes={timeoutMinutes} setTimeoutMinutes={setTimeoutMinutes}
      repeating={recurrence !== "none"} overlap={overlap} setOverlap={setOverlap}
      runOnStartup={runOnStartup} setRunOnStartup={setRunOnStartup} />
  );
  const repeatChoices = [
    ...(kind === "call" ? [{ value: "none", label: t("routines.repeat.once") } as const] : []),
    { value: "daily", label: t("routines.repeat.daily") },
    { value: "weekdays", label: t("routines.repeat.weekdays") },
    { value: "weekly", label: t("routines.repeat.weekly") },
  ] as const;
  const headerTitle = kind === "routine" && plain
    ? t(existingRoutine ? "automations.editor.edit" : "automations.editor.new")
    : existingRoutine ? t("routines.editor.edit")
      : t(existingCall ? "routines.event.edit" : "routines.event.new");

  return (
    <BuiModal open={open} blur={false} width="min(640px, 100%)" dataAttributes={{ "data-routine-editor": "" }}
      onClose={onClose} title={headerTitle}
      closeLabel={t("common.close")} busy={saving} allowCloseWhileBusy
      footer={<>
        <BuiButton variant="ghost" onClick={onClose}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" onClick={save} loading={saving || attachmentPending} disabled={!valid}>
          {attachmentPending ? t("routines.attachment.attaching") : existingRoutine || existingCall || (kind === "routine" && !isRoomGoal)
            ? t("automations.editor.app.save") : t(kind === "call" ? "routines.event.scheduleCall" : "routines.goal.schedule")}
        </BuiButton>
      </>}>
      <div className="bui-routine-form">
        <div className="bui-routine-stack">
          {advanced && kindSwitchControl}
          <BuiField label={t("routines.editor.titleLabel")}>{attrs => (
            <BuiInput {...attrs} value={name} onChange={setName} required autoFocus={!existingRoutine && !existingCall}
              placeholder={kind === "routine" ? t(advanced ? "routines.event.addTitle" : "routines.editor.titlePlaceholder") : t("routines.event.addCallTitle")}
              className="h-10 text-[15px] font-medium" />
          )}</BuiField>
          <BuiField label={t("routines.editor.descriptionLabel")}>{attrs => (
            <BuiTextArea {...attrs} value={description} onChange={setDescription} rows={4} required={kind === "routine"}
              placeholder={isRoomGoal ? t("routines.goal.instructionsPlaceholder")
                : kind === "call" ? t("routines.event.agendaPlaceholder")
                  : t(advanced ? "routines.event.instructionsPlaceholder" : "routines.editor.instructionsPlaceholder")} />
          )}</BuiField>
        </div>

        <div className="bui-routine-stack">
          {advanced && routineTypeControl}
          {assignment}
        </div>

        <div className="bui-routine-stack">
          {detailed ? scheduleFields : (
            <>
              <div className="bui-field">
                <span className="font-medium">{t("routines.editor.when")}</span>
                <SegmentedControl<RecurrenceChoice> className="bui-segments-fill" roleMode="buttons"
                  label={t("routines.editor.repeat")} options={repeatChoices} value={recurrence} onChange={selectRecurrence} />
                {!repeatChoices.some(choice => choice.value === recurrence) && (
                  <span className="bui-meta">{t("routines.editor.customRepeat")}</span>
                )}
              </div>
              {whenControls && <div className="bui-schedule-grid">{whenControls}</div>}
            </>
          )}
          {kind === "routine" && !isRoomGoal && recurrence !== "none" && (
            <label className="bui-routine-switch">
              <span>
                {t("routines.continuityLabel")}
                <span className="bui-meta">{t("routines.continuityHelp")}</span>
              </span>
              <BuiSwitch aria-label={t("routines.continuityLabel")} checked={continuity} onChange={setContinuity} />
            </label>
          )}
          {advanced && execution}
        </div>

        {advanced ? attachmentsRow : (
          <BuiDisclosure open={moreOpen} onOpenChange={setMoreOpen} lazy className="bui-routine-options"
            summary={t(moreOpen ? "routines.editor.fewer" : "routines.editor.more")}>
            <div className="bui-routine-stack">
              {kindSwitchControl}
              {routineTypeControl}
              {resultsControl}
              {execution}
              {attachmentsRow}
            </div>
          </BuiDisclosure>
        )}
        {error && <BuiAlert type="error" content={error} />}
      </div>
    </BuiModal>
  );
}

export function RoutineEditor({
  routine,
  bots,
  lockedBotId, initialBotId,
  defaultRunOn, plain,
  onClose,
}: {
  routine?: Routine;
  bots: Bot[];
  lockedBotId?: string; initialBotId?: string;
  defaultRunOn?: RoutineRunOn; plain?: boolean;
  onClose: () => void;
}) {
  if (routine && runsOnce(routine.schedule)) return null;
  const at = routine?.schedule.type === "daily"
    ? atLocalTime(Date.now(), routine.schedule.time)
    : routine?.schedule.type === "interval"
      ? routine.schedule.anchorAt
      : routine?.schedule.type === "cron"
        ? routine.nextRunAt ?? nextHour()
        : nextHour();
  return <EventEditor seed={{ kind: "routine", at, durationMinutes: routine?.durationMinutes ?? 30, botIds: lockedBotId ? [lockedBotId] : routine ? [routine.botId] : initialBotId ? [initialBotId] : bots.length === 1 ? [bots[0]!.id] : [], routine }} bots={bots} lockedBotId={lockedBotId} defaultRunOn={defaultRunOn} plain={plain} onClose={onClose} onSavedCall={() => {}} />;
}
