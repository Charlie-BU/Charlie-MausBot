import { useMemo } from "react";
import { BuiEmpty, BuiIconButton } from "@/beautiful";
import { Check, CheckCircle2, Circle, Copy, Loader2, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCopyFeedback } from "@/lib/copy-text";
import { runLogText, type TimelineEvent } from "@/lib/taskTimeline";
import { formatTime } from "@/state/store";

const STATUS = {
  running: "inspector.run.running",
  complete: "inspector.run.complete",
  failed: "inspector.run.failed",
  observed: "inspector.run.observed",
  unverified: "inspector.run.unverified",
} as const;

export function RunLog({ events }: { events: TimelineEvent[] }) {
  const recent = useMemo(() => events.slice(-200), [events]);
  const log = useMemo(() => runLogText(recent), [recent]);
  const { state: copyState, copy } = useCopyFeedback(log);
  return (
    <div tabIndex={0} role="region" aria-label={t("inspector.run.title")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="flex items-start gap-3 px-4 py-3">
        <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-bui-muted">{t("inspector.run.hint")}</p>
        {recent.length > 0 && <BuiIconButton
          onClick={copy} label={t("inspector.run.copy")}
          icon={copyState === "copied" ? <Check size={15} /> : <Copy size={15} />}
        />}
      </div>
      {copyState !== "idle" && <p role="status" className={cn("px-4 pb-2 text-[12px]", copyState === "failed" ? "text-bui-danger" : "text-bui-success")}>
        {t(copyState === "copied" ? "inspector.run.copied" : "inspector.run.copyFailed")}
      </p>}
      {events.length > recent.length && <p className="px-4 pb-2 text-[12px] text-bui-muted">{t("inspector.run.recent", { count: recent.length })}</p>}
      {recent.length === 0 ? <BuiEmpty description={t("inspector.run.empty")} /> : (
        <ol aria-label={t("inspector.run.title")} className="px-4 pb-4">
          {recent.map((event) => {
            const Icon = event.state === "failed" ? XCircle : event.state === "complete" ? CheckCircle2 : event.state === "running" ? Loader2 : Circle;
            const label = event.kind === "task" ? t("inspector.run.userInput")
              : event.kind === "screen" ? t("inspector.run.screen")
                : event.kind === "result" ? t("inspector.run.response") : event.label;
            return <li key={event.id} className="border-t border-bui-soft py-3">
              <div className="flex items-start gap-2 text-[13px]">
                <Icon size={14} aria-hidden="true" className={cn("mt-0.5 shrink-0", event.state === "failed" ? "text-bui-danger" : event.state === "running" ? "animate-spin text-bui-link" : "text-bui-muted")} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere] font-medium text-bui-ink">{label}</span>
                <time dateTime={new Date(event.at).toISOString()} className="shrink-0 text-[12px] tabular-nums text-bui-muted">{formatTime(event.at)}</time>
              </div>
              {event.command && <pre className="mt-2 whitespace-pre-wrap break-all rounded-bui-control bg-bui-inset p-2 font-mono text-[12px] leading-relaxed text-bui-ink">{event.command}</pre>}
              {event.kind === "tool" && <p className={cn("mt-1 ps-[22px] text-[12px]", event.state === "failed" ? "text-bui-danger" : "text-bui-muted")}>{t(STATUS[event.state])}</p>}
            </li>;
          })}
        </ol>
      )}
    </div>
  );
}
