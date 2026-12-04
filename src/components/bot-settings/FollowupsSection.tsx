import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/state/store";
import { t } from "@/lib/i18n";
import { routineDateTime } from "@/lib/routine-display";
import { ConfirmDialog } from "../ConfirmDialog";
import type { ProactiveMatter, ProactiveStatus, ProactiveTrace } from "../../../shared/proactive-v2";

interface Snapshot { matters: Pick<ProactiveMatter, "id" | "title" | "status">[]; detail: ProactiveMatter | null; canManage: boolean }

const statusKey = { active: "followups.active", stopped: "followups.stopped", completed: "followups.completed" } as const;
const traceKey = { withheld: "followups.log.withheld", unavailable: "followups.log.unavailable", recovered: "followups.log.recovered", created: "followups.log.created", updated: "followups.log.updated", stopped: "followups.stopped", completed: "followups.completed", resumed: "followups.log.resumed", delivered: "followups.log.delivered", expired: "followups.log.expired", deferred: "followups.log.deferred" } as const satisfies Record<ProactiveTrace["kind"], string>;
const actionKey = { stopped: "followups.stop", completed: "followups.complete" } as const;

function evidenceUrl(raw?: string) {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return ["https:", "http:"].includes(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
}

export function FollowupsSection({ botId }: { botId: string }) {
  const [openId, setOpenId] = useState<string>();
  const selectedId = useRef<string>(undefined);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<ProactiveMatter>();
  const revision = useRef(0);
  const path = `/api/bots/${encodeURIComponent(botId)}/followups`;
  const refresh = useCallback(async (background = false) => {
    const request = ++revision.current;
    try {
      const detail = selectedId.current;
      const next: Snapshot = await api(path + "?view=summary" + (detail ? "&detail=" + encodeURIComponent(detail) : ""), { background });
      if (request === revision.current) { setSnapshot(next); setError(false); }
    } catch {
      if (request === revision.current) { setSnapshot(undefined); setError(true); }
    }
  }, [path]);
  useEffect(() => {
    void refresh();
    const check = () => { if (!document.hidden) void refresh(true); };
    const timer = window.setInterval(check, 15_000);
    window.addEventListener("focus", check);
    return () => { revision.current++; window.clearInterval(timer); window.removeEventListener("focus", check); };
  }, [refresh]);

  const change = async (item: ProactiveMatter, status?: ProactiveStatus) => {
    if (saving) return;
    setSaving(item.id);
    try {
      await api(`${path}/${encodeURIComponent(item.id)}`, {
        method: status ? "PATCH" : "DELETE", body: JSON.stringify({ status, version: item.version }),
      });
      if (!status && selectedId.current === item.id) {
        selectedId.current = undefined;
        setOpenId(undefined);
      }
      await refresh();
    } catch {
      await refresh();
      setError(true);
    } finally { setSaving(undefined); setDeleteTarget(undefined); }
  };
  return <div className="space-y-3 text-[13px] leading-[18px] text-ink-secondary">
    {error && <div role="alert">{t("followups.failed")} <button type="button" className="ui-button ui-button-sm" onClick={() => void refresh()}>{t("followups.refresh")}</button></div>}
    {!snapshot && !error && <p role="status">{t("history.loading")}</p>}
    {snapshot?.matters.length === 0 && <p>{t("followups.empty")}</p>}
    {snapshot?.matters.map(row => <details key={row.id} open={row.id === openId} className="border-b border-hairline pb-2 last:border-b-0">
      <summary className="cursor-pointer break-words py-1 font-medium text-ink" dir="auto" onClick={event => {
        event.preventDefault();
        selectedId.current = openId === row.id ? undefined : row.id;
        setOpenId(selectedId.current);
        void refresh();
      }}>
        {row.title} <span className="text-[12px] font-normal text-ink-secondary">· {t(statusKey[row.status])}</span>
      </summary>
      {row.id === openId && (snapshot.detail?.id === openId
        ? <MatterDetail item={snapshot.detail} canManage={snapshot.canManage} saving={Boolean(saving)} change={change} requestDelete={setDeleteTarget} />
        : <p role="status">{t("history.loading")}</p>)}
    </details>)}
    <ConfirmDialog
      open={Boolean(deleteTarget)}
      title={t("followups.deleteTitle", { title: deleteTarget?.title ?? "" })}
      body={t("followups.deleteBody")}
      confirmLabel={t("common.delete")}
      pending={Boolean(saving)}
      onCancel={() => { if (!saving) setDeleteTarget(undefined); }}
      onConfirm={() => { if (deleteTarget) void change(deleteTarget); }}
    />
  </div>;
}

function MatterDetail({ item, canManage, saving, change, requestDelete }: {
  item: ProactiveMatter;
  canManage: boolean;
  saving: boolean;
  change(item: ProactiveMatter, status: ProactiveStatus): Promise<void>;
  requestDelete(item: ProactiveMatter): void;
}) {
  return <div className="space-y-3 pt-2">
    {item.summary && <p className="break-words whitespace-pre-wrap" dir="auto">{item.summary}</p>}
    {item.draft && <div><h3 className="font-medium text-ink">{t("followups.draft")}</h3>
      <p className="mt-1 break-words whitespace-pre-wrap" dir="auto">{item.draft}</p></div>}
    {item.status === "active" && item.wakes.length > 0 && <div><h3 className="font-medium text-ink">{t("followups.planned")}</h3>
      <ul>{item.wakes.map(wake => <li key={wake.key} className="mt-1 break-words" dir="auto"><time dateTime={new Date(wake.at).toISOString()}>{routineDateTime(wake.at)}</time> · {wake.text}</li>)}</ul></div>}
    {item.evidence.length > 0 && <div><h3 className="font-medium text-ink">{t("followups.evidence")}</h3>
      <ul>{item.evidence.map(row => {
        const url = evidenceUrl(row.url);
        return <li key={JSON.stringify([row.source, row.id])} className="mt-1 break-words" dir="auto">
          {url ? <a href={url} target="_blank" rel="noreferrer" className="text-accent-text underline">{row.source}</a> : row.source}
          {" · "}{row.text}
        </li>;
      })}</ul></div>}
    {item.checks && item.checks.length > 0 && <div><h3 className="font-medium text-ink">{t("followups.checks")}</h3>
      <ul>{item.checks.map(check => <li key={check.watchKey} className="mt-1 break-words" dir="auto">
        <time dateTime={new Date(check.at).toISOString()}>{routineDateTime(check.at)}</time>{" · "}{t(check.status === "checked" ? "followups.checked" : "followups.log.unavailable")}
        {" · "}{check.detail}{check.retryAt !== undefined && <> · {t("followups.retryAt", { when: routineDateTime(check.retryAt) })}</>}
      </li>)}</ul></div>}
    <div><h3 className="font-medium text-ink">{t("followups.trace")}</h3>
      <ol>{item.trace.map((entry, i) => <li key={`${entry.eventId}:${i}`} className="mt-1 break-words" dir="auto">
        <time dateTime={new Date(entry.at).toISOString()}>{routineDateTime(entry.at)}</time>{" · "}{t(traceKey[entry.kind])}{entry.detail && entry.detail !== entry.kind && <> · {entry.detail}</>}
      </li>)}</ol></div>
    {canManage && <div className="flex flex-wrap gap-2">
      {item.status === "active" && (["completed", "stopped"] as const).map(status =>
        <button type="button" key={status} disabled={saving} className="ui-button ui-button-sm" onClick={() => void change(item, status)}>{t(actionKey[status])}</button>)}
      <button type="button" data-danger="" disabled={saving} className="ui-button ui-button-sm" onClick={() => requestDelete(item)}>{t("common.delete")}</button>
    </div>}
  </div>;
}
