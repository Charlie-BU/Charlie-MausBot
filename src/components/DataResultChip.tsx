import { BuiButton } from "@/beautiful";
import { useId, useState } from "react";
import { ArrowUpRight, ChartNoAxesCombined, ChevronRight, Table2 } from "lucide-react";
import { useStore, type Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { InlineDataChart } from "./data/InlineDataChart";

export function DataResultChip({ message }: { message: Message }) {
  const { state, dispatch } = useStore();
  const [expanded, setExpanded] = useState(false);
  const queryId = useId();
  const result = message.dataResult;
  if (!result) return null;
  const chart = result.kind === "chart";
  const Icon = chart ? ChartNoAxesCombined : Table2;
  const companion = window.ogb?.remoteClient?.active === true;
  const available = !companion && state.bots.some((bot) => bot.id === result.botId);
  return (
    <div data-data-result={result.cardId} className="w-full max-w-[min(var(--chat-prose-max),var(--chat-card-pct))] overflow-hidden rounded-bui-card bg-bui-surface text-sm shadow-bui-card">
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <Icon size={16} className="shrink-0 text-bui-muted" aria-hidden="true" />
        {result.sql ? <BuiButton variant="text" aria-expanded={expanded} aria-controls={queryId}
          onClick={() => setExpanded(!expanded)} className="flex min-w-0 items-center gap-1.5 font-medium text-bui-ink">
          <span className="truncate" data-hint-truncated="" data-bui-hint={result.title}>{result.title}</span>
          <ChevronRight size={13} className={`shrink-0 text-bui-muted ${expanded ? "rotate-90" : ""}`} aria-hidden="true" />
        </BuiButton> : <span className="min-w-0 truncate text-bui-ink" data-hint-truncated="" data-bui-hint={result.title}>{result.title}</span>}
        <BuiButton variant="link"
          disabled={!available}
          data-bui-hint={companion ? t("data.openInWorkspace") : undefined}
          onClick={() => dispatch({ type: "openDataResult", botId: result.botId, cardId: result.cardId })}
          className="ms-auto inline-flex shrink-0 items-center gap-1"
        >
          {t("data.openResult")}<ArrowUpRight size={13} aria-hidden="true" />
        </BuiButton>
      </div>
      {result.sql && expanded && <div id={queryId} className="border-t border-dashed border-bui-line bg-bui-inset/45 px-3.5 py-2.5">
        <div className="mb-1 text-[11px] font-medium text-bui-muted">{t("data.card.sql")}</div>
        <pre dir="ltr" className="max-h-64 overflow-auto rounded-bui-control bg-bui-inset p-2.5 font-mono text-xs whitespace-pre-wrap break-words text-bui-ink shadow-bui-hairline"><code>{result.sql}</code></pre>
      </div>}
      {chart && <InlineDataChart botId={result.botId} cardId={result.cardId} title={result.title} />}
    </div>
  );
}
