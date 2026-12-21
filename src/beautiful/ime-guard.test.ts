// @vitest-environment happy-dom
import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MentionTextarea } from "@/components/MentionTextarea";
import { BuiInput, BuiModal, BuiMultiSelect, BuiProvider, BuiSelect, BuiTextArea } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hosts: HTMLElement[] = [];

function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  act(() => root.render(createElement(BuiProvider, null, node)));
  return { host, unmount: () => act(() => root.unmount()) };
}

function fireKey(target: Element, key: string, options: { isComposing?: boolean; keyCode?: number } = {}) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    isComposing: options.isComposing ?? false,
  });
  if (options.keyCode !== undefined) {
    Object.defineProperty(event, "keyCode", { value: options.keyCode });
  }
  act(() => { target.dispatchEvent(event); });
  return event;
}

afterEach(() => {
  while (hosts.length) hosts.pop()?.remove();
});

describe("Beautiful UI IME composition guards", () => {
  it("suppresses Enter and Escape handlers on BuiInput and BuiTextArea during composition and WebKit keyCode 229", () => {
    const onInputKey = vi.fn();
    const onAreaKey = vi.fn();
    const onParentEscape = vi.fn();
    const { host, unmount } = mount(
      createElement("div", {
        onKeyDown: (event: React.KeyboardEvent) => { if (event.key === "Escape") onParentEscape(); },
      },
        createElement(BuiInput, { "aria-label": "title", defaultValue: "你好", onKeyDown: onInputKey }),
        createElement(BuiTextArea, { "aria-label": "notes", onChange: () => {}, value: "世界", onKeyDown: onAreaKey }),
      ),
    );
    try {
      const input = host.querySelector("input")!;
      const textarea = host.querySelector("textarea")!;

      const composingEnter = fireKey(input, "Enter", { isComposing: true });
      expect(composingEnter.defaultPrevented).toBe(false);
      expect(onInputKey).not.toHaveBeenCalled();

      const webkitEnter = fireKey(input, "Enter", { isComposing: false, keyCode: 229 });
      expect(webkitEnter.defaultPrevented).toBe(false);
      expect(onInputKey).not.toHaveBeenCalled();

      const composingEscape = fireKey(input, "Escape", { isComposing: true });
      expect(composingEscape.defaultPrevented).toBe(false);
      expect(onParentEscape).not.toHaveBeenCalled();

      const webkitAreaEscape = fireKey(textarea, "Escape", { isComposing: false, keyCode: 229 });
      expect(webkitAreaEscape.defaultPrevented).toBe(false);
      expect(onAreaKey).not.toHaveBeenCalled();
      expect(onParentEscape).not.toHaveBeenCalled();

      fireKey(input, "Enter");
      expect(onInputKey).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
    }
  });

  it("keeps BuiModal and topLayer native dialog open on IME Escape without cancelling active composition", () => {
    const onCloseModal = vi.fn();
    const onCloseTop = vi.fn();
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
      HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); };
    }
    const { unmount } = mount(
      createElement("div", null,
        createElement(BuiModal, {
          open: true,
          title: "Settings",
          onClose: onCloseModal,
          children: createElement(BuiInput, { "aria-label": "modal-input", defaultValue: "" }),
        }),
        createElement(BuiModal, {
          open: true,
          topLayer: true,
          title: "Confirm",
          onClose: onCloseTop,
          children: createElement(BuiInput, { "aria-label": "top-input", defaultValue: "" }),
        }),
      ),
    );
    try {
      const modalInput = document.querySelector<HTMLInputElement>('input[aria-label="modal-input"]')!;
      const topDialog = document.querySelector("dialog")!;
      const topInput = topDialog.querySelector<HTMLInputElement>('input[aria-label="top-input"]')!;

      fireKey(modalInput, "Escape", { isComposing: true });
      fireKey(modalInput, "Escape", { keyCode: 229 });
      expect(onCloseModal).not.toHaveBeenCalled();

      const activeDialogEscape = fireKey(topDialog, "Escape", { isComposing: true });
      expect(activeDialogEscape.defaultPrevented).toBe(false);
      expect(onCloseTop).not.toHaveBeenCalled();

      const webkitDialogEscape = fireKey(topInput, "Escape", { keyCode: 229 });
      expect(webkitDialogEscape.defaultPrevented).toBe(false);
      act(() => { topDialog.dispatchEvent(new Event("cancel", { cancelable: true })); });
      expect(onCloseTop).not.toHaveBeenCalled();

      fireKey(topDialog, "Escape");
      expect(onCloseTop).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
    }
  });

  it("ignores WebKit keyCode 229 Enter, Escape and Backspace in BuiSelect, BuiMultiSelect and MentionTextarea", () => {
    const onPick = vi.fn();
    const onMulti = vi.fn();
    const onMentionKey = vi.fn();
    function Harness() {
      const ref = useRef<HTMLTextAreaElement>(null);
      return createElement("div", null,
        createElement(BuiSelect, {
          "aria-label": "model",
          showSearch: true,
          value: "a",
          options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }],
          onChange: onPick,
        }),
        createElement(BuiMultiSelect, {
          "aria-label": "tags",
          value: ["a"],
          options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }],
          removeLabel: (label) => `Remove ${label}`,
          onChange: onMulti,
        }),
        createElement(MentionTextarea, {
          inputRef: ref,
          peers: [],
          onChange: () => {},
          value: "测试",
          onKeyDown: onMentionKey,
        }),
      );
    }
    const { host, unmount } = mount(createElement(Harness));
    try {
      const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="model"]')!;
      act(() => trigger.click());
      const searchInput = document.querySelector<HTMLInputElement>(".bui-menu-search input")!;
      fireKey(searchInput, "Enter", { keyCode: 229 });
      fireKey(searchInput, "Escape", { keyCode: 229 });
      expect(onPick).not.toHaveBeenCalled();
      expect(trigger.getAttribute("aria-expanded")).toBe("true");

      const multiInput = host.querySelector<HTMLInputElement>(".bui-multiselect-input")!;
      fireKey(multiInput, "Backspace", { keyCode: 229 });
      expect(onMulti).not.toHaveBeenCalled();

      const mention = host.querySelector("textarea")!;
      fireKey(mention, "Enter", { keyCode: 229 });
      expect(onMentionKey).not.toHaveBeenCalled();
    } finally {
      unmount();
    }
  });
});
