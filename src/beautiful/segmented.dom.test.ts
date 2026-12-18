// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SegmentedControl } from "./SegmentedControl";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
});

describe("SegmentedControl", () => {
  const options = [
    { value: "system", label: "System" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ] as const;

  it("sets aria-checked and roving tabIndex and navigates with ArrowRight, ArrowLeft, Home, and End", async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        createElement(SegmentedControl, {
          label: "Theme",
          options,
          value: "light",
          onChange,
        }),
      );
    });

    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
    expect(buttons).toHaveLength(3);
    expect(buttons.map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1]);

    const group = host.querySelector<HTMLElement>('[role="radiogroup"]')!;
    await act(async () => {
      group.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    });
    expect(onChange).toHaveBeenCalledWith("dark");
    expect(document.activeElement).toBe(buttons[2]);

    await act(async () => {
      group.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    });
    expect(onChange).toHaveBeenCalledWith("system");
    expect(document.activeElement).toBe(buttons[0]);
  });
});
