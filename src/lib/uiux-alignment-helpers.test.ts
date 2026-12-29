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
import { ChatMarkdown } from "@/components/ChatMarkdown";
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

  it("renders Markdown tables as clean rounded tables honoring GFM alignment without RichTable chrome", () => {
    const html = renderToStaticMarkup(createElement(ChatMarkdown, {
      text: "| Item | Count |\n| :--- | ---: |\n| Alpha | 10 |\n| Beta | 20 |",
    }));
    expect(html).toContain("md-table-wrap");
    expect(html).toContain("rounded-bui-card");
    expect(html).toContain("text-align:right");
    expect(html).not.toContain("rich-table");
    expect(html).not.toContain("2 of 2 rows");
  });
});
