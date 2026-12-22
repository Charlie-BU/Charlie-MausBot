import { UserPlus, Users } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { Task } from "@/state/store";
import { useOptionalStoreRef } from "@/state/store-ref";
import { openConversationDialog, shareChoices } from "./conversation-share";

/** "Share with the team" and "Share with…" in a conversation's row menu, for the person it is private to. */
export function ShareRowItems({ botId, task, onPicked }: { botId: string; task: Pick<Task, "threadId" | "private" | "shared" | "sharedWith" | "sharedChat">; onPicked: () => void }) {
  const state = useOptionalStoreRef()?.state();
  const bot = state?.bots.find((candidate) => candidate.id === botId);
  const choices = bot ? shareChoices(bot, task, Boolean(state?.config?.team)) : { team: false, person: false };
  const open = (kind: "team" | "person") => { onPicked(); openConversationDialog({ kind, botId, threadId: task.threadId }); };
  return <>
    {choices.team && <BuiButton variant="ghost" role="menuitem" data-glide-row="" data-share-conversation="team" onClick={() => open("team")} className="bui-menu-item"><Users size={15} className="shrink-0 text-bui-muted" />{t("conversationShare.withTeam")}</BuiButton>}
    {choices.person && <BuiButton variant="ghost" role="menuitem" data-glide-row="" data-share-conversation="person" onClick={() => open("person")} className="bui-menu-item"><UserPlus size={15} className="shrink-0 text-bui-muted" />{t("conversationShare.withPerson")}</BuiButton>}
  </>;
}
