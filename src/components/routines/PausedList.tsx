import { BuiButton, BuiModal } from "@/beautiful";
import { UsersRound } from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import { t } from "@/lib/i18n";
import { useOverlayPhase } from "@/components/ModalPresence";
import { scheduleLabel } from "@/lib/schedule-label";
import { type Routine } from "@/lib/routines";
import { useStore, type Bot, type Group } from "@/state/store";

export function PausedList({
  routines,
  bots,
  groups,
  onClose,
  onEdit,
  onOpenRoom,
}: {
  routines: Routine[];
  bots: Bot[];
  groups: Group[];
  onClose: () => void;
  onEdit: (routine: Routine) => void;
  onOpenRoom: (id: string) => void;
}) {
  const { dispatch } = useStore();
  const open = useOverlayPhase() !== "out";
  return (
    <BuiModal open={open} title={t("routines.paused.title")} width="min(540px, 100%)"
      closeLabel={t("routines.paused.close")} onClose={onClose}>
      <p className="mb-3 text-[13px] text-bui-muted">{t("routines.paused.help")}</p>
      <div className="divide-y divide-bui-soft">
          {routines.map((routine) => {
            const bot = bots.find((candidate) => candidate.id === routine.botId);
            const room = routine.target === "room-goal"
              ? groups.find((candidate) => candidate.id === routine.groupId)
              : undefined;
            return (
              <div key={routine.id} className="flex items-center gap-3 rounded-bui-card px-3 py-2.5 interaction:bg-bui-hover">
                {room ? <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bui-tint text-bui-link"><UsersRound size={17} /></span> : bot && <BotAvatar bot={bot} state="sleeping" size={36} animated={false} />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-bui-ink">{routine.name}</div>
                  <div className="mt-0.5 truncate text-[12px] text-bui-muted">{room ? `${t("routines.editor.teamGoal")} · ${room.name} · ` : ""}{scheduleLabel(routine.schedule)}</div>
                </div>
                {room && <BuiButton size="sm" onClick={() => { onOpenRoom(room.id); onClose(); }}>{t("routines.group")}</BuiButton>}
                <BuiButton size="sm" onClick={() => dispatch({ type: "updateRoutine", routineId: routine.id, patch: { enabled: true } })}>{t("routines.resume")}</BuiButton>
                <BuiButton variant="ghost" size="sm" onClick={() => onEdit(routine)}>{t("routines.edit")}</BuiButton>
              </div>
            );
          })}
      </div>
    </BuiModal>
  );
}
