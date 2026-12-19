import { useMenuMotion } from "./MenuMotion";
import { useLayoutEffect, useRef, useState } from "react";
import { BuiButton, BuiDialogBody, BuiDialogHeader, BuiSearch, useBuiScope } from "@/beautiful";
import { Keyboard } from "lucide-react";

import {
  filterShortcutGroups,
  isMacPlatform,
  shortcutCategory,
  shortcutDescription,
  shortcutGroupsFor,
  shortcutKeysForPlatform,
  type ShortcutItem,
} from "@/lib/keyboard-shortcuts";
import { useSendKey } from "@/lib/send-key";
import { t } from "@/lib/i18n";

export interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

function ShortcutRow({ item, isMac }: { item: ShortcutItem; isMac: boolean }) {
  const keys = shortcutKeysForPlatform(item, isMac);

  return (
    <div className="bui-shortcut-row">
      <span>{shortcutDescription(item)}</span>
      <div dir="ltr">
        {keys.map((key, index) => <kbd key={index} className="bui-kbd">{key}</kbd>)}
      </div>
    </div>
  );
}

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  const motion = useMenuMotion(open);
  const [query, setQuery] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const scope = useBuiScope("bui-shortcuts fading-dialog");
  const isMac = isMacPlatform();
  const sendKey = useSendKey();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!open) { dialog.close(); return; }
    setQuery("");
    dialog.showModal();
    dialog.querySelector("input")?.focus();
  }, [open]);

  if (!motion.shown) return null;

  const groups = filterShortcutGroups(shortcutGroupsFor(sendKey), query, isMac);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="shortcuts-dialog-title"
      {...scope}
      {...motion.exitProps}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && event.nativeEvent.isComposing) event.preventDefault();
      }}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="bui-modal">
        <BuiDialogHeader id="shortcuts-dialog-title" closeLabel={t("shortcuts.close")} onClose={onClose}
          title={<><Keyboard size={18} aria-hidden />{t("shortcuts.title")}</>} />
        <div className="bui-shortcut-search">
          <p className="bui-meta">{t("shortcuts.subtitle")}</p>
          <BuiSearch value={query} onChange={setQuery} placeholder={t("shortcuts.searchPlaceholder")} label={t("shortcuts.search")} />
        </div>
        <BuiDialogBody key={query}>
          {groups.length === 0 && <p role="status" className="bui-empty-search">{t("shortcuts.noMatch", { query })}</p>}
          {groups.map((group) => (
            <section key={group.category}>
              <h4 className="bui-section-label">{shortcutCategory(group)}</h4>
              {group.items.map((item) => <ShortcutRow key={item.id} item={item} isMac={isMac} />)}
            </section>
          ))}
        </BuiDialogBody>
        <div className="bui-dialog-footer">
          <span className="bui-meta">
            {t("shortcuts.openHintBefore")} <kbd className="bui-kbd">?</kbd> {t("shortcuts.openHintAfter")}
          </span>
          <BuiButton onClick={onClose}>{t("common.done")}</BuiButton>
        </div>
      </div>
    </dialog>
  );
}
