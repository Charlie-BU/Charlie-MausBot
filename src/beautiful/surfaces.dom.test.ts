// @vitest-environment happy-dom
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { BuiButton, BuiChip, BuiInput, BuiTextArea, BuiSelect } from "./controls";
import { BuiDatePicker } from "./DatePicker";
import { GlideMenu } from "./GlideMenu";
import { BuiTooltip } from "./Tooltip";
import { BuiField, BuiIconButton, BuiProgress, BuiSearch, BuiSecretInput } from "./fields";
import { BuiContextMenu, BuiDialogBody, BuiDropdown, BuiModal } from "./overlays";
import { copyText } from "../lib/copy-text";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { BuiApp, BuiProvider, BuiToast, buiToast } from "./provider";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let host: HTMLDivElement;
let root: Root;
const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const click = (selector: string) => act(async () => find(selector).click());
async function key(key: string, init?: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...init });
  await act(async () => { document.activeElement!.dispatchEvent(event); });
  return event;
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); buiToast.clear(); });
  host.remove();
  document.body.style.overflow = "";
  delete document.documentElement.dataset.skin;
  vi.restoreAllMocks();
});

it("shares the app palette with portals without changing the host's type or theme", async () => {
  const html = document.documentElement;
  const existing = [html.className, html.dataset.theme, html.dataset.buiTheme];
  html.dataset.skin = "midnight";
  await act(async () => root.render(h(BuiApp, { children: h(BuiChip, { pressed: false }, "Send") })));
  expect([html.className, html.dataset.theme, html.dataset.buiTheme]).toEqual([existing[0], existing[1], "dark"]);
  await act(async () => root.render(null));
  expect([html.className, html.dataset.theme, html.dataset.buiTheme]).toEqual(existing);
});

it.each([["darwin", "56px"], ["win32", "56px"], [undefined, "24px"]])(
  "places directory dialogs below the %s window controls", async (platform, inset) => {
    const original = Object.getOwnPropertyDescriptor(window, "ogb");
    try {
      Object.defineProperty(window, "ogb", { value: platform ? { platform } : undefined, configurable: true });
      await act(async () => root.render(h(BuiModal, {
        open: true, inline: true, layout: "directory", blur: false, title: "Apps", onClose: vi.fn(), children: "Catalog",
      })));
      const frame = find('[data-dialog-layout="directory"]');
      expect(frame.style.getPropertyValue("--glass-popup-top")).toBe(inset);
      expect(frame.classList.contains("bui-backdrop-flat")).toBe(true);
      expect(frame.querySelector('[role="dialog"]')?.textContent).toContain("Catalog");
    } finally {
      if (original) Object.defineProperty(window, "ogb", original);
      else Reflect.deleteProperty(window, "ogb");
    }
  },
);

it("preserves native field refs and form actions without submitting on a row click", async () => {
  const submit = vi.fn();
  const ref = { current: null as HTMLInputElement | null };
  await act(async () => root.render(h("form", { onSubmit: e => { e.preventDefault(); submit(); } },
    h(BuiInput, { ref, name: "secret", type: "password", defaultValue: "test", autoComplete: "off" }),
    h(BuiTextArea, { name: "note", defaultValue: "First line\nSecond line" }),
    h(BuiChip, { pressed: true }, "Pick"),
    h(BuiButton, { htmlType: "submit" }, "Save"),
  )));
  expect(ref.current).toBe(find("input"));
  expect(ref.current?.autocomplete).toBe("off");
  expect(find<HTMLTextAreaElement>("textarea").value).toBe("First line\nSecond line");
  await click('[aria-pressed="true"]');
  expect(submit).not.toHaveBeenCalled();
  await click('[type="submit"]');
  expect(submit).toHaveBeenCalledOnce();
});

it("keeps a visible tooltip in sync with its button and stops following it on dismissal", async () => {
  const show = (label: string) => act(async () => root.render(h(BuiApp, {
    children: h(BuiIconButton, { label, icon: "!" }),
  })));
  await show("Two requests");
  vi.useFakeTimers();
  try {
    await act(async () => {
      find("button").dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      await vi.advanceTimersByTimeAsync(510);
    });
  } finally {
    vi.useRealTimers();
  }
  expect(find('[role="tooltip"]').textContent).toBe("Two requests");
  await show("One request");
  await vi.waitFor(() => expect(find('[role="tooltip"]').textContent).toBe("One request"));
  await key("Escape");
  await show("No requests");
  expect(find('[role="tooltip"]')).toBeNull();
});

it("makes an overflowing dialog body reachable by keyboard and removes the extra tab stop when the content fits", async () => {
  const render = (children: string) => act(async () => root.render(h(BuiDialogBody, { children })));
  await render("No results");
  const body = find(".bui-dialog-body");
  expect(body.hasAttribute("tabindex")).toBe(false);
  Object.defineProperties(body, {
    clientHeight: { value: 200 },
    scrollHeight: { get: () => body.textContent === "All results" ? 530 : 200 },
  });
  await render("All results");
  expect(body.tabIndex).toBe(0);
  await render("One result");
  expect(body.hasAttribute("tabindex")).toBe(false);
});

it("keeps a single toast host in the document while allowing scoped themes and leaving the layout intact", async () => {
  document.documentElement.dataset.skin = "midnight";
  await act(async () => {
    root.render(h(BuiApp, { children: h(BuiApp, { children: [
      h("main", { key: "app" }),
      h(BuiProvider, { key: "settings", theme: "light", children: h("section") }),
      h(BuiProvider, { key: "panel", children: h("aside") }),
    ] }) }));
  });
  expect(host.firstElementChild?.tagName).toBe("MAIN");
  expect(find("section").closest(".bui")?.getAttribute("data-theme")).toBe("light");
  expect(find("aside").closest(".bui")?.getAttribute("data-theme")).toBe("dark");
  await act(async () => buiToast.error("Try again"));
  expect(document.querySelectorAll(".bui-toast")).toHaveLength(1);
  expect(find('.bui-toast-host[data-theme="dark"] [role="alert"]').textContent).toBe("Try again");
});

it("navigates dates across months, honors bounds and returns to the date field on selection", async () => {
  const choose = vi.fn();
  await act(async () => root.render(h(BuiDatePicker, {
    value: "2026-12-31", minDate: "2026-12-31", maxDate: "2027-01-05", "aria-label": "Due", onChange: choose,
  })));
  const field = find("input");
  await act(async () => field.focus());
  expect(field.getAttribute("aria-controls")).toBe(find('[role="dialog"]').id);
  await key("ArrowDown");
  expect(document.activeElement).toBe(find('[aria-label="2026-12-31"]'));
  await key("ArrowLeft");
  expect(document.activeElement).toBe(find('[aria-label="2026-12-31"]'));
  await key("ArrowRight");
  await key("ArrowDown");
  expect(document.activeElement).toBe(find('[aria-label="2027-01-01"]'));
  expect(choose).not.toHaveBeenCalled();
  await click('[aria-label="2027-01-01"]');
  expect(choose).toHaveBeenCalledExactlyOnceWith("2027-01-01");
  expect(document.activeElement).toBe(field);
  expect(field.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("dismisses search, then dialog, ignores IME Escape and returns to the invoking control", async () => {
  const choose = vi.fn();
  function Form() {
    const [open, setOpen] = useState(false);
    return h(BuiProvider, { theme: "dark", children: [
      h("button", { key: "open", id: "open", onClick: () => setOpen(true) }, "Open"),
      h(BuiModal, { key: "dialog", open, title: "Edit", onClose: () => setOpen(false),
        children: h(BuiSelect, { value: "a", showSearch: true, "aria-label": "Account", onChange: choose, options: [
          { value: "a", label: "Alpha" }, { value: "b", label: "Beta", disabled: true }, { value: "c", label: "Charlie" },
        ] }),
      }),
    ] });
  }
  document.body.style.overflow = "auto";
  await act(async () => root.render(h(Form)));
  find("#open").focus();
  await click("#open");
  const select = 'button[role="combobox"]';
  expect(document.body.style.overflow).toBe("hidden");
  expect(document.activeElement).toBe(find('[role="dialog"]'));
  await click(select);
  expect(document.activeElement).toBe(find('input[role="combobox"]'));
  expect(find('[role="listbox"]').closest(".bui")?.getAttribute("data-theme")).toBe("dark");
  await key("Escape", { isComposing: true });
  expect(find('[role="listbox"]')).toBeTruthy();
  await key("Escape");
  expect(find('[role="listbox"]')).toBeNull();
  expect(document.activeElement).toBe(find(select));
  await click(select);
  await key("ArrowDown");
  await key("Enter");
  expect(choose.mock.calls).toEqual([["c"]]);
  expect(document.activeElement).toBe(find(select));
  await key("Escape");
  expect(find('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(find("#open"));
  expect(document.body.style.overflow).toBe("auto");
});

it("moves the same hover surface between rows and accounts for scroll, padding and disabled items", async () => {
  await act(async () => root.render(h(GlideMenu, null, ["first", "second", "locked"].map(id => {
    const props = { key: id, id, disabled: id === "locked", "data-glide-row": "" };
    return h(BuiButton, props, id);
  }))));
  const menu = find(".bui-glide");
  const highlight = find(".bui-glide-highlight");
  menu.scrollTop = 35;
  menu.scrollLeft = 11;
  vi.spyOn(menu, "getBoundingClientRect").mockReturnValue(new DOMRect(8, 52, 250, 125));
  for (const [id, top] of [["first", 61], ["second", 101]] as const) {
    const row = find("#" + id);
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(new DOMRect(17, top, 202, 40));
    await act(async () => { row.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    expect(find(".bui-glide-highlight")).toBe(highlight);
    expect(highlight.style.opacity).toBe("1");
    expect(highlight.style.transform).toBe(`translate3d(${9 + menu.scrollLeft}px, ${top - 52 + menu.scrollTop}px, 0)`);
    expect(highlight.style.width).toBe("202px");
  }
  await act(async () => { find("#locked").dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
  expect(highlight.style.opacity).toBe("0");
});

it("reveals keyboard options without scrolling a clipped option on pointer movement", async () => {
  const scroll = vi.fn();
  function Picker() {
    const [id, setId] = useState("first");
    return h(GlideMenu, {
      activeId: id, rowSelector: "[role=option]", role: "listbox", firstScroll: "center", tabIndex: 0,
      onKeyDown: () => setId("last"),
    }, ["first", "second", "last"].map(key => h("div", {
      key, id: key, role: "option", onMouseMove: () => setId(key),
      ref: (node: HTMLDivElement | null) => { if (node) node.scrollIntoView = scroll; },
    }, key)));
  }
  await act(async () => root.render(h(Picker)));
  expect(scroll).toHaveBeenCalledWith({ block: "center" });
  scroll.mockClear();
  await act(async () => {
    find("[role=listbox]").focus();
    find("#second").dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
  });
  expect(scroll).not.toHaveBeenCalled();
  expect(find(".bui-glide-highlight").style.opacity).toBe("1");
  await act(async () => { find("[role=listbox]").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); });
  expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
});

it("shows a clipped row's full title without covering rows that fit", async () => {
  vi.useFakeTimers();
  try {
    await act(async () => root.render(h("div", null, h(BuiTooltip), h("button", {
      "data-bui-hint": "Project check-in", "data-hint-truncated": "",
    }, h("span", { className: "bui-row-title" }, "Project check-in")))));
    const row = host.querySelector("button")!;
    const title = host.querySelector(".bui-row-title")!;
    const over = () => act(async () => {
      row.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      vi.advanceTimersByTime(600);
    });
    await over();
    expect(find('[role="tooltip"]')).toBeNull();
    Object.defineProperty(title, "scrollWidth", { value: 250 });
    await over();
    expect(find('[role="tooltip"]').textContent).toBe("Project check-in");
    await key("Escape");
    expect(find('[role="tooltip"]')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("opens the action menu at either end, skips unavailable actions and returns focus on Escape", async () => {
  function Actions() {
    const [open, setOpen] = useState(false);
    return h(BuiDropdown, { open, onOpenChange: setOpen,
      menu: ["locked", "first", "last"].map(id => h(BuiButton, { id, key: id, disabled: id === "locked", role: "menuitem" }, id)),
      children: h(BuiButton, { id: "actions", onClick: () => setOpen(true) }, "More"),
    });
  }
  await act(async () => root.render(h(Actions)));
  find("#actions").focus();
  await key("ArrowUp");
  expect(document.activeElement).toBe(find("#last"));
  await key("ArrowDown");
  expect(document.activeElement).toBe(find("#first"));
  await key("l");
  expect(document.activeElement).toBe(find("#last"));
  await key("Home");
  expect(document.activeElement).toBe(find("#first"));
  await key("Escape");
  expect(document.activeElement).toBe(find("#actions"));
  await key("ArrowDown");
  expect(document.activeElement).toBe(find("#first"));
});

it("keeps the copy action focused when the clipboard and its fallback are both denied", async () => {
  const close = vi.fn();
  await act(async () => root.render(h(BuiDropdown, {
    open: true, onOpenChange: close,
    menu: h("button", { id: "copy", role: "menuitem" }, "Copy"),
    children: h("button", { id: "actions" }, "More"),
  })));
  const action = find("#copy");
  action.focus();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
  vi.spyOn(HTMLTextAreaElement.prototype, "select").mockImplementation(function (this: HTMLTextAreaElement) { this.focus(); });
  Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
  try {
    await act(async () => { expect(await copyText("draft")).toBe("failed"); });
    expect(document.activeElement).toBe(action);
    expect(close).not.toHaveBeenCalled();
    host.appendChild(document.createElement("button")).focus();
    expect(close).toHaveBeenCalledWith(false);
  } finally {
    Reflect.deleteProperty(document, "execCommand");
  }
});

it("keeps a top-layer select inside its native dialog and only shows a singleton once", async () => {
  const select = vi.fn();
  const close = vi.fn();
  const modal = (name: string) => h(BuiModal, {
    key: name, title: name, open: true, topLayer: true, singleton: "welcome", onClose: close,
    children: h(BuiSelect, {
      "aria-label": "Engine", options: [{ value: "one", label: "One" }, { value: "two", label: "Two" }],
      value: "one", onChange: select,
    }),
  });
  await act(async () => root.render([modal("First"), modal("Second")]));
  const dialog = find<HTMLDialogElement>("dialog[open]");
  expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);
  expect(dialog.textContent).toContain("First");
  await click('dialog[open] [role="combobox"]');
  expect(dialog.contains(find('[role="listbox"]'))).toBe(true);
  await click('dialog[open] [role="option"][data-value="two"]');
  expect(select).toHaveBeenCalledWith("two");
  expect(close).not.toHaveBeenCalled();
  find<HTMLElement>('dialog[open] [role="combobox"]').focus();
  await key("Escape", { isComposing: true });
  expect(close).not.toHaveBeenCalled();
  await act(async () => { dialog.dispatchEvent(new Event("cancel", { cancelable: true })); });
  expect(close).not.toHaveBeenCalled();
  await key("Escape", { isComposing: true });
  await key("Escape");
  expect(close).toHaveBeenCalledOnce();
  close.mockClear();
  await act(async () => { dialog.dispatchEvent(new Event("cancel", { cancelable: true })); });
  expect(close).toHaveBeenCalledOnce();
});

it("keeps Tab in the dialog when the focused action is in a portaled menu", async () => {
  function Actions() {
    const [open, setOpen] = useState(false);
    return h(BuiModal, { open: true, title: "Credentials", onClose: vi.fn(), children:
      h(BuiDropdown, { open, onOpenChange: setOpen,
        menu: h("button", { type: "button", role: "menuitem" }, "Edit"),
        children: h("button", { id: "actions", onClick: () => setOpen(true) }, "More"),
      }),
    });
  }
  await act(async () => root.render(h(Actions)));
  await click("#actions");
  find('[role="menuitem"]').focus();
  await key("Tab");
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(find("#actions"));
  expect(find('[role="dialog"]').contains(document.activeElement)).toBe(true);
});

it("confirms the current target and blocks dismissal or a second decision while pending", async () => {
  const cancel = vi.fn(), remove = vi.fn();
  const render = (target: string, pending = false) => act(async () => root.render(h(ConfirmDialog, {
    open: true, title: "Remove", body: target, confirmLabel: "Remove", pending,
    onCancel: cancel, onConfirm: () => remove(target),
  })));
  await render("A");
  expect(document.activeElement).toBe(find("[data-autofocus]"));
  await render("B");
  await click(".bui-btn-primary");
  await render("B", true);
  expect(document.activeElement).toBe(find('[role="alertdialog"]'));
  await click(".bui-btn-primary");
  await key("Escape");
  await act(async () => { find(".bui-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
  expect(remove.mock.calls).toEqual([["B"]]);
  expect(cancel).not.toHaveBeenCalled();
  await render("B");
  expect(document.activeElement).toBe(find("[data-autofocus]"));
  await key("Escape");
  expect(cancel).toHaveBeenCalledOnce();
});

it("returns to a visible trigger after a drawer closes without stealing the next dialog's focus", async () => {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  const returnFocusRef = { current: trigger };
  const show = (first: boolean, second: boolean) => act(async () => root.render([
    h(BuiModal, { key: "apps", open: first, title: "Apps", onClose: vi.fn(), returnFocusRef,
      children: h("input", { id: "search-apps" }) }),
    h(BuiModal, { key: "settings", open: second, title: "Settings", onClose: vi.fn(),
      children: h("input", { id: "search-settings" }) }),
  ]));
  try {
    await show(true, false);
    expect(document.activeElement).toBe(find("#search-apps"));
    await show(false, false);
    expect(document.activeElement).toBe(trigger);
    await show(true, false);
    await show(true, true);
    expect(document.activeElement).toBe(find("#search-settings"));
    await show(false, true);
    expect(document.activeElement).toBe(find("#search-settings"));
  } finally {
    trigger.remove();
  }
});

it("keeps the outer scroll lock when dismissing the top dialog and traps Tab at its edges", async () => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue(Object.assign([new DOMRect()], { item: () => new DOMRect() }));
  const close = vi.fn();
  function Dialogs() {
    const [open, setOpen] = useState(false);
    return h(BuiModal, { open: true, title: "Preferences", onClose: close, children: [
      h("button", { key: "edit", id: "edit", "data-autofocus": "", onClick: () => setOpen(true) }, "Edit"),
      h(BuiModal, { key: "other", open, title: "Account", closable: false, onClose: () => setOpen(false), children: [
        h("button", { key: "cancel", id: "cancel", "data-autofocus": "" }, "Cancel"),
        h("button", { key: "disabled", disabled: true }, "Inactive"),
        h("button", { key: "apply", id: "apply" }, "Apply"),
      ] }),
    ] });
  }
  await act(async () => root.render(h(Dialogs)));
  await click("#edit");
  expect(document.activeElement).toBe(find("#cancel"));
  await key("Tab", { shiftKey: true });
  expect(document.activeElement).toBe(find("#apply"));
  await key("Tab");
  expect(document.activeElement).toBe(find("#cancel"));
  await key("Escape");
  expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(1);
  expect(document.activeElement).toBe(find("#edit"));
  expect(document.body.style.overflow).toBe("hidden");
  expect(close).not.toHaveBeenCalled();
  await key("Escape");
  expect(close).toHaveBeenCalledTimes(1);
});

it("restores the search caret, labels field errors and only reveals secrets on request", async () => {
  const clear = vi.fn();
  await act(async () => root.render(h(BuiProvider, { children: [
    h(BuiSearch, { key: "find", label: "Filter", value: "query", onChange: clear }),
    h(BuiField, { key: "token", label: "Token", error: "Expired",
      children: (props) => h(BuiSecretInput, { ...props, value: "sample", onChange: () => {} }) }),
    h(BuiProgress, { key: "progress", label: "Loading" }),
  ] })));
  await click(".bui-input-clear");
  expect(clear).toHaveBeenCalledWith("");
  expect(document.activeElement).toBe(find('[type="search"]'));
  const secret = find<HTMLInputElement>('[type="password"]');
  expect(find<HTMLLabelElement>("label").htmlFor).toBe(secret.id);
  expect(secret.getAttribute("aria-invalid")).toBe("true");
  expect(secret.getAttribute("aria-describedby")).toBe(find('[role="alert"]').id);
  expect(secret.autocomplete).toBe("new-password");
  await click(".bui-input-suffix button");
  expect(secret.type).toBe("text");
  await click(".bui-input-suffix button");
  expect(secret.type).toBe("password");
  expect(find("progress").hasAttribute("value")).toBe(false);
});

it("stacks owned notices with global feedback and keeps Undo reachable until focus leaves", async () => {
  vi.useFakeTimers();
  const done = vi.fn();
  try {
    await act(async () => {
      root.render(h(BuiApp, { children: h(BuiToast, {
        message: "Shared", durationMs: 5_000, onDone: done, children: h("button", null, "Undo"),
      }) }));
    });
    await act(async () => buiToast.success("Updated"));
    expect(document.querySelectorAll(".bui-toast-host")).toHaveLength(1);
    expect(document.querySelectorAll(".bui-toast-host .bui-toast")).toHaveLength(2);
    const action = find(".bui-toast button");
    await act(async () => action.focus());
    await act(async () => vi.advanceTimersByTime(6_000));
    expect(done).not.toHaveBeenCalled();
    expect(find(".bui-toast-host").textContent).toBe("SharedUndo");
    await act(async () => action.blur());
    await act(async () => vi.advanceTimersByTime(5_000));
    expect(done).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("positions, navigates, and dismisses a native context menu while restoring focus", async () => {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  trigger.focus();
  const returnFocusRef = { current: trigger };
  const close = vi.fn();
  const renderMenu = (anchor: { x: number; y: number } | null) =>
    act(async () => root.render(h(BuiContextMenu, {
      anchor,
      ariaLabel: "Message actions",
      returnFocusRef,
      onClose: close,
      children: [
        h("button", { key: "reply", id: "ctx-reply", role: "menuitem", className: "bui-menu-item" }, "Reply"),
        h("button", { key: "locked", id: "ctx-locked", role: "menuitem", disabled: true, className: "bui-menu-item" }, "Locked"),
        h("button", { key: "delete", id: "ctx-delete", role: "menuitem", className: "bui-menu-item bui-menu-item-danger" }, "Delete"),
      ],
    })));
  try {
    await renderMenu({ x: 9_999, y: 9_999 });
    const menu = find('[role="menu"]');
    expect(menu.className).toContain("bui-menu-popup");
    expect(menu.className).toContain("bui-context-menu");
    expect(menu.dataset.state).toBe("open");
    expect(Number.parseFloat(menu.style.left)).toBeLessThan(9_999);
    expect(Number.parseFloat(menu.style.top)).toBeLessThan(9_999);
    expect(document.activeElement).toBe(find("#ctx-reply"));

    await key("ArrowDown");
    expect(document.activeElement).toBe(find("#ctx-delete"));
    await key("Home");
    expect(document.activeElement).toBe(find("#ctx-reply"));

    await act(async () => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenLastCalledWith("outside");

    await key("Escape");
    expect(close).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenLastCalledWith("escape");
    expect(document.activeElement).toBe(trigger);

    await renderMenu(null);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  } finally {
    trigger.remove();
  }
});

it("keeps BuiContextMenu open on Escape when a nested listbox is open and on Tab inside inputs", async () => {
  const close = vi.fn();
  const menuRef = { current: null as HTMLDivElement | null };
  const listbox = document.createElement("div");
  listbox.setAttribute("role", "listbox");
  const renderMenu = (anchor: { x: number; y: number } | null) =>
    act(async () => root.render(h(BuiContextMenu, {
      anchor,
      ariaLabel: "Edit room",
      menuRef,
      onClose: close,
      children: [
        h("input", { key: "name", id: "ctx-input", type: "text" }),
        h("button", { key: "save", id: "ctx-save", type: "button" }, "Save"),
      ],
    })));
  try {
    await renderMenu({ x: 40, y: 40 });
    expect(menuRef.current).not.toBeNull();

    const input = find("#ctx-input");
    input.focus();
    await key("Tab");
    expect(close).not.toHaveBeenCalled();

    document.body.append(listbox);
    await key("Escape");
    expect(close).not.toHaveBeenCalled();

    listbox.remove();
    await key("Escape");
    expect(close).toHaveBeenCalledTimes(1);

    await renderMenu(null);
    expect(menuRef.current).toBeNull();
  } finally {
    listbox.remove();
  }
});
