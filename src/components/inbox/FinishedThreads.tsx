import { BuiListRow } from "@/beautiful";
import { CheckCircle2 } from "lucide-react";
import type { Bot, Group, Task } from "@/state/store";
import { t } from "@/lib/i18n";
import { roomThreadSpeakerId, roomThreadWorking } from "@/lib/room-threads";
import { attentionOwnerName, isOpenThread, type AttentionThread, type OpenThread } from "../SidebarBotActivity";
import { formatUpdatedAt, threadRecency, threadUpdatedLabel } from "../SidebarThreadRow";

export const FINISHED_LIMIT = 10;

/** A finished conversation, a bot's or a room's, opened the way the Inbox's active list opens it. */
export type FinishedThread = AttentionThread;

/** A thread that never moved is an empty "New thread" unless it was opened from a message or was read. */
function everStarted(task: { createdAt?: number; updatedAt?: number; origin?: unknown; lastReadMessageId?: string }): boolean {
  return (task.updatedAt ?? 0) > (task.createdAt ?? 0) || task.origin !== undefined || task.lastReadMessageId !== undefined;
}

/** Finished, already-read conversations, newest first: idle, nothing unread, not archived, bot threads and rooms. */
export function finishedThreads(bots: readonly Bot[], groups: readonly Group[] = [], queued: Record<string, unknown[]> = {},
  limit = FINISHED_LIMIT, readThreads?: ReadonlySet<string>, exclude?: ReadonlySet<string>): FinishedThread[] {
  const found: Array<FinishedThread & { at: number }> = [];
  for (const bot of bots) {
    if (bot.hidden) continue;
    for (const task of bot.tasks ?? []) {
      if (exclude?.has(task.threadId)) continue;
      if ((task.unread && !readThreads?.has(task.threadId)) || task.busy || task.routineRunId || task.archivedAt) continue;
      if (!everStarted(task)) continue;
      if (task.activity === "working" || task.activity === "waiting-on-you" || task.waitingForTeammates === true) continue;
      if (queued[task.threadId]?.length) continue;
      found.push({ kind: "bot", botId: bot.id, botName: bot.name, task: { ...task, queued: false }, at: threadRecency(task) });
    }
  }
  for (const group of groups) {
    if (group.dm) continue;
    for (const task of group.tasks ?? []) {
      if (exclude?.has(task.threadId)) continue;
      const mainThread = task.threadId === group.threadId;
      const unread = task.unread ?? (mainThread && group.unread);
      if ((unread && !readThreads?.has(task.threadId)) || task.archivedAt) continue;
      if (roomThreadWorking(group, task.threadId)) continue;
      if (!everStarted({ ...task, lastReadMessageId: task.lastReadMessageId ?? (mainThread ? group.lastReadMessageId : undefined) })) continue;
      const speaker = roomThreadSpeakerId(group, task.threadId);
      const waiting = Boolean(speaker) && bots.find((bot) => bot.id === speaker)?.activity === "waiting-on-you";
      if (waiting || task.activity === "waiting-on-you") continue;
      if (queued[task.threadId]?.length) continue;
      found.push({ kind: "group", groupId: group.id, groupName: group.name, groupThreadId: group.threadId,
        task: { ...task, queued: false } as Task & { queued: boolean }, at: threadRecency(task) });
    }
  }
  return found.sort((a, b) => b.at - a.at).slice(0, limit).map(({ at: _at, ...row }) => row);
}

export function FinishedThreads({ rows, now, current, onOpen }: {
  rows: AttentionThread[];
  /** The clock the row's last-activity label is relative to. */
  now: number;
  /** The conversation the chat window has open, marked like a selected sidebar row. */
  current?: OpenThread;
  onOpen(row: FinishedThread): void;
}) {
  if (!rows.length) return null;
  return (
    <section data-inbox-finished aria-label={t("inbox.settled.title")} className="bui-feed-section">
      <h3 className="bui-feed-label">{t("inbox.settled.title")}</h3>
      {rows.map((row) => {
        const name = attentionOwnerName(row);
        const at = threadRecency(row.task);
        const label = t("attention.item", { title: row.task.title, name, status: t("inbox.settled.read") });
        const open = isOpenThread(row, current);
        return (
          <BuiListRow key={`${row.kind}-${row.kind === "bot" ? row.botId : row.groupId}-${row.task.threadId}`}
            aria-label={label} tooltip={label} data-hint-truncated="" aria-current={open ? "page" : undefined}
            data-open-thread={open || undefined} onClick={() => onOpen(row)} className="bui-thread"
            leading={<CheckCircle2 size={16} aria-hidden className="bui-muted" />}
            title={row.task.title} description={<>{name} · {t("inbox.settled.read")} · <time data-finished-when
              dateTime={new Date(at).toISOString()} data-bui-hint={formatUpdatedAt(at)}>{threadUpdatedLabel(at, now)}</time></>} />
        );
      })}
    </section>
  );
}
