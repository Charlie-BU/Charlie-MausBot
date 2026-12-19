import { BuiAction, BuiEmpty, BuiSkeleton } from "@/beautiful";
import { whenLabel } from "@/lib/schedule-label";
import { t } from "@/lib/i18n";

export interface HistoryRow {
  id: string;
  at: number;
  actor: string;
  via: string;
  field: string;
  summary: string;
  canRestore?: boolean;
  restoreUnavailableReason?: string;
  before?: string;
  after?: string;
}

export function HistorySection({
  bot,
  rows,
  refreshError,
  onRollback,
  rollingBack,
}: {
  bot: { id: string };
  rows: HistoryRow[] | null;
  refreshError?: boolean;
  onRollback: (id: string) => void;
  rollingBack?: boolean;
}) {
  if (!rows) {
    return <BuiSkeleton label={t("history.loading")} />;
  }
  if (rows.length === 0) {
    return <BuiEmpty description={t("history.empty")} />;
  }

  const sorted = [...rows].sort((a, b) => b.at - a.at);

  return (
    <div className="flex flex-col gap-2">
      {refreshError && (
        <div className="rounded-bui-control bg-bui-inset px-3 py-2 text-[13px] text-bui-muted">{t("history.refreshError")}</div>
      )}
      {sorted.map((row) => (
        <div key={`${bot.id}-${row.id}`} className="bui-card min-w-0 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-bui-ink">
              <span className="text-bui-muted">{whenLabel(row.at)}</span>
              {" · "}
              <span>
                {row.actor} via {row.via}
              </span>
              {" · "}
              <span>{row.summary}</span>
            </div>
            {row.field === "soul" && row.canRestore === true && (
              <BuiAction kind="link"
                disabled={rollingBack}
                onClick={() => onRollback(row.id)}
                className="shrink-0"
              >
                {t("history.undo")}
              </BuiAction>
            )}
          </div>
          {row.field === "soul" && row.canRestore !== true && (
            <p className="mt-2 text-[12px] leading-relaxed text-bui-muted">
              {row.restoreUnavailableReason ?? t("history.restoreUnavailable")}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
