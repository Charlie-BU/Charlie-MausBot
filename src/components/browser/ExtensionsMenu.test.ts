// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ExtensionsMenu, extensionsOf } from "./ExtensionsMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const vault = { id: "a".repeat(32), name: "Vault" };
const notes = { id: "b".repeat(32), name: "Notes" };

describe("the Extensions menu", () => {
  it("loads on demand, including when control arrives with the menu open", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onList = vi.fn(), onOpen = vi.fn();
    const render = (ready: boolean, extensions: typeof vault[]) =>
      act(() => root.render(createElement(ExtensionsMenu, { ready, extensions, onList, onOpen })));
    const menu = () => document.querySelector('[role="menu"]')!;
    try {
      render(false, [vault]);
      const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Extensions"]')!;
      act(() => trigger.click());
      expect(menu().textContent).toContain("Take control to open an extension.");
      expect(menu().textContent).not.toContain("Vault");
      expect(onList).not.toHaveBeenCalled();
      render(true, []);
      expect(menu().textContent).toContain("No extensions with a page to open in this browser.");
      render(true, [vault, notes]);
      expect(onList).toHaveBeenCalledTimes(1);
      const items = menu().querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      expect([...items].map(item => item.textContent)).toEqual(["Vault", "Notes"]);
      expect(menu().innerHTML).not.toContain("chrome://");
      act(() => items[0]!.click());
      expect(onOpen).toHaveBeenCalledExactlyOnceWith(vault.id);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(trigger);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("keeps only well-formed entries from the browser", () => {
    expect(extensionsOf([{ id: "x", name: "Ok" }, { id: 1, name: "Bad" }, null, "y"])).toEqual([{ id: "x", name: "Ok" }]);
    expect(extensionsOf(undefined)).toEqual([]);
  });
});
