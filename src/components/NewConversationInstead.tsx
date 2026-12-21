import { Eye } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AskToChat } from "./bot-access/AskToChat";

/** In place of the composer where this person may not write: a Cloud guest in someone else's conversation, or a team
 * bot they can only view. */
export function NewConversationInstead({ bot, room = false, onNew }: { bot?: Pick<Bot, "id" | "name" | "yourAccess" | "createdBy" | "reportsTo" | "defaultBot">; room?: boolean; onNew: () => void }) {
  if (bot?.yourAccess === "view") {
    return (
      <div className="pointer-events-auto mx-5 mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-bui-surface px-4 py-3 shadow-bui-card" data-testid="view-only-composer">
        <div className="flex min-w-0 max-w-full flex-auto items-start gap-3">
          <Eye size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-bui-muted" />
          <p className="min-w-0 [overflow-wrap:anywhere] text-[13px] text-bui-muted">{t(room ? "botAccess.viewOnlyRoom" : "botAccess.viewOnly", { bot: bot.name })}</p>
        </div>
        <AskToChat bot={bot} />
      </div>
    );
  }
  return (
    <div className="pointer-events-auto mx-5 mb-4 flex items-center justify-between gap-3 rounded-2xl bg-bui-surface px-4 py-3 shadow-bui-card" data-testid="cloud-guest-composer">
      <p className="text-[13px] text-bui-muted">{t("chat.cloudGuest.notYours")}</p>
      <BuiButton variant="primary" size="sm" onClick={onNew} className="shrink-0">
        {t("chat.cloudGuest.newConversation")}
      </BuiButton>
    </div>
  );
}
