import { textPrefix } from "../shared/text-prefix.ts";
import { approvalModeFor } from "../shared/approval-mode.ts";
import type { TaskOpenedBy } from "../shared/wire.ts";
import { newId } from "./contracts.ts";
import type { BotRecord, TaskRecord } from "./store.ts";

export const UNTITLED_THREAD = "New thread";
const TASK_TITLE_MAX = 80;

export function threadTitleFrom(title?: string): string {
  return textPrefix(title?.trim() ?? "", TASK_TITLE_MAX) || UNTITLED_THREAD;
}

export function buildTask(bot: BotRecord, title?: string, projectId?: string, openedBy?: TaskOpenedBy,
  approvalMode?: "ask" | "full", cwd?: string | null): TaskRecord {
  const createdAt = Date.now();
  return {
    threadId: newId(),
    title: threadTitleFrom(title),
    createdAt,
    updatedAt: createdAt,
    ...(cwd !== undefined ? { cwd } : {}),
    ...(projectId ? { projectId } : {}),
    ...(openedBy ? { openedBy: structuredClone(openedBy) } : {}),
    resumeCursors: {},
    approvalMode: approvalMode ?? approvalModeFor(bot),
    autoApprove: approvalMode ? false : Boolean(bot.autoApprove),
    alwaysAllow: approvalMode ? [] : [...(bot.alwaysAllow ?? [])],
    unread: false,
    activity: "idle",
    busy: false,
  };
}
