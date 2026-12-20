import { BuiButton, BuiDropdown } from "@/beautiful";
// The browser panel's Extensions menu: the extensions installed in this bot's browser, each opening its own page for the
// person holding the browser. The server picks the page from the extension's id; chrome:// pages never open from here.
import { Puzzle } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { t } from "@/lib/i18n";

export interface BrowserExtension {
  id: string;
  name: string;
}

export function extensionsOf(value: unknown): BrowserExtension[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const { id, name } = (entry ?? {}) as Record<string, unknown>;
    return typeof id === "string" && typeof name === "string" ? [{ id, name }] : [];
  });
}


export function ExtensionsMenu({ ready, extensions, onList, onOpen }: {
  /** The person holds the browser, so an extension page can open. */
  ready: boolean;
  /** Null until the browser has sent its list. */
  extensions: readonly BrowserExtension[] | null;
  onList: () => void;
  onOpen: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const list = useEffectEvent(onList);
  useEffect(() => { if (ready && open) list(); }, [ready, open]);
  const label = t("browser.extensions.title");
  return (
    <BuiDropdown open={open} onOpenChange={setOpen} align="right" menuLabel={label}
      menuWidth={240} estimatedHeight={248} menu={
      <div className="text-[12px] text-bui-ink">
        <div className="px-3 pb-1 pt-1.5 text-[11px] text-bui-muted">{t("browser.extensions.title")}</div>
        {!ready ? <div className="px-3 py-1.5 text-bui-muted">{t("browser.extensions.takeControl")}</div>
          : extensions && extensions.length === 0 ? <div className="px-3 py-1.5 text-bui-muted">{t("browser.extensions.empty")}</div>
          : (extensions ?? []).map((extension) => (
            <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" key={extension.id} role="menuitem" onClick={() => { close(); onOpen(extension.id); }}>
              <span className="truncate">{extension.name}</span>
            </BuiButton>
          ))}
      </div>
      }>
      <BuiButton variant="ghost" size="sm" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-label={label} data-bui-hint={label}
        onClick={() => setOpen(!open)} icon={<Puzzle size={16} aria-hidden />} />
    </BuiDropdown>
  );
}
