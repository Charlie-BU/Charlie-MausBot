// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import type { Routine, RoutineRun } from "../../shared/routines";

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: original.initialState, dispatch: vi.fn() }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { host: {}, dictation: { available: false } }, ready: true }),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

const { setLocale, t } = await import("@/lib/i18n");
const { EventDetails, EventEditor, PausedList } = await import("./RoutineCalendarPage");

const bot = {
  id: "runner", threadId: "execution", name: "Runner", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "test", model: "test" },
} as Bot;
const routine: Routine = {
  id: "weekly", name: "Weekly digest", prompt: "Summarise the week", target: "bot", botId: bot.id,
  runOn: "maus", enabled: false, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, durationMinutes: 30,
  nextRunAt: null, createdAt: 1, updatedAt: 1,
};

let root: Root;
function mount(element: () => ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  flushSync(() => root.render(createElement(element)));
  return document.body;
}
afterEach(() => {
  root?.unmount();
  document.body.replaceChildren();
  setLocale("en");
});

describe.each([
  {
    name: "paused routines",
    closeLabel: t("routines.paused.close"),
    render: (onClose: () => void) => PausedList({ routines: [routine], bots: [bot], groups: [], onClose, onEdit: vi.fn(), onOpenRoom: vi.fn() }),
  },
])("calendar $name dialog", ({ closeLabel, render: dialog }) => {
  it("traps the modal dialog and dismisses on Escape", () => {
    const onClose = vi.fn();
    const element = mount(() => dialog(onClose)).querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    expect(element.tabIndex).toBe(-1);
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    element.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("names its close button", () => {
    const onClose = vi.fn();
    const close = mount(() => dialog(onClose)).querySelector<HTMLButtonElement>(`button[aria-label="${closeLabel}"]`);
    expect(close).not.toBeNull();
    close!.click();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("calendar event details drawer", () => {
  const drawer = (onClose: () => void) => EventDetails({
    item: { kind: "routine", id: routine.id, at: 1, durationMinutes: 30, routine, run: null },
    bots: [bot], onClose, onEdit: vi.fn(), onCallChanged: vi.fn(), onOpenRoom: vi.fn(),
  });

  it("is a labelled drawer beside the calendar, not a focus-trapping modal", () => {
    const page = mount(() => drawer(vi.fn()));
    expect(page.querySelector(`aside[aria-label="${t("routines.drawer.label")}"]`)).not.toBeNull();
    expect(page.querySelector('[role="dialog"], [aria-modal="true"]')).toBeNull();
  });

  it("shows a goal with no group as the bot's own, with no group to open", () => {
    const ownGoal: Routine = { ...routine, target: "room-goal" };
    const html = renderToStaticMarkup(createElement(() => EventDetails({
      item: { kind: "routine", id: ownGoal.id, at: 1, durationMinutes: 30, routine: ownGoal, run: null },
      bots: [bot], onClose: vi.fn(), onEdit: vi.fn(), onCallChanged: vi.fn(), onOpenRoom: vi.fn(),
    })));
    expect(html).toContain(t("routines.drawer.lead"));
    expect(html).toContain("Runner");
    expect(html).not.toContain(">Group<");
    expect(html).not.toContain("Group unavailable");
    expect(html).not.toContain("Open group");
  });

  it("shows a goal run that had no group as the bot's own, even after the routine was given a room", () => {
    const roomGoal: Routine = { ...routine, target: "room-goal", groupId: "room" };
    const run: RoutineRun = { id: "run", routineId: roomGoal.id, routineName: roomGoal.name, target: "room-goal", botId: bot.id, runOn: "maus", scheduledFor: 1, status: "running", manual: false, createdAt: 1 };
    const html = renderToStaticMarkup(createElement(() => EventDetails({
      item: { kind: "routine", id: roomGoal.id, at: 1, durationMinutes: 30, routine: roomGoal, run },
      bots: [bot], onClose: vi.fn(), onEdit: vi.fn(), onCallChanged: vi.fn(), onOpenRoom: vi.fn(),
    })));
    expect(html).toContain("Runner");
    expect(html).not.toContain("Group unavailable");
  });

  it("names its close button", () => {
    const onClose = vi.fn();
    const close = mount(() => drawer(onClose)).querySelector<HTMLButtonElement>(`button[aria-label="${t("routines.drawer.close")}"]`);
    expect(close).not.toBeNull();
    close!.click();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("calendar event editor", () => {
  it("dims the page behind the editor without blurring it", () => {
    const page = mount(() => EventEditor({
      seed: { kind: "routine", at: 1, durationMinutes: 30, botIds: [bot.id], routine },
      bots: [bot], plain: true, onClose: vi.fn(), onSavedCall: vi.fn(),
    }));
    const editor = page.querySelector(".bui-backdrop.bui-backdrop-flat [data-routine-editor]")!;
    const heading = editor.querySelector(".bui-dialog-title")!;
    expect(heading.textContent).toBe(t("automations.editor.edit"));
    expect(editor.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(editor.hasAttribute("aria-label")).toBe(false);
  });

  it.each([
    ["en", "Room no longer exists. Choose another.", "Save"],
    ["pt-br", "O grupo não existe mais. Escolha outro.", "Salvar"],
  ])("cannot save a room goal whose room is gone until another room is chosen in %s", (locale, notice, save) => {
    setLocale(locale);
    const orphaned: Routine = { ...routine, target: "room-goal", groupId: "gone" };
    const html = renderToStaticMarkup(createElement(() => EventEditor({
      seed: { kind: "routine", at: 1, durationMinutes: 30, botIds: [bot.id], routine: orphaned },
      bots: [bot], onClose: vi.fn(), onSavedCall: vi.fn(),
    })));
    expect(html).toContain(notice);
    expect(html).toMatch(new RegExp(`<button[^>]*\\bdisabled=""[^>]*>(?:(?!<\\/button>).)*${save}<\\/button>`, "s"));
  });
});
