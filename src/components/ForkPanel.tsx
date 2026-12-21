import { BuiButton } from "@/beautiful";
import { useHeldMenuMotion } from "./MenuMotion";
import { X } from "lucide-react";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { GroupView } from "./GroupView";

export function ForkPanel() {
  const { state, dispatch } = useStore();
  const motion = useHeldMenuMotion(state.forkPanel);
  const panel = motion.value;
  if (!motion.shown || !panel) return null;
  const group = state.groups.find((candidate) => candidate.id === panel.ownerId);
  const groupTask = group?.tasks?.find((candidate) => candidate.threadId === panel.threadId);
  const openedGroup = group && groupTask ? { ...group, threadId: panel.threadId, messages: panel.messages, hasMore: false,
    working: groupTask.working ?? false, busyBotId: groupTask.busyBotId ?? null,
    turnStartedAt: null, pinnedCwd: groupTask.pinnedCwd, pinnedMessageId: groupTask.pinnedMessageId } : null;

  return (
    <aside data-drawer-motion={motion.closing ? "out" : "in"} {...motion.exitProps} aria-label={t("chat.forkPanel")} className="[--drawer-width:clamp(360px,48vw,640px)] relative flex h-full w-[min(48vw,640px)] min-w-[360px] flex-col border-s border-dashed border-bui-line bg-bui-page">
      <div className="flex items-center justify-between border-b border-dashed border-bui-line px-4 py-2 text-sm font-medium text-bui-ink">
        <span className="truncate">{groupTask?.title ?? t("chat.forkPanel")}</span>
        <BuiButton variant="ghost" size="xs" aria-label={t("chat.closeForkPanel")} icon={<X size={16} />}
          onClick={() => dispatch({ type: "closeForkPanel" })} />
      </div>
      <div className="min-h-0 flex-1">
        {panel.loading ? <p className="p-4 text-sm text-bui-muted">{t("chat.loadingFork")}</p>
          : panel.loadFailed ? <div className="flex items-center gap-3 p-4 text-sm text-bui-muted">
            <span>{t("chat.forkUnavailable")}</span>
            <BuiButton size="xs"
              onClick={() => dispatch({ type: "openForkPanel", kind: panel.kind, ownerId: panel.ownerId, threadId: panel.threadId })}>
              {t("chat.retry")}
            </BuiButton>
          </div>
          : openedGroup ? <GroupView key={panel.threadId} group={openedGroup} inForkPanel />
              : <p className="p-4 text-sm text-bui-muted">{t("chat.forkUnavailable")}</p>}
      </div>
    </aside>
  );
}
