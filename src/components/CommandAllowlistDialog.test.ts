// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { CommandAllowlistDialog } from "./CommandAllowlistDialog";

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: { instances: [] } }),
  api: () => new Promise(() => {}),
}));

it("portals outside the drag region and closes only on the click, not on mouse down", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onClose = vi.fn();
  const behind = vi.fn();
  window.addEventListener("mousedown", behind);
  try {
    const dialog = createElement(CommandAllowlistDialog, { botId: "bot-1", botName: "Scout", onClose });
    expect(renderToStaticMarkup(dialog)).toContain("-webkit-app-region:no-drag");
    flushSync(() => root.render(dialog));
    const overlay = document.querySelector<HTMLElement>("[data-thread-overlay]")!;
    expect(overlay.parentNode).toBe(document.body);
    const close = overlay.querySelector<HTMLButtonElement>('button[aria-label="Close command allowlist"]')!;
    close.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(behind).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    close.click();
    expect(onClose).toHaveBeenCalledOnce();
  } finally {
    window.removeEventListener("mousedown", behind);
    flushSync(() => root.unmount());
    host.remove();
  }
});
