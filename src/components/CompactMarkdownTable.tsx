import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Maximize2 } from "lucide-react";
import { isTableAmount, tableCsv } from "@/lib/table-data";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { RichTableProps } from "./RichTable";

/** Compact Grok-style card table for short markdown tables without toolbar chrome. */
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
    <div className="chat-table group/table relative my-1">
      <div className="w-fit min-w-[min(100%,var(--chat-prose-max))] max-w-full overflow-hidden rounded-xl border border-hairline-subtle bg-panel text-ink" dir="ltr">
        <div className="flex items-center justify-end gap-1 border-b border-hairline-subtle bg-raised/25 px-2 py-1">
          <button
            type="button"
            className="table-action"
            aria-label={t("table.copy")}
            title={t("table.copy")}
            onClick={() => void copyCsv()}
          >
            {copyState === "copied" ? <Check size={13} className="text-success" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="table-action"
            aria-label={t("table.search")}
            title={t("table.search")}
            onClick={onExpand}
          >
            <Maximize2 size={13} aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-x-auto overscroll-x-contain touch-pan-x touch-pan-y">
          <table dir={direction} aria-label={t("table.title")} className="w-full border-separate border-spacing-0 text-[14px]">
            <thead className="bg-raised/45">
              <tr>
                {columns.map((column, index) => (
                  <th
                    key={index}
                    scope="col"
                    className="border-b border-hairline-subtle px-3 py-2 text-start font-medium text-ink"
                    style={{ textAlign: alignment(index) }}
                  >
                    <span dir="auto" className="block whitespace-nowrap">{column.content ?? column.text}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className={cn("interaction:bg-raised/40", rowIndex % 2 === 1 && "bg-inset/25")}>
                  {columns.map((_column, colIndex) => {
                    const cell = row[colIndex];
                    return (
                      <td
                        key={colIndex}
                        className={cn("px-3 py-2 align-top tabular-nums", rowIndex < rows.length - 1 && "border-b border-hairline/15")}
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
