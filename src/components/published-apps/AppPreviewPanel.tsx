import { BuiButton } from "@/beautiful";
import { RightSidePanel, useRightSidePanelEscape, useSidePanelFocus } from "../RightSidePanel";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ExternalLink, RotateCw, X } from "lucide-react";

import { useCaptionChrome } from "@/components/DesktopCapabilities";
import { openExternalLink } from "@/lib/app-links";
import { closeAppPreview, useAppPreview } from "@/lib/app-preview";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { PANEL_MIN_WIDTH, useComputerPanelResize } from "../computer-panel-resize";
import { SIDE_PANEL_EXIT_MS, useHeldMenuMotion } from "../MenuMotion";
import { SiteFrame } from "./SiteFrame";

/** The published app a card's Preview or a link in a message opened, beside the conversation where the Computer panel
 * sits. One panel has that side at a time: it gives way when another one opens. */
export function AppPreviewPanel() {
  const preview = useAppPreview();
  const { state } = useStore();
  const otherPanel = state.computerOpen || state.settingsOpen || state.inspectorOpen || state.activityOpen;
  const hadOtherPanel = useRef(otherPanel);
  useEffect(() => {
    if (otherPanel && !hadOtherPanel.current) closeAppPreview();
    hadOtherPanel.current = otherPanel;
  }, [otherPanel]);
  const motion = useHeldMenuMotion(!otherPanel && state.activeView === "chat" ? preview : null, SIDE_PANEL_EXIT_MS);
  if (!motion.shown || !motion.value) return null;
  return <PreviewPanel closing={motion.closing} key={motion.value.url} url={motion.value.url} title={motion.value.title} loginOnly={motion.value.loginOnly === true} />;
}

function PreviewPanel({ url, title, loginOnly, closing }: { closing: boolean; url: string; title: string; loginOnly: boolean }) {
  const { dragProps } = useCaptionChrome();
  const { panelWidth, maxWidth, separatorRef, separatorWidth, onSeparatorKeyDown, onResizeStart, onResizeMove, onResizeEnd } = useComputerPanelResize();
  const panel = useSidePanelFocus(!closing, "[data-published-app] button, [data-app-link]");
  useRightSidePanelEscape("app-preview", !closing, closeAppPreview);
  const [attempt, setAttempt] = useState(0);
  const [dragging, setDragging] = useState(false);
  return (
    <RightSidePanel ref={panel} data-right-side-panel="app-preview" data-drawer-motion={closing ? "out" : "in"} inert={closing} aria-hidden={closing || undefined} aria-label={t("publishedApps.preview.aria", { name: title })} data-app-preview={url} style={{ width: panelWidth, "--drawer-width": `${panelWidth}px` } as CSSProperties}
      className="max-md:absolute max-md:inset-0 max-md:z-40 max-md:w-full!">
      <div
        ref={separatorRef}
        role="separator"
        aria-orientation="vertical"
        aria-label={t("computer.resizeAria")}
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={maxWidth}
        aria-valuenow={separatorWidth ?? undefined}
        tabIndex={0}
        onKeyDown={onSeparatorKeyDown}
        onPointerDown={(event) => { setDragging(true); onResizeStart(event); }}
        onPointerMove={onResizeMove}
        onPointerUp={(event) => { setDragging(false); onResizeEnd(event); }}
        onPointerCancel={(event) => { setDragging(false); onResizeEnd(event); }}
        className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize hover:bg-bui-tint focus-visible:bg-bui-tint max-md:hidden"
      />
      <header {...dragProps} className="bui-side-head flex items-center gap-1 border-b border-dashed border-bui-line px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 dir="auto" className="truncate text-[14px] font-semibold text-bui-ink">{title}</h2>
          <p dir="ltr" className="truncate text-[12px] text-bui-muted" data-hint-truncated="" data-bui-hint={url}>{new URL(url).host}</p>
        </div>
        <BuiButton variant="ghost" size="sm" aria-label={t("webPanels.page.reload")} data-bui-hint={t("webPanels.page.reload")} onClick={() => setAttempt((n) => n + 1)} icon={<RotateCw size={16} />} />
        <BuiButton variant="ghost" size="sm" aria-label={t("webPanels.page.openInBrowser")} data-bui-hint={t("webPanels.page.openInBrowser")} onClick={() => void openExternalLink(url).catch(() => undefined)} icon={<ExternalLink size={16} />} />
        <BuiButton variant="ghost" size="sm" data-autofocus="" aria-label={t("publishedApps.preview.close")} data-bui-hint={t("publishedApps.preview.close")} onClick={closeAppPreview} icon={<X size={18} />} />
      </header>
      {/* A cross-origin frame swallows the pointer, so the resize drag would stop the moment it crossed the site. */}
      <div className={dragging ? "pointer-events-none flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col"}>
        <SiteFrame url={url} title={title} loginOnly={loginOnly} attempt={attempt} />
      </div>
    </RightSidePanel>
  );
}
