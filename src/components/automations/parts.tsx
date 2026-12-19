import { BuiAction } from "@/beautiful";
import { Check, TriangleAlert } from "lucide-react";

import { AUTOMATION_FIX_LABEL, runAwaitingAnswer, type Automation, type AutomationStatus } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import type { useAllAutomationActions } from "./app-actions";

/** A coloured dot for Working and Paused; a warning sign for Needs you; a quiet check for Done. */
export function StatusMark({ status, className }: { status: AutomationStatus; className?: string }) {
  if (status.state === "needs-you") return <TriangleAlert size={15} aria-hidden="true" className={cn("shrink-0 text-bui-warning", className)} />;
  if (status.state === "done") return <Check size={14} aria-hidden="true" className={cn("shrink-0 text-bui-muted", className)} />;
  return <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", status.state === "working" ? "bg-bui-green" : "bg-bui-muted/60", className)} />;
}

/** The one button that fixes what "Needs you" names; a run that waits on the person can also be cancelled. */
export function FixButton({ automation, status, actions, onEdit, className }: {
  automation: Automation;
  status: AutomationStatus;
  actions: ReturnType<typeof useAllAutomationActions>;
  onEdit: () => void;
  className?: string;
}) {
  const { dispatch } = useStore();
  if (status.state !== "needs-you" || !status.fix) return null;
  const fix = status.fix;
  const waiting = fix === "answer" ? runAwaitingAnswer(automation.runs) : undefined;
  const onClick = () => {
    if (fix === "answer") actions.openRun(automation, waiting);
    else if (fix === "sign-in") actions.openRun(automation, automation.runs.find((run) => run.status !== "queued"));
    else if (fix === "usage") dispatch({ type: "toggleAppSettings", open: true, section: "usage" });
    else if (fix === "edit") onEdit();
    else if (fix === "reconnect") dispatch({ type: "togglePlugins", open: true, surface: "apps" });
    else void actions.runNow(automation);
  };
  return (
    <>
      <BuiAction kind="inline" onClick={onClick} disabled={Boolean(actions.busy)} className={cn("shrink-0 rounded-bui-control bg-bui-orange-tint px-2.5 py-1 text-[12px] font-medium text-bui-warning interaction:bg-bui-orange-tint disabled:opacity-50", className)}>
        {t(AUTOMATION_FIX_LABEL[fix])}
      </BuiAction>
      {waiting && (
        <BuiAction kind="inline" data-automation-cancel-run onClick={() => void actions.cancelRun(automation, waiting)} disabled={Boolean(actions.busy)} className={cn("shrink-0 rounded-bui-control px-2.5 py-1 text-[12px] text-bui-muted interaction:bg-bui-hover hover:text-bui-ink disabled:opacity-50", className)}>
          {t("routines.drawer.cancelRun")}
        </BuiAction>
      )}
    </>
  );
}
