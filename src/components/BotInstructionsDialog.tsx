import { BuiButton, BuiModal } from "@/beautiful";
import { BookOpen } from "lucide-react";
import { BotAvatar } from "./Avatar";
import { normalizeState } from "@/lib/mascot";
import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";

export function BotInstructionsDialog({ bot, onClose, open = true }: { bot: Bot; onClose: () => void; open?: boolean }) {
  return (
    <BuiModal open={open} onClose={onClose} width="min(680px, 100%)" closeLabel={t("botIdentity.dialog.close")}
      title={<>
        <BotAvatar bot={bot} state={normalizeState(bot.mascotExpression) ?? "idle"} size={36} motion="none" animated={false} />
        <span className="min-w-0">
          <span className="block text-[12px] font-medium text-bui-muted">{t("botIdentity.dialog.title")}</span>
          <span className="block truncate">{bot.name}</span>
          {bot.title && <span className="block truncate text-[12px] font-normal text-bui-muted">{bot.title}</span>}
        </span>
      </>}
      footer={<>
        <span className="min-w-0 flex-1 text-[12px] text-bui-muted">{t("botIdentity.dialog.contextHelp")}</span>
        <BuiButton onClick={onClose}>{t("common.done")}</BuiButton>
      </>}>
      {bot.description.trim() ? (
        <div dir="auto" className="whitespace-pre-wrap break-words text-[14px] leading-6">{bot.description}</div>
      ) : (
        <div className="py-10 text-center">
          <BookOpen size={22} aria-hidden className="mx-auto text-bui-muted" />
          <p className="mt-3 text-[13px] font-medium">{t("botIdentity.dialog.empty")}</p>
          <p className="mt-1 text-[12px] text-bui-muted">{t("botIdentity.dialog.emptyHelp")}</p>
        </div>
      )}
    </BuiModal>
  );
}
