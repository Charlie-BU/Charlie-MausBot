import { BuiAction, BuiButton, BuiEditor, BuiTextField, useModalFocus } from "@/beautiful";
import { useLayoutEffect, useState } from "react";
import { Clock3, FileText, Loader2, UserRoundPlus, X } from "lucide-react";
import { BotPicker } from "../automations/BotPicker";
import { ResultsDestination, resultsOfPlace, RoutineAudience } from "@/components/routines/ResultsDestination";
import { t } from "@/lib/i18n";
import type { CalendarCall, CalendarCallInput } from "@/lib/calendar-calls";
import { cn } from "@/lib/cn";
import { limitResetWhen } from "@/lib/limit-resets";
import { niceDate, niceTime } from "@/lib/schedule-label";
import { Select } from "../Select";
import { type Routine, type RoutineInput } from "@/lib/routines";
import { api, useStore, type Bot } from "@/state/store";
import { ALL_DAYS, makeCalendarSchedule } from "./recurrence";
import type { EventKind, EventSeed } from "../RoutineCalendarPage";

export function QuickComposer({
  seed,
  bots,
  routinesOnly = false,
  onClose,
  onMore,
  onSavedRoutine,
  onSavedCall,
}: {
  seed: EventSeed;
  bots: Bot[];
  routinesOnly?: boolean;
  onClose: () => void;
  onMore: (seed: EventSeed) => void;
  onSavedRoutine: (routine: Routine) => void;
  onSavedCall: (call: CalendarCall) => void;
}) {
  const { state, dispatch } = useStore();
  const [kind, setKind] = useState<EventKind>(routinesOnly || seed.limitReset ? "routine" : seed.kind);
  const [name, setName] = useState(seed.name ?? "");
  const [description, setDescription] = useState(seed.description ?? "");
  const [botIds, setBotIds] = useState(seed.botIds.length ? seed.botIds : bots[0] ? [bots[0].id] : []);
  const [resultsThreadId, setResultsThreadId] = useState<string | null>(() => seed.resultsThreadId ?? resultsOfPlace(state, botIds[0]) ?? null);
  const selectBots = (ids: string[]) => {
    if (ids[0] !== botIds[0]) setResultsThreadId(resultsOfPlace(state, ids[0]) ?? null);
    setBotIds(ids);
  };
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useModalFocus<HTMLDivElement>(true);
  const [dialogPosition, setDialogPosition] = useState<{ left: number; top: number } | null>(null);
  const durationMinutes = kind === "routine" ? 30 : seed.durationMinutes;

  useLayoutEffect(() => {
    if (!seed.anchor) {
      setDialogPosition(null);
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog) return;
    const place = () => {
      const gap = 12;
      const rect = dialog.getBoundingClientRect();
      let left = seed.anchor!.x + gap;
      let top = seed.anchor!.y + gap;
      if (left + rect.width > window.innerWidth - gap) left = seed.anchor!.x - rect.width - gap;
      if (top + rect.height > window.innerHeight - gap) top = seed.anchor!.y - rect.height - gap;
      setDialogPosition({
        left: Math.max(gap, Math.min(left, window.innerWidth - rect.width - gap)),
        top: Math.max(gap, Math.min(top, window.innerHeight - rect.height - gap)),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [kind, seed.anchor]);

  const save = async () => {
    setWorking(true);
    setError("");
    try {
      if (kind === "routine" || routinesOnly) {
        const response = await api("/api/routines", {
          method: "POST",
          body: JSON.stringify({
            name,
            prompt: description,
            botId: botIds[0],
            runOn: "maus",
            enabled: true,
            schedule: seed.limitReset ? { type: "limit_reset", engine: seed.limitReset.engine, repeat: "every_reset" } : makeCalendarSchedule("daily", seed.at, ALL_DAYS),
            durationMinutes,
            attachments: [],
            resultsThreadId,
          } satisfies RoutineInput),
        });
        onSavedRoutine(response.routine);
      } else {
        const response = await api("/api/calendar-calls", {
          method: "POST",
          body: JSON.stringify({
            name,
            description,
            botIds,
            schedule: { type: "once", at: seed.at },
            durationMinutes,
          } satisfies CalendarCallInput),
        });
        onSavedCall(response.call);
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setWorking(false);
    }
  };

  const valid = Boolean(name.trim() && botIds.length && (kind === "call" || description.trim()));
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label={t("routines.quick.label")}
      onKeyDown={event => {
        if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }} style={dialogPosition ?? undefined} className={cn("fixed z-50 max-h-[calc(100vh-24px)] w-[min(430px,calc(100vw-24px))] bui-flyout bui-scroll overflow-y-auto overscroll-contain", !dialogPosition && "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2")}>
      <div className="flex items-center justify-between bg-bui-hover px-4 py-2.5">
        <div className="text-[12px] font-medium text-bui-muted">{t("routines.quick.title")}</div>
        <BuiAction kind="icon" onClick={onClose} aria-label={t("common.close")}><X size={16} /></BuiAction>
      </div>
      <div className="space-y-3 p-4">
        <BuiTextField autoFocus value={name} onChange={(event) => setName(event.target.value)} aria-label={t("routines.editor.titleLabel")} placeholder={t("routines.event.addTitle")} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return; if (event.key === "Enter" && valid && !working) void save(); }} className="w-full border-b border-bui-line bg-transparent pb-2 text-[18px] font-medium text-bui-ink outline-none placeholder:text-bui-muted focus:border-bui-brand" />
        {!routinesOnly && !seed.limitReset && (
          <div className="flex items-center gap-1 border-b border-bui-line/35 pb-2">
            <BuiAction kind="tab" aria-pressed={kind === "routine"} onClick={() => { setKind("routine"); setBotIds((ids) => ids.slice(0, 1)); }}>{t("routines.kind.routine")}</BuiAction>
            <BuiAction kind="tab" aria-pressed={kind === "call"} onClick={() => setKind("call")}>{t("routines.kind.call")}</BuiAction>
          </div>
        )}
        <div className="flex items-start gap-3 text-[13px] text-bui-ink">
          <Clock3 size={16} className="mt-0.5 shrink-0 text-bui-muted" />
          {seed.limitReset ? <div data-testid="quick-limit-reset">{limitResetWhen({ engine: seed.limitReset.engine, repeat: "every_reset" })}</div> : <div><div>{kind === "routine" ? t("routines.repeat.daily") : niceDate(seed.at)}</div><div className="mt-0.5 text-bui-muted">{niceTime(seed.at)}{kind === "call" ? ` – ${niceTime(seed.at + durationMinutes * 60_000)}` : ""}</div></div>}
        </div>
        <div className="flex items-start gap-3">
          <UserRoundPlus size={16} className="mt-2.5 shrink-0 text-bui-muted" />
          {bots.length === 0 ? (
            <BuiAction kind="tile" onClick={() => { dispatch({ type: "newBot" }); onClose(); }} className="min-w-0 flex-1 rounded-bui-card border border-dashed border-bui-brand/45 bg-bui-tint px-3 py-3 text-left interaction:bg-bui-hover">
              <div className="text-[12px] font-medium text-bui-link">{t("routines.event.createFirstBot")}</div>
              <div className="mt-0.5 text-[12px] text-bui-muted">{t("routines.quick.comeBack")}</div>
            </BuiAction>
          ) : kind === "routine" ? (
            <Select value={botIds[0] ?? ""} onChange={(event) => selectBots([event.target.value])} className="flex-1">
              <option value="">{t("routines.event.assignBot")}</option>
              {bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
            </Select>
          ) : (
            <div className="min-w-0 flex-1"><BotPicker bots={bots} selected={botIds} multiple onChange={selectBots} /></div>
          )}
        </div>
        <div className="flex items-start gap-3">
          <FileText size={16} className="mt-2.5 shrink-0 text-bui-muted" />
          <BuiEditor value={description} onChange={(event) => setDescription(event.target.value)} rows={3} aria-label={t("routines.editor.descriptionLabel")} placeholder={t(kind === "routine" ? "routines.quick.whatToDo" : "routines.quick.description")} className="min-w-0 flex-1 resize-none" />
        </div>
        {kind === "routine" && <ResultsDestination bot={bots.find((bot) => bot.id === botIds[0])} value={resultsThreadId} onChange={(threadId) => setResultsThreadId(threadId ?? null)} />}{kind === "routine" && <RoutineAudience team={state.config?.team} bot={bots.find((bot) => bot.id === botIds[0])} value={resultsThreadId} />}
        {error && <div className="rounded-bui-control bg-bui-red-tint px-3 py-2 text-[12px] text-bui-danger">{error}</div>}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-bui-line px-4 py-3">
        <BuiAction kind="link" onClick={() => onMore({ ...seed, kind, botIds, name, description, durationMinutes, resultsThreadId })} title={t("routines.quick.moreTitle")}>{t("routines.editor.more")}</BuiAction>
        <BuiButton variant="primary" onClick={save} disabled={!valid || working}>{working && <Loader2 size={13} className="animate-spin" />}{t("common.save")}</BuiButton>
      </div>
    </div>
  );
}
