import { BuiButton, BuiContextMenu, usePresence } from "@/beautiful";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Archive, BellDot, CheckCheck, ClipboardCopy, Copy, Crown, FolderPlus, Loader2, Pause, Pencil, Pin, PinOff, Play, Trash2, Users } from "lucide-react";
import { isBotHeld, isEveryBotPaused, isPausedHere, setEveryBotPaused, setPaused } from "@/lib/bot-pause";
import { api, useStore, openBot, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import { BotDeleteMenuItem } from "./BotMenuDelete";
import { DemoteDefaultBotItem, HideDefaultBotItem } from "./DefaultBotControls";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { userBotMenu } from "@/lib/own-team-bot";
import { botUnreadThreadIds, markBotRead } from "@/lib/folder-read";
import { ownerMenuLabel, pickOwnerOf } from "./TeamOwner";
import { mayChangeOwner, useTeamPeople } from "@/state/team-people";
import { useShowThreads } from "@/lib/thread-preferences";
import { useMoveToMyCloud } from "./MoveToMyCloud";
import { useMoveToTeam } from "./MoveToTeam";
import type { MenuState } from "./Sidebar";
import { useMayMoveBots } from "./bot-sections";

export function BotContextMenu({
  menu, onClose, onArchive, onDelete, onMoveToSection,
}: {
  menu: MenuState | null;
  onClose: () => void;
  onArchive: (bot: Bot) => void;
  onDelete: (bot: Bot) => void;
  onMoveToSection: (botId: string) => void;
  onNewFolder: (botId: string) => void;
  onNewTaskFolder: (botId: string) => void;
  onRename?: (botId: string) => void;
  /** Simple: "New department…" names a department in the sidebar, with this bot in it. */
  onNewSection?: (botId: string) => void;
}) {
  const presence = usePresence(Boolean(menu), 150);
  const held = useRef(menu);
  if (menu) held.current = menu;
  else if (!presence.mounted) held.current = null;
  const shown = presence.mounted ? (menu ?? held.current) : null;
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const admin = useOwnerOrAdmin();
  const member = admin === false;
  const mayMove = useMayMoveBots();
  const moveToTeam = useMoveToTeam({ blocked: (bot) => (bot.defaultBot ? t("teamMove.blockedDefault", { name: bot.name }) : bot.chiefOfStaff ? t("teamMove.blockedChief") : state.bots.filter((candidate) => !candidate.hidden).length <= 1 ? t("teamMove.blockedLast") : undefined) });
  const moveToCloud = useMoveToMyCloud();
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const bot = shown ? state.bots.find((b) => b.id === shown.botId) : undefined;
  const team = useTeamPeople();
  const latestMenu = useRef(menu);
  useLayoutEffect(() => { latestMenu.current = menu; }, [menu]);
  const readInFlight = useRef(false);
  const [readingBotId, setReadingBotId] = useState<string | null>(null);
  const [readError, setReadError] = useState<{ botId: string; message: string } | null>(null);
  useEffect(() => { setReadError(null); }, [menu?.botId]);
  const readAll = async (owner: Bot) => {
    if (readInFlight.current) return;
    readInFlight.current = true;
    setReadingBotId(owner.id);
    setReadError(null);
    const openedMenu = menu;
    try {
      await markBotRead(owner, api, (updated) => dispatch({ type: "botPatched", bot: updated }));
      if (latestMenu.current === openedMenu) onClose();
    } catch (error) {
      const guidance = t("sidebar.bot.markAllReadFailed");
      setReadError({ botId: owner.id, message: error instanceof Error ? `${guidance} ${error.message}` : guidance });
    } finally {
      readInFlight.current = false;
      setReadingBotId(null);
    }
  };

  if (!bot || !shown) return <>{moveToTeam.dialog}{moveToCloud.dialog}</>;
  const deleting = state.deletingBots[bot.id] === true;
  const engine = state.instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId);
  const canCoordinate = engine?.capabilities?.agentsMcp === true;
  const visibleBotCount = state.bots.filter((candidate) => !candidate.hidden).length;
  const archiveBlocked = Boolean(bot.chiefOfStaff) || visibleBotCount <= 1;
  const archiveHint = bot.chiefOfStaff
    ? t("sidebar.bot.archiveBlockedChief")
    : visibleBotCount <= 1
      ? t("sidebar.bot.archiveBlockedLast")
      : undefined;
  const user = userBotMenu(bot, team?.me?.email), ownEdit = Boolean(team) && user.duplicate;
  const ownDelete = () => !team || !user.delete ? []
    : user.delete === "shared" ? [item(<Trash2 size={15} />, t("common.delete"), undefined, { danger: true, disabled: true, hint: t("sidebar.bot.deleteSharedAdminOnly") })]
      : [<BotDeleteMenuItem key="delete" deleting={deleting} onClick={() => { onClose(); onDelete(bot); }} />];
  const chiefItem = () => item(
    <Crown size={15} className={bot.chiefOfStaff ? "text-bui-brand" : "text-bui-muted"} />,
    bot.chiefOfStaff ? t("sidebar.bot.removeChief") : t("sidebar.bot.makeChief"),
    () => dispatch({ type: "updateBot", botId: bot.id, patch: { chiefOfStaff: !bot.chiefOfStaff } }),
    member ? { disabled: true, hint: t("sidebar.bot.chiefAdminOnly") }
      : { disabled: !bot.chiefOfStaff && !canCoordinate, hint: !bot.chiefOfStaff && !canCoordinate ? t("sidebar.bot.chiefNeedsEngine") : undefined },
  );
  const openForSettings = () => {
    if (state.selectedId === bot.id) dispatch({ type: "select", id: bot.id });
    else openBot(dispatch, bot, showThreads);
  };
  const item = (
    icon: React.ReactNode,
    label: string,
    onClick?: () => void,
    opts?: { danger?: boolean; disabled?: boolean; hint?: string; keepOpen?: boolean },
  ) => (
    <BuiButton
      key={label}
      variant="ghost"
      danger={opts?.danger}
      role="menuitem"
      data-glide-row={opts?.disabled ? undefined : ""}
      disabled={opts?.disabled}
      onClick={() => {
        onClick?.();
        if (!opts?.keepOpen) onClose();
      }}
      title={opts?.hint}
      className={cn(
        "bui-menu-item",
        opts?.danger && "bui-menu-item-danger",
        opts?.disabled && "opacity-45",
      )}
    >
      {icon}
      {label}
    </BuiButton>
  );
  const divider = (key: string) => <div key={key} role="separator" className="bui-menu-divider" />;

  const pausedHere = isPausedHere(state.config, "bot", bot.id), everyBotPaused = isEveryBotPaused(state.config);
  const pause = admin !== true ? null : item(pausedHere ? <Play size={15} className="text-bui-muted" /> : <Pause size={15} className="text-bui-muted" />,
    t(pausedHere ? "pause.resumeBot" : "pause.pauseBot"),
    () => { void setPaused("bot", bot.id, !pausedHere).catch((error: unknown) => dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) })); },
    !pausedHere && isBotHeld(state.config, bot.id) ? { disabled: true, hint: t(everyBotPaused ? "pause.byAll" : "pause.byDepartment") } : undefined);
  const pauseAll = admin !== true ? null : item(everyBotPaused ? <Play size={15} className="text-bui-muted" /> : <Pause size={15} className="text-bui-muted" />,
    t(everyBotPaused ? "pause.resumeAll" : "pause.pauseAll"),
    () => { void setEveryBotPaused(!everyBotPaused).catch((error: unknown) => dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) })); });

  return <>{moveToTeam.dialog}{moveToCloud.dialog}<BuiContextMenu
    anchor={menu ? { x: menu.x, y: menu.y } : null}
    onClose={onClose}
    ariaLabel={t("sidebar.bot.actions", { name: bot.name })}
    minWidth={198}
    closeOnScroll={false}
    closeOnBlur
    dataAttributes={{ "data-bot-menu": "", "data-sidebar": "", "data-look": "menu" }}
    className="max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain"
  >
    {team && mayChangeOwner(bot, team) && item(<Users size={15} className="text-bui-muted" />, ownerMenuLabel(bot, team), () => pickOwnerOf(bot, team, shown))}
    {remoteClient ? [
      mayMove && item(<FolderPlus size={15} className="text-bui-muted" />, t("sidebar.bot.moveToSection"), () => {
        onClose();
        onMoveToSection(bot.id);
      }),
      item(<Pencil size={15} className="text-bui-muted" />, t("sidebar.bot.editProfile"), () => {
        openForSettings();
        if (!state.settingsOpen) dispatch({ type: "toggleSettings", open: true });
      }),
      item(<ClipboardCopy size={15} className="text-bui-muted" />, t("sidebar.copyConversationId"), () => {
        void copyText(bot.threadId);
      }),
    ] : [
      item(
        bot.pinned ? <PinOff size={15} className="text-bui-muted" /> : <Pin size={15} className="text-bui-muted" />,
        bot.pinned ? t("sidebar.bot.unpin") : t("sidebar.bot.pin"),
        () => dispatch({ type: "updateBot", botId: bot.id, patch: { pinned: !bot.pinned } }),
      ),
      team ? null : chiefItem(),
      mayMove && item(<FolderPlus size={15} className="text-bui-muted" />, t("sidebar.bot.moveToSection"), () => {
        onClose();
        onMoveToSection(bot.id);
      }),
      item(<BellDot size={15} className="text-bui-muted" />, t("sidebar.bot.markUnread"), () =>
        dispatch({ type: "markUnread", botId: bot.id }),
      ),
      item(
        readingBotId === bot.id ? <Loader2 size={15} className="animate-spin text-bui-muted" /> : <CheckCheck size={15} className="text-bui-muted" />,
        readingBotId === bot.id ? t("sidebar.bot.markingAllRead") : t("sidebar.bot.markAllRead"),
        () => { void readAll(bot); },
        { disabled: readingBotId !== null || botUnreadThreadIds(bot).length === 0, keepOpen: true },
      ),
      divider("d1"),
      item(<Pencil size={15} className="text-bui-muted" />, t("sidebar.bot.editProfile"), () => {
        openForSettings();
        if (!state.settingsOpen) dispatch({ type: "toggleSettings", open: true });
      }),
      (!member || ownEdit) && item(<Copy size={15} className="text-bui-muted" />, t("sidebar.bot.duplicate"), () =>
        dispatch({ type: "duplicateBot", botId: bot.id }),
      ),
      pause,
      pauseAll,
      divider("d2"),
      item(<ClipboardCopy size={15} className="text-bui-muted" />, t("sidebar.copyConversationId"), () => {
        void copyText(bot.threadId);
      }),
      divider("d3"), ...moveToTeam.items(bot, item), ...moveToCloud.items(bot, item),
      ...(bot.defaultBot ? [<HideDefaultBotItem key="hide" bot={bot} onDone={onClose} />, ...(member ? [] : [<DemoteDefaultBotItem key="demote" bot={bot} onDone={onClose} />])] : member ? ownDelete() : [
        item(<Archive size={15} className="text-bui-muted" />, t("sidebar.bot.archive"), () => onArchive(bot), { disabled: archiveBlocked, hint: archiveHint }),
        <BotDeleteMenuItem key="delete" deleting={deleting} onClick={() => { onClose(); onDelete(bot); }} />,
      ]),
    ]}
    {readError?.botId === bot.id && <p role="alert" className="px-2 py-1.5 text-[12px] text-bui-danger">{readError.message}</p>}
  </BuiContextMenu></>;
}
