// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { TraceDetail } from "../../../shared/usage-trace";
import { fetchTrace } from "@/lib/usage-trace";
import { TraceDialog } from "./TraceView";

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, useStore: () => ({ state: actual.initialState, dispatch: vi.fn() }), api: vi.fn(() => new Promise(() => {})) };
});
vi.mock("@/lib/usage-trace", { spy: true });

const detail: TraceDetail = {
  root: {
    id: "summary", source: "person", title: "Review", bots: [{ name: "Ada", id: "ada" }],
    startedAt: 0, endedAt: 50, running: false, timed: true, usageStatus: "complete",
    durationMs: 50, costUsd: 0.01, tokens: 5, input: 4, cachedInput: 0, output: 1, steps: 1, tools: 0, errors: 0,
  },
  turns: [{
    kind: "turn", id: "turn", threadId: "thread", botId: "ada", botName: "Ada", driverKind: "claude", model: "Test",
    startedAt: 0, endedAt: 50, timed: true, status: "ok", costUsd: 0.01,
    tokens: { input: 4, cachedInput: 0, output: 1 }, usageStatus: "complete",
    children: [{ kind: "step", id: "step", startedAt: 1, endedAt: 48 }],
  }],
};

it("retries a refused trace, navigates the tree and returns focus to its trigger", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const trigger = document.body.appendChild(document.createElement("button"));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const close = vi.fn();
  const render = (open: boolean) => act(async () => {
    root.render(createElement(TraceDialog, { id: "summary", at: 42, open, onClose: close }));
  });
  const key = (key: string) => act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  const rows = () => document.querySelectorAll<HTMLElement>('[role="treeitem"]');
  try {
    trigger.focus();
    vi.mocked(fetchTrace).mockRejectedValueOnce(new Error("Permission denied")).mockResolvedValueOnce(detail);
    await render(true);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Permission denied");
    await act(async () => { dialog.querySelector<HTMLButtonElement>(".bui-dialog-body button")!.click(); });
    expect(fetchTrace).toHaveBeenLastCalledWith("summary", 42);
    expect(rows()).toHaveLength(2);
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    await act(async () => { rows()[0]!.focus(); });
    await key("ArrowDown");
    expect(document.activeElement).toBe(rows()[1]);
    await key("ArrowLeft");
    expect(document.activeElement).toBe(rows()[0]);
    await key("ArrowLeft");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.getAttribute("aria-expanded")).toBe("false");
    await key("Enter");
    expect(rows()).toHaveLength(2);
    await key("Escape");
    expect(close).toHaveBeenCalledOnce();
    await render(false);
    expect(document.activeElement).toBe(trigger);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    trigger.remove();
    vi.unstubAllGlobals();
  }
});
