import { BuiButton, BuiInput, GlideMenu, useBuiScope } from "@/beautiful";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { clampMenuPosition } from "@/lib/clamp-menu-position";
import { Check, FolderMinus } from "lucide-react";
import { useStore } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useHeldMenuMotion } from "./MenuMotion";
import { MENU_HEADING, MENU_ITEM, MENU_ITEM_SEPARATOR, MENU_SHEET } from "./menu-recipe";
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
  const motion = useHeldMenuMotion(anchor);
  const shown = motion.value;
  const heldCurrent = useRef(current);
  if (anchor) heldCurrent.current = current;
  const trimmed = name.trim();
  const scope = useBuiScope(cn("bui-scroll fixed z-[70] w-[240px] max-h-[calc(100vh-16px)] overflow-y-auto", MENU_SHEET, motion.className));

  useEffect(() => {
    if (!anchor) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-section-picker]")) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onClose);
    };
  }, [anchor, onClose]);

  const sections = departmentNames(state);

  const assign = (section: string) => {
    onAssign(section);
    onClose();
  };

  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!shown || !el) return;
    const place = () => {
      const rect = el.getBoundingClientRect();
      setCoords(clampMenuPosition(shown.x, shown.y, rect.width || 240, rect.height || 260));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [shown, sections.length]);

  if (!motion.shown || !shown) return null;
  const sectionCurrent = heldCurrent.current;
  const fallback = clampMenuPosition(shown.x, shown.y, 240, 260);
  const top = coords?.top ?? fallback.top;
  const left = coords?.left ?? fallback.left;

  return createPortal(
    <div
      ref={menuRef}
      data-section-picker
      {...scope}
      style={{ top, left }}
      {...motion.exitProps}
    >
      <div className={MENU_HEADING}>
        {t("sidebar.section.moveToContext")}
      </div>
      {sections.length > 0 && (
        <GlideMenu className="flex flex-col gap-0.5">
          {sections.map((section) => (
            <BuiButton
              key={section}
              variant="ghost"
              data-glide-row=""
              onClick={() => assign(section)}
              className={cn(
                MENU_ITEM,
                "relative z-10 justify-between font-normal",
                section === sectionCurrent ? "bg-bui-selected text-bui-ink" : "text-bui-ink",
              )}
            >
              <span className="truncate">{section}</span>
              {section === sectionCurrent && <Check size={14} className="shrink-0 text-bui-brand" />}
            </BuiButton>
          ))}
        </GlideMenu>
      )}
      <form
        className="mt-1 flex items-center gap-1.5 p-0.5"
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
          <div role="separator" className={MENU_ITEM_SEPARATOR} />
          <BuiButton
            variant="ghost"
            danger
            onClick={() => assign("")}
            className={cn(MENU_ITEM, "font-normal text-bui-danger")}
          >
            <FolderMinus size={16} />
            {t("sidebar.section.removeFromContext")}
          </BuiButton>
        </>
      )}
    </div>,
    document.body,
  );
}
