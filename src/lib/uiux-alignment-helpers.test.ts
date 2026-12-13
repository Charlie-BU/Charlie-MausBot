// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { clampMenuPosition } from "./clamp-menu-position";
import { installKeyboardModality } from "./keyboard-modality";
import { remarkSpoilers } from "./remark-spoilers";
import { setSendKey } from "./send-key";
import { BotPanelTabs, tabForSection, tabIncludesSection } from "@/components/bot-settings/BotPanelTabs";
import { CompactMarkdownTable } from "@/components/CompactMarkdownTable";
import { InlineMessageEdit } from "@/components/InlineMessageEdit";

describe("UI/UX alignment helpers", () => {
  it("clamps popup coordinates within the viewport even when getComputedStyle is absent", () => {
    const orig = globalThis.getComputedStyle;
    vi.stubGlobal("getComputedStyle", undefined);
    try {
      expect(clampMenuPosition(-20, 2000, 220, 200)).toEqual({
        left: 8,
        top: Math.max(8, window.innerHeight - 200 - 8),
      });
    } finally {
      vi.stubGlobal("getComputedStyle", orig);
    }
  });

  it("tracks keyboard vs pointer navigation modality and cleans up listeners", () => {
    delete document.documentElement.dataset.keyboardNav;
    const dispose = installKeyboardModality();
    try {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      expect(document.documentElement.dataset.keyboardNav).toBe("true");
      document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      expect(document.documentElement.dataset.keyboardNav).toBeUndefined();
      const input = document.createElement("input");
      document.body.appendChild(input);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      expect(document.documentElement.dataset.keyboardNav).toBeUndefined();
      input.remove();
    } finally {
      dispose();
    }
  });

  it("converts spoiler spans outside code and links", () => {
    const tree = {
      type: "root",
      children: [
        { type: "text", value: "Alert ||hidden value|| done" },
        { type: "inlineCode", value: "||not spoiler||" },
      ],
    };
    remarkSpoilers()(tree);
    expect(tree.children[1]).toEqual({
      type: "spoiler",
      data: { hName: "span", hProperties: { "data-spoiler": "true" } },
      children: [{ type: "text", value: "hidden value" }],
    });
    expect(tree.children[3]).toEqual({ type: "inlineCode", value: "||not spoiler||" });
  });

  it("maps every BotSettings section to its consolidated category tab", () => {
    expect(tabForSection("overview")).toBe("general");
    expect(tabForSection("skills")).toBe("knowledge");
    expect(tabForSection("routines")).toBe("automation");
    expect(tabForSection("access")).toBe("access");
    expect(tabIncludesSection("all", "usage")).toBe(true);
    expect(tabIncludesSection("knowledge", "usage")).toBe(false);
    const tabsHtml = renderToStaticMarkup(createElement(BotPanelTabs, { value: "all", onChange: () => {} }));
    const labels = [...tabsHtml.matchAll(/role="tab"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(labels.length).toBe(5);
    expect(labels).not.toContain("Access");
    expect(labels).not.toContain("Skills");
    expect(labels.every((label) => label.includes(":"))).toBe(true);
  });

  it("honors the active send-key setting in InlineMessageEdit", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onSave = vi.fn();
    const onCancel = vi.fn();
    try {
      setSendKey("shift-enter");
      flushSync(() => root.render(createElement(InlineMessageEdit, { initialText: "Revised line", onSave, onCancel })));
      const textarea = host.querySelector("textarea")!;
      flushSync(() => {
        textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
      });
      expect(onSave).not.toHaveBeenCalled();
      flushSync(() => {
        textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, shiftKey: true, bubbles: true, cancelable: true }));
      });
      expect(onSave).toHaveBeenCalledWith("Revised line");

      onSave.mockClear();
      flushSync(() => setSendKey("enter"));
      flushSync(() => {
        textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
      });
      expect(onSave).toHaveBeenCalledWith("Revised line");
    } finally {
      setSendKey("enter");
      flushSync(() => root.unmount());
      host.remove();
    }
  });

  it("right-aligns numeric columns and omits the bottom border only on the last row in CompactMarkdownTable", () => {
    const html = renderToStaticMarkup(createElement(CompactMarkdownTable, {
      columns: [{ text: "Item" }, { text: "Count" }],
      rows: [
        [{ text: "Alpha" }, { text: "10" }],
        [{ text: "Beta" }, { text: "20" }],
      ],
      onExpand: () => {},
    }));
    expect(html).toContain("text-align:right");
    const tdMatches = [...html.matchAll(/<td class="([^"]*)"/g)].map((m) => m[1]);
    expect(tdMatches).toEqual([
      expect.stringContaining("border-b"),
      expect.stringContaining("border-b"),
      expect.not.stringContaining("border-b"),
      expect.not.stringContaining("border-b"),
    ]);
  });
});
