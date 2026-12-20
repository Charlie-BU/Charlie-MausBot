import { BuiButton, BuiSelect } from "@/beautiful";
import { useMemo } from "react";
import { ChevronDown, Clock, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import { widgetNumber, widgetString, type WidgetNode } from "../../../shared/widget";
import { useWidgetField, WIDGET_BARE, WIDGET_FIELD, WIDGET_FIELD_ACTION } from "./WidgetControls";

const DAY = 24 * 60;

function minutesOf(time: string | undefined): number | undefined {
  const match = time ? /^(\d{1,2}):(\d{2})$/.exec(time) : null;
  const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
  return minutes !== undefined && minutes < DAY && Number(match![2]) < 60 ? minutes : undefined;
}

const timeOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function widgetTime(value: string): string {
  const minutes = minutesOf(value.trim());
  return minutes === undefined ? "" : timeOf(minutes);
}

export function widgetTimeSlots(node: WidgetNode, held = ""): string[] {
  const from = minutesOf(widgetString(node, "min")) ?? 0;
  const to = minutesOf(widgetString(node, "max")) ?? DAY - 1;
  const step = Math.min(60, Math.max(1, Math.round(widgetNumber(node, "step") ?? 15)));
  const slots: string[] = [];
  for (let at = from; at <= to; at += step) slots.push(timeOf(at));
  const value = minutesOf(held);
  if (value !== undefined && value >= from && value <= to && !slots.includes(timeOf(value))) {
    slots.push(timeOf(value));
    slots.sort();
  }
  return slots;
}

let format: { locale: string; clock: Intl.DateTimeFormat } | undefined;

export function widgetTimeLabel(time: string): string {
  const minutes = minutesOf(time);
  if (minutes === undefined) return time;
  const locale = intlLocale();
  if (format?.locale !== locale) format = { locale, clock: new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }) };
  return format.clock.format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));
}

function nearNow(slots: string[]): number {
  const now = new Date();
  const at = slots.findIndex((slot) => (minutesOf(slot) ?? 0) >= now.getHours() * 60 + now.getMinutes());
  return at >= 0 ? at : slots.length - 1;
}

function seek(slots: string[], typed: string): number {
  const text = typed.toLowerCase().replace(/[\s:.]/g, "");
  const digits = typed.replace(/\D/g, "");
  // Prefer an hour prefix: "11" must reach 11:00 before it matches 1:15.
  if (/^\d{1,4}$/.test(typed)) {
    const prefix = digits.length === 1 ? "0" + digits : digits;
    const exact = slots.findIndex(slot => slot.replace(":", "").startsWith(prefix));
    if (exact >= 0) return exact;
  }
  if (/^\d{1,2}[:.]\d{0,2}$/.test(typed)) {
    const [hour, minute] = typed.split(/[:.]/);
    return slots.findIndex(slot => slot.startsWith(`${hour!.padStart(2, "0")}:${minute}`));
  }
  return slots.findIndex((slot) => {
    const plain = slot.replace(":", "");
    return widgetTimeLabel(slot).toLowerCase().replace(/[\s:.]/g, "").startsWith(text)
      || (digits.length > 0 && (plain.startsWith(digits) || plain.replace(/^0/, "").startsWith(digits)));
  });
}

export function WidgetTimePicker({ node, bare }: { node: WidgetNode; bare: boolean }) {
  const field = useWidgetField(node);
  const { required, disabled, id, "aria-label": label, ...control } = field.control;
  const value = widgetTime(field.text);
  const slots = useMemo(() => widgetTimeSlots(node, value), [node, value]);
  const locale = intlLocale();
  const options = useMemo(() => slots.map(slot => ({ value: slot, label: widgetTimeLabel(slot) })), [slots, locale]);
  const shown = value ? widgetTimeLabel(value) : widgetString(node, "placeholder") ?? t("widget.time.choose");
  return (
    <div className={cn("min-w-0 items-center gap-1", bare ? "inline-flex" : "flex w-full")}>
      <BuiSelect
        id={id}
        disabled={disabled || !slots.length}
        aria-label={label}
        listLabel={t("widget.time.options", { label })}
        value={value}
        onChange={field.set}
        options={options}
        initialActiveIndex={() => nearNow(slots)}
        pageStep={Math.max(1, Math.round(60 / Math.max(1, widgetNumber(node, "step") ?? 15)))}
        findByPrefix={text => seek(slots, text)}
        className={bare ? "max-w-full" : "flex-1"}
        triggerProps={{
          ...control,
          value,
          "aria-required": required || undefined,
          className: cn(
            bare ? WIDGET_BARE : WIDGET_FIELD, "relative flex items-center gap-2 text-start",
            bare ? "px-2" : "pe-8", "aria-expanded:border-bui-brand",
          ),
        }}
        triggerContent={<>
          <Clock aria-hidden="true" size={14} className="shrink-0 text-bui-muted" />
          <span className={cn("min-w-0 truncate tabular-nums", !bare && "flex-1", !value && "font-normal text-bui-muted")}>{shown}</span>
          {!bare && <ChevronDown aria-hidden="true" size={14} className="pointer-events-none absolute end-3 text-bui-muted" />}
        </>}
      />
      {node.clearable === true && value && !disabled && (
        <BuiButton
          variant="ghost"
          size="sm"
          aria-label={t("widget.clear", { label })}
          onClick={() => field.set("")}
          className={WIDGET_FIELD_ACTION}
          icon={<X aria-hidden="true" size={14} />}
        />
      )}
    </div>
  );
}
