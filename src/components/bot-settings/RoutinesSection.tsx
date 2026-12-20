import { BuiButton } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { ArrowUpRight, FileText, Plus } from "lucide-react";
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
    <div className="flex flex-wrap items-center gap-2">
      <BuiButton variant="primary" size="sm" onClick={() => setEditing("new")}><Plus size={14} />{t("computer.routines.create")}</BuiButton>
      <BuiButton size="sm" onClick={() => dispatch({ type: "showRoutines", section: "logs", botId: bot.id })}><FileText size={14} />{t("routines.logs")}</BuiButton>
      <BuiButton variant="ghost" size="sm" className="ms-auto" onClick={() => dispatch({ type: "showRoutines", section: "schedule", view: "list", botId: bot.id })}>
        {t("computer.routines.openTitle")} <span className="tabular-nums text-bui-muted">{routines.length}</span><ArrowUpRight size={14} aria-hidden="true" className="rtl:-scale-x-100" />
      </BuiButton>
    </div>
    <RoutineList routines={routines} runs={runs} pausedBots={state.config?.pausedBots} heldBots={state.config?.heldBots} loading={state.routinesLoadState === "loading" && routines.length === 0} error={state.routinesLoadState === "error"} unreadable={state.config?.routinesUnreadable} onOpen={setEditing} onLogs={(routine) => dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: routine.id })} onToggle={(routine) => dispatch({ type: "updateRoutine", routineId: routine.id, patch: { enabled: !routine.enabled } })} />
    <OverlayPresence>{editing && <RoutineEditor key={bot.id} routine={editing === "new" ? undefined : editing} bots={[bot]} lockedBotId={bot.id} defaultRunOn={defaultRunOn} onClose={() => setEditing(null)} />}</OverlayPresence>
  </div>;
}
