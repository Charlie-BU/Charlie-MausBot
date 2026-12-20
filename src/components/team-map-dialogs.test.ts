// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => ({ ...await importOriginal<typeof import("@/state/store")>(), api: request }));
const { SectionContextDialog } = await import("./TeamMapPage");
const { TeamMemoryDialog } = await import("./TeamMemoryDialog");

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (path: string) => path.startsWith("/api/section-context")
    ? { text: "Be brief.", updatedAt: 1, maxBytes: 24_000 }
    : { entries: [] });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

// A backdrop blur re-blurs the whole team map on every repaint of these dialogs, which is costly without GPU compositing.
it.each([
  ["shared instructions", SectionContextDialog],
  ["department memory", TeamMemoryDialog],
])("keeps the %s dialog's backdrop free of blur over the team map", async (_name, Dialog) => {
  flushSync(() => root.render(createElement(Dialog, { section: "General", label: "General", onClose: () => undefined })));
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog).not.toBeNull();
  const overlay = dialog!.parentElement!;
  expect(overlay.classList.contains("bui-backdrop")).toBe(true);
  expect(overlay.classList.contains("bui-backdrop-flat")).toBe(true);
  expect(overlay.className).not.toMatch(/backdrop-blur|backdrop-filter/);
  await vi.waitFor(() => expect(request).toHaveBeenCalled());
});

it("cancels a discard without losing the draft or closing the instructions behind the alert", async () => {
  const onClose = vi.fn();
  flushSync(() => root.render(createElement(SectionContextDialog, { section: "General", label: "General", onClose })));
  await vi.waitFor(() => expect(document.querySelector("textarea")?.value).toBe("Be brief."));
  const editor = document.querySelector("textarea")!;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  flushSync(() => {
    set.call(editor, "Remember the review.");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const escape = () => flushSync(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  escape();
  const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  expect(alert().textContent).toContain("Discard unsaved changes");
  escape();
  await Promise.resolve();
  expect(onClose).not.toHaveBeenCalled();
  expect(editor.value).toBe("Remember the review.");
  escape();
  flushSync(() => alert().querySelectorAll("button")[1]!.click());
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(request).toHaveBeenCalledTimes(1);
});
