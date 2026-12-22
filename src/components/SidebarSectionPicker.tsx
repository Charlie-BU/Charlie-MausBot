import { BuiButton, BuiContextMenu, BuiInput } from "@/beautiful";
import { useRef, useState } from "react";
import { Check, FolderMinus } from "lucide-react";
import { useStore } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { departmentNames } from "./bot-sections";

/** "Move to context": the sidebar sections in use, a field for a new one, and "remove from context". */
export function SectionPicker({
  current,
  anchor,
  onClose,
  onAssign,
}: {
  current: string | undefined;
  anchor: { x: number; y: number } | null;
  onClose: () => void;
  onAssign: (section: string) => void;
}) {
  const { state } = useStore();
  const [name, setName] = useState("");
  const heldCurrent = useRef(current);
  if (anchor) heldCurrent.current = current;
  const trimmed = name.trim();
  const sections = departmentNames(state);
  const sectionCurrent = heldCurrent.current;

  const assign = (section: string) => {
    onAssign(section);
    onClose();
  };

  return (
    <BuiContextMenu
      anchor={anchor}
      onClose={onClose}
      ariaLabel={t("sidebar.section.moveToContext")}
      width={240}
      initialFocus="none"
      closeOnScroll={false}
      closeOnBlur
      dataAttributes={{ "data-section-picker": "" }}
    >
      <div className="bui-menu-heading">
        {t("sidebar.section.moveToContext")}
      </div>
      {sections.map((section) => (
        <BuiButton
          key={section}
          variant="ghost"
          role="menuitemradio"
          aria-checked={section === sectionCurrent}
          data-glide-row=""
          onClick={() => assign(section)}
          className={cn("bui-menu-item justify-between", section === sectionCurrent && "bg-bui-selected")}
        >
          <span className="truncate">{section}</span>
          {section === sectionCurrent && <Check size={14} className="shrink-0 text-bui-ink" />}
        </BuiButton>
      ))}
      <form
        className="mt-1 flex items-center gap-1.5 px-1 pb-0.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!trimmed || trimmed.length > 60) return;
          assign(trimmed);
        }}
      >
        <BuiInput
          autoFocus
          maxLength={60}
          value={name}
          onChange={setName}
          placeholder={t("sidebar.section.newContext")}
          aria-label={t("sidebar.section.newContextAria")}
          className="h-8 text-[13px]"
        />
        <BuiButton
          htmlType="submit"
          variant="primary"
          size="sm"
          disabled={!trimmed || trimmed.length > 60}
          className="shrink-0"
        >
          {t("common.add")}
        </BuiButton>
      </form>
      {sectionCurrent && (
        <>
          <div role="separator" className="bui-menu-divider" />
          <BuiButton
            variant="ghost"
            danger
            role="menuitem"
            data-glide-row=""
            onClick={() => assign("")}
            className="bui-menu-item bui-menu-item-danger"
          >
            <FolderMinus size={15} />
            {t("sidebar.section.removeFromContext")}
          </BuiButton>
        </>
      )}
    </BuiContextMenu>
  );
}
