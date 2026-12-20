import { useState } from "react";
import { AlertTriangle, AtSign, Bell, CheckCircle2, CircleHelp, HandHelping, Info, KeyRound, LogIn, Newspaper, Pin, RotateCcw, Wallet, type LucideIcon } from "lucide-react";
import { api, useStore, openThread, type Action } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { setNotificationTrayPinned } from "@/lib/notification-preferences";
import { useShowThreads } from "@/lib/thread-preferences";
import type { LocaleKey } from "@/locales";
import { BotAvatar, type BotAvatarProps } from "./Avatar";
import { threadUpdatedLabel } from "./SidebarThreadRow";
import type { NotificationLogEntry, NotifyKind } from "../../shared/notification";
import { plainPreviewText } from "../../shared/plain-preview";
import { BuiBadge, BuiButton, BuiEmpty, BuiIconButton, BuiListRow, BuiSelect, GlideMenu, type BadgeTone, useBuiScope } from "@/beautiful";
import { RightSidePanel, RightSidePanelHeader, useRightSidePanelEscape, useSidePanelFocus } from "./RightSidePanel";
import { useSharedClock } from "@/lib/shared-clock";

const KIND_LOOK: Record<NotifyKind, { Icon: LucideIcon; tone: BadgeTone; status: LocaleKey }> = {
  done: { Icon: CheckCircle2, tone: "green", status: "notifications.status.done" },
  "delegation-settled": { Icon: CheckCircle2, tone: "green", status: "notifications.status.done" },
  approval: { Icon: HandHelping, tone: "orange", status: "notifications.status.approval" },
  question: { Icon: CircleHelp, tone: "orange", status: "notifications.status.question" },
  "sign-in": { Icon: LogIn, tone: "orange", status: "notifications.status.signIn" },
  secret: { Icon: KeyRound, tone: "orange", status: "notifications.status.secret" },
  mention: { Icon: AtSign, tone: "brand", status: "notifications.status.mention" },
  incident: { Icon: AlertTriangle, tone: "red", status: "notifications.status.problem" },
  "turn-failed": { Icon: AlertTriangle, tone: "red", status: "notifications.status.failed" },
  "routine-failed": { Icon: AlertTriangle, tone: "red", status: "notifications.status.failed" },
  "routine-deferred": { Icon: RotateCcw, tone: "brand", status: "notifications.status.deferred" },
  spend: { Icon: Wallet, tone: "brand", status: "notifications.status.spend" },
  brief: { Icon: Newspaper, tone: "brand", status: "notifications.status.brief" },
  followup: { Icon: Bell, tone: "brand", status: "notifications.status.followup" },
  wait: { Icon: CheckCircle2, tone: "green", status: "notifications.status.done" },
  notice: { Icon: Info, tone: "brand", status: "notifications.status.notice" },
};

interface TitledThread { threadId: string; title: string }
interface ThreadLookupState {
  bots: Array<{ id: string; threadId: string; tasks?: TitledThread[] }>;
  groups: Array<{ threadId: string; name: string; tasks?: TitledThread[] }>;
}

export function notificationBotForAvatar<T extends { id: string }>(entry: { botId: string }, bots: T[]): T | null {
  return bots.find((bot) => bot.id === entry.botId) ?? null;
}

/** Null for an unknown or deleted thread, so the row falls back to the stored title. */
export function notificationThreadName(entry: { botId: string; threadId: string }, state: ThreadLookupState): string | null {
  const group = state.groups.find(
    (candidate) => candidate.threadId === entry.threadId || (candidate.tasks ?? []).some((task) => task.threadId === entry.threadId),
  );
  if (group) {
    const task = (group.tasks ?? []).find((candidate) => candidate.threadId === entry.threadId);
    return task?.title || group.name || null;
  }
  const bot = state.bots.find((candidate) => candidate.threadId === entry.threadId || candidate.tasks?.some((task) => task.threadId === entry.threadId));
  const task = bot?.tasks?.find((candidate) => candidate.threadId === entry.threadId);
  return task?.title || null;
}

export const ALL_BOTS = "all";

export function notificationBots(entries: Array<{ botId: string; botName: string }>): Array<{ id: string; name: string }> {
  const seen = new Map<string, string>();
  for (const entry of entries) if (!seen.has(entry.botId)) seen.set(entry.botId, entry.botName);
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export function filterNotifications<T extends { botId: string }>(entries: T[], botId: string): T[] {
  return botId === ALL_BOTS ? entries : entries.filter((entry) => entry.botId === botId);
}

/** `bar` is the top bar's button class, which also selects the top-bar layout. */
export function NotificationBell({ bar }: { bar?: string }) {
  const { state, dispatch } = useStore();
  const unread = state.notifications.reduce((count, n) => count + (n.read ? 0 : 1), 0);
  const scope = useBuiScope(cn("bui-bell relative", bar ? "is-bar" : "size-8", bar));
  return (
    <BuiIconButton {...scope} data-notification-bell
      label={unread > 0 ? t("notifications.railUnread", { count: unread }) : t("notifications.title")}
      title={t("notifications.title")} aria-pressed={state.notificationsOpen}
      onClick={() => dispatch({ type: "toggleNotifications" })}
      icon={<>
        <Bell size={bar ? 15 : 16} strokeWidth={1.75} aria-hidden />
        {unread > 0 && <span aria-hidden className="bui-bell-count">{unread > 99 ? "99+" : unread}</span>}
      </>} />
  );
}

/** The bell on the window's right edge, for windows without the top bar (a browser, or the frame turned off). */
export function NotificationRail() {
  const { state } = useStore();
  const scope = useBuiScope("bui-notification-rail max-md:hidden");
  if (state.notificationsOpen) return null;
  return (
    <aside {...scope} aria-label={t("notifications.title")}>
      <NotificationBell />
    </aside>
  );
}

type Dispatch = (action: Action) => void;
const pendingReads = new WeakMap<Dispatch, Map<string, Promise<void>>>();

/** Coalesce repeated clicks through the optimistic update and any server resync, even if the tray reopens. */
export function postNotificationRead(path: string, dispatch: Dispatch, optimistic?: Action): Promise<void> {
  const pending = pendingReads.get(dispatch) ?? new Map<string, Promise<void>>();
  const existing = pending.get(path);
  if (existing) return existing;
  pendingReads.set(dispatch, pending);
  if (optimistic) dispatch(optimistic);
  const request = persistRead(path, dispatch).finally(() => pending.delete(path));
  pending.set(path, request);
  return request;
}

async function persistRead(path: string, dispatch: Dispatch): Promise<void> {
  try {
    await api(path, { method: "POST" });
    return;
  } catch {
    // The resync below shows what the server kept.
  }
  try {
    const { notifications } = await api<{ notifications?: unknown }>("/api/notifications");
    if (Array.isArray(notifications)) dispatch({ type: "notificationsHydrated", notifications });
  } catch {
    // Offline: the next hydration corrects the badge.
  }
}

export function NotificationsPanel({ closing = false }: { closing?: boolean } = {}) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const now = useSharedClock(30_000);
  const [botFilter, setBotFilter] = useState(ALL_BOTS);
  const bots = notificationBots(state.notifications);
  const activeFilter = botFilter === ALL_BOTS || bots.some((bot) => bot.id === botFilter) ? botFilter : ALL_BOTS;
  const visible = filterNotifications(state.notifications, activeFilter);
  const unreadCount = state.notifications.reduce((count, n) => count + (n.read ? 0 : 1), 0);

  const close = () => dispatch({ type: "toggleNotifications", open: false });
  const panel = useSidePanelFocus(!closing && state.notificationsOpen, "[data-notification-bell]");
  useRightSidePanelEscape("notifications", !closing && state.notificationsOpen, close);

  const openRow = (entry: NotificationLogEntry) => {
    if (!entry.read) {
      void postNotificationRead(`/api/notifications/${entry.id}/read`, dispatch, { type: "notificationRead", id: entry.id });
    }
    openThread(dispatch, { botId: entry.botId, threadId: entry.threadId }, state, showThreads);
    if (!state.notificationsPinned) close();
  };

  const togglePinned = () => {
    const pinned = !state.notificationsPinned;
    dispatch({ type: "toggleNotificationsPinned", pinned });
    setNotificationTrayPinned(pinned);
  };

  const markAllRead = () => {
    void postNotificationRead("/api/notifications/read-all", dispatch, { type: "notificationsMarkAllRead" });
  };

  return (
    <RightSidePanel ref={panel} data-drawer-motion={closing ? "out" : "in"} inert={closing} aria-hidden={closing || undefined}
      data-right-side-panel="notifications" aria-label={t("notifications.title")}
      className="bui-feed bui-notifications [--drawer-width:300px] w-[300px] max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30">
      <RightSidePanelHeader className="bui-feed-head" label={t("notifications.close")} onClose={close}>
        <h2 className="bui-feed-title" tabIndex={-1} data-autofocus="">
          <Bell size={16} aria-hidden /><span>{t("notifications.title")}</span>
          {unreadCount > 0 && <BuiBadge aria-label={t("notifications.unread", { count: unreadCount })}>{unreadCount}</BuiBadge>}
        </h2>
        <BuiIconButton label={t(state.notificationsPinned ? "notifications.unpin" : "notifications.pin")}
          aria-pressed={state.notificationsPinned} onClick={togglePinned} icon={<Pin size={15} aria-hidden />} />
      </RightSidePanelHeader>
      <div className="bui-feed-search">
        <BuiSelect aria-label={t("notifications.filter")} value={activeFilter} onChange={setBotFilter}
          style={{ width: "100%" }} options={[{ value: ALL_BOTS, label: t("notifications.allBots") },
            ...bots.map((bot) => ({ value: bot.id, label: bot.name }))]} />
        <BuiButton size="xs" variant="ghost" disabled={!unreadCount} onClick={markAllRead}>{t("notifications.markAllRead")}</BuiButton>
      </div>
      <GlideMenu className="bui-feed-scroll bui-scroll">
        {visible.length === 0 && (
          <BuiEmpty role="status" className="text-[13px]" description={t(state.notifications.length === 0 ? "notifications.empty" : "notifications.emptyForBot")} />
        )}
        {visible.map((entry) => (
          <NotificationRow key={entry.id} entry={entry} title={entry.title} now={now} bot={notificationBotForAvatar(entry, state.bots)}
            threadName={notificationThreadName(entry, state)} onOpen={() => openRow(entry)} />
        ))}
      </GlideMenu>
      <footer className="bui-meta">{t("notifications.retention")}</footer>
    </RightSidePanel>
  );
}

function NotificationRow({ entry, title, now, bot, threadName, onOpen }: { entry: NotificationLogEntry; title: string; now: number; bot: BotAvatarProps["bot"] | null; threadName: string | null; onOpen: () => void }) {
  const { Icon, tone, status } = KIND_LOOK[entry.kind] ?? KIND_LOOK.done;
  return (
    <BuiListRow className="bui-notification" tooltip={title} onClick={onOpen} data-unread={!entry.read || undefined}
      leading={<span className="bui-notification-face" aria-hidden>
        {bot ? <BotAvatar bot={bot} state="happy" size={22} animated={false} /> : <Icon size={16} />}
        {!entry.read && <span className="bui-unread" />}
      </span>}
      title={threadName ? <>{entry.botName} · {threadName}</> : title}
      description={<>
        {entry.body && <span className="bui-notification-body" dir="auto">{plainPreviewText(entry.body)}</span>}
        <span className="bui-notification-status">
          <BuiBadge tone={tone}>{t(status)}</BuiBadge>
          <span className="bui-mail-time">{threadUpdatedLabel(entry.at, now)}</span>
        </span>
      </>} />
  );
}
