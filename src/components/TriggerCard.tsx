import { BuiButton } from "@/beautiful";
import { runsOnce } from "../../shared/limit-reset";
import { lazy, Suspense, useState } from "react";
import { OverlayPresence, overlayPortal as createPortal } from "@/components/ModalPresence";
import { Undo2, Zap } from "lucide-react";

import { automationFor, automationSentence, automationStatus, capital, cardAutomation, firstRunLine, lastWhen, latestRun, nextWhen, runLine } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import { api, ApiError, useStore, type OptionCardData } from "@/state/store";
import { appWaitingLine } from "@/lib/app-automations";
import { useAppTriggers } from "@/lib/app-triggers";
import { useAllAutomationActions } from "./automations/app-actions";

// The editors live with the Automations page; a chat only loads one when Edit is pressed.
const RoutineEditor = lazy(async () => ({ default: (await import("./RoutinesPage")).RoutineEditor }));
const WebhookEditor = lazy(async () => ({ default: (await import("./WebhookTrigger")).WebhookEditor }));
const AppEventEditor = lazy(async () => ({ default: (await import("./automations/AppEventEditor")).AppEventEditor }));

/** What a chat-made automation leaves in the conversation: one sentence, what happens next or what happened last. */
export function TriggerCard({ card, threadId }: { card: OptionCardData; threadId?: string }) {
  const { state, dispatch } = useStore();
  const actions = useAllAutomationActions();
  const appTriggers = useAppTriggers();
  const [editing, setEditing] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string>();
  const ref = cardAutomation(card);
  if (!ref) return null;
  const request = card.routineRequest;
  const schedule = request?.operation.action === "create" ? request.operation.routine.schedule : request?.undo?.schedule;
  if (ref.kind === "schedule" && (state.oneShotRevisions?.[ref.id] !== undefined || (schedule && runsOnce(schedule)))) return null;
  const automation = automationFor(ref, { routines: state.routines, webhooks: state.webhooks, appTriggers: appTriggers.triggers, runs: state.routineRuns, bots: state.bots });
  const fallbackName = card.routineRequest?.undo?.name ?? card.webhookRequest?.undo?.name ?? card.appTriggerRequest?.undo?.name ?? card.title;

  if (card.undone || !automation) {
    if (!card.undone && ref.kind === "schedule" && state.routinesLoadState === "loading") return null;
    if (!card.undone && ref.kind === "app" && !appTriggers.loaded) return null;
    return (
      <div data-trigger-card={ref.id} className="flex w-full max-w-[840px] items-center gap-2 text-[13px] text-bui-muted">
        {card.undone ? <Undo2 size={13} /> : <Zap size={13} />}
        <span>{card.undone ? t("automations.card.removed") : `${t("automations.card.gone")} · ${fallbackName}`}</span>
      </div>
    );
  }

  const botName = state.bots.find((bot) => bot.id === automation.botId)?.name ?? t("routines.unavailableBot");
  const sentence = automationSentence(automation, botName);
  const status = automationStatus(automation);
  const last = latestRun(automation);
  const next = automation.nextRunAt != null ? nextWhen(automation.nextRunAt) : null;
  const lastRan = last && `${t("automations.card.lastRan", { when: lastWhen(last.startedAt ?? last.scheduledFor) })} ${runLine(last).mark} ${runLine(last).text}`;
  let line: string;
  if (status.state === "paused") line = t("automations.status.paused");
  else if (status.state === "done") line = [t("automations.status.done"), lastRan].filter(Boolean).join(" · ");
  else if (status.state === "needs-you") line = t("automations.needsYou", { reason: status.reason ?? "" });
  else if (lastRan) line = [lastRan, next && t("automations.next", { when: next })].filter(Boolean).join(" · ");
  else line = firstRunLine(automation) ?? (next ? t("automations.card.next", { when: next }) : automation.appTrigger ? appWaitingLine(automation.appTrigger) : capital(t("automations.notRunYet")));

  const undo = () => {
    if (!threadId || !card.requestId || undoing) return;
    setUndoing(true);
    setError(undefined);
    api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId: card.requestId }) })
      .catch((failure: unknown) => setError(failure instanceof ApiError && failure.body?.code === "changed-since"
        ? t("automations.card.changedSince")
        : failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setUndoing(false));
  };
  const visibleBots = state.bots.filter((bot) => !bot.hidden);

  const actionChip = "inline-flex h-6 shrink-0 items-center rounded-bui-chip px-2 text-[12px] font-medium text-bui-muted shadow-none transition-colors hover:bg-bui-hover hover:text-bui-ink hover:no-underline focus-visible:outline-2 focus-visible:outline-bui-brand";

  return (
    <section data-trigger-card={automation.id} data-automation-status={status.state} aria-label={sentence} className="w-full max-w-[600px] overflow-hidden rounded-bui-card bg-bui-surface text-[13px] shadow-bui-card">
      <div className="flex items-start gap-2.5 px-3.5 pt-3 pb-2.5">
        <Zap size={15} className={cn("mt-0.5 shrink-0", status.state === "needs-you" ? "text-bui-warning" : automation.enabled ? "text-bui-green" : "text-bui-faint")} aria-hidden="true" />
        <BuiButton variant="text" onClick={() => dispatch({ type: "showRoutines", view: "list", routineId: automation.id })} className="min-w-0 flex-1 justify-start text-start text-[13px] font-medium leading-5 text-bui-ink hover:text-bui-brand-ink hover:no-underline">
          {t("automations.card.setUp", { sentence })}
        </BuiButton>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-dashed border-bui-line bg-bui-inset/55 px-3.5 py-2 text-[12px]">
        <div className="flex min-w-0 flex-1 basis-44 items-center gap-2">
          <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", status.state === "needs-you" ? "bg-bui-orange" : automation.enabled && status.state !== "done" ? "bg-bui-green" : "bg-bui-strong")} />
          <span className={cn("min-w-0 truncate tabular-nums", status.state === "needs-you" ? "font-medium text-bui-warning" : "text-bui-muted")} title={line}>{line}</span>
        </div>
        <div className="-me-1.5 flex max-w-full flex-wrap items-center gap-0.5">
          {status.state !== "done" && <BuiButton variant="text" disabled={Boolean(actions.busy)} onClick={() => void actions.toggle(automation)} className={actionChip}>{automation.enabled ? t("automations.pause") : t("automations.resume")}</BuiButton>}
          <BuiButton variant="text" onClick={() => setEditing(true)} className={actionChip}>{t("automations.edit")}</BuiButton>
          {automation.kind === "webhook" && <BuiButton variant="text" disabled={Boolean(actions.busy)} onClick={() => void actions.copyAddress(automation.id)} className={actionChip}>{actions.copied === automation.id ? t("automations.address.copied") : t("automations.address.copy")}</BuiButton>}
          {threadId && card.requestId && <BuiButton variant="text" onClick={undo} disabled={undoing} className={cn(actionChip, "text-bui-brand-ink hover:text-bui-brand-ink")}>{undoing ? t("automations.card.undoing") : t("automations.card.undo")}</BuiButton>}
        </div>
      </div>
      {(error || actions.error) && <div role="alert" className="border-t border-bui-line-soft bg-bui-orange-tint/60 px-3.5 py-2 text-[12px] text-bui-warning">{error ?? actions.error}</div>}
      {/* On the page, not in the transcript: the transcript's scroller would clip it and the composer would cover Save. */}
      <OverlayPresence>{editing && createPortal(
        <Suspense fallback={null}>
          {automation.kind === "app" ? <AppEventEditor trigger={automation.appTrigger} bots={visibleBots} onClose={() => setEditing(false)} /> : automation.kind === "schedule"
            ? <RoutineEditor routine={state.routines.find((routine) => routine.id === automation.id)} bots={visibleBots} plain onClose={() => setEditing(false)} />
            : <WebhookEditor webhook={state.webhooks.find((webhook) => webhook.id === automation.id)} bots={visibleBots} onClose={() => setEditing(false)} onCredential={(credential, id) => saveWebhookCredential(webhookCredentialStore(), id, credential)} />}
        </Suspense>,
        document.body,
      )}</OverlayPresence>
    </section>
  );
}
