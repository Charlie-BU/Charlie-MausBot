// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { RoutineDatePicker } from "./RoutineDatePicker";

let root: Root;
afterEach(() => {
  root.unmount();
  document.body.replaceChildren();
});

function press(key: string) {
  flushSync(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

function render(value: string, min?: string) {
  const onChange = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  flushSync(() => root.render(createElement(RoutineDatePicker, { label: "Date", min, value, onChange })));
  const button = host.querySelector("button")!;
  button.focus();
  press("ArrowDown");
  return { button, onChange };
}

const focusedDay = () => document.activeElement?.getAttribute("data-bui-day");
it("navigates over New Year, keeping selection pending until the person activates a day", () => {
  const { button, onChange } = render("2026-12-31");
  expect(focusedDay()).toBe("2026-12-31");
  press("ArrowRight");
  expect(focusedDay()).toBe("2027-01-01");
  expect(onChange).not.toHaveBeenCalled();
  flushSync(() => (document.activeElement as HTMLElement).click());
  expect(onChange).toHaveBeenCalledExactlyOnceWith("2027-01-01");
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

it("honors the minimum across leap day and returns focus on Escape without changing the schedule", () => {
  const { button, onChange } = render("2028-03-01", "2028-02-29");
  press("ArrowLeft");
  expect(focusedDay()).toBe("2028-02-29");
  press("ArrowLeft");
  expect(focusedDay()).toBe("2028-02-29");
  expect(document.querySelector<HTMLButtonElement>('[data-bui-day="2028-02-28"]')?.disabled).toBe(true);
  press("Escape");
  expect(onChange).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button);
});
