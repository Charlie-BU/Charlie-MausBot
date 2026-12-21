import { BuiButton } from "@/beautiful";
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Maximize2 } from "lucide-react";
import { isTableAmount, tableCsv } from "@/lib/table-data";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { RichTableProps } from "./RichTable";

export function CompactMarkdownTable({
  columns,
  rows,
  direction = "ltr",
  onExpand,
}: Pick<RichTableProps, "columns" | "rows" | "direction"> & { onExpand: () => void }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copyState === "idle") return;
    const timer = setTimeout(() => setCopyState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [copyState]);

  const numeric = useMemo(() => columns.map((_, index) => {
    const nonempty = rows.slice(0, 200).map((row) => row[index]?.text.trim() ?? "").filter(Boolean);
    return nonempty.length > 0 && nonempty.every(isTableAmount);
  }), [columns, rows]);
  const alignment = (columnIndex: number) =>
    columns[columnIndex]?.align ?? (numeric[columnIndex] || direction === "rtl" ? "right" : "left");

  const copyCsv = async () => {
    const csv = tableCsv(
      columns.map((c) => c.text),
      rows.map((r) => r.map((cell) => cell.text)),
    );
    const result = await copyText(csv);
    if (result !== "empty") setCopyState(result);
  };

  return (
    <div className="chat-table group/table relative my-2">
      <div className="relative w-fit min-w-[min(100%,var(--chat-prose-max))] max-w-full overflow-hidden rounded-bui-card bg-bui-surface text-bui-ink shadow-bui-card" dir="ltr">
        <div className="absolute end-1.5 top-1 z-10 flex items-center gap-0.5 rounded-bui-control bg-bui-surface/95 p-0.5 opacity-0 shadow-bui-hairline backdrop-blur-xs transition-opacity duration-150 group-hover/table:opacity-100 group-focus-within/table:opacity-100 touch:opacity-100">
          <BuiButton variant="ghost" size="xs"
            aria-label={t("table.copy")}
            data-bui-hint={t("table.copy")}
            onClick={() => void copyCsv()} icon={copyState === "copied" ? <Check size={13} className="text-bui-success" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />} />
          <BuiButton variant="ghost" size="xs"
            aria-label={t("table.search")}
            data-bui-hint={t("table.search")}
            onClick={onExpand} icon={<Maximize2 size={13} aria-hidden="true" />} />
        </div>
        <div className="bui-scroll overflow-x-auto overscroll-x-contain touch-pan-x touch-pan-y">
          <table dir={direction} aria-label={t("table.title")} className="w-full border-separate border-spacing-0 text-[13px]">
            <thead className="bg-bui-inset">
              <tr>
                {columns.map((column, index) => (
                  <th
                    key={index}
                    scope="col"
                    className="h-9 border-b border-e border-bui-line border-e-bui-line-soft px-3.5 py-2 text-start text-[12px] font-semibold text-bui-muted last:border-e-0"
                    style={{ textAlign: alignment(index) }}
                  >
                    <span dir="auto" className="block whitespace-nowrap">{column.content ?? column.text}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="transition-colors duration-100 interaction:bg-bui-hover">
                  {columns.map((_column, colIndex) => {
                    const cell = row[colIndex];
                    return (
                      <td
                        key={colIndex}
                        className={cn(
                          "border-e border-e-(--b-border-soft) px-3.5 py-2.5 align-top leading-5 text-bui-ink tabular-nums last:border-e-0",
                          rowIndex < rows.length - 1 && "border-b border-b-(--b-border-soft)",
                        )}
                        style={{ textAlign: cell?.align ?? alignment(colIndex), verticalAlign: cell?.vAlign }}
                      >
                        <div dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                          {cell?.content ?? cell?.text}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
