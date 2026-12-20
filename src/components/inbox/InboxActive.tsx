import { useMemo } from "react";
import { BuiIconButton } from "@/beautiful";
import { Pin, PinOff } from "lucide-react";
import type { InboxView } from "../../../shared/inbox";
import { t } from "@/lib/i18n";
import { useStore, type AppState } from "@/state/store";
import { useTeamPeople } from "@/state/team-people";
import { AttentionThreadRows, crossBotAttentionThreads, type AttentionThread, type OpenThread } from "../SidebarBotActivity";
import { NeedsYouLine } from "../TeamOwner";
import { setAttentionPinned, useAttentionPinned } from "./attention-pinned";
import { closeInbox } from "@/state/inbox";
import { inboxFixes, waitingCount } from "./inbox-view";

/** The conversations this list shows: the work in progress — at work, waiting on a teammate or on the person, or
 * finished but still unread. A conversation the person has read leaves for the finished list below, so the two lists
 * never show the same thread. */
export function inboxAttentionEntries(state: Pick<AppState, "bots" | "pendingQueued" | "groups">, view: InboxView | null): AttentionThread[] {
  const rows = view?.rows ?? [];
  const asked = new Set(rows.filter((row) => row.tab === "needs-you").map((row) => row.origin?.threadId));
  const read = readNewsThreads(view);
  const atWork = (task: { busy?: boolean; activity?: string; queued?: boolean }) => task.busy === true || task.activity === "working" || task.queued === true;
  // A conversation counts as read once the person opened it, or read the news line that stands for it.
  const inProgress = (task: AttentionThread["task"]) => atWork(task) || task.activity === "waiting-on-you" || task.waitingForTeammates === true
    || (task.unread === true && !read.has(task.threadId));
  return crossBotAttentionThreads(state.bots, state.pendingQueued, undefined, state.groups)
    .filter((entry) => !asked.has(entry.task.threadId) && inProgress(entry.task));
}

/** The conversation the chat window has open, if it shows one: a bot's current thread, or the room's. */
export function inboxOpenThread(state: Pick<AppState, "activeView" | "selectedId" | "bots" | "groups">): OpenThread | undefined {
  if (state.activeView !== "chat") return undefined;
  const bot = state.bots.find((one) => one.id === state.selectedId);
  if (bot) return { kind: "bot", botId: bot.id, threadId: bot.threadId };
  const group = state.groups.find((one) => one.id === state.selectedId);
  return group ? { kind: "group", groupId: group.id, threadId: group.threadId } : undefined;
}

/** The conversations whose news lines have all been read: reading in the Inbox counts as reading them. Finished work
 * the person has read moves to the Done line, and still counts. */
export function readNewsThreads(view: InboxView | null): Set<string> {
  const read = new Set<string>();
  const unread = new Set<string>();
  for (const row of view?.rows ?? []) {
    const threadId = row.origin?.threadId;
    if (!threadId || !(row.tab === "info" || (row.tab === "done" && row.kind === "result"))) continue;
    (row.unread ? unread : read).add(threadId);
  }
  for (const threadId of unread) read.delete(threadId);
  return read;
}

/** How many of those conversations still wait to be read: only news with no unread line of its own in the list, so a
 * conversation the line count already covers is never counted twice. */
export function unreadConversations(entries: readonly AttentionThread[], view?: InboxView | null): number {
  const lined = new Set<string>();
  for (const row of view?.rows ?? []) if (row.tab === "info" && row.unread && row.origin?.threadId) lined.add(row.origin.threadId);
  return entries.filter((entry) => entry.task.unread === true && !lined.has(entry.task.threadId)).length;
}

export function useInboxActivity(view: InboxView | null) {
  const { state: { bots, groups, pendingQueued } } = useStore();
  const team = useTeamPeople();
  return useMemo(() => {
    const entries = inboxAttentionEntries({ bots, groups, pendingQueued }, view);
    const fixes = inboxFixes(team?.needsYou, view);
    const count = waitingCount(view) + fixes.length + unreadConversations(entries, view);
    return { entries, fixes, count };
  }, [bots, groups, pendingQueued, team?.needsYou, view]);
}

export function InboxActive({ entries, fixes, searching, current, onJump }: {
  entries: AttentionThread[];
  fixes: ReturnType<typeof inboxFixes>;
  searching: boolean;
  current?: OpenThread;
  onJump(entry: AttentionThread): void;
}) {
  const pinned = useAttentionPinned();
  return (
    <>
      {fixes.length > 0 && (
        <section data-inbox-fixes className="bui-feed-section">
          {fixes.map((item) => <NeedsYouLine inbox key={`${item.kind}:${item.id}`} item={item} onOpened={closeInbox} />)}
        </section>
      )}
      {(entries.length > 0 || (pinned && !searching)) && (
        <section data-inbox-active aria-label={t("attention.title")} className="bui-feed-section">
          <div className="bui-feed-label">
            <h3>{t("attention.title")}</h3>
            <BuiIconButton size="xs" data-inbox-pin onClick={() => setAttentionPinned(!pinned)}
              label={t(pinned ? "attention.unpin" : "attention.pin")} aria-pressed={pinned}
              icon={pinned ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />} />
          </div>
          <AttentionThreadRows inset entries={entries} unreadDot current={current} onJump={onJump} />
        </section>
      )}
    </>
  );
}
