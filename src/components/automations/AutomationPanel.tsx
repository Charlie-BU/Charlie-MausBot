import { BuiAction, BuiButton } from "@/beautiful";
import { useConfirmation } from "../useConfirmation";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, Pause, Pencil, Play, RotateCw, Trash2, X } from "lucide-react";

import { automationStatus, automationSubtitle, capital, lastReceived, lastWhen, runLine, STATUS_WORD, webhookCalls, type Automation } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { isRoutineProblemRun } from "@/lib/routines";
import { loadWebhookCredentials, webhookCredentialStore } from "@/lib/webhook-credentials";
import { useStore } from "@/state/store";
import { AppEventsSection } from "./AppEventsSection";
import { useAllAutomationActions } from "./app-actions";
import { FixButton, StatusMark } from "./parts";

const RECENT = 5;

/** One automation, simply: its sentence, its status, the last five runs plus any failure not yet seen, and what can be done to it. */
export function AutomationPanel({ automation, sentence, onClose, onEdit, onDeleted }: {
  automation: Automation;
  sentence: string;
  onClose: () => void;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const { state, dispatch } = useStore();
  const [unseenRunIds] = useState(() => new Set(automation.runs.filter((run) => isRoutineProblemRun(run) && !run.seenAt).map((run) => run.id)));
  const visibleRuns = automation.runs.filter((run, index) => index < RECENT || unseenRunIds.has(run.id) || (isRoutineProblemRun(run) && !run.seenAt));
  useEffect(() => {
    for (const run of automation.runs) if (isRoutineProblemRun(run) && !run.seenAt) dispatch({ type: "markRoutineRunSeen", runId: run.id });
  }, [automation.runs, dispatch]);
  const actions = useAllAutomationActions();
  const { ask, confirmation } = useConfirmation();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected && document.activeElement === document.body) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);
  const status = automationStatus(automation);
  const webhook = automation.kind === "webhook" ? state.webhooks.find((candidate) => candidate.id === automation.id) : undefined;
  const credential = webhook ? loadWebhookCredentials(webhookCredentialStore())[webhook.id] : undefined;
  const receiving = state.webhookIngress?.available !== false;
  const statusWord = t(STATUS_WORD[status.state]);
  const name = automation.name.trim();
  const botName = state.bots.find((bot) => bot.id === automation.botId)?.name ?? t("routines.unavailableBot");
  const instructions = automation.instructions.trim();
  const reason = status.state === "done" ? t("automations.reason.done") : status.reason;
  const calls = webhook ? webhookCalls(webhook.id, state.webhookAttempts) : [];
  const received = webhook ? lastReceived(webhook, state.webhookAttempts) : null;
  const [openCall, setOpenCall] = useState<string | null>(null);
  // Shown only on Show: More is opened for Recent calls, often on a shared screen.
  const [secretShown, setSecretShown] = useState(false);
  const [secretCopied, setSecretCopied] = useState(false);
  const remove = async () => {
    if (!await ask({
      title: t("automations.delete"), body: t("automations.deleteConfirm", { sentence }), confirmLabel: t("automations.delete"),
    })) return;
    if (await actions.deleteConfirmed(automation)) onDeleted();
  };

  const replace = async (id: string) => {
    if (await ask({
      title: t("automations.address.replace"), body: t("automations.address.replaceConfirm"), confirmLabel: t("automations.address.replace"),
    })) void actions.copyAddress(id, true);
  };

  const copySecret = async (secret: string) => {
    if (await copyText(secret) !== "copied") { actions.setError(t("automations.address.copyFailed")); return; }
    setSecretCopied(true);
    setTimeout(() => setSecretCopied(false), 1_800);
  };

  return (
    <aside aria-label={t("automations.panel.label")} className="flex h-full w-full min-w-0 flex-col border-s border-dashed border-bui-line bg-bui-page">
      <div className="flex items-start gap-3 px-5 pt-5 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-3 break-words text-[16px] font-semibold leading-snug text-bui-ink">{name || sentence}</h2>
          {name && <p className="mt-0.5 text-[13px] text-bui-muted">{automationSubtitle(automation, botName)}</p>}
        </div>
        <BuiAction kind="icon" ref={close} onClick={onClose} className="shrink-0" aria-label={t("automations.panel.close")}><X size={16} /></BuiAction>
      </div>

      <div className="bui-scroll min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pt-2 pb-5">
        <div className="flex flex-wrap items-center gap-2 bui-card px-3 py-2.5 text-[13px]" data-automation-status={status.state}>
          <StatusMark status={status} />
          <span className={cn("font-medium", status.state === "needs-you" ? "text-bui-warning" : "text-bui-ink")}>{statusWord}</span>
          {reason && <span className="min-w-0 text-bui-muted">{reason}</span>}
          <FixButton automation={automation} status={status} actions={actions} onEdit={onEdit} />
        </div>

        {webhook && (
          <section className="rounded-bui-card border border-bui-line/45 bg-bui-inset/50 p-3.5">
            <h3 className="text-[13px] font-medium text-bui-ink">{t("automations.address.title")}</h3>
            <BuiButton size="sm" disabled={Boolean(actions.busy) || !receiving} onClick={() => void actions.copyAddress(webhook.id)} className="mt-2.5">
              {actions.copied === webhook.id ? <Check size={14} /> : <Copy size={14} />}
              {actions.copied === webhook.id ? t("automations.address.copied") : t("automations.address.copy")}
            </BuiButton>
            {(!receiving || !state.config?.cloudHome) && <p className="mt-2 text-[12px] leading-relaxed text-bui-muted">{receiving ? t("automations.address.keepOpen") : t("automations.address.unavailable")}</p>}
            <details className="mt-2.5 text-[12px] text-bui-muted">
              <summary className="cursor-pointer select-none font-medium text-bui-muted hover:text-bui-ink">{t("automations.more")}</summary>
              <div className="mt-2 space-y-2 leading-relaxed">
                {received && (
                  <section aria-label={t("automations.received.title")}>
                    <p className="font-medium text-bui-ink">{t("automations.received.title")} · {lastWhen(received.at)}</p>
                    <p className="mt-0.5">{t("automations.received.help")}</p>
                    <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-bui-control bg-bui-inset px-2.5 py-2 font-mono text-[11px] text-bui-ink">{received.preview.slice(0, 1_000)}</pre>
                  </section>
                )}
                <section aria-label={t("automations.calls.title")}>
                  <p className="font-medium text-bui-ink">{t("automations.calls.title")}</p>
                  {calls.length === 0 ? <p className="mt-0.5">{t("automations.calls.none")}</p> : (
                    <ul className="mt-1 space-y-0.5">{calls.map((call) => (
                      <li key={call.id} data-call={call.ok ? "ok" : "refused"}>
                        <BuiAction kind="row" aria-expanded={openCall === call.id} onClick={() => setOpenCall((current) => (current === call.id ? null : call.id))} className="flex w-full items-baseline gap-2 rounded-bui-chip px-1.5 py-1 text-left interaction:bg-bui-hover">
                          <span className="shrink-0">{capital(lastWhen(call.at))}</span>
                          <span className={cn("shrink-0 font-semibold", call.ok ? "text-bui-success" : "text-bui-danger")}>{call.ok ? "✓" : "✗"}</span>
                          <span className="min-w-0 truncate text-bui-ink">{call.reason}</span>
                        </BuiAction>
                        {openCall === call.id && <pre className="mx-1.5 mb-1 whitespace-pre-wrap break-all rounded-bui-chip bg-bui-inset px-2 py-1.5 font-mono text-[11px] text-bui-ink">{call.preview || t("automations.calls.empty")}</pre>}
                      </li>
                    ))}</ul>
                  )}
                </section>
                <p className="font-medium text-bui-ink">{t("automations.address.showSecret")}</p>
                {credential ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-secret={secretShown ? "shown" : "masked"}>
                    <span className="min-w-0 break-all font-mono text-[11px]">{t("automations.address.secret", { secret: secretShown ? credential.secret : "••••••••" })}</span>
                    <BuiAction kind="inline" aria-label={t(secretShown ? "automations.address.hideSecretLabel" : "automations.address.showSecretLabel")} onClick={() => setSecretShown((shown) => !shown)} className="rounded-bui-chip px-1.5 py-0.5 font-medium text-bui-ink interaction:bg-bui-hover">{t(secretShown ? "automations.address.hideSecret" : "automations.address.revealSecret")}</BuiAction>
                    <BuiAction kind="inline" aria-label={t("automations.address.copySecretLabel")} onClick={() => void copySecret(credential.secret)} className="rounded-bui-chip px-1.5 py-0.5 font-medium text-bui-ink interaction:bg-bui-hover">{secretCopied ? t("automations.address.copied") : t("automations.address.copySecret")}</BuiAction>
                  </div>
                ) : <p className="break-all font-mono text-[11px]">{t("automations.address.secretUnknown")}</p>}
                <p>{t("automations.address.header")}</p>
                {webhook.eventTypes?.length ? <p>{t("automations.address.events", { events: webhook.eventTypes.join(", ") })}</p> : null}
                <BuiAction kind="inline" disabled={Boolean(actions.busy)} onClick={() => void replace(webhook.id)} className="flex items-center gap-1.5 rounded-bui-control border border-bui-line px-2.5 py-1.5 text-bui-ink interaction:bg-bui-hover"><RotateCw size={12} />{t("automations.address.replace")}</BuiAction>
              </div>
            </details>
          </section>
        )}

        {name && instructions && <p data-testid="automation-instructions" className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-bui-ink">{instructions}</p>}

        {automation.appTrigger && <AppEventsSection trigger={automation.appTrigger} />}

        <section>
          <h3 className="mb-2 text-[13px] font-medium text-bui-ink">{t("automations.panel.recent")}</h3>
          {automation.runs.length === 0
            ? <p className="text-[13px] text-bui-muted">{t("automations.panel.noRuns")}</p>
            : <ul className="divide-y divide-bui-soft overflow-hidden bui-card">{visibleRuns.map((run) => {
              const line = runLine(run);
              const threadId = actions.runThread(run);
              return (
                <li key={run.id}>
                  <BuiAction kind="row" disabled={!threadId} onClick={() => actions.openRun(automation, run)} title={threadId ? t("automations.panel.open") : undefined}
                    className="flex w-full items-baseline gap-2 px-3 py-2.5 text-start text-[13px] disabled:opacity-100 disabled:hover:bg-transparent">
                    <span className="shrink-0 text-bui-muted">{line.when}</span>
                    <span className={cn("shrink-0 font-semibold", line.mark === "✓" ? "text-bui-success" : line.mark === "✗" ? "text-bui-danger" : "text-bui-warning")}>{line.mark}</span>
                    <span className="min-w-0 truncate text-bui-ink">{line.text}</span>
                  </BuiAction>
                </li>
              );
            })}</ul>}
        </section>
        {actions.error && <p role="alert" className="rounded-bui-control bg-bui-red-tint px-3 py-2 text-[12px] text-bui-danger">{actions.error}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-dashed border-bui-line px-3 py-3">
        <BuiButton size="sm" variant="primary" disabled={Boolean(actions.busy)} onClick={() => void actions.runNow(automation)}><Play size={14} />{actions.busy === `run:${automation.id}` ? t("automations.starting") : t("automations.runNow")}</BuiButton>
        {status.state !== "done" && <BuiButton size="sm" disabled={Boolean(actions.busy)} onClick={() => void actions.toggle(automation)}>{automation.enabled ? <Pause size={14} /> : <Play size={14} />}{automation.enabled ? t("automations.pause") : t("automations.resume")}</BuiButton>}
        <BuiButton size="sm" onClick={onEdit}><Pencil size={14} />{t("automations.edit")}</BuiButton>
        <BuiButton variant="ghost" danger size="sm" disabled={Boolean(actions.busy)} onClick={() => void remove()} className="ms-auto"><Trash2 size={14} />{t("automations.delete")}</BuiButton>
      </div>
      {confirmation}
    </aside>
  );
}
