import { useEffect, useRef, useState } from "react";
import { BuiButton } from "@/beautiful";
import { Check, TriangleAlert } from "lucide-react";

import { AUTOMATION_FIX_LABEL, runAwaitingAnswer, type Automation, type AutomationStatus } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { RoutineRun } from "@/lib/routines";
import { currentInbox, currentInboxPanel, openInbox, readInboxRow, refreshInbox, useInboxSupport } from "@/state/inbox";
import { useStore } from "@/state/store";
import type { useAllAutomationActions } from "./app-actions";

/** A coloured dot for Working and Paused; a warning sign for Needs you; a quiet check for Done. */
export function StatusMark({ status, className }: { status: AutomationStatus; className?: string }) {
  if (status.state === "needs-you") return <TriangleAlert size={15} aria-hidden="true" className={cn("shrink-0 text-bui-warning", className)} />;
  if (status.state === "done") return <Check size={14} aria-hidden="true" className={cn("shrink-0 text-bui-muted", className)} />;
  return <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", status.state === "working" ? "bg-bui-green" : "bg-bui-muted/60", className)} />;
}

// The run can arrive before its ask. Never substitute a different approval from the same conversation.
function useRunAnswer(run: (RoutineRun & { asked?: { requestId?: string } }) | undefined) {
  const support = useInboxSupport();
  const requestId = run?.asked?.requestId;
  const attempt = useRef(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(false);
    return () => { attempt.current++; };
  }, [run?.id, requestId]);

  const answer = async (openThread: () => void) => {
    if (!run || !requestId || support === "no") return openThread();
    const find = () => currentInbox()?.rows.find(row => row.tab === "needs-you" && row.kind === "ask"
      && row.card?.requestId === requestId && (row.origin?.botId ?? row.from.botId) === run.botId);
    let row = find();
    if (!row) {
      const token = ++attempt.current;
      const previous = currentInboxPanel();
      setLoading(true);
      await refreshInbox();
      if (attempt.current !== token) return;
      setLoading(false);
      if (currentInboxPanel() !== previous) return;
      row = find();
    }
    if (!row) return openThread();
    readInboxRow(row);
    openInbox({ reading: row.id });
  };
  const abandon = () => {
    attempt.current++;
    setLoading(false);
  };
  return { answer, loading, abandon };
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
  const fix = status.state === "needs-you" ? status.fix : undefined;
  const waiting = fix === "answer" ? runAwaitingAnswer(automation.runs) : undefined;
  const { answer, loading, abandon } = useRunAnswer(waiting);
  if (!fix) return null;
  const onClick = () => {
    if (fix === "answer") void answer(() => actions.openRun(automation, waiting));
    else if (fix === "sign-in") actions.openRun(automation, automation.runs.find((run) => run.status !== "queued"));
    else if (fix === "usage") dispatch({ type: "toggleAppSettings", open: true, section: "usage" });
    else if (fix === "edit") onEdit();
    else if (fix === "reconnect") dispatch({ type: "togglePlugins", open: true, surface: "apps" });
    else void actions.runNow(automation);
  };
  return (
    <>
      <BuiButton variant="text" onClick={onClick} loading={loading} disabled={Boolean(actions.busy)} className={cn("shrink-0 rounded-bui-control bg-bui-orange-tint px-2.5 py-1 text-[12px] font-medium text-bui-warning interaction:bg-bui-orange-tint disabled:opacity-50", className)}>
        {t(AUTOMATION_FIX_LABEL[fix])}
      </BuiButton>
      {waiting && (
        <BuiButton variant="text" data-automation-cancel-run onClick={() => { abandon(); void actions.cancelRun(automation, waiting); }} disabled={Boolean(actions.busy)} className={cn("shrink-0 rounded-bui-control px-2.5 py-1 text-[12px] text-bui-muted interaction:bg-bui-hover hover:text-bui-ink disabled:opacity-50", className)}>
          {t("routines.drawer.cancelRun")}
        </BuiButton>
      )}
    </>
  );
}
