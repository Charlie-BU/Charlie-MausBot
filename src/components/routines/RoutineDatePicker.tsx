import { BuiAction, renderPortal, useBuiScope, useFloatingPosition, usePortalHost, usePresence } from "@/beautiful";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { usePopupDismiss } from "@/beautiful/popup";
import { intlLocale, t } from "@/lib/i18n";
import { fromLocalDateAndTime, toLocalDateInput } from "@/lib/routine-calendar";
import { MiniMonth } from "./MiniMonth";

export function RoutineDatePicker({ value, onChange, min, label, invalid, describedBy }: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  label: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const calendarId = useId();
  const at = fromLocalDateAndTime(value, "00:00");
  const dateLabel = Number.isFinite(at)
    ? new Date(at).toLocaleDateString(intlLocale(), { year: "numeric", month: "short", day: "numeric", weekday: "short" })
    : t("routines.miniCalendar.label");
  const presence = usePresence(open, 150);
  const floating = useFloatingPosition(picker, presence.mounted, { popupRef, minWidth: 280, estimatedHeight: 302 });
  const host = usePortalHost();
  const scope = useBuiScope("bui-calendar-popup bui-scroll");
  usePopupDismiss(open, picker, popupRef, () => setOpen(false));

  useLayoutEffect(() => {
    if (open) popupRef.current?.querySelector<HTMLButtonElement>('[data-bui-day][tabindex="0"]')?.focus({ preventScroll: true });
  }, [open, presence.mounted]);

  return (
    <div ref={picker} className="min-w-0">
      <BuiAction kind="custom" ref={trigger} aria-label={`${label} · ${dateLabel}`} aria-expanded={open}
        aria-haspopup="dialog" aria-controls={open ? calendarId : undefined} aria-invalid={invalid} aria-describedby={describedBy}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key !== "ArrowDown" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          setOpen(true);
        }}
        data-open={open} className="bui-date-trigger max-w-full text-start text-[13px] aria-invalid:ring-1 aria-invalid:ring-bui-red">
        <CalendarDays size={15} className="shrink-0 text-bui-muted" aria-hidden="true" />
        <span className="truncate">{dateLabel}</span>
        <ChevronDown size={13} className="shrink-0 text-bui-muted" aria-hidden="true" />
      </BuiAction>
      {presence.mounted && renderPortal(
        <div ref={popupRef} {...scope} {...presence.exitProps} id={calendarId} style={floating.style} data-state={presence.state}
          role="dialog" aria-label={label}
          onKeyDown={event => {
            if (event.key !== "Tab") return;
            event.preventDefault();
            const stops = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"))
              .filter(button => button.tabIndex >= 0);
            const index = stops.indexOf(document.activeElement as HTMLButtonElement);
            stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
          }}>
          <MiniMonth anchor={Number.isFinite(at) ? at : Date.now()} min={min ? fromLocalDateAndTime(min, "00:00") : undefined}
            onSelect={day => {
              onChange(toLocalDateInput(day));
              setOpen(false);
              trigger.current?.focus({ preventScroll: true });
            }} />
        </div>, host)}
    </div>
  );
}
