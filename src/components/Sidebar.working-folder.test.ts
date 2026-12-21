// @vitest-environment happy-dom
// Exercises the production entry point: an unmounted picker export is no proof that a person can reach this workflow.
import { useReducedMotionForTests } from "@/testing/reduced-motion";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

useReducedMotionForTests();

const access = vi.hoisted(() => ({ admin: true }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => access.admin }));
vi.mock("./DesktopCapabilities", async (original) => ({
  ...await original<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: false, platform: "other" }, localComputer: { available: false } }, ready: true }),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/cloud-guest", () => ({ useCanWriteIn: () => true }));

const { Sidebar } = await import("./Sidebar");
const { BotEditorStore, initialState } = await import("@/state/store");
const { setLocale } = await import("@/lib/i18n");
const bot: Bot = {
  id: "pepper", name: "Pepper", threadId: "current", title: "", description: "", color: "green", unread: false,
  notifications: true, messages: [], modelSelection: { instanceId: "test", model: "test" }, cwd: "/projects/default",
  tasks: [{ threadId: "current", title: "Current thread", createdAt: 1 }],
};
const dispatch = vi.fn();
let host: HTMLDivElement;
let root: Root;
const render = () => flushSync(() => root.render(createElement(BotEditorStore, {
  value: { state: { ...initialState, connected: true, activeView: "chat", bots: [bot], selectedId: bot.id }, dispatch,
    flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
  children: createElement(Sidebar, { open: true, onClose: () => {} }),
})));
const openMenu = () => {
  const row = document.querySelector<HTMLElement>('[data-sidebar-bot-row="pepper"]')!;
  flushSync(() => row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
};
const menuItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((button) => button.textContent === label);

beforeEach(() => {
  access.admin = true;
  dispatch.mockReset();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("working folder through the rendered sidebar", () => {
  it.each([true, false])("offers the current conversation without a second thread or folder picker (admin %s)", async (admin) => {
    access.admin = admin;
    render();
    await vi.waitFor(() => expect(document.querySelector('[data-sidebar-bot-row="pepper"]')).not.toBeNull());
    openMenu();
    await vi.waitFor(() => expect(menuItem("Copy conversation ID")).toBeDefined());
    expect(menuItem("New thread in a working folder…")).toBeUndefined();
    expect(menuItem("New thread")).toBeUndefined();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "newTask" }));
  });
});
