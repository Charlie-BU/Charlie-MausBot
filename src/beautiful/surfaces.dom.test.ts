// @vitest-environment happy-dom
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { BuiSelect } from "./controls";
import { BuiAction, BuiEditor, BuiTextField } from "./actions";
import { BuiDatePicker } from "./DatePicker";
import { BuiField, BuiIconButton, BuiProgress, BuiSearch, BuiSecretInput } from "./fields";
import { BuiDialogBody, BuiDropdown, BuiModal } from "./overlays";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { BuiApp, BuiProvider, buiToast } from "./provider";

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
  await act(async () => root.render(h(BuiApp, { children: h(BuiAction, { kind: "chip" }, "Send") })));
  expect([html.className, html.dataset.theme, html.dataset.buiTheme]).toEqual([existing[0], existing[1], "dark"]);
  await act(async () => root.render(null));
  expect([html.className, html.dataset.theme, html.dataset.buiTheme]).toEqual(existing);
});

it("preserves native field refs and form actions without submitting on a row click", async () => {
  const submit = vi.fn();
  const ref = { current: null as HTMLInputElement | null };
  await act(async () => root.render(h("form", { onSubmit: e => { e.preventDefault(); submit(); } },
    h(BuiTextField, { ref, name: "secret", type: "password", defaultValue: "test", autoComplete: "off" }),
    h(BuiEditor, { name: "note", defaultValue: "First line\nSecond line" }),
    h(BuiAction, { kind: "option", "aria-pressed": true }, "Pick"),
    h(BuiAction, { kind: "inline", type: "submit" }, "Save"),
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
  await key("Escape");
  expect(cancel).toHaveBeenCalledOnce();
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
