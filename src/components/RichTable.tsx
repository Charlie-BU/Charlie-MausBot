import { BuiButton, BuiInput, useBuiScope } from "@/beautiful";
import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Check, Copy, Download, Search, WrapText } from "lucide-react";
import { isTableAmount, tableCsv, tableRowOrder, type TableSort } from "@/lib/table-data";
import { intlLocale, t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import { columnMinimums, fitsColumns } from "@/lib/table-fit";
import { cn } from "@/lib/cn";
import { overlayPortal } from "./ModalPresence";
import { HOVER_CLOSE_GRACE_MS, placeCard } from "./LinkHoverCard";


export interface TableCell { text: string; content?: ReactNode; align?: TableAlign; vAlign?: "top" | "middle" | "bottom" }
export type TableAlign = "left" | "center" | "right" | "start" | "end";
export interface TableColumn extends TableCell { width?: number }
export interface RichTableProps {
  columns: TableColumn[];
  rows: TableCell[][];
  name?: string;
  filePreview?: boolean;
  direction?: "rtl" | "ltr";
  headless?: boolean;
}

export function RichTable({ columns, rows, name = t("table.title"), filePreview = false, direction = "ltr", headless = false }: RichTableProps) {

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [sort, setSort] = useState<TableSort>(null);
  const [wrap, setWrap] = useState(true);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const values = useMemo(() => rows.map((row) => row.map((cell) => cell.text)), [rows]);
  const order = useMemo(() => tableRowOrder(values, deferredQuery, sort), [values, deferredQuery, sort]);
  useEffect(() => {
    if (copyState === "idle") return;
    const timer = setTimeout(() => setCopyState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copyState]);
  const csv = () => tableCsv(columns.map((column) => column.text), order.map((index) => values[index]!));
  const copy = async () => {
    const result = await copyText(csv());
    if (result !== "empty") setCopyState(result);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv()], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name.replace(/\.(csv|tsv)$/i, "").replace(/[\\/:*?"<>|]/g, "_").slice(0, 150) || "table"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const search = (className: string) => (
    <label className={className}>
      <Search size={13} aria-hidden="true" className="shrink-0 text-bui-faint" />
      <BuiInput unstyled value={query} onChange={setQuery} aria-label={t("table.search")}
        placeholder={t("table.search")} className="bui-table-search min-w-0 flex-1 bg-transparent text-[13px] text-bui-ink outline-none placeholder:text-bui-faint" />
    </label>
  );
  const sortBy = (column: number) => setSort(sort?.column !== column ? { column, descending: false } : !sort.descending ? { column, descending: true } : null);
  const cardScope = useBuiScope(cn("rich-table max-w-full overflow-hidden rounded-bui-card bg-bui-surface text-bui-ink shadow-bui-card",
    filePreview ? "w-full" : "w-fit min-w-[min(100%,var(--chat-prose-max))]"));
  return <div className="chat-table">
    <div {...cardScope} dir="ltr">
      <div className="flex min-h-11 flex-wrap items-center gap-1.5 border-b border-bui-line bg-bui-surface px-2.5 py-1.5">
        {search("flex h-8 min-w-28 flex-1 items-center gap-2 rounded-bui-control bg-bui-inset px-2.5 text-bui-muted shadow-bui-hairline transition-shadow focus-within:ring-2 focus-within:ring-bui-brand/35")}
        <BuiButton variant="ghost" size="sm" aria-label={t("table.wrap")} data-bui-hint={t("table.wrap")} aria-pressed={wrap} onClick={() => setWrap(!wrap)} className={cn(wrap && "bg-bui-selected text-bui-ink")} icon={<WrapText size={14} />} />
        <BuiButton variant="ghost" size="sm" aria-label={t("table.copy")} data-bui-hint={t("table.copy")} onClick={() => void copy()} icon={copyState === "copied" ? <Check size={14} className="text-bui-success" /> : <Copy size={14} />} />
        <BuiButton variant="ghost" size="sm" aria-label={t("table.download")} data-bui-hint={t("table.download")} onClick={download} icon={<Download size={14} />} />
      </div>
      <TableViewport columns={columns} rows={rows} order={order} name={name} wrap={wrap} large={filePreview} sort={sort} direction={direction} headless={headless} onSort={sortBy} />
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-bui-line bg-bui-inset/60 px-3.5 py-1.5 text-[11px] font-medium tabular-nums text-bui-muted">
        <span role="status">{t("table.count", { shown: order.length.toLocaleString(intlLocale()), total: rows.length.toLocaleString(intlLocale()), columns: columns.length })}</span>
        {copyState !== "idle" && <span role={copyState === "failed" ? "alert" : "status"}>{t(copyState === "failed" ? "table.copyFailed" : "table.copied")}</span>}
      </footer>
    </div>
  </div>;
}

function useTableTooltip() {
  const [preview, setPreview] = useState<{ anchor: HTMLElement; key: string; text: string; hover: boolean } | null>(null);
  const close = useCallback(() => setPreview(null), []);
  const tooltip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();
  const clipped = (element: HTMLElement) => element.scrollWidth > element.clientWidth;
  const closeSoon = (anchor: HTMLElement) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreview(current => current?.anchor === anchor ? null : current), HOVER_CLOSE_GRACE_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!preview) return;
    const { anchor } = preview;
    const update = () => {
      const card = tooltip.current;
      if (!anchor.isConnected || !clipped(anchor)) { close(); return; }
      if (!card) return;
      const { left, top } = placeCard(anchor.getBoundingClientRect(), card.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.contains(event.target) && !tooltip.current?.contains(event.target)) close();
    };
    const scroll = (event: Event) => { if (event.target !== tooltip.current) close(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", scroll, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", scroll, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
      clearTimeout(timer.current);
    };
  }, [preview, close]);
  const bind = (key: string, text: string) => ({
    tabIndex: text.length > 24 ? 0 : undefined,
    "aria-describedby": preview?.key === key ? id : undefined,
    onPointerEnter(event: React.PointerEvent<HTMLElement>) {
      if (event.pointerType === "touch") return;
      clearTimeout(timer.current);
      const anchor = event.currentTarget;
      setPreview(clipped(anchor) ? { anchor, key, text, hover: true } : null);
    },
    onPointerLeave(event: React.PointerEvent<HTMLElement>) {
      if (event.pointerType !== "touch" && preview?.hover) closeSoon(event.currentTarget);
    },
    onFocus(event: React.FocusEvent<HTMLElement>) {
      const anchor = event.currentTarget;
      if (anchor === event.target && anchor.matches(":focus-visible") && clipped(anchor)) setPreview({ anchor, key, text, hover: false });
    },
    onBlur(event: React.FocusEvent<HTMLElement>) {
      if (preview?.anchor === event.currentTarget && event.currentTarget === event.target) setPreview(null);
    },
    onClick(event: React.MouseEvent<HTMLElement>) {
      const anchor = event.currentTarget;
      if (event.defaultPrevented || (event.target instanceof Element && event.target.closest("a, button, input, select, textarea"))) return;
      if (!clipped(anchor) || window.getSelection()?.type === "Range") return;
      setPreview(current => current?.anchor === anchor ? (current.hover ? current : null) : { anchor, key, text, hover: false });
    },
  });
  return { bind, close, card: preview && overlayPortal(
    <div ref={tooltip} id={id} role="tooltip" data-look="tooltip" dir="auto"
      className="fixed z-50 max-h-[min(50dvh,20rem)] w-max max-w-[min(28rem,calc(100vw-1rem))] overflow-auto overscroll-contain whitespace-pre-wrap rounded-bui-card bg-bui-surface px-3 py-2 text-sm leading-5 text-bui-ink shadow-bui-overlay ring-1 ring-bui-line [overflow-wrap:anywhere]"
      onPointerEnter={() => clearTimeout(timer.current)}
      onPointerLeave={() => { if (preview.hover) closeSoon(preview.anchor); }}>
      {preview.text}
    </div>, document.body,
  ) };
}

function TableViewport({ columns, rows, order, name, wrap, large, sort, onSort, direction, headless = false }: RichTableProps & {
  order: number[]; wrap: boolean; large: boolean; sort: TableSort; onSort: (column: number) => void;
}) {
  const { bind, close, card } = useTableTooltip();
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLTableSectionElement>(null);
  const [headingHeight, setHeadingHeight] = useState(40);
  useEffect(() => {
    if (!heading.current) return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setHeadingHeight(entry.target.getBoundingClientRect().height); });
    observer.observe(heading.current);
    return () => observer.disconnect();
  }, []);
  const virtual = order.length > 80;
  const minimums = useMemo(() => columnMinimums(columns.map((column) => column.text), rows.map((row) => row.map((cell) => cell.text))), [columns, rows]);
  const [available, setAvailable] = useState<number | null>(null);
  const fitGrowth = useRef(0);
  const prevFit = useRef(true);
  useEffect(() => {
    const element = scroll.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const measured = element.clientWidth;
      setAvailable(measured ? Math.max(1, measured - fitGrowth.current) : null);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fit = fitsColumns({ wrap, virtual, minimums, available });
  // Switching to a wider fixed table can widen a shrink-to-fit parent (like a flex chat bubble); subtract that
  // self-induced growth while measuring so ResizeObserver does not bounce fit back to true every frame.
  useLayoutEffect(() => {
    const wasFit = prevFit.current;
    prevFit.current = fit;
    if (fit) {
      fitGrowth.current = 0;
      return;
    }
    if (!wasFit || !wrap || virtual || available === null) return;
    const after = scroll.current?.clientWidth ?? 0;
    if (after > available) fitGrowth.current = after - available;
  }, [fit, wrap, virtual, available]);
  const widths = useMemo(() => columns.map((column, index) => column.width ?? Math.min(320, Math.max(140,
    Math.max(column.text.length, ...rows.slice(0, 100).map((row) => Math.min(40, row[index]?.text.length ?? 0))) * 7 + 40,
  ))), [columns, rows]);
  const numeric = useMemo(() => columns.map((_, index) => {
    const nonempty = rows.slice(0, 200).map((row) => row[index]?.text.trim() ?? "").filter(Boolean);
    return nonempty.length > 0 && nonempty.every(isTableAmount);
  }), [columns, rows]);
  const virtualizer = useVirtualizer({ count: order.length, getScrollElement: () => scroll.current, estimateSize: () => 42,
    getItemKey: (index) => order[index]!, overscan: 6, enabled: virtual, initialRect: { width: 800, height: 400 }, scrollMargin: headingHeight });
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [order]);
  useEffect(close, [close, order, wrap]);
  useEffect(() => { virtualizer.measure(); }, [wrap, widths, virtualizer]);
  const items = virtual ? virtualizer.getVirtualItems() : order.map((id, index) => ({ key: id, index, start: 0, end: 0 }));
  const before = virtual && items.length ? Math.max(0, items[0]!.start - headingHeight) : 0;
  const after = virtual && items.length ? Math.max(0, virtualizer.getTotalSize() - items.at(-1)!.end + headingHeight) : 0;
  const alignment = (column: TableColumn, index: number) => column.align ?? (numeric[index] || direction === "rtl" ? "right" : "left");
  const sortLabel = (column: TableColumn, index: number) => t("table.sort", { column: column.text || index + 1 });
  const header = (column: TableColumn, index: number) => column.content ?? (column.text || t("table.column", { number: index + 1 }));
  const arrow = (index: number, className?: string) => sort?.column === index && sort.descending ? <ArrowDown size={12} className={className} /> : <ArrowUp size={12} className={cn(className, sort?.column !== index && "opacity-35")} />;
  return <div ref={scroll} tabIndex={fit ? undefined : 0} role="region" aria-label={name}
    className="bui-scroll overflow-auto overscroll-x-contain touch-pan-x touch-pan-y focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-bui-brand/60"
    style={{ maxHeight: large ? "65dvh" : virtual || !wrap ? 400 : undefined }} data-fit={fit || undefined}>
    <table dir={direction} aria-label={name} aria-rowcount={order.length + 1} className={cn("border-separate border-spacing-0 text-[13px]", fit ? "w-full table-auto" : "min-w-full table-fixed")} style={fit ? undefined : { width: widths.reduce((a, b) => a + b, 0) }}>
      {!fit && <colgroup>{widths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>}
      <thead ref={heading} hidden={headless} className="sticky top-0 z-10 bg-bui-inset"><tr aria-rowindex={1}>
        {columns.map((column, index) => <th key={index} scope="col" aria-sort={sort?.column === index ? sort.descending ? "descending" : "ascending" : "none"}
          className="h-9 border-b border-e border-bui-line border-e-bui-line-soft px-3.5 py-1.5 text-[12px] font-semibold text-bui-muted last:border-e-0" style={{ textAlign: alignment(column, index) }}>
          <div className="inline-flex max-w-full items-center gap-1 whitespace-nowrap" style={fit ? { minWidth: minimums[index] } : undefined}>
            <span dir="auto" className="min-w-0 truncate" {...(column.text ? bind(`heading:${index}`, column.text) : {})}>{header(column, index)}</span>
            <BuiButton variant="ghost" size="xs" className="size-5 rounded-bui-chip" aria-label={sortLabel(column, index)} data-bui-hint={sortLabel(column, index)} onClick={() => onSort(index)} icon={arrow(index)} />
          </div>
        </th>)}
      </tr></thead>
      <tbody>
        {before > 0 && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: before, padding: 0 }} /></tr>}
        {items.map((item) => <tr key={item.key} data-index={item.index} ref={virtual ? virtualizer.measureElement : undefined} aria-rowindex={item.index + 2}
          className="transition-colors duration-100 interaction:bg-bui-hover">
          {columns.map((column, index) => {
            const cell = rows[order[item.index]!]![index];
            return <td key={index} className={cn("border-e border-bui-line-soft px-3.5 py-2.5 align-top leading-5 text-bui-ink tabular-nums last:border-e-0", (item.index < order.length - 1 || after > 0) && "border-b")} style={{ textAlign: cell?.align ?? alignment(column, index), verticalAlign: cell?.vAlign }}>
              <div dir="auto" {...(!wrap && cell?.text ? bind(`${item.key}:${index}`, cell.text) : {})} className={wrap ? "whitespace-pre-wrap break-words [overflow-wrap:anywhere]" : "truncate"}>{cell?.content ?? cell?.text}</div>
            </td>;
          })}
        </tr>)}
        {after > 0 && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: after, padding: 0 }} /></tr>}
      </tbody>
    </table>
    {card}
    {order.length === 0 && <p className="p-8 text-center text-sm text-bui-muted">{t(rows.length ? "table.noResults" : "table.empty")}</p>}
  </div>;
}
