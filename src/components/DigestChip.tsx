import { useId, useState } from "react";
import { ChevronRight, ClipboardList } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { ACTION_ICON } from "./MessageActions";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { formatDuration } from "@/lib/usage-trace";
import type { Message } from "@/state/store";
import { traceRootId } from "../../shared/usage-trace";
import { EXCERPT_SUMMARY_HEADER } from "../../shared/wire";
import { TraceDialog } from "./usage/TraceView";

const WORK_KEY: Record<"noFiles" | "oneFile" | "files", Record<"oneTool" | "tools", LocaleKey>> = {
  noFiles: { oneTool: "chat.digestChipNoFilesOne", tools: "chat.digestChipNoFiles" },
  oneFile: { oneTool: "chat.digestChipOneEach", tools: "chat.digestChipOneFile" },
  files: { oneTool: "chat.digestChipOneTool", tools: "chat.digestChip" },
};
const one = (count: number | string) => String(count) === "1";

export function DigestChip({ message, inline = false }: { message: Message; inline?: boolean }) {
  const [tracing, setTracing] = useState(false);
  const digest = message.digest;
  if (!digest) return null;
  const files = digest.files ? digest.files.changed.length + digest.files.added.length + digest.files.deleted.length + (digest.files.truncated ?? 0) : null;
  const worked = digest.tools.length || digest.toolCalls || digest.toolsDropped || files || digest.memory.length || digest.memoryDropped;
  const tools = digest.toolCalls ?? `${digest.tools.reduce((n, tool) => n + tool.count, 0)}${digest.toolsDropped ? "+" : ""}`;
  const label = [
    digest.durationMs > 0 ? t("trace.workedFor", { duration: formatDuration(digest.durationMs) }) : null,
    worked ? t(WORK_KEY[files === null ? "noFiles" : one(files) ? "oneFile" : "files"][one(tools) ? "oneTool" : "tools"], { tools, files: files ?? 0 }) : null,
  ].filter(Boolean).join(" · ");
  if (!label) return null;
  return (
    <div className="flex justify-start" data-testid="digest-chip">
      <span
        title={message.text ?? t("chat.digestTitle")}
        className={inline
          ? "flex min-w-0 items-center gap-1 text-[14px] text-bui-faint"
          : "inline-flex min-h-[22px] max-w-[min(520px,100%)] items-center gap-1.5 rounded-full bg-bui-surface px-2.5 py-1 text-[12px] font-medium leading-4 text-bui-muted shadow-bui-hairline"}
      >
        <ClipboardList {...(inline ? ACTION_ICON : { size: 12 })} className="shrink-0" />
        <span className="truncate">{label}</span>
        {inline && <span aria-hidden="true">·</span>}
        <BuiButton variant="text" onClick={() => setTracing(true)} className={inline
          ? "h-auto min-h-7 shrink-0 whitespace-nowrap p-0 font-normal text-bui-faint shadow-none hover:text-bui-ink hover:underline focus-visible:outline-bui-brand"
          : "h-auto shrink-0 p-0 text-[12px] font-medium text-bui-link shadow-none hover:underline"} data-testid="view-trace">
          {t("trace.view")}
        </BuiButton>
      </span>
      <TraceDialog open={tracing} id={traceRootId(digest.threadId, digest.turnId)} at={digest.at} onClose={() => setTracing(false)} />
    </div>
  );
}

export function CompactionChip({ message, onNewChat }: { message: Message; onNewChat?: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  if (message.compaction?.fresh) {
    return (
      <div role="separator" data-testid="fresh-start-divider" className="flex w-full items-center gap-3 py-1.5 text-[12px] text-bui-muted">
        <span aria-hidden="true" className="h-px flex-1 border-t border-dashed border-bui-line" />
        <span className="rounded-full bg-bui-inset px-3 py-0.5 text-center shadow-bui-hairline">
          <span className="font-medium text-bui-ink">{t("chat.startFresh.divider")}</span> · {t("chat.startFresh.dividerHint")}
        </span>
        <span aria-hidden="true" className="h-px flex-1 border-t border-dashed border-bui-line" />
      </div>
    );
  }
  const excerpts = message.compaction?.summary.startsWith(EXCERPT_SUMMARY_HEADER);
  const chip = message.compaction ? (
    <div
      className={cn(
        "rounded-bui-card text-[12px] text-bui-muted transition-colors",
        expanded
          ? "w-[min(560px,100%)] bg-bui-surface px-3.5 py-2.5 shadow-bui-card"
          : "w-fit max-w-[min(560px,100%)] bg-bui-inset/80 px-3 py-1.5 shadow-bui-hairline hover:bg-bui-hover",
      )}
      data-testid="compaction-chip"
    >
      <BuiButton variant="text" onClick={() => setExpanded(value => !value)} aria-controls={bodyId} aria-expanded={expanded}
        className="flex h-auto w-full cursor-pointer items-center justify-start gap-1.5 whitespace-normal p-0 text-start text-[12px] font-medium text-bui-muted shadow-none hover:text-bui-ink hover:no-underline focus-visible:outline-bui-brand">
        <ChevronRight size={13} aria-hidden="true" className={cn("compaction-motion shrink-0 text-bui-faint", expanded && "rotate-90")} />
        <span>{t(excerpts ? "chat.compactionExcerptTitle" : "chat.compactionTitle")}</span>
      </BuiButton>
      <div id={bodyId} inert={!expanded} aria-hidden={!expanded || undefined}
        className={cn("compaction-motion grid", expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
        <div className="min-h-0 min-w-0 overflow-clip">
          <div className="mt-2 border-t border-dashed border-bui-line pt-2">
            <p className="text-bui-muted">{t(excerpts ? "chat.compactionExcerptHint" : "chat.compactionHint")}</p>
            <p className="mt-2 whitespace-pre-wrap break-words rounded-bui-control bg-bui-inset p-2.5 leading-relaxed text-bui-ink shadow-bui-hairline">{message.compaction.summary}</p>
          </div>
        </div>
      </div>
    </div>
  ) : message.engineCompaction ? (
    <div className="w-fit max-w-[min(560px,100%)] rounded-bui-card bg-bui-surface px-3.5 py-2.5 text-[12px] text-bui-muted shadow-bui-card" data-testid="engine-compaction-chip">
      <p className="font-medium text-bui-ink">{t("chat.engineCompactionTitle")}</p>
      <p className="mt-1">{t("chat.engineCompactionHint")}</p>
    </div>
  ) : null;
  if (!chip || !onNewChat) return chip;
  return (
    <div>
      {chip}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 px-1 text-[12px] text-bui-muted" data-testid="new-chat-hint">
        {t("chat.newChatHint")}
        <BuiButton variant="link" size="xs" onClick={onNewChat} className="h-auto p-0 text-[12px] font-medium text-bui-link">{t("chat.newChatHintButton")}</BuiButton>
      </p>
    </div>
  );
}
