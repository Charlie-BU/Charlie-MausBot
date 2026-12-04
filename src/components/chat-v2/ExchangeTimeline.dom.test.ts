// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { TranscriptItem } from "@/lib/activity-runs";
import { ExchangeTimeline } from "./ExchangeTimeline";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("mounts earlier history at full height while animating a simultaneous live append", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = (ids: string[]) => act(() => root.render(createElement(ExchangeTimeline, {
    items: ids.map((id): TranscriptItem => ({ kind: "message", message: { id, role: "user", kind: "text", at: 1 } })),
    botId: "bot", focusId: null, unreadId: null, working: true,
    render: item => item.kind === "message" && createElement("div", { key: item.message.id }, item.message.id),
  })));
  try {
    render(["original"]);
    render(["older", "original", "latest"]);
    expect(container.querySelector("[data-live-entry]")?.textContent).toBe("latest");
    expect([...container.querySelectorAll("[data-history-entry]")].map(row => row.textContent)).toContain("older");
    expect(container.querySelectorAll("[data-live-entry]")).toHaveLength(1);
  } finally {
    act(() => root.unmount());
  }
});
