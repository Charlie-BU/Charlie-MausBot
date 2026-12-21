import { CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Layers, Loader2, Square, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { BuiButton, BuiTextArea } from "@/beautiful";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";
import { api, ApiError, openThread, useStore } from "@/state/store";
import { useShowThreads } from "@/lib/thread-preferences";
import type { LocaleKey } from "@/locales";
import type { BurstCardData, BurstChildRow, BurstChildStatus, BurstView } from "../../shared/burst";

const STATUS: Record<BurstChildStatus, LocaleKey> = {
  queued: "burst.status.queued", running: "burst.status.running", done: "burst.status.done", failed: "burst.status.failed", cancelled: "burst.status.cancelled",
};

function compact(value: string, limit: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

function StatusIcon({ status }: { status: BurstChildStatus }) {
  const className = "size-3.5 shrink-0";
  if (status === "running") return <Loader2 aria-hidden="true" className={cn(className, "animate-spin text-bui-brand")} />;
  if (status === "done") return <CheckCircle2 aria-hidden="true" className={cn(className, "text-bui-success")} />;
  if (status === "failed") return <XCircle aria-hidden="true" className={cn(className, "text-bui-danger")} />;
  if (status === "cancelled") return <Square aria-hidden="true" className={cn(className, "text-bui-faint")} />;
  return <CircleAlert aria-hidden="true" className={cn(className, "text-bui-faint")} />;
}

/** What a phase reads as, once a burst is past its preview. */
function headline(card: BurstCardData): string {
  if (card.phase === "merging") return t("burst.phase.merging");
  if (card.phase === "done") return `${t("burst.phase.done")} · ${t("burst.progress", { done: card.counts.done, total: card.total })}`;
  if (card.phase === "cancelled") return t("burst.phase.cancelled");
  return t("burst.progress", { done: card.counts.done, total: card.total });
}

export function BurstCounts({ card }: { card: BurstCardData }) {
  const parts = [
    card.counts.running > 0 && t("burst.running", { count: card.counts.running }),
    card.counts.queued > 0 && t("burst.waiting", { count: card.counts.queued }),
    card.counts.failed > 0 && t("burst.failed", { count: card.counts.failed }),
  ].filter(Boolean);
  return parts.length ? <p className="text-[12px] text-bui-muted">{parts.join(" · ")}</p> : null;
}

/** The card a burst shows in its chat: a preview until the person presses Run, then one progress card. */
export function BurstCard({ card }: { card: BurstCardData }) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<BurstView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const moved = `${card.phase}:${card.counts.done}:${card.counts.running}:${card.counts.failed}:${card.counts.cancelled}`;
  const live = open || editing;

  useEffect(() => {
    if (!live) {
      setEditing(false);
      return;
    }
    let current = true;
    void api<BurstView>(`/api/bursts/${card.burstId}`).then((next) => { if (current) setView(next); }).catch(() => {});
    return () => { current = false; };
  }, [live, moved, card.burstId]);

  async function press(action: "run" | "cancel" | "retry" | "edit", body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/api/bursts/${card.burstId}/${action}`, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return true;
    } catch (failure) {
      setError(serverErrorText(failure instanceof ApiError ? failure.body : undefined, t("burst.error.action")));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const preview = card.phase === "preview";
  const failedNames = card.failed?.map((one) => one.title).join(", ");
  return (
    <section aria-label={t("burst.statusLabel", { status: headline(card) })}
      className="w-full max-w-[680px] rounded-bui-window bg-bui-surface px-3.5 py-3 shadow-bui-card">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-bui-control bg-bui-inset shadow-bui-hairline">
          {card.phase === "running" || card.phase === "merging"
            ? <Loader2 aria-hidden="true" className="size-4 animate-spin text-bui-brand" />
            : <Layers aria-hidden="true" className="size-4 text-bui-muted" />}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="truncate text-[14px] font-semibold text-bui-ink">{t("burst.title", { task: compact(card.task, 120) })}</h3>
          {preview ? (
            <>
              <p className="text-[12px] text-bui-muted">{t("burst.plan", { count: card.total, model: card.modelName, parallel: card.parallel, minutes: card.estimateMinutes })}</p>
              <p className="truncate text-[12px] text-bui-faint">{card.sample.join(" · ")}{card.total > card.sample.length ? ` · ${t("burst.moreItems", { count: card.total - card.sample.length })}` : ""}</p>
              {card.taskLimit !== undefined && (
                <p className="text-[12px] text-bui-muted">{t("burst.limitCut", { total: card.total, requested: card.requested, limit: card.taskLimit })}{card.smallPlan ? ` ${t("burst.morePlan")}` : ""}</p>
              )}
            </>
          ) : (
            <>
              <p aria-live="polite" className="text-[13px] font-medium text-bui-ink">{headline(card)}</p>
              <BurstCounts card={card} />
              {failedNames && (
                <p className="line-clamp-2 text-[12px] text-bui-muted">
                  {card.failedMore ? t("burst.notFinishedMore", { names: failedNames, count: card.failedMore }) : t("burst.notFinished", { names: failedNames })}
                </p>
              )}
            </>
          )}
          {error && <p className="text-[12px] text-bui-danger">{error}</p>}
          {editing && view && <BurstEditor view={view} busy={busy} onBack={() => setEditing(false)} onSave={(plan) => { void press("edit", plan).then((ok) => { if (ok) setEditing(false); }); }} />}
          {!editing && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
              {preview ? (
                <>
                  <BuiButton variant="primary" size="sm" disabled={busy} onClick={() => { void press("run"); }}>{t("burst.run")}</BuiButton>
                  <BuiButton size="sm" disabled={busy} onClick={() => { setError(undefined); setEditing(true); }}>{t("burst.edit")}</BuiButton>
                  <BuiButton size="sm" disabled={busy} onClick={() => { void press("cancel"); }}>{t("burst.cancel")}</BuiButton>
                </>
              ) : (
                <>
                  <BuiButton size="sm" onClick={() => setOpen((value) => !value)}>
                    {open ? <ChevronDown aria-hidden="true" className="size-3" /> : <ChevronRight aria-hidden="true" className="size-3" />}
                    {t(open ? "burst.hideTasks" : "burst.showTasks")}
                  </BuiButton>
                  {card.counts.failed > 0 && (card.phase === "running" || card.phase === "done") && (
                    <BuiButton size="sm" disabled={busy} onClick={() => { void press("retry"); }}>{t("burst.retryFailed")}</BuiButton>
                  )}
                  {(card.phase === "running" || card.phase === "merging") && (
                    <BuiButton size="sm" disabled={busy} onClick={() => { void press("cancel"); }}>{t("burst.cancelAll")}</BuiButton>
                  )}
                </>
              )}
            </div>
          )}
          {open && view && !preview && <BurstRows botId={card.botId} rows={view.children} />}
        </div>
      </div>
    </section>
  );
}

function BurstEditor({ view, busy, onSave, onBack }: { view: BurstView; busy: boolean; onSave: (plan: { instructions: string; items: string[] }) => void; onBack: () => void }) {
  const [instructions, setInstructions] = useState(view.instructions);
  const [items, setItems] = useState(view.items.join("\n"));
  const lines = items.split("\n").map((line) => line.trim()).filter(Boolean);
  return (
    <div className="space-y-2 pt-1.5">
      <label className="block text-[12px] text-bui-muted">
        {t("burst.editInstructions")}
        <BuiTextArea value={instructions} onChange={setInstructions} rows={3} className="mt-1 w-full text-[13px]" />
      </label>
      <label className="block text-[12px] text-bui-muted">
        {t("burst.editItems")}
        <BuiTextArea value={items} onChange={setItems} rows={Math.min(10, Math.max(3, lines.length))} className="mt-1 w-full text-[13px]" />
      </label>
      <div className="flex gap-1.5">
        <BuiButton variant="primary" size="sm" disabled={busy || lines.length < 2} onClick={() => onSave({ instructions, items: lines })}>{t("burst.save")}</BuiButton>
        <BuiButton size="sm" disabled={busy} onClick={onBack}>{t("burst.back")}</BuiButton>
      </div>
    </div>
  );
}

/** The parts under the card, opened on demand; each started part opens its own thread. */
export function BurstRows({ botId, rows }: { botId: string; rows: BurstChildRow[] }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  return (
    <ul className="bui-scroll mt-2 max-h-[280px] space-y-0.5 overflow-y-auto border-t border-dashed border-bui-line pt-2">
      {rows.map((row) => {
        const label = (
          <>
            <StatusIcon status={row.status} />
            <span className="min-w-0 flex-1 truncate">{row.title}</span>
            <span className="shrink-0 text-bui-faint">{t(STATUS[row.status])}</span>
          </>
        );
        return (
          <li key={row.seq}>
            {row.threadId ? (
              <BuiButton variant="text" title={row.error ?? t("chat.openThread", { title: row.title })} onClick={() => openThread(dispatch, { botId, threadId: row.threadId! }, state, showThreads)}
                className="flex h-auto w-full items-center justify-start gap-2 rounded-md px-1.5 py-1 text-start text-[12px] font-normal text-bui-muted shadow-none hover:no-underline interaction:bg-bui-hover hover:text-bui-ink">{label}</BuiButton>
            ) : (
              <div className="flex w-full items-center gap-2 px-1.5 py-1 text-[12px] text-bui-muted">{label}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
