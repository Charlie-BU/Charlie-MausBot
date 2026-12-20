import { useRef, type ReactNode } from "react";
import { MoreHorizontal, Plus } from "lucide-react";
import { BuiButton, BuiDropdown, BuiIconButton } from "@/beautiful";
import { t } from "@/lib/i18n";

/** A menu stays at native size even inside the scaled canvas. Move focus to
 * its anchor before opening an editor so dismissal can restore the same row. */
export function TeamMenu({ label, open, onOpenChange, add, children }: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  add?: boolean;
  children: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const props = {
    ref: trigger,
    "aria-haspopup": "menu" as const,
    "aria-expanded": open,
    onClick: () => onOpenChange(!open),
  };
  return (
    <BuiDropdown open={open} onOpenChange={onOpenChange} menuLabel={label} menuWidth={224}
      menu={
        <div role="none" className="bui-team-options" onClickCapture={event => {
          if (!(event.target instanceof Element) || !event.target.closest('[role="menuitem"]')) return;
          trigger.current?.focus({ preventScroll: true });
          onOpenChange(false);
        }}>
          {children}
        </div>
      }>
      {add
        ? <BuiButton {...props} aria-label={label} variant="primary" icon={<Plus size={15} />}>{t("common.add")}</BuiButton>
        : <BuiIconButton {...props} label={label} variant="ghost" icon={<MoreHorizontal size={17} />} />}
    </BuiDropdown>
  );
}
