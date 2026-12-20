// @vitest-environment happy-dom
import { act, createElement, Fragment, type ChangeEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { Select } from "./Select";
import { SettingsLook } from "./SettingsPrimitives";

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
  await act(async () => root.unmount());
  host.remove();
});

it.each([false, true])("routes the voice setup focus marker to the visible trigger (settings = %s)", async (settings) => {
  await act(async () => root.render(createElement(SettingsLook.Provider, { value: settings },
    createElement(Select, { "aria-label": "Voice", "data-voice-picker": true, value: "a" },
      createElement("option", { value: "a" }, "A")))));
  const picker = host.querySelector<HTMLElement>("[data-voice-picker]:not([disabled])")!;
  expect(picker.tagName).toBe("BUTTON");
  picker.focus();
  expect(document.activeElement).toBe(picker);
});

it.each([false, true])("retains labels, disabled groups, the original event target and form values (settings = %s)", async (settings) => {
  const changed = vi.fn();
  const onChange = (event: ChangeEvent<HTMLSelectElement>) => changed(event.currentTarget.name, event.currentTarget.value);
  const render = () => createElement(SettingsLook.Provider, { value: settings },
    createElement("form", null,
      createElement(Select, { "aria-label": "Quality", name: "quality", id: "quality", defaultValue: "low", onChange },
        createElement("option", { value: "low" }, "Low"),
        createElement("optgroup", { label: "Legacy", disabled: true }, createElement("option", { value: "off" }, "Unavailable")),
        createElement("option", { value: "hidden", hidden: true }, "Hidden"),
        createElement("option", { value: "high" }, "High"))));
  await act(async () => root.render(render()));
  const button = host.querySelector<HTMLButtonElement>("#quality")!;
  const form = host.querySelector("form")!;
  expect(button.getAttribute("aria-label")).toBe("Quality");
  expect(button.textContent).toContain("Low");
  await act(async () => button.click());
  const items = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')];
  expect(items.map((item) => item.textContent?.trim())).toEqual(["Low", "Unavailable", "High"]);
  expect(items[1]!.disabled).toBe(true);
  await act(async () => items[2]!.click());
  expect(changed.mock.calls).toEqual([["quality", "high"]]);
  expect(new FormData(form).get("quality")).toBe("high");
  expect(button.textContent).toContain("High");
  await act(async () => form.reset());
  expect(button.textContent).toContain("Low");
  expect(new FormData(form).get("quality")).toBe("low");
  expect(changed).toHaveBeenCalledTimes(1);
});

it("keeps conditional recurrence options visible through nested fragments and option groups", async () => {
  const changed = vi.fn();
  await act(async () => root.render(createElement(Select, {
    "aria-label": "Repeat", defaultValue: "daily",
    onChange: event => changed(event.currentTarget.value),
  }, createElement("option", { value: "daily" }, "Daily"),
  createElement(Fragment, null,
    createElement("option", { value: "monthly" }, "Monthly"),
    createElement("optgroup", { label: "Advanced" },
      createElement(Fragment, null, createElement("option", { value: "cron" }, "Custom cron")))))));
  const trigger = host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
  await act(async () => trigger.click());
  const options = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')];
  expect(options.map(item => item.textContent)).toEqual(["Daily", "Monthly", "Custom cron"]);
  await act(async () => options[2]!.click());
  expect(changed.mock.calls).toEqual([["cron"]]);
  expect(trigger.textContent).toBe("Custom cron");
});
