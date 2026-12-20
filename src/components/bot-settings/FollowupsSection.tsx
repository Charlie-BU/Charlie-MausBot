import { BuiButton, BuiEmpty, IconLoader } from "@/beautiful";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { CalendarClock, ChevronRight, FileText, History, Link2, type LucideIcon } from "lucide-react";

import { api, ApiError } from "@/state/store";
import { t } from "@/lib/i18n";
import { routineDateTime } from "@/lib/routine-display";
import { cn } from "@/lib/cn";
import { SIMPLE_ROW_FOCUS } from "../SidebarSimpleTop";
import { ChatMarkdown } from "../ChatMarkdown";
import { ConfirmDialog } from "../ConfirmDialog";
import type { ProactiveMatter, ProactiveStatus, ProactiveTrace } from "../../../shared/proactive-v2";

interface Snapshot { matters: Array<Pick<ProactiveMatter, "id" | "title" | "status"> & { sourceUnavailable?: boolean }>; detail: ProactiveMatter | null; canManage: boolean }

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
  const [detail, setDetail] = useState<ProactiveMatter>();
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<ProactiveMatter>();
  const revision = useRef(0);
  const path = `/api/bots/${encodeURIComponent(botId)}/followups`;
  const refresh = useCallback(async (background = false) => {
    const request = ++revision.current;
    try {
      const requestedId = selectedId.current;
      const next: Snapshot = await api(path + "?view=summary" + (requestedId ? "&detail=" + encodeURIComponent(requestedId) : ""), { background });
      if (request === revision.current) {
        setSnapshot(next);
        if (next.detail) setDetail(next.detail);
        else if (requestedId) setDetail(undefined);
        setError(false);
      }
    } catch (failure) {
      if (request !== revision.current) return;
      if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403 || failure.status === 404)) {
        setSnapshot(undefined);
        setDetail(undefined);
      }
      setError(true);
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
  return <div className="min-w-0 space-y-2 text-[13px] leading-relaxed text-bui-muted">
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-bui-card bg-bui-inset px-3 py-2">
      <span>{t("followups.failed")}</span>
      <BuiButton size="sm" onClick={() => void refresh()}>{t("followups.refresh")}</BuiButton>
    </div>}
    {!snapshot && !error && <Loading />}
    {snapshot?.matters.length === 0 && <BuiEmpty description={t("followups.empty")} />}
    {snapshot?.matters.map(row => <Disclosure key={row.id} open={openId === row.id} onToggle={() => {
      selectedId.current = openId === row.id ? undefined : row.id;
      setOpenId(selectedId.current);
      if (selectedId.current) void refresh();
      else revision.current++;
    }} label={<div className="min-w-0 space-y-0.5">
      <span className="block break-words font-medium text-bui-ink" dir="auto">{row.title}</span>
      <span className={cn("flex items-center gap-1.5 text-[11px] font-normal", row.status === "active" ? "text-bui-link" : "text-bui-muted")}>
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />{t(statusKey[row.status])}
      </span>
      {row.sourceUnavailable && <span className="block text-[11px] text-bui-warning">{t("followups.log.unavailable")}</span>}
    </div>}>
      {detail?.id === row.id
        ? <MatterDetail item={detail} canManage={snapshot.canManage} saving={Boolean(saving)} change={change} requestDelete={setDeleteTarget} />
        : row.id === openId && !error && <Loading />}
    </Disclosure>)}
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

function Loading() {
  return <p role="status" className="flex items-center gap-2 px-3 py-2">
    <IconLoader size={14} aria-hidden="true" className="motion-safe:animate-spin" />{t("history.loading")}
  </p>;
}

function Disclosure({ open, onToggle, label, children }: {
  open: boolean; onToggle(): void; label: ReactNode; children: ReactNode;
}) {
  const bodyId = useId();
  return <div className={cn("min-w-0 rounded-bui-card inset-ring inset-ring-bui-line motion-safe:transition-colors",
    open && "bg-bui-inset/50")}>
    <BuiButton data-glide-row="" variant="ghost" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}
      className={cn("bui-menu-item", "flex min-h-11 w-full items-center justify-between gap-3 rounded-bui-card px-3 py-2 text-start interaction:bg-bui-hover",
        SIMPLE_ROW_FOCUS, open && "bg-bui-hover")}>
      {label}
      <ChevronRight size={16} aria-hidden="true" className={cn("shrink-0 text-bui-muted rtl:rotate-180 motion-safe:transition-transform [[data-reduced-motion=true]_&]:transition-none", open && "rotate-90 rtl:rotate-90")} />
    </BuiButton>
    <div id={bodyId} inert={!open} aria-hidden={!open || undefined}
      className={cn("grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200 motion-safe:ease-in-out [[data-reduced-motion=true]_&]:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
      <div className="min-h-0 min-w-0 overflow-clip">
        <div className="min-w-0 px-3 pb-3 pt-2">{children}</div>
      </div>
    </div>
  </div>;
}

function DetailDisclosure({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  return <Disclosure open={open} onToggle={() => { setVisited(true); setOpen(!open); }}
    label={<span className="flex min-w-0 items-center gap-2 font-medium text-bui-ink">
      <Icon size={15} strokeWidth={1.65} aria-hidden="true" className="shrink-0 text-bui-muted" />{label}
    </span>}>
    {visited && children}
  </Disclosure>;
}

function DateLabel({ at }: { at: number }) {
  return <time className="block text-[11px] tabular-nums text-bui-muted" dateTime={new Date(at).toISOString()}>{routineDateTime(at)}</time>;
}

const entryList = "space-y-2 divide-y divide-bui-soft [&>li+li]:pt-2";
const markdownWrap = "min-w-0 [overflow-wrap:anywhere] [&_.chat-md]:text-[13px]";

function MatterDetail({ item, canManage, saving, change, requestDelete }: {
  item: ProactiveMatter;
  canManage: boolean;
  saving: boolean;
  change(item: ProactiveMatter, status: ProactiveStatus): Promise<void>;
  requestDelete(item: ProactiveMatter): void;
}) {
  const draftStamp = item.draft?.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s+/)?.[0];
  const draftAt = draftStamp ? Date.parse(draftStamp.trim()) : NaN;
  const stampedDraft = draftStamp !== undefined && Number.isFinite(draftAt);
  return <div className="space-y-2">
    {item.summary && <div className={cn(markdownWrap, "pb-1")} dir="auto"><ChatMarkdown omitImages text={item.summary} /></div>}
    {item.status === "active" && item.wakes.length > 0 && <div className="rounded-bui-control bg-bui-hover px-3 py-2.5">
      <h3 className="mb-2 flex items-center gap-2 font-medium text-bui-ink"><CalendarClock size={15} aria-hidden="true" className="shrink-0 text-bui-muted" />{t("followups.planned")}</h3>
      <ul className={entryList}>{[...item.wakes].sort((a, b) => a.at - b.at).map(wake => <li key={wake.key}>
        <DateLabel at={wake.at} />
        <div className="whitespace-pre-wrap break-words" dir="auto">{wake.text}</div>
      </li>)}</ul>
    </div>}
    {item.draft && <DetailDisclosure label={t("followups.draft")} icon={FileText}>
      {stampedDraft && <div className="mb-2"><DateLabel at={draftAt} /></div>}
      <div className={markdownWrap} dir="auto"><ChatMarkdown omitImages text={stampedDraft ? item.draft.slice(draftStamp.length) : item.draft} /></div>
    </DetailDisclosure>}
    {item.evidence.length > 0 && <DetailDisclosure label={t("followups.evidence")} icon={Link2}>
      <ul className={entryList}>{item.evidence.map(row => {
        const url = evidenceUrl(row.url);
        return <li key={JSON.stringify([row.source, row.id])} className="break-words">
          {url ? <a href={url} target="_blank" rel="noreferrer" className="font-medium text-bui-link underline">{row.source}</a> : <span className="font-medium text-bui-ink">{row.source}</span>}
          <div className={markdownWrap} dir="auto"><ChatMarkdown omitImages text={row.text} /></div>
        </li>;
      })}</ul>
    </DetailDisclosure>}
    {((item.checks?.length ?? 0) > 0 || item.trace.length > 0) && <DetailDisclosure label={t("followups.trace")} icon={History}>
      {!!item.checks?.length && <div className="mb-3">
        <h3 className="mb-1 font-medium text-bui-ink">{t("followups.checks")}</h3>
        <ul className={entryList}>{item.checks.map(check => <li key={check.watchKey} className="break-words">
          <DateLabel at={check.at} />
          <div className="font-medium text-bui-ink">{t(check.status === "checked" ? "followups.checked" : "followups.log.unavailable")}</div>
          <div dir="auto">{check.detail}</div>
          {check.retryAt !== undefined && <div>{t("followups.retryAt", { when: routineDateTime(check.retryAt) })}</div>}
        </li>)}</ul>
      </div>}
      <ol className={entryList} reversed>{[...item.trace].reverse().map((entry, i) => <li key={`${entry.eventId}:${i}`} className="break-words">
        <DateLabel at={entry.at} />
        <div className="font-medium text-bui-ink">{t(traceKey[entry.kind])}</div>
        {entry.detail && entry.detail !== entry.kind && <div dir="auto">{entry.detail}</div>}
      </li>)}</ol>
    </DetailDisclosure>}
    {canManage && <div className="flex flex-wrap gap-2 pt-2">
      {item.status === "active" && (["completed", "stopped"] as const).map(status =>
        <BuiButton size="sm" key={status} disabled={saving} onClick={() => void change(item, status)}>{t(actionKey[status])}</BuiButton>)}
      <BuiButton size="sm" danger data-danger="" disabled={saving} onClick={() => requestDelete(item)}>{t("common.delete")}</BuiButton>
    </div>}
  </div>;
}
