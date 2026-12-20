// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { initialState, type Bot } from "@/state/store";
import { BotThreadList, botRowProps } from "./Sidebar";

vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("schedules the wake-up from the production thread list so a snoozed row reappears at its deadline", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-14T12:00:00Z"));
  vi.stubGlobal("fetch", vi.fn());
  const now = Date.now();
  const bot: Bot = {
    id: "maus", threadId: "current", name: "Maus", title: "", description: "", notifications: true,
    color: "green", unread: false, busy: true, messages: [], modelSelection: { instanceId: "fake", model: "fake" },
    tasks: [
      { threadId: "current", title: "Current chat", createdAt: 1, busy: true, activity: "working" },
      { threadId: "napping", title: "Napping", createdAt: 2, snoozedUntil: now + 60_000 },
    ],
  };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const scheduled = vi.spyOn(window, "setTimeout");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(BotThreadList, {
      ...botRowProps(initialState, vi.fn(), bot, { density: "comfortable", onMenu: vi.fn() }), selected: true,
    })));
    expect(container.textContent).toContain("Current chat");
    expect(container.textContent).not.toContain("Napping");
    expect(scheduled.mock.calls.filter(([, delay]) => delay === 60_001)).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(container.textContent).not.toContain("Napping");
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(container.textContent).toContain("Napping");
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
