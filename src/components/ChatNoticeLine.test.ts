// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { ChatNoticeLine } from "./ChatNoticeLine";

it("opens and closes the associated detail without losing the trigger", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    flushSync(() => root.render(createElement(ChatNoticeLine, { warning: true, headline: "Partly done", detail: "The upload failed" })));
    const button = container.querySelector("button")!;
    const panel = container.querySelector('[id]')!;
    expect(button.getAttribute("aria-controls")).toBe(panel.id);
    for (const expanded of [true, false]) {
      flushSync(() => button.click());
      expect(button.getAttribute("aria-expanded")).toBe(String(expanded));
      expect(panel.hasAttribute("inert")).toBe(!expanded);
      expect(panel.textContent).toBe("The upload failed");
    }
  } finally {
    flushSync(() => root.unmount());
  }
});
