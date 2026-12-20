import type { CSSProperties, ReactNode, Ref } from "react";
import { ArrowLeft } from "lucide-react";

import { BuiIconButton, useBuiScope } from "@/beautiful";
import { useDesktopCapabilities } from "@/components/DesktopCapabilities";

// The page a Tools entry opens in place of the chat (Automations and its calendar, Published apps): one header with
// Back, the title and the page's own controls, over the page's body.

export const TOOL_PAGE_TITLE = "bui-tool-title";

// SAFETY: Electron's -webkit-app-region is not in React's CSSProperties type; the renderer accepts it as an inline style.
const DRAG = { WebkitAppRegion: "drag" } as CSSProperties, NO_DRAG = { WebkitAppRegion: "no-drag" } as CSSProperties;

function useMacInset(): boolean {
  return useDesktopCapabilities().capabilities.windowChrome === "mac-inset";
}

export function ToolPage({ label, fade = false, children }: { label?: string; fade?: boolean; children: ReactNode }) {
  return <main aria-label={label} {...useBuiScope(`bui-tool-page ${fade ? "motion-safe:animate-fade-in" : "animate-workspace-in"}`)}>{children}</main>;
}

export function ToolPageHeader({ backLabel, onBack, backRef, children }: {
  backLabel: string;
  onBack: () => void;
  backRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  const macInset = useMacInset();
  return (
    <header className="bui-tool-head ps-16 md:ps-4" style={macInset ? DRAG : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <BuiIconButton ref={backRef} onClick={onBack} label={backLabel} className="touch-hit"
          style={macInset ? NO_DRAG : undefined} icon={<ArrowLeft size={18} aria-hidden className="rtl:-scale-x-100" />} />
        {children}
      </div>
    </header>
  );
}

export function ToolPageActions({ children }: { children: ReactNode }) {
  return <div className="bui-tool-actions" style={useMacInset() ? NO_DRAG : undefined}>{children}</div>;
}
