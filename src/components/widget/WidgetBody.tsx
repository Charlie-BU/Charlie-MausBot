import { BuiButton, BuiRadio, GlideMenu } from "@/beautiful";
import { Fragment, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { nextChoiceIndex } from "@/lib/menu-keys";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { widgetNumber, widgetString, widgetTakesOther, type WidgetNode } from "../../../shared/widget";
import { useWidgetForm, WidgetOtherInput } from "./WidgetControls";
import { WIDGET_ROW, WIDGET_ROW_CONTROLS, WidgetListRow, WidgetNodeView } from "./WidgetNodes";
import { ALIGN, fourSides, kids } from "./widget-style";

const isRow = (node: WidgetNode | undefined): boolean => node?.type === "Row" || node?.type === "Checkbox";
const isRows = (node: WidgetNode | undefined): boolean => isRow(node) || node?.type === "ListViewItem";

function roomBetween(above: WidgetNode | undefined, below: WidgetNode | undefined): number {
  if (!above || !below || above.type === "Divider" || below.type === "Divider") return 0;
  return isRow(above) && isRow(below) ? 0 : 12;
}

export function WidgetBody({ root, headed }: { root: WidgetNode; headed: boolean }) {
  const children = kids(root);
  if (root.type === "ListView") return <ListBody root={root} items={children} headed={headed} />;
  if (!children.length) return null;
  const [top, right, bottom, left] = fourSides(root.padding)
    ?? [headed ? 0 : isRows(children[0]) ? 6 : 16, 16, isRows(children[children.length - 1]) ? 6 : 16, 16];
  return (
    <div className="flex min-w-0 flex-col" style={{ padding: `${top}px ${right}px ${bottom}px ${left}px` }}>
      {children.map((child, index) => {
        const room = roomBetween(children[index - 1], child);
        return (
          <Fragment key={child.id ?? index}>
            {room > 0 && <div aria-hidden="true" className="shrink-0" style={{ height: room }} />}
            <WidgetNodeView
              node={child}
              where={{
                axis: "col",
                gap: roomBetween(child, children[index + 1]),
                card: { top: index === 0 ? top : 0, left, right },
                room: [isRow(children[index - 1]) ? 0 : 12, isRow(children[index + 1]) ? 0 : 12],
              }}
            />
          </Fragment>
        );
      })}
    </div>
  );
}

function ListBody({ root, items, headed }: { root: WidgetNode; items: WidgetNode[]; headed: boolean }) {
  const [all, setAll] = useState(false);
  const form = useWidgetForm();
  const limit = widgetNumber(root, "limit");
  const name = widgetString(root, "name");
  const chosenAt = name ? items.findIndex((item) => item.value === form.values[name]) : -1;
  const shown = limit && !all && items.length > limit && chosenAt < limit ? items.slice(0, limit) : items;
  if (!items.length) return null;
  const more = shown.length < items.length && (
    <BuiButton data-glide-row="" variant="ghost"
      onClick={() => setAll(true)}
      className="bui-menu-item min-h-11 px-3 font-medium"
    >
      {t("widget.showAll", { count: items.length })}
    </BuiButton>
  );
  return (
    <div className={cn("flex min-w-0 flex-col px-2 pb-2", !headed && "pt-2")}>
      {name ? <ChoiceRows rows={shown} name={name} required={root.required === true} takesOther={widgetTakesOther(root)} more={more} /> : (
        <>
          <div role="list" className="flex min-w-0 flex-col">
            {shown.map((item, index) => (
              <div role="listitem" key={item.id ?? index} className="flex min-w-0">
                {item.type === "ListViewItem" ? <WidgetListRow node={item} /> : <WidgetNodeView node={item} where={{ axis: "col", gap: 0 }} />}
              </div>
            ))}
          </div>
          {more}
        </>
      )}
    </div>
  );
}


function ChoiceRows({ rows, name, required, takesOther, more }: { rows: WidgetNode[]; name: string; required: boolean; takesOther: boolean; more: ReactNode }) {
  const form = useWidgetForm();
  const group = useRef<HTMLDivElement>(null);
  const groupId = useId();
  const otherField = useRef<HTMLInputElement>(null);
  const [focusOther, setFocusOther] = useState(false);
  const chosen = form.values[name];
  const choosingOther = Object.hasOwn(form.other, name);
  const invalid = form.invalid === name;
  const count = rows.length + (takesOther ? 1 : 0);
  const stop = choosingOther ? rows.length : Math.max(0, rows.findIndex((row) => row.value === chosen));
  const choose = (index: number, pointer: boolean) => {
    if (form.locked) return;
    if (index === rows.length) {
      if (choosingOther && pointer) otherField.current?.focus();
      setFocusOther(pointer);
      form.chooseOther(name);
      return;
    }
    const row = rows[index];
    if (typeof row?.value === "string") form.setValue(name, row.value);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (form.locked || event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const next = event.key === " " || event.key === "Enter" ? index : nextChoiceIndex(event.key, index, count, rtl);
    if (next === null) return;
    event.preventDefault();
    choose(next, false);
    group.current?.querySelectorAll<HTMLInputElement>("[data-widget-choice]")[next]?.focus();
  };
  const choice = (index: number, checked: boolean, label: ReactNode) => {
    const labelId = `${groupId}-${index}`;
    return <>
      <BuiRadio data-widget-choice="" name={groupId} value={index} checked={checked} disabled={form.locked}
        aria-labelledby={labelId} aria-invalid={invalid || undefined} aria-describedby={invalid ? form.errorId : undefined}
        onChange={() => choose(index, true)} onKeyDown={event => onKeyDown(event, index)}
        onClick={() => { if (checked && index === rows.length) otherField.current?.focus(); }}
        tabIndex={index === stop && !form.locked ? 0 : -1}
        data-widget-field={index === stop ? name : undefined} className="size-[18px] aria-invalid:outline aria-invalid:outline-bui-danger" />
      <div className="contents" id={labelId}>{label}</div>
    </>;
  };
  return (
    <>
      <GlideMenu
        ref={group}
        role="radiogroup"
        aria-label={form.fields.get(name)?.label ?? name}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? form.errorId : undefined}
        className="flex min-w-0 flex-col"
      >
        {rows.map((row, index) => {
          const checked = !choosingOther && typeof row.value === "string" && row.value === chosen;
          const gap = widgetNumber(row, "gap") ?? 12;
          return (
            <div
              key={row.id ?? index}
              data-glide-row="" aria-disabled={form.locked || undefined}
              onClick={(event) => {
                const inner = (event.target as Element).closest(WIDGET_ROW_CONTROLS);
                if (!inner) choose(index, true);
              }}
              className={cn(
                WIDGET_ROW, ALIGN[widgetString(row, "align") ?? "center"], "transition-colors",
                checked && "bg-bui-inset", (checked || !form.locked) && "group/row", !form.locked && "cursor-pointer",
              )}
              style={{ gap }}
            >
              {choice(index, checked, kids(row).map((child, at) => <WidgetNodeView key={child.id ?? at} node={child} where={{ axis: "row", gap, item: true, lead: at === 0 }} />))}
            </div>
          );
        })}
        {more}
        {takesOther && (
          <div
            data-glide-row="" aria-disabled={form.locked || undefined}
            onClick={event => { if (!(event.target instanceof HTMLInputElement)) choose(rows.length, true); }}
            className={cn(WIDGET_ROW, ALIGN.center, "gap-3 transition-colors", choosingOther && "bg-bui-inset", !form.locked && "cursor-pointer")}
          >
            {choice(rows.length, choosingOther,
              <span dir="auto" className="min-w-0 text-[14px] leading-5 text-bui-ink">{t("question.other")}</span>)}
          </div>
        )}
      </GlideMenu>
      {choosingOther && (
        <div className="px-3 pb-1 pt-1.5">
          <WidgetOtherInput ref={otherField} name={name} disabled={form.locked} focus={focusOther} />
        </div>
      )}
    </>
  );
}
