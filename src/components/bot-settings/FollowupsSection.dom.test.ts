import { Window } from "happy-dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { api } from "@/state/store";
import { FollowupsSection } from "./FollowupsSection";

vi.mock("@/state/store", () => ({ api: vi.fn() }));

it("confirms deletion from the settings of a stopped follow-up and refreshes the list", async () => {
  setLocale("en");
  const item = { id: "matter", title: "Release check", status: "stopped", version: 3, evidence: [], trace: [], wakes: [] };
  let deleted = false;
  vi.mocked(api).mockImplementation(async (path, options) => {
    if (options?.method === "DELETE") {
      expect(path).toBe("/api/bots/b1/followups/matter");
      expect(JSON.parse(String(options.body))).toEqual({ version: 3 });
      deleted = true;
      return { deleted };
    }
    return { matters: deleted ? [] : [item], detail: !deleted && path.includes("&detail=") ? item : null, canManage: true };
  });
  const window = new Window();
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal("requestAnimationFrame", window.requestAnimationFrame.bind(window));
  vi.stubGlobal("cancelAnimationFrame", window.cancelAnimationFrame.bind(window));
  vi.stubGlobal("matchMedia", window.matchMedia.bind(window));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const click = (element: HTMLElement) => flushSync(() => element.click());
  const button = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll("button"))
    .find(element => element.textContent === label)!;
  try {
    flushSync(() => root.render(createElement(FollowupsSection, { botId: "b1" })));
    await expect.poll(() => host.querySelector("summary")?.textContent).toContain("Release check");
    click(host.querySelector("summary")!);
    await expect.poll(() => Boolean(button(host, "Delete"))).toBe(true);
    click(button(host, "Delete"));
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain("Delete “Release check”?");
    expect(deleted).toBe(false);
    click(button(dialog, "Delete"));
    await expect.poll(() => host.textContent).toContain("No follow-ups yet.");
    expect(deleted).toBe(true);
  } finally {
    flushSync(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    await window.happyDOM.close();
  }
});
