import { BuiButton, BuiDropdown } from "@/beautiful";
// The browser panel's menu. Its zoom row follows pingdotgg/t3code@00cdceb1
// apps/web/src/components/preview/PreviewMoreMenu.tsx, MIT License, Copyright (c) 2026 T3 Tools Inc. (full text in
// third_party/t3-code/LICENSE); modified: OpenMausBot's items, and viewport sizes instead of a device toolbar.
import { Check, EllipsisVertical, Minus, Plus, RotateCcw } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import type { PreviewViewportSetting } from "@/lib/browser-stream-client";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** Chrome's own zoom levels. */
export const ZOOM_LEVELS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5] as const;

export function nextZoom(current: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOM_LEVELS.find((level) => level > current + 0.001) ?? ZOOM_LEVELS.at(-1)!;
  return [...ZOOM_LEVELS].reverse().find((level) => level < current - 0.001) ?? ZOOM_LEVELS[0];
}

export const VIEWPORTS: ReadonlyArray<{ label: LocaleKey; setting: PreviewViewportSetting }> = [
  { label: "browser.viewport.fill", setting: { mode: "fill" } },
  { label: "browser.viewport.fullHd", setting: { mode: "preset", preset: "fullHd" } },
  { label: "browser.viewport.desktop", setting: { mode: "preset", preset: "desktop" } },
  { label: "browser.viewport.tablet", setting: { mode: "preset", preset: "tablet" } },
  { label: "browser.viewport.phone", setting: { mode: "preset", preset: "phone" } },
];

const sameSetting = (a: PreviewViewportSetting, b: PreviewViewportSetting) =>
  a.mode === b.mode && (a.mode !== "preset" || (b.mode === "preset" && a.preset === b.preset));


export function MoreMenu({ stream, ready, typing, setting, zoom, pip, onViewport, onZoom, onPip, onType, onSecret, onReconnect, onRestart }: {
  /** Viewport sizes, zoom and picture in picture come with the v2 stream only. */
  stream: boolean;
  /** The person holds the browser, so its page can be sized and zoomed. */
  ready: boolean;
  typing: boolean;
  setting: PreviewViewportSetting;
  zoom: number;
  /** Null where this browser cannot float a video. */
  pip: { open: boolean } | null;
  onViewport: (setting: PreviewViewportSetting) => void;
  onZoom: (factor: number) => void;
  onPip: () => void;
  onType: () => void;
  onSecret: () => void;
  onReconnect: () => void;
  onRestart: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const run = (action: () => void) => () => {
    close();
    action();
  };
  const section = (children: ReactNode) => <div className="border-b border-bui-soft py-1 last:border-b-0">{children}</div>;
  const label = t("browser.panel.menu");
  return (
    <BuiDropdown open={open} onOpenChange={setOpen} align="right" menuLabel={label}
      menuWidth={240} estimatedHeight={stream ? 462 : 184} menu={
      <div className="text-[12px] text-bui-ink">
        {stream ? section(<>
          <div className="px-3 pb-1 pt-1.5 text-[11px] text-bui-muted">{t("browser.viewport.title")}</div>
          {VIEWPORTS.map((viewport) => (
            <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" key={viewport.label} role="menuitemradio" aria-checked={sameSetting(viewport.setting, setting)} disabled={!ready} onClick={run(() => onViewport(viewport.setting))}>
              <span className="w-3.5 shrink-0">{sameSetting(viewport.setting, setting) ? <Check size={13} aria-hidden="true" /> : null}</span>{t(viewport.label)}
            </BuiButton>
          ))}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5">
            <span>{t("settings.profile.avatar.zoom")}</span>
            <span className="flex items-center gap-1">
              <BuiButton variant="ghost" size="sm" role="menuitem" aria-label={t("browser.zoom.out")} disabled={!ready || zoom <= ZOOM_LEVELS[0]} onClick={() => onZoom(nextZoom(zoom, -1))} icon={<Minus size={12} />} />
              <span className="min-w-11 text-center tabular-nums text-bui-muted" aria-live="polite">{Math.round(zoom * 100)}%</span>
              <BuiButton variant="ghost" size="sm" role="menuitem" aria-label={t("browser.zoom.in")} disabled={!ready || zoom >= ZOOM_LEVELS.at(-1)!} onClick={() => onZoom(nextZoom(zoom, 1))} icon={<Plus size={12} />} />
              <BuiButton variant="ghost" size="sm" role="menuitem" aria-label={t("browser.zoom.reset")} disabled={!ready || zoom === 1} onClick={() => onZoom(1)} icon={<RotateCcw size={12} />} />
            </span>
          </div>
        </>) : null}
        {section(<>
          {stream && pip ? <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" role="menuitem" onClick={run(onPip)}>{t(pip.open ? "browser.pip.close" : "browser.pip.open")}</BuiButton> : null}
          <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" role="menuitem" disabled={!typing} onClick={run(onType)}>{t("browser.panel.typeTextMenu")}</BuiButton>
          <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" role="menuitem" disabled={!typing} onClick={run(onSecret)}>{t("browser.typeSecret")}</BuiButton>
        </>)}
        {section(<>
          <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" role="menuitem" onClick={run(onReconnect)}>{t("browser.panel.reconnectView")}</BuiButton>
          <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" role="menuitem" onClick={run(onRestart)}>{t("browser.panel.restartBrowser")}</BuiButton>
        </>)}
      </div>
      }>
      <BuiButton variant="ghost" size="sm" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-label={label} data-bui-hint={label}
        onClick={() => setOpen(!open)} icon={<EllipsisVertical size={16} aria-hidden />} />
    </BuiDropdown>
  );
}
