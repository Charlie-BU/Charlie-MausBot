import { BuiButton, BuiDropdown, IconLoader, SegmentedControl } from "@/beautiful";
import { useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, Download } from "lucide-react";
import { DATA_ROUTES, type DataCard as DataCardModel, type DataColumn, type DataExportFormat, type DataExportRequest, type DataReduction } from "../../../shared/data-surface";
import { api, type Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/copy-text";
import type { ColorScheme } from "@/lib/color-scheme";
import { ChatMarkdown } from "../ChatMarkdown";
import { DataGrid, DataResultFooter, type DataGridHandle } from "./DataGrid";
import { DataChart } from "./DataChart";
import { formatCount, markdownTable } from "./data-format";

export interface DataCardProps {
  bot: Bot;
  card: DataCardModel;
  theme: ColorScheme;
  running?: boolean;
  onCancel: () => void;
}

export function RunningStatus({ onCancel }: { onCancel: () => void }) {
  return <span className="flex items-center gap-2 text-[12px] text-bui-muted" role="status">
    <IconLoader size={13} aria-hidden="true" />{t("data.card.running")}
    <BuiButton size="xs" onClick={onCancel}>{t("data.card.cancel")}</BuiButton>
  </span>;
}

const REDUCTION_KEYS: Record<DataReduction["method"], LocaleKey> = {
  group: "data.card.reduction.group", bins: "data.card.reduction.bins", topN: "data.card.reduction.topN",
  timeBucket: "data.card.reduction.timeBucket", m4: "data.card.reduction.m4", sample: "data.card.reduction.sample", none: "data.card.reduction.none",
};
export function useExportMenu(botId: string, target: Omit<DataExportRequest, "format">, grid: RefObject<DataGridHandle | null>) {
  const [notice, setNotice] = useState<{ kind: "status" | "alert"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const say = (kind: "status" | "alert", text: string) => {
    setNotice({ kind, text });
    setTimeout(() => setNotice((current) => current?.text === text ? null : current), kind === "status" ? 4000 : 8000);
  };
  const exportAs = async (format: DataExportFormat) => {
    setBusy(true);
    try {
      const result = await api<{ path?: string }>(DATA_ROUTES.export(botId), { method: "POST", body: JSON.stringify({ ...target, format }) });
      if (result?.path) say("status", t("data.card.exported", { path: result.path }));
    } catch (cause) {
      say("alert", t("data.card.exportFailed", { reason: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      setBusy(false);
    }
  };
  const copyMarkdown = async () => {
    const page = grid.current?.visibleRows();
    if (!page || page.rows.length === 0) return;
    const result = await copyText(markdownTable(page.columns, page.rows));
    if (result !== "empty") say(result === "copied" ? "status" : "alert", t(result === "copied" ? "data.card.copied" : "data.card.copyFailed"));
  };
  return { notice, busy, exportAs, copyMarkdown };
}

export function ExportMenu({ formats, busy, onExport, onCopyMarkdown }: { formats: DataExportFormat[]; busy: boolean; onExport: (format: DataExportFormat) => void; onCopyMarkdown?: () => void }) {
  const labels: Record<DataExportFormat, string> = {
    csv: t("data.card.exportCsv"), parquet: t("data.card.exportParquet"), xlsx: t("data.card.exportXlsx"), png: t("data.card.exportPng"), svg: "SVG",
  };
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <BuiDropdown open={open} onOpenChange={setOpen} placement="top" align="right" menuWidth={206}
      menuLabel={t("data.card.export")} menu={<>
        {formats.map(format => (
          <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" key={format} role="menuitem" disabled={busy}
            onClick={() => { close(); onExport(format); }}>{labels[format]}</BuiButton>
        ))}
        {onCopyMarkdown && (
          <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" role="menuitem" onClick={() => { close(); onCopyMarkdown(); }}>
            {t("data.card.copyMarkdown")}
          </BuiButton>
        )}
      </>}>
      <BuiButton ref={trigger} size="xs" variant="ghost" aria-label={t("data.card.export")} data-bui-hint={t("data.card.export")}
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {busy ? <IconLoader size={14} aria-hidden /> : <Download size={14} aria-hidden />}
        <span className="hidden @min-[460px]/data:inline">{t("data.card.export")}</span>
        <ChevronDown size={11} aria-hidden />
      </BuiButton>
    </BuiDropdown>
  );
}

export function DataCard({ bot, card, theme, running, onCancel }: DataCardProps) {
  const grid = useRef<DataGridHandle | null>(null);
  const [view, setView] = useState<"chart" | "table">("chart");
  const target = useMemo(() => ({ cardId: card.id }), [card.id]);
  const exporter = useExportMenu(bot.id, target, grid);
  const columns: DataColumn[] = card.columns ?? [];
  const reduction = card.reduction && card.reduction.method !== "none"
    ? t("data.card.reduction", { output: formatCount(card.reduction.outputRows), input: formatCount(card.reduction.inputRows), method: t(REDUCTION_KEYS[card.reduction.method]) })
    : null;

  const status = card.status === "ready" && typeof card.rowCount === "number"
    ? <span role="status">{t(card.truncated ? "data.card.rowsTruncated" : "data.grid.count", { count: formatCount(card.rowCount), columns: columns.length })}</span>
    : null;

  const actions = <>
    {(card.status === "running" || running) && <RunningStatus onCancel={onCancel} />}
    {card.status === "ready" && card.kind === "chart" && card.vegaLite && (
      <SegmentedControl size="sm" label={card.title || t("computer.tab.data")} value={view} onChange={setView}
        options={[
          { value: "chart", label: t("data.view.chart") },
          { value: "table", label: t("data.view.table") },
        ]} />
    )}
    {card.status === "ready" && card.kind !== "text" && (
      <ExportMenu busy={exporter.busy} onExport={(format) => void exporter.exportAs(format)}
        formats={card.kind === "chart" ? ["png", "svg", "csv"] : ["csv", "parquet", "xlsx"]}
        onCopyMarkdown={card.kind === "table" || view === "table" ? () => void exporter.copyMarkdown() : undefined} />
    )}
    {exporter.notice && <span role={exporter.notice.kind} className={cn("absolute inset-x-0 bottom-full z-10 max-h-24 overflow-auto break-words border-t border-bui-line bg-bui-elevated px-3 py-2 text-[12px]", exporter.notice.kind === "alert" ? "text-bui-danger" : "text-bui-muted")} title={exporter.notice.text}>{exporter.notice.text}</span>}
  </>;

  const table = card.status === "ready" && card.kind !== "text" && !(card.kind === "chart" && card.vegaLite && view === "chart");
  const body = card.status === "running"
    ? <div className="flex min-h-0 flex-1 items-center justify-center text-[12px] text-bui-muted"><IconLoader size={18} aria-hidden="true" /></div>
    : card.status === "failed"
      ? <div role="alert" className="min-h-0 flex-1 overflow-auto px-3 py-2 text-[12px] text-bui-danger" data-testid="card-error">
          <div className="font-medium">{t("data.card.failed")}{card.error?.line ? ` · ${t("data.card.line", { line: card.error.line })}` : ""}</div>
          <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[12px]">{card.error?.message}</pre>
          {card.error?.hint && <p className="mt-1 text-bui-muted">{card.error.hint}</p>}
        </div>
      : card.kind === "chart" && card.vegaLite && view === "chart"
        ? <div className="min-h-0 flex-1 overflow-auto" data-testid="data-chart-viewport"><div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col p-3">
            {card.title && <h3 className="mb-2 line-clamp-2 shrink-0 break-words text-[14px] font-semibold leading-5" data-hint-truncated="" data-bui-hint={card.title}>{card.title}</h3>}
            <DataChart botId={bot.id} cardId={card.id} spec={card.vegaLite} rowCount={card.rowCount} theme={theme} revision={card.result ?? card.updatedAt} />
            {reduction && <p className="mt-1 shrink-0 text-[11px] text-bui-muted">{reduction}</p>}
          </div></div>
        : card.kind === "text"
          ? <div className="chat-md min-h-0 flex-1 overflow-auto px-3 py-2 text-[13px]"><ChatMarkdown text={card.text ?? ""} /></div>
          : <DataGrid botId={bot.id} target={target} columns={columns} rowCount={card.rowCount ?? 0} name={card.title} revision={card.result ?? card.updatedAt} handle={grid} footerControls={actions} />;

  return <article className="flex min-h-0 min-w-0 flex-1 flex-col text-bui-ink" data-testid={`data-card-${card.kind}`} data-card-id={card.id} aria-label={card.title}>
    {body}
    {!table && <DataResultFooter controls={actions}>{status}</DataResultFooter>}
  </article>;
}
