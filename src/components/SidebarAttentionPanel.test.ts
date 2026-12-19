// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/lib/i18n";
import { AttentionThreadRows, type AttentionThread } from "./SidebarBotActivity";
import { SidebarAttentionPanel } from "./SidebarAttentionPanel";

const entry: AttentionThread = {
  kind: "bot",
  botId: "atlas",
  botName: "Atlas",
  task: { threadId: "approval", title: "Review permission", createdAt: 1, queued: false, activity: "waiting-on-you" },
};

function click(element: ReactElement, label: string) {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    act(() => root.render(element));
    const button = [...host.querySelectorAll("button")].find((node) => node.getAttribute("aria-label") === label);
    expect(button?.disabled).toBe(false);
    act(() => button!.click());
  } finally {
    act(() => root.unmount());
  }
}

function renderPanel(
  entries: AttentionThread[] = [entry],
  options: { collapsed?: boolean; onToggle?: () => void } = {},
) {
  const onUnpin = vi.fn();
  const onJump = vi.fn();
  const onToggle = options.onToggle ?? vi.fn();
  const tree = createElement(SidebarAttentionPanel, {
      entries,
      onUnpin,
      onJump,
      collapsed: options.collapsed ?? false,
      onToggle,
    });
  const markup = renderToStaticMarkup(tree);
  return { markup, tree, onUnpin, onJump, onToggle };
}

describe("pinned attention panel", () => {
  it("renders the popover's rows under the Active Threads name", () => {
    const { markup } = renderPanel();
    expect(markup).toContain("Active Threads");
    expect(markup).toContain("Review permission");
    expect(markup).toContain("Atlas");
    expect(markup).toContain('data-testid="sidebar-attention-panel"');
    const label = t("attention.item", { title: "Review permission", name: "Atlas", status: t("task.waiting") });
    expect(markup).toContain('aria-label="' + label + '"');
  });

  it("keeps the popover's jump behavior through the shared rows", () => {
      const onJump = vi.fn();
    const tree = createElement(AttentionThreadRows, { entries: [entry], onJump });
    const label = t("attention.item", { title: "Review permission", name: "Atlas", status: t("task.waiting") });
    click(tree, label);
    expect(onJump).toHaveBeenCalledExactlyOnceWith(entry);
  });

  it("collapses to the header row plus the empty label when nothing is active", () => {
    const { markup } = renderPanel([]);
    expect(markup).toContain("Active Threads");
    expect(markup).toContain("No active threads");
    expect(markup).not.toContain("Review permission");
  });

  it("unpins from the inline header", () => {
    const { tree, onUnpin } = renderPanel();
    click(tree, "Unpin");
    expect(onUnpin).toHaveBeenCalledOnce();
  });

  it("hides the rows but keeps the header when collapsed", () => {
    const { markup } = renderPanel([entry], { collapsed: true });
    expect(markup).toContain("Active Threads");
    expect(markup).not.toContain("Review permission");
    const label = t("sidebar.section.expand", { name: t("attention.title") });
    expect(markup).toContain('aria-label="' + label + '"');
    expect(markup).toContain('aria-expanded="false"');
  });

  it("shows the empty label only when expanded", () => {
    const { markup } = renderPanel([], { collapsed: true });
    expect(markup).not.toContain("No active threads");
  });

  it("toggles from the collapse/expand control", () => {
    const { tree, onToggle } = renderPanel([entry], { collapsed: false });
    const label = t("sidebar.section.collapse", { name: t("attention.title") });
    click(tree, label);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("disables collapse when search prevents layout changes", () => {
    const markup = renderToStaticMarkup(createElement(SidebarAttentionPanel, {
      entries: [entry], onUnpin: vi.fn(), onJump: vi.fn(), collapsed: false,
    }));
    expect(markup).toMatch(/<button[^>]+disabled=""[^>]+aria-expanded="true"/);
    expect(markup).toContain("Review permission");
  });
});
