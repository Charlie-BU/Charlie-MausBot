// The conversations each bot and room has pinned, gathered at the top of the Inbox so the person reaches them
// without leaving it: the last-activity label and open-row mark the finished list uses, plus an unpin button that
// dispatches the official action. Nothing here is stored; `task.pinned` is upstream's own field.
import { Pin } from "lucide-react";
import type { Bot, Group } from "@/state/store";
import { t } from "@/lib/i18n";
import {
  crossBotPinnedThreads, PinnedThreadRows,
  type AttentionThread, type OpenThread,
} from "../SidebarBotActivity";
import { threadRecency } from "../SidebarThreadRow";

/** Pinned conversations from every bot and room, most recently active first, so the label beside a row and the
 * order rows sit in agree. Upstream's cross-bot list orders by sidebar position instead. */
export function pinnedThreadRows(bots: readonly Bot[], groups: readonly Group[], queued: Record<string, unknown[]>): AttentionThread[] {
  return crossBotPinnedThreads([...bots], [...groups], queued)
    .sort((a, b) => threadRecency(b.task) - threadRecency(a.task));
}

export function PinnedThreads({ rows, now, current, onOpen, onUnpin }: {
  rows: AttentionThread[];
  /** The clock each row's last-activity label is relative to. */
  now: number;
  /** The conversation the chat window has open, marked like a selected sidebar row. */
  current?: OpenThread;
  onOpen(row: AttentionThread): void;
  onUnpin(row: AttentionThread): void;
}) {
  if (!rows.length) return null;
  return (
    <section data-inbox-pinned aria-label={t("sidebar.pinnedThreads.title")} className="bui-feed-section">
      <h3 className="bui-feed-label"><Pin size={13} aria-hidden />{t("sidebar.pinnedThreads.title")}</h3>
      <PinnedThreadRows entries={rows} now={now} onJump={onOpen} onUnpin={onUnpin} current={current} inbox />
    </section>
  );
}
