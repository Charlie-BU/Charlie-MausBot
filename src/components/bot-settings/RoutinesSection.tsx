import { BuiAction, BuiButton } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { CalendarClock, ChevronRight, FileText, Plus } from "lucide-react";
import { useState } from "react";
import { useStore, type Bot } from "@/state/store";
import type { Routine, RoutineRun, RoutineRunOn } from "@/lib/routines";
import { t } from "@/lib/i18n";
import { RoutineEditor } from "../RoutinesPage";
import { RoutineList } from "../routines/RoutineList";

export function RoutinesSection({ bot, routines, runs, defaultRunOn }: { bot: Bot; routines: Routine[]; runs: RoutineRun[]; defaultRunOn?: RoutineRunOn }) {
  const { state, dispatch } = useStore();
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  return <div className="flex flex-col gap-4">
    <div className="rounded-bui-window border border-bui-line bg-bui-surface p-3">
      <div className="flex items-center gap-2"><CalendarClock size={16} className="text-bui-link" /><h2 className="min-w-0 flex-1 text-[14px] font-semibold text-bui-ink">{t("computer.tab.routines")}</h2><span className="text-[12px] text-bui-muted">{routines.length}</span></div>
      <div className="mt-3 flex flex-wrap gap-2">
        <BuiButton size="sm" onClick={() => setEditing("new")}><Plus size={14} />{t("computer.routines.create")}</BuiButton>
        <BuiButton size="sm" onClick={() => dispatch({ type: "showRoutines", section: "logs", botId: bot.id })}><FileText size={13} />{t("routines.logs")}</BuiButton>
      </div>
    </div>
    <RoutineList routines={routines} runs={runs} pausedBots={state.config?.pausedBots} heldBots={state.config?.heldBots} loading={state.routinesLoadState === "loading" && routines.length === 0} error={state.routinesLoadState === "error"} unreadable={state.config?.routinesUnreadable} onOpen={setEditing} onLogs={(routine) => dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: routine.id })} onToggle={(routine) => dispatch({ type: "updateRoutine", routineId: routine.id, patch: { enabled: !routine.enabled } })} />
    <BuiAction kind="link" onClick={() => dispatch({ type: "showRoutines", section: "schedule", view: "list", botId: bot.id })} className="self-start">{t("computer.routines.openTitle")} <ChevronRight size={14} aria-hidden="true" className="inline align-[-2px] rtl:-scale-x-100" /></BuiAction>
    <OverlayPresence>{editing && <RoutineEditor key={bot.id} routine={editing === "new" ? undefined : editing} bots={[bot]} lockedBotId={bot.id} defaultRunOn={defaultRunOn} onClose={() => setEditing(null)} />}</OverlayPresence>
  </div>;
}
