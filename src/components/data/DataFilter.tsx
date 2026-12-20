import { BuiButton, BuiInput, GlideMenu } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, CalendarDays, Check, Columns3, Hash, ListFilter, Search, ToggleLeft, Type } from "lucide-react";
import type { DataColumn } from "../../../shared/data-surface";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { t } from "@/lib/i18n";
import { isNumericType, isTemporalType } from "./data-format";

export interface DataFilterValue { column?: string; text: string }

export function DataFilter({ columns, value, onChange }: { columns: DataColumn[]; value: DataFilterValue; onChange: (value: DataFilterValue) => void }) {
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(true);
  const [search, setSearch] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const active = Boolean(value.text.trim());
  const selected = value.column ?? t("data.filter.allColumns");
  const matches = columns.filter((column) => column.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  usePopoverDismiss(open, root, () => setOpen(false));
  useEffect(() => { if (open) input.current?.focus(); }, [open, choosing]);
  const choose = (column?: string) => { onChange({ ...value, column }); setChoosing(false); };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus();
    } else if (choosing && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-filter-option]")];
      const index = options.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "ArrowDown" ? index + 1 : index - 1;
      event.preventDefault();
      if (next < 0) input.current?.focus();
      else options[Math.min(next, options.length - 1)]?.focus();
    }
  };
  return <div ref={root} className="relative min-w-0" onBlur={(event) => {
    if (event.relatedTarget && !root.current?.contains(event.relatedTarget as Node)) setOpen(false);
  }}>
    <BuiButton variant="ghost" ref={trigger} aria-label={t("data.filter.button")} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      data-bui-hint={active ? `${selected}: ${value.text}` : t("data.filter.button")} data-active={active}
      onClick={() => { setChoosing(!active); setSearch(""); setOpen(!open); }}
      className="h-auto p-0 whitespace-normal bui-data-filter">
      <ListFilter size={14} aria-hidden="true" /><span>{t("data.filter.button")}</span>
      {active && <span className="max-w-40 truncate text-[11px]">· {selected}</span>}
    </BuiButton>
    <OverlayPresence>{open && <div id={id} role="dialog" aria-label={t("data.grid.filter")} data-testid="data-filter-popover" onKeyDown={onKeyDown}
      className="bui-flyout absolute start-0 top-full z-40 mt-1 flex max-h-[min(20rem,calc(100cqh-5.5rem))] w-64 max-w-[calc(100cqw-1.5rem)] flex-col overflow-hidden">
      {choosing ? <>
        <label className="flex shrink-0 items-center gap-2 border-b border-bui-line px-3 py-2 text-bui-muted">
          <Search size={14} aria-hidden="true" />
          <BuiInput ref={input} value={search} onChange={setSearch} aria-label={t("data.filter.searchColumns")} placeholder={t("data.filter.searchColumns")}
            className="bui-table-search" />
        </label>
        <GlideMenu className="min-h-0 overflow-y-auto p-1">
          <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" data-filter-option onClick={() => choose()}>
            <Columns3 size={14} className="text-bui-muted" aria-hidden="true" /><span className="flex-1">{t("data.filter.allColumns")}</span>{value.column === undefined && <Check size={13} aria-hidden="true" />}
          </BuiButton>
          {matches.map((column) => {
            const Icon = isNumericType(column.type) ? Hash : isTemporalType(column.type) ? CalendarDays : /^BOOLEAN$/i.test(column.type) ? ToggleLeft : Type;
            return <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" key={column.name} data-filter-option aria-label={column.name} data-bui-hint={`${column.name} · ${column.type}`} onClick={() => choose(column.name)}>
              <Icon size={14} className="shrink-0 text-bui-muted" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{column.name}</span>{value.column === column.name && <Check size={13} aria-hidden="true" />}
            </BuiButton>;
          })}
          {matches.length === 0 && <p className="px-2 py-2 text-xs text-bui-muted">{t("data.filter.noColumns")}</p>}
        </GlideMenu>
      </> : <>
        <div className="flex shrink-0 items-center gap-2 border-b border-bui-line px-2 py-1.5">
          <BuiButton variant="ghost" size="sm" aria-label={t("data.filter.chooseColumn")} data-bui-hint={t("data.filter.chooseColumn")} onClick={() => { setChoosing(true); setSearch(""); }} icon={<ArrowLeft size={14} aria-hidden="true" />} />
          <span className="truncate text-xs" data-hint-truncated="" data-bui-hint={selected}>{selected}</span>
        </div>
        <div className="min-h-0 overflow-y-auto p-3">
          <label className="flex flex-col gap-1.5 text-[11px] text-bui-muted">{t("data.filter.contains")}
            <BuiInput ref={input} value={value.text} onChange={(text) => onChange({ ...value, text })} aria-label={t("data.filter.value")} placeholder={t("data.filter.value")}
              className="w-full" />
          </label>
          <BuiButton variant="ghost" size="sm" disabled={!value.text && value.column === undefined} className="mt-2" onClick={() => { onChange({ text: "" }); setChoosing(true); setSearch(""); }}>{t("data.filter.clear")}</BuiButton>
        </div>
      </>}
    </div>}</OverlayPresence>
  </div>;
}
