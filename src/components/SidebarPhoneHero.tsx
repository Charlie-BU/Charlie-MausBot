import { BuiButton } from "@/beautiful";
import { Crown, MoreHorizontal } from "lucide-react";
import { t } from "@/lib/i18n";
import { stateForBot } from "@/lib/mascot";
import type { Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { openBotContextMenu, useVisibleMessages, type MenuState } from "./Sidebar";

/** The phone's home leads with the chief of staff, large and centred, instead of a row. */
export function PhoneHero({ bot, onOpen, onMenu }: { bot: Bot; onOpen: () => void; onMenu: (menu: MenuState) => void }) {
  const visible = useVisibleMessages(bot);
  return (
    <div className="relative mb-2 flex flex-col items-center pb-2 pt-1">
      <BuiButton
        variant="ghost"
        data-sidebar-hero={bot.id}
        data-sidebar-bot-row={bot.id}
        onClick={onOpen}
        onContextMenu={(event) => openBotContextMenu(onMenu, bot.id, event)}
        className="flex h-auto flex-col items-center gap-1.5 rounded-2xl px-6 py-1 font-normal hover:bg-bui-hover"
      >
        <span className="relative flex">
          <BotAvatar bot={bot} state={stateForBot({ ...bot, messages: visible })} size={88} motion="none" motionKey={0} />
          <span className="absolute -bottom-0.5 -right-0.5 flex rounded-full border-2 border-bui-canvas bg-bui-surface p-1 shadow-bui-hairline">
            <Crown size={13} strokeWidth={2.25} className="text-bui-brand" aria-hidden="true" />
          </span>
        </span>
        <span className="text-[17px] font-semibold leading-6 text-bui-ink">{bot.name}</span>
        <span className="text-[13px] leading-4 text-bui-muted">{t("sidebar.bot.chiefOfStaff")}</span>
      </BuiButton>
      <BuiButton
        variant="ghost"
        size="xs"
        data-bot-actions={bot.id}
        aria-label={t("sidebar.bot.actions", { name: bot.name })}
        title={t("sidebar.bot.actions", { name: bot.name })}
        aria-haspopup="menu"
        onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); onMenu({ botId: bot.id, x: rect.left, y: rect.bottom }); }}
        className="absolute start-[calc(50%+32px)] top-1 flex size-8 min-h-0 min-w-0 items-center justify-center rounded-full p-0 text-bui-muted hover:bg-bui-hover hover:text-bui-ink"
      >
        <MoreHorizontal size={16} />
      </BuiButton>
    </div>
  );
}
