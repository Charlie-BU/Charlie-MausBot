// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApprovalMode } from "../../shared/approval-mode";
import { ApprovalModeSelector } from "./ApprovalModeSelector";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

function render(onSelect: (mode: ApprovalMode) => void, onManageCommandAllowlist?: () => void, trustedModesAvailable = true, busy = false) {
  flushSync(() => root.render(createElement(ApprovalModeSelector, {
    providerName: "Codex", driverKind: "codex", approvalMode: "ask", onSelect, onManageCommandAllowlist, trustedModesAvailable, busy,
  })));
  const trigger = host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
  if (trigger.getAttribute("aria-expanded") === "false") flushSync(() => trigger.click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]:not([inert])')!;
  const modes = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
  const full = modes.find(option => option.textContent.includes("Full access"))!;
  return { trigger, menu, modes, full };
}

describe("command allowlist menu access", () => {
  it("places the management action after Full access and opens it without changing approval mode", () => {
    const select = vi.fn(), manage = vi.fn();
    const { menu, trigger } = render(select, manage);
    const text = menu.textContent;
    expect(text.indexOf("Full access")).toBeLessThan(text.indexOf("Command allowlist"));
    expect(text.indexOf("Command allowlist")).toBeLessThan(text.indexOf("Custom (config.toml)"));
    const action = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find(row => row.textContent.includes("Command allowlist"))!;
    flushSync(() => action.click());
    expect(manage).toHaveBeenCalledOnce();
    expect(select).not.toHaveBeenCalled();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("leaves Full access selection on its existing callback", () => {
    const select = vi.fn(), manage = vi.fn();
    const { full } = render(select, manage);
    flushSync(() => full.click());
    expect(select).toHaveBeenCalledExactlyOnceWith("full");
    expect(manage).not.toHaveBeenCalled();
  });

  it("offers Full access without the desktop bridge and sends only Custom to the desktop app", () => {
    const select = vi.fn();
    const { menu, full } = render(select, undefined, false);
    expect(menu.textContent).not.toContain("Custom (config.toml)");
    expect(menu.textContent).toContain("Custom approval must be changed in the local packaged desktop app.");
    expect(menu.textContent).not.toContain("Full and Custom are available in the packaged desktop app.");
    flushSync(() => full.click());
    expect(select).toHaveBeenCalledExactlyOnceWith("full");
  });

  it("offers the action without trusted modes, and omits it when the caller lacks management authority", () => {
    expect(render(vi.fn(), vi.fn(), false).menu.textContent).toContain("Command allowlist");
    expect(render(vi.fn()).menu.textContent).not.toContain("Command allowlist");
  });

  it("keeps every level selectable while the bot works, and says from when a change applies", () => {
    const select = vi.fn();
    const { trigger, menu, modes, full } = render(select, undefined, true, true);
    expect(trigger.disabled).toBe(false);
    expect(menu.textContent).toContain("The bot is working. A change applies from its next step");
    expect(modes.length).toBeGreaterThan(0);
    expect(modes.every(mode => !mode.disabled)).toBe(true);
    flushSync(() => full.click());
    expect(select).toHaveBeenCalledExactlyOnceWith("full");
    expect(render(select).menu.textContent).not.toContain("The bot is working");
  });

  it("confines keyboard navigation to the portaled menu and returns focus on Escape", () => {
    const select = vi.fn();
    const { trigger, menu } = render(select);
    const press = (key: string) => flushSync(() => document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    ));
    trigger.focus();
    press("End");
    expect(menu.contains(document.activeElement)).toBe(true);
    press("Escape");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(select).not.toHaveBeenCalled();
  });
});
