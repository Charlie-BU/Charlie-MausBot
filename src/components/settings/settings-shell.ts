import { createContext, useContext } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import type { SettingsPlace } from "./settings-context";
import type { SettingsContext, SettingsPageId } from "./settings-index";

/** Opening a found row: scroll the pane (only the pane) to it, focus its control and mark it for a moment. */
export function revealAnchor(scroller: HTMLElement | null, anchor: string | null): void {
  if (!scroller || !anchor) return;
  const block = scroller.querySelector<HTMLElement>(`[data-settings-block="${CSS.escape(anchor)}"]`);
  if (!block) return;
  // A row (a block drawn as `contents` has no box of its own) lands a third of the way down the pane, focused and lit.
  const target = getComputedStyle(block).display === "contents" ? block.firstElementChild as HTMLElement | null ?? block : block;
  const header = scroller.querySelector<HTMLElement>("[data-settings-header]");
  const isRow = target !== block || block.matches("[data-setting-row], [data-setting-row] *");
  if (isRow) {
    const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTop = Math.max(0, top - scroller.clientHeight / 3);
    target.querySelector<HTMLElement>("input, select, textarea, button")?.focus({ preventScroll: true });
  } else scrollWithin(scroller, block, "start", (header?.offsetHeight ?? 96) + 8);
  target.setAttribute("data-settings-highlight", "");
  window.setTimeout(() => target.removeAttribute("data-settings-highlight"), 1200);
}

export interface SettingsShell {
  ctx: SettingsContext;
  place: SettingsPlace;
  page: SettingsPageId;
  /** the section a link, a notice or search asked for; folds holding it open */
  anchor: string | null;
  go: (page: SettingsPageId, anchor?: string) => void;
}

export const SettingsShellContext = createContext<SettingsShell | null>(null);

export function useSettingsShell(): SettingsShell {
  const shell = useContext(SettingsShellContext);
  if (!shell) throw new Error("useSettingsShell outside Settings");
  return shell;
}
