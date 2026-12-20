import { useLayoutEffect, useState } from "react";
import { BuiButton, BuiDialogBody, BuiEmpty, BuiModal, BuiSearch } from "@/beautiful";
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
  const [query, setQuery] = useState("");
  const isMac = isMacPlatform();
  const sendKey = useSendKey();

  useLayoutEffect(() => { if (open) setQuery(""); }, [open]);

  const groups = filterShortcutGroups(shortcutGroupsFor(sendKey), query, isMac);

  return (
    <BuiModal
      topLayer
      open={open}
      isolateKeys
      className="bui-shortcuts"
      labelledBy="shortcuts-dialog-title"
      closeLabel={t("shortcuts.close")}
      onClose={onClose}
      title={<><Keyboard size={18} aria-hidden />{t("shortcuts.title")}</>}
      toolbar={<div className="bui-shortcut-search">
        <p className="bui-meta">{t("shortcuts.subtitle")}</p>
        <BuiSearch data-autofocus="" value={query} onChange={setQuery} placeholder={t("shortcuts.searchPlaceholder")} label={t("shortcuts.search")} />
      </div>}
      footer={<>
        <span className="bui-meta">
          {t("shortcuts.openHintBefore")} <kbd className="bui-kbd">?</kbd> {t("shortcuts.openHintAfter")}
        </span>
        <BuiButton onClick={onClose}>{t("common.done")}</BuiButton>
      </>}
      composed
    >
      <BuiDialogBody resetKey={query}>
        {groups.length === 0 && <BuiEmpty role="status" className="text-[13px]" description={t("shortcuts.noMatch", { query })} />}
        {groups.map((group) => (
          <section key={group.category}>
            <h4 className="bui-section-label">{shortcutCategory(group)}</h4>
            {group.items.map((item) => <ShortcutRow key={item.id} item={item} isMac={isMac} />)}
          </section>
        ))}
      </BuiDialogBody>
    </BuiModal>
  );
}
