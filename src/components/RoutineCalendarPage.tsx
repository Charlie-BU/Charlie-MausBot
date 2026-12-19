import { BuiAction, BuiButton, BuiCheckbox, BuiEditor, BuiModal, BuiTextField } from "@/beautiful";
import { boatCapableEngine } from "@/lib/remote-desktop";
import { useId, useRef, useState } from "react";
import { ChevronDown, ChevronRight, CircleAlert, Cloud, Laptop, Paperclip, Repeat2, Target, UserRoundPlus } from "lucide-react";
import { BotPicker } from "./automations/BotPicker";
import { BotAvatar } from "@/components/Avatar";
import { useBotEditor } from "./bot-settings/BotEditorContext";
import { pathForFile } from "@/components/ComposerAttachments";
import { ResultsDestination, resultsOfPlace, RoutineAudience } from "@/components/routines/ResultsDestination";
import { CronScheduleFields } from "@/components/routines/CronScheduleFields";
import { cronChoiceFor, cronDraftFor, cronEditorValue, isCronChoice, type CronChoice } from "@/components/routines/cron-editor";
import { intlLocale, t } from "@/lib/i18n";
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
import { DAY_NAMES, dayName, durationLabel, niceTime } from "@/lib/schedule-label";
import { Select } from "./Select";
import {
  type Routine,
  type RoutineContextAttachment,
  type RoutineInput,
  type RoutineRunOn,
  type RoutineSchedule,
  type RoutineScheduleInput,
  type RoutineTarget,
  ROUTINE_GOAL_RUN_LIMIT_MINUTES,
  ROUTINE_RUN_LIMIT_MAX_MINUTES,
  ROUTINE_RUN_LIMIT_MINUTES,
} from "@/lib/routines";
import { api, useStore, type Bot, type Group } from "@/state/store";
import { RoutineDatePicker } from "./routines/RoutineDatePicker";
import { RoutineScheduleNote } from "./RoutineScheduleNote";
import { ALL_DAYS, WEEKDAYS, type CalendarRecurrenceChoice, makeCalendarSchedule } from "./routines/recurrence";
import { AttachmentChips } from "./routines/AttachmentChips";

const INTERVAL_PRESETS = [5, 10, 15, 30, 60];
const EVENT_DURATION_OPTIONS = Array.from({ length: 240 / CALENDAR_SLOT_MINUTES }, (_, index) => (index + 1) * CALENDAR_SLOT_MINUTES), RUN_LIMIT_OPTIONS = [...EVENT_DURATION_OPTIONS, 300, 360, 480, 720, ROUTINE_RUN_LIMIT_MAX_MINUTES];


export { QuickComposer } from "./routines/QuickComposer";
export { CalendarGrid } from "./routines/CalendarGrid";
export { EventDetails } from "./routines/EventDetails";
export { PausedList } from "./routines/PausedList";

export type EventKind = "routine" | "call";
export type RoutinesLayout = "day" | "week" | "list";

type RecurrenceChoice = CalendarRecurrenceChoice | "interval" | "limit_reset" | CronChoice;
type IntervalDayChoice = "every-day" | "weekdays" | "custom";
type IntervalWindowChoice = "all-day" | "custom";
type IntervalEndChoice = "never" | "on-date";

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
  const fileInput = useRef<HTMLInputElement>(null);
  const cloudReady = Boolean(state.config?.box.configured && botIds.length > 0 && botIds.every(id => boatCapableEngine(state.instances, bots.find(bot => bot.id === id)?.modelSelection.instanceId)?.snapshot.state === "available"));
  const rooms = state.groups.filter(roomCanRunGoal);
  const selectedRoom = rooms.find((group) => group.id === groupId);
  const roomMembers = selectedRoom ? activeRoomMembers(selectedRoom, state.bots) : bots;
  const isRoomGoal = kind === "routine" && routineTarget === "room-goal";
  const cloudHome = state.config?.cloudHome === true;
  const at = fromLocalDateAndTime(date, startTime, existingRoutine || existingCall ? initialAt : undefined);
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
    setRunOn("maus");
    setAttachments([]);
    setAttachmentNotice("");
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

  const pickFiles = async (files: FileList | null) => {
    if (!files?.length || isRoomGoal) return;
    setAttachmentPendingCount((count) => count + 1);
    try {
      const result = await intakeFilesWithNotice(Array.from(files), {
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
    if (attachmentPending) return;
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

  const moreId = useId();


  const kindSwitchControl = canSwitchKind && (
            <div className={cn(advanced && "ms-9", "inline-flex rounded-bui-control bg-bui-inset p-1")}>
              <BuiAction kind="tab" aria-pressed={kind === "routine"} onClick={() => { setKind("routine"); if (recurrence === "none") setRecurrence("daily"); setBotIds((ids) => ids.slice(0, 1)); }}>{t("routines.kind.routine")}</BuiAction>
              <BuiAction kind="tab" aria-pressed={kind === "call"} onClick={() => { if (kind !== "call") setRecurrence("none"); setKind("call"); }}>{t("routines.kind.call")}</BuiAction>
            </div>
          );
  const routineTypeControl = kind === "routine" && !lockedBotId && (
            <div className={cn(advanced && "ms-9")}>
              <div className="mb-2 text-[12px] font-medium uppercase tracking-wider text-bui-muted">{t("routines.editor.type")}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                <BuiAction kind="tile"
                  aria-pressed={routineTarget === "bot"} onClick={() => selectRoutineTarget("bot")}
                  className="flex min-w-0 items-start gap-3 p-3 aria-pressed:ring-1 aria-pressed:ring-bui-ink"
                >
                  <UserRoundPlus size={17} className="mt-0.5 shrink-0 text-bui-muted" />
                  <span><span className="block text-[13px] font-medium text-bui-ink">{t("routines.editor.botTask")}</span><span className="mt-1 block text-[12px] leading-relaxed text-bui-muted">{t("routines.editor.botTaskHelp")}</span></span>
                </BuiAction>
                <BuiAction kind="tile"
                  aria-pressed={routineTarget === "room-goal"} onClick={() => selectRoutineTarget("room-goal")}
                  className="flex min-w-0 items-start gap-3 p-3 aria-pressed:ring-1 aria-pressed:ring-bui-ink"
                >
                  <Target size={17} className="mt-0.5 shrink-0 text-bui-muted" />
                  <span><span className="block text-[13px] font-medium text-bui-ink">{t("routines.editor.teamGoal")}</span><span className="mt-1 block text-[12px] leading-relaxed text-bui-muted">{t("routines.editor.teamGoalHelp")}</span></span>
                </BuiAction>
              </div>
            </div>
          );
  const whenControls = recurrence !== "interval" && recurrence !== "limit_reset" && !isCronChoice(recurrence) && (
                <div className="flex flex-wrap items-start gap-2">
                  {advanced && kind === "routine" && recurrence === "weekly" && <span className="py-2 text-[12px] font-medium text-bui-muted">{t("routines.editor.on")}</span>}
                  {(kind === "call" || recurrence === "weekly") && <RoutineDatePicker label={t("routines.miniCalendar.label")} value={date} onChange={setDate} />}
                  <BuiTextField type="time" aria-label={t("routines.cron.time")} step={CALENDAR_SLOT_MINUTES * 60} value={startTime} onChange={(event) => setStartTime(event.target.value)} className="max-w-full flex-1 tabular-nums" />
                  {kind === "call" && <>
                    <span className="py-2 text-[12px] text-bui-muted">{t("routines.editor.to")}</span>
                    <span className="rounded-bui-control border border-bui-line bg-bui-inset/60 px-3 py-2 text-[13px] text-bui-ink">{niceTime(endAt)}</span>
                    <Select aria-label={t("routines.editor.callDuration")} value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))}>
                      {EVENT_DURATION_OPTIONS.map((minutes) => <option key={minutes} value={minutes}>{durationLabel(minutes)}</option>)}
                    </Select>
                  </>}
                </div>
              );
  const repeatSelect = (
              <div className="flex min-w-0 items-center gap-2">
                <Repeat2 size={14} className="shrink-0 text-bui-muted" aria-hidden="true" />
                <Select className="min-w-0" aria-label={t("routines.editor.repeat")} value={recurrence} onChange={(event) => selectRecurrence(event.target.value as RecurrenceChoice)}>
                  {kind === "call" && <option value="none">{t("routines.repeat.none")}</option>}
                  {kind === "routine" && <option value="interval">{t("routines.repeat.interval")}</option>}
                  <option value="daily">{t("routines.repeat.dailyOption")}</option>
                  <option value="weekdays">{t("routines.repeat.weekdaysOption")}</option>
                  <option value="weekly">{t("routines.schedule.weeklyOn", { day: dayName(new Date(at).getDay()) })}</option>
                  <option value="custom">{t("routines.repeat.selectedWeekdays")}</option>
                  {kind === "routine" && <><option value="monthly">{t("routines.repeat.monthly")}</option><option value="yearly">{t("routines.repeat.yearly")}</option><option value="cron">{t("routines.repeat.customCron")}</option></>}
                  {kind === "routine" && <option value="limit_reset">{t("routines.limitReset.option")}</option>}
                </Select>
              </div>
  );
  const scheduleNote = kind === "routine" && <RoutineScheduleNote />;
  const repeatDetails = (
    <>
              {recurrence === "limit_reset" && kind === "routine" && <LimitResetFields value={resetEngine} botEngine={bots.find((bot) => bot.id === (lockedBotId ?? botIds[0]))?.modelSelection?.instanceId} onChange={setResetEngine} />}
              {isCronChoice(recurrence) && kind === "routine" && cron && <CronScheduleFields choice={recurrence} value={cronDraft} onChange={(draft) => { setCronDraft(draft); setCronChanged(true); }} runs={cron.runs} error={cron.error} />}
              {recurrence === "custom" && (
                <div className="flex flex-wrap gap-1.5">
                  {DAY_NAMES.map((label, day) => <BuiAction kind="chip" key={label} aria-label={dayName(day)} aria-pressed={weekdays.includes(day)} onClick={() => setWeekdays((current) => current.includes(day) ? (current.length === 1 ? current : current.filter((value) => value !== day)) : [...current, day].sort())} className="size-8 p-0">{dayName(day).charAt(0).toLocaleUpperCase(intlLocale())}</BuiAction>)}
                </div>
              )}
              {recurrence === "interval" && kind === "routine" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-bui-ink">
                    <span className="font-medium">{t("routines.interval.runsEvery")}</span>
                    <Select
                      value={INTERVAL_PRESETS.includes(intervalMinutes) ? String(intervalMinutes) : "custom"}
                      onChange={(event) => setIntervalMinutes(event.target.value === "custom" ? 0 : Number(event.target.value))}
                      aria-label={t("routines.interval.howOften")}
                    >
                      {INTERVAL_PRESETS.map((minutes) => <option key={minutes} value={minutes}>{minutes}</option>)}
                      <option value="custom">{t("routines.interval.custom")}</option>
                    </Select>
                    {!INTERVAL_PRESETS.includes(intervalMinutes) && (
                      <BuiTextField
                        type="number"
                        min={5}
                        max={1_440}
                        step={1}
                        value={intervalMinutes || ""}
                        onChange={(event) => setIntervalMinutes(Number(event.target.value))}
                        aria-label={t("routines.interval.customMinutes")}
                        aria-invalid={intervalInvalid}
                        aria-describedby={intervalInvalid ? "routine-interval-error" : "routine-interval-help"}
                        autoFocus
                        className="w-20 tabular-nums"
                      />
                    )}
                    <span>{t("routines.interval.minutesUnit")}</span>
                  </div>

                  <div className="grid items-center gap-2 text-[13px] text-bui-ink sm:flex sm:flex-wrap">
                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                      <span className="font-medium">{t("routines.interval.on")}</span>
                      <Select
                        value={intervalDays}
                        onChange={(event) => selectIntervalDays(event.target.value as IntervalDayChoice)}
                        aria-label={t("routines.interval.daysLabel")}
                        aria-invalid={intervalDaysInvalid}
                        aria-describedby={intervalDaysInvalid ? "routine-interval-days-error" : undefined}
                      >
                        <option value="every-day">{t("routines.repeat.daily")}</option>
                        <option value="weekdays">{t("routines.repeat.weekdays")}</option>
                        <option value="custom">{t("routines.interval.custom")}</option>
                      </Select>
                    </span>
                    <span aria-hidden="true" className="hidden text-bui-muted sm:inline">·</span>
                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                      <span className="font-medium">{t("routines.interval.during")}</span>
                      <Select
                        value={intervalWindow}
                        onChange={(event) => setIntervalWindow(event.target.value as IntervalWindowChoice)}
                        aria-label={t("routines.interval.hoursLabel")}
                        aria-invalid={intervalWindowInvalid}
                        aria-describedby={intervalWindowInvalid ? "routine-interval-window-error" : undefined}
                      >
                        <option value="all-day">{t("routines.interval.allDay")}</option>
                        <option value="custom">{t("routines.interval.customHours")}</option>
                      </Select>
                    </span>
                    <span aria-hidden="true" className="hidden text-bui-muted sm:inline">·</span>
                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                      <span className="font-medium">{t("routines.interval.ends")}</span>
                      <Select
                        value={intervalEnd}
                        onChange={(event) => setIntervalEnd(event.target.value as IntervalEndChoice)}
                        aria-label={t("routines.interval.endsLabel")}
                        aria-invalid={intervalEndInvalid}
                        aria-describedby={intervalEndInvalid ? "routine-interval-end-error" : undefined}
                      >
                        <option value="never">{t("routines.interval.never")}</option>
                        <option value="on-date">{t("routines.interval.onDate")}</option>
                      </Select>
                    </span>
                  </div>

                  {intervalDays === "custom" && (
                    <div>
                      <div className="mb-2 text-[12px] font-medium text-bui-muted">{t("routines.interval.chooseDays")}</div>
                      <div
                        role="group"
                        aria-label={t("routines.interval.customDays")}
                        aria-invalid={intervalDaysInvalid}
                        aria-describedby={intervalDaysInvalid ? "routine-interval-days-error" : undefined}
                        className="flex flex-wrap gap-1.5"
                      >
                        {DAY_NAMES.map((label, day) => (
                          <BuiAction kind="chip"
                            key={label}
                            onClick={() => setIntervalWeekdays((current) => current.includes(day)
                              ? current.filter((value) => value !== day)
                              : [...current, day].sort())}
                            aria-label={t(intervalWeekdays.includes(day) ? "routines.interval.daySelected" : "routines.interval.dayNotSelected", { day: dayName(day) })}
                            aria-pressed={intervalWeekdays.includes(day)}
                            className="size-8 p-0"
                          >
                            {t("routines.interval.dayChips").split(" ")[day]}
                          </BuiAction>
                        ))}
                      </div>
                    </div>
                  )}

                  {intervalWindow === "custom" && (
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-bui-ink">
                      <span className="font-medium text-bui-muted">{t("routines.interval.runBetween")}</span>
                      <BuiTextField aria-label={t("routines.interval.windowStart")} aria-invalid={intervalWindowInvalid} aria-describedby={intervalWindowInvalid ? "routine-interval-window-error" : undefined} type="time" step={CALENDAR_SLOT_MINUTES * 60} value={intervalWindowStart} onChange={(event) => setIntervalWindowStart(event.target.value)} className="w-auto max-w-full tabular-nums" />
                      <span className="text-bui-muted">{t("routines.interval.and")}</span>
                      <BuiTextField aria-label={t("routines.interval.windowEnd")} aria-invalid={intervalWindowInvalid} aria-describedby={intervalWindowInvalid ? "routine-interval-window-error" : undefined} type="time" step={CALENDAR_SLOT_MINUTES * 60} value={intervalWindowEnd} onChange={(event) => setIntervalWindowEnd(event.target.value)} className="w-auto max-w-full tabular-nums" />
                    </div>
                  )}

                  {intervalEnd === "on-date" && (
                    <div className="flex flex-wrap items-start gap-2 text-[12px] text-bui-ink">
                      <span className="py-2 font-medium text-bui-muted">{t("routines.interval.stopAfter")}</span>
                      <RoutineDatePicker label={t("routines.interval.endDate")} invalid={intervalEndInvalid}
                        describedBy={intervalEndInvalid ? "routine-interval-end-error" : undefined}
                        min={toLocalDateInput(intervalEndMinimumAt)} value={intervalEndDate} onChange={setIntervalEndDate} />
                    </div>
                  )}

                  {intervalInvalid && (
                    <div id="routine-interval-error" className="text-[12px] text-bui-danger">{t("routines.interval.invalidMinutes")}</div>
                  )}
                  {intervalDaysInvalid && (
                    <div id="routine-interval-days-error" className="text-[12px] text-bui-danger">{t("routines.interval.invalidDays")}</div>
                  )}
                  {intervalWindowInvalid && (
                    <div id="routine-interval-window-error" className="text-[12px] text-bui-danger">{t("routines.interval.invalidWindow", { minutes: intervalMinutes || 5 })}</div>
                  )}
                  {intervalEndInvalid && (
                    <div id="routine-interval-end-error" className="text-[12px] text-bui-danger">{t("routines.interval.endAfterFirstRun")}</div>
                  )}
                  <div id="routine-interval-help" className="text-[12px] leading-relaxed text-bui-muted">{t(overlap === "queue" ? "routines.overlapQueueHelp" : "routines.overlapSkipHelp")}</div>
                </div>
              )}
    </>
  );
  const defaultRunLimit = durationLabel(isRoomGoal ? ROUTINE_GOAL_RUN_LIMIT_MINUTES : ROUTINE_RUN_LIMIT_MINUTES), runLimitControls = kind === "routine" && (
                <details className="rounded-bui-card border border-bui-line bg-bui-inset/40 px-3 py-2.5">
                  <summary className="cursor-pointer select-none text-[12px] font-medium text-bui-muted hover:text-bui-ink">
                    {timeoutMinutes == null ? t("routines.runLimit.none", { duration: defaultRunLimit }) : t("routines.runLimit.some", { duration: durationLabel(timeoutMinutes) })}
                  </summary>
                  <div className="mt-3 border-t border-bui-line/35 pt-3">
                    <label className="flex flex-wrap items-center gap-2 text-[12px] text-bui-ink">
                      <span>{t("routines.runLimit.stopAfter")}</span>
                      <Select aria-label={t("routines.runLimit.label")} value={timeoutMinutes ?? ""} onChange={(event) => setTimeoutMinutes(event.target.value ? Number(event.target.value) : null)}>
                        <option value="">{t("routines.runLimit.noLimit", { duration: defaultRunLimit })}</option>
                        {RUN_LIMIT_OPTIONS.map((minutes) => <option key={minutes} value={minutes}>{durationLabel(minutes)}</option>)}
                      </Select>
                    </label>
                    <div className="mt-1.5 text-[12px] leading-relaxed text-bui-muted">{t("routines.runLimit.help", { duration: defaultRunLimit })}</div>
                    {recurrence !== "none" && <div className="mt-3">
                      <label className="flex flex-wrap items-center gap-2 text-[12px] text-bui-ink">
                        <span>{t("routines.overlapLabel")}</span>
                        <Select aria-label={t("routines.overlapLabel")} value={overlap} onChange={event => setOverlap(event.target.value === "queue" ? "queue" : "skip")}>
                          <option value="skip">{t("routines.overlapSkip")}</option>
                          <option value="queue">{t("routines.overlapQueue")}</option>
                        </Select>
                      </label>
                      <p className="mt-1.5 text-[12px] leading-relaxed text-bui-muted">{t(overlap === "queue" ? "routines.overlapQueueHelp" : "routines.overlapSkipHelp")}</p>
                    </div>}
                    {recurrence !== "none" && <label className="mt-3 flex items-start gap-2 text-[12px] text-bui-ink">
                      <BuiCheckbox aria-label={t("routines.runOnStartupLabel")} checked={runOnStartup} onChange={(event) => setRunOnStartup(event.target.checked)} />
                      <span>
                        <span className="block">{t("routines.runOnStartupLabel")}</span>
                        <span className="mt-1 block text-[12px] leading-relaxed text-bui-muted">{t("routines.runOnStartupHelp")}</span>
                      </span>
                    </label>}
                  </div>
                </details>
              );
  const continuityControl = kind === "routine" && !isRoomGoal && recurrence !== "none" && (
          <label className={cn("flex items-start gap-3 rounded-bui-card border border-bui-line bg-bui-inset/40 px-3.5 py-3", advanced && "ml-8")}>
            <BuiCheckbox aria-label={t("routines.continuityLabel")} checked={continuity} onChange={(event) => setContinuity(event.target.checked)} />
            <span>
              <span className="block text-[13px] font-medium text-bui-ink">{t("routines.continuityLabel")}</span>
              <span className="mt-1 block text-[12px] leading-relaxed text-bui-muted">{t("routines.continuityHelp")}</span>
            </span>
          </label>
        );
  const resultsControl = kind === "routine" && !isRoomGoal && <div className={cn(advanced && "ml-8")}>
            <ResultsDestination bot={bots.find((bot) => bot.id === botIds[0])} value={resultsThreadId} allowCurrent={Boolean(existingRoutine)} onChange={setResultsThreadId} />
          </div>;
  const attachmentsRow = (
          <div className="flex items-start gap-4">
            <Paperclip size={18} className="mt-2.5 shrink-0 text-bui-muted" />
            {isRoomGoal ? (
              <div className="min-w-0 flex-1 rounded-bui-card border border-bui-line bg-bui-inset px-3.5 py-3">
                <div className="text-[13px] font-medium text-bui-ink">{t("routines.editor.groupContext")}</div>
                <div className="mt-1 text-[12px] leading-relaxed text-bui-muted">{t("routines.editor.teamGoalAttachments")}</div>
              </div>
            ) : <div className="min-w-0 flex-1 space-y-2">
              <input ref={fileInput} type="file" multiple className="hidden" onChange={(event) => { void pickFiles(event.target.files); event.target.value = ""; }} />
              <BuiButton onClick={() => fileInput.current?.click()}>{t("routines.attachment.add")}</BuiButton>
              <AttachmentChips attachments={attachments} onRemove={(id) => setAttachments((current) => current.filter((attachment) => attachment.id !== id))} />
              <div className="text-[12px] leading-relaxed text-bui-muted">
                {kind === "routine"
                  ? t("routines.attachment.routineHelp")
                  : selectedBots.length > 1
                    ? t("routines.attachment.callSharedHelp")
                    : t("routines.attachment.callKeptHelp")}
              </div>
              {attachmentNotice && <div className="text-[12px] text-bui-warning">{attachmentNotice}</div>}
            </div>}
          </div>
  );
  const runOnRow = kind === "routine" && (
            <div className="flex items-start gap-4">
              {isRoomGoal ? <Target size={18} className="mt-2.5 shrink-0 text-bui-muted" /> : runOn === "cloud" ? <Cloud size={18} className="mt-2.5 shrink-0 text-bui-muted" /> : <Laptop size={18} className="mt-2.5 shrink-0 text-bui-muted" />}
              <div className="min-w-0 flex-1">
                {isRoomGoal ? (
                  <div className="rounded-bui-card border border-bui-brand/35 bg-bui-tint p-3">
                    <div className="text-[13px] font-medium text-bui-ink">{t(cloudHome ? "routines.editor.goalRunsOnCloud" : "routines.editor.goalRunsOnComputer")}</div>
                    <div className="mt-1 text-[12px] leading-relaxed text-bui-muted">{t("routines.editor.roomGoalKept")}</div>
                  </div>
                ) : <div className="grid grid-cols-2 gap-2">
                  <BuiAction kind="tile" aria-pressed={runOn === "maus"} onClick={() => setRunOn("maus")} className="p-3 aria-pressed:ring-1 aria-pressed:ring-bui-ink"><div className="text-[13px] font-medium text-bui-ink">{t("routines.editor.currentSetup")}</div><div className="mt-1 text-[12px] text-bui-muted">Keeps its model and configured computer, including a self-hosted VPS.</div></BuiAction>
                  <BuiAction kind="tile" disabled={!cloudReady || attachments.length > 0} aria-pressed={runOn === "cloud"} onClick={() => setRunOn("cloud")} className="p-3 aria-pressed:ring-1 aria-pressed:ring-bui-ink"><div className="text-[13px] font-medium text-bui-ink">{t("routines.runsOn.boat")}</div><div className="mt-1 text-[12px] text-bui-muted">{t(cloudHome ? "routines.runsOn.boatHintCloudHome" : "routines.runsOn.boatHint")}</div></BuiAction>
                </div>}
              </div>
            </div>
          );
  const headerTitle = !advanced && kind === "routine"
    ? t(plain ? (existingRoutine ? "automations.editor.edit" : "automations.editor.new") : existingRoutine ? "routines.editor.edit" : "routines.editor.new")
    : t(existingRoutine || existingCall ? "routines.event.edit" : "routines.event.new");
  const repeatChoices = [
    ...(kind === "call" ? [["none", "routines.repeat.once"] as const] : []),
    ["daily", "routines.repeat.daily"],
    ["weekdays", "routines.repeat.weekdays"],
    ["weekly", "routines.repeat.weekly"],
  ] as const;

  return (
    <BuiModal open={open} blur={false} width="min(624px, 100%)" dataAttributes={{ "data-routine-editor": "" }}
      onClose={onClose} title={headerTitle} ariaLabel={t(existingRoutine || existingCall ? "routines.event.editLabel" : "routines.event.createLabel")}
      closeLabel={t("common.close")} busy={saving} allowCloseWhileBusy
      footer={<>
        <BuiButton variant="ghost" onClick={onClose}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" onClick={save} loading={saving || attachmentPending} disabled={!valid}>
          {attachmentPending ? t("routines.attachment.attaching") : existingRoutine || existingCall || (kind === "routine" && !isRoomGoal)
            ? t("automations.editor.app.save") : t(kind === "call" ? "routines.event.scheduleCall" : "routines.goal.schedule")}
        </BuiButton>
      </>}>
        <div className="space-y-5">
          {advanced && kindSwitchControl}

          {advanced && routineTypeControl}

          <BuiTextField value={name} onChange={(event) => setName(event.target.value)} aria-label={t("routines.editor.titleLabel")}
            placeholder={kind === "routine" ? (advanced ? t("routines.event.addTitle") : t("routines.editor.titlePlaceholder")) : t("routines.event.addCallTitle")}
            className="h-10 text-[15px] font-medium" />

          <div className={cn("grid items-start gap-4", !advanced && kind === "routine" && !isRoomGoal && "min-[600px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] min-[600px]:gap-5")}>
            {advanced ? (
              <div className="space-y-2">
                {whenControls}
                {repeatSelect}
                {scheduleNote}
                {repeatDetails}
                {runLimitControls}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-[13px] font-medium text-bui-ink">{t("routines.editor.when")}</div>
                {whenControls}
                <div role="group" aria-label={t("routines.editor.repeat")} className="flex flex-wrap gap-1.5">
                  {repeatChoices.map(([choice, label]) => (
                    <BuiAction kind="chip"
                      key={choice}
                      aria-pressed={recurrence === choice}
                      onClick={() => selectRecurrence(choice)}
                      className="whitespace-nowrap"
                    >
                      {t(label)}
                    </BuiAction>
                  ))}
                </div>
                {!repeatChoices.some(([choice]) => choice === recurrence) && <div className="text-[12px] text-bui-muted">{t("routines.editor.customRepeat")}</div>}
              </div>
            )}

            <div className={cn("min-w-0", !advanced && kind === "routine" && !isRoomGoal && "min-[600px]:border-s min-[600px]:border-bui-line/35 min-[600px]:ps-5")}>
                {isRoomGoal ? (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="routine-goal-room" className="mb-2 block text-[13px] font-medium text-bui-ink">{t("routines.editor.goalWhere")}</label>
                      <Select id="routine-goal-room" value={groupId} onChange={(event) => selectRoom(event.target.value)} className="w-full">
                        {groupId && !selectedRoom && <option value={groupId} disabled>{t("routines.editor.roomMissing")}</option>}<option value="">{t("routines.editor.goalOneOnOne")}</option>
                        {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                      </Select>
                    </div>
                    <div>
                      <div className="mb-2 text-[13px] font-medium text-bui-ink">{selectedRoom ? t("routines.goal.chooseLead") : t("routines.editor.who")}</div>
                      {roomMembers.length > 0 ? (
                        <>
                          <BotPicker bots={roomMembers} selected={botIds} multiple={false} onChange={selectBots} />
                          <div className="mt-2 text-[12px] text-bui-muted">{selectedRoom ? t("routines.goal.leadHelp", { name: selectedRoom.name }) : t("routines.editor.goalOneOnOneHelp")}</div>
                        </>
                      ) : (
                        <div className="rounded-bui-card border border-bui-orange/30 bg-bui-orange-tint px-3.5 py-3 text-[12px] text-bui-warning">{t("routines.goal.noMembers")}</div>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mb-2 text-[13px] font-medium text-bui-ink">{kind === "routine" ? (advanced ? t("routines.event.assignBot") : t("routines.editor.who")) : t("routines.event.addGuests")}</div>
                    {bots.length > 0 ? (
                  <>
                    {!advanced && kind === "routine" ? (
                      <Select aria-label={t("routines.editor.who")} className="w-full" value={botIds[0] ?? ""} disabled={Boolean(lockedBotId)}
                        onChange={(event) => selectBots([event.target.value])}
                        triggerContent={<span className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-bui-control border border-bui-line/45 bg-bui-canvas px-3 text-start text-[13px] text-bui-ink interaction:bg-bui-hover">
                          {selectedBots[0] && <BotAvatar bot={selectedBots[0]} size={24} state="idle" animated={false} />}
                          <span className="min-w-0 flex-1 truncate">{selectedBots[0]?.name ?? t("routines.editor.who")}</span>
                          <ChevronDown size={14} className="shrink-0 text-bui-muted" aria-hidden="true" />
                        </span>}>
                        {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
                      </Select>
                    ) : <BotPicker bots={bots} selected={botIds} multiple={kind === "call"} locked={Boolean(lockedBotId)} onChange={selectBots} />}
                    {(advanced || kind === "call") && <div className="mt-2 text-[12px] text-bui-muted">{kind === "routine" ? t("routines.event.botOwnsRuns") : t(selectedBots.length === 0 ? "routines.event.invitedNone" : selectedBots.length === 1 ? "routines.event.invitedOne" : "routines.event.invitedMany", { count: selectedBots.length })}</div>}{kind === "routine" && <RoutineAudience team={state.config?.team} bot={selectedBots[0]} value={resultsThreadId} madeIn={existingRoutine?.sourceThreadId} />}
                  </>
                ) : (
                  <BuiAction kind="tile" onClick={() => { dispatch({ type: "newBot" }); onClose(); }} className="w-full rounded-bui-card border border-dashed border-bui-brand/45 bg-bui-tint px-4 py-4 text-left interaction:bg-bui-hover">
                    <div className="text-[13px] font-medium text-bui-link">{t("routines.event.createFirstBot")}</div>
                    <div className="mt-1 text-[12px] text-bui-muted">{t("routines.event.needsBot")}</div>
                  </BuiAction>
                    )}
                  </>
                )}
            </div>

          </div>

          {advanced && resultsControl}
          <label className={cn("grid gap-1.5 text-[13px] font-medium text-bui-ink", !advanced && "border-t border-bui-line/35 pt-4")}>
            {t("routines.editor.descriptionLabel")}
            <BuiEditor value={description} onChange={(event) => setDescription(event.target.value)} rows={4} aria-label={t("routines.editor.descriptionLabel")} placeholder={isRoomGoal ? t("routines.goal.instructionsPlaceholder") : kind === "routine" ? (advanced ? t("routines.event.instructionsPlaceholder") : t("routines.editor.instructionsPlaceholder")) : t("routines.event.agendaPlaceholder")} className="min-h-28 font-normal" />
          </label>
          {continuityControl}

          {advanced && attachmentsRow}

          {advanced && runOnRow}

          {!advanced && (
            <div>
              <BuiAction kind="row"
                aria-expanded={moreOpen}
                aria-controls={moreId}
                onClick={() => setMoreOpen((open) => !open)}
                className="flex min-h-8 w-full items-center gap-2 rounded-bui-control px-2 text-start text-[13px] font-medium text-bui-muted interaction:bg-bui-hover hover:text-bui-ink"
              >
                <ChevronRight size={14} className={cn("motion-safe:transition-transform", moreOpen && "rotate-90")} />
                {t(moreOpen ? "routines.editor.fewer" : "routines.editor.more")}
              </BuiAction>
              {moreOpen && (
                <div id={moreId} className="mt-3 space-y-5 rounded-bui-card border border-bui-line bg-bui-inset/30 p-4">
                  {kindSwitchControl}
                  {routineTypeControl}
                  <div className="space-y-3">
                    {repeatSelect}
                    {scheduleNote}
                    {repeatDetails}
                    {runLimitControls}
                  </div>
                  {resultsControl}
                  {attachmentsRow}
                  {runOnRow}
                </div>
              )}
            </div>
          )}

          {error && <div role="alert" className="flex items-start gap-2 rounded-bui-card border border-bui-red/30 bg-bui-red-tint px-3 py-2.5 text-[13px] text-bui-danger"><CircleAlert size={15} className="mt-0.5 shrink-0" />{error}</div>}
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
