import { Window } from "happy-dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { api } from "@/state/store";
import { FollowupsSection } from "./FollowupsSection";

vi.mock("@/state/store", async importOriginal => ({ ...await importOriginal<typeof import("@/state/store")>(), api: vi.fn() }));

it("confirms deletion from the settings of a stopped follow-up and refreshes the list", async () => {
  setLocale("en");
  const item = { id: "matter", title: "Release check", status: "stopped", version: 3,
    summary: "**Ready for review.** ![Tracking image](https://example.com/remote.png)",
    draft: "2026-12-04T14:01:22.868Z **Paused**\n\n| Part | Result |\n| --- | --- |\n| Build | Done |",
    evidence: [], trace: [], wakes: [] };
  const unavailable = { id: "unavailable", title: "GitHub branch", status: "active", sourceUnavailable: true };
  let deleted = false;
  vi.mocked(api).mockImplementation(async (path, options) => {
    if (options?.method === "DELETE") {
      expect(path).toBe("/api/bots/b1/followups/matter");
      expect(JSON.parse(String(options.body))).toEqual({ version: 3 });
      deleted = true;
      return { deleted };
    }
    return { matters: deleted ? [] : [item, unavailable], detail: !deleted && path.includes("&detail=") ? item : null, canManage: true };
  });
  const window = new Window();
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal("ResizeObserver", window.ResizeObserver);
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
    const row = () => host.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    await expect.poll(() => row()?.textContent).toContain("Release check");
    const warningRow = () => Array.from(host.querySelectorAll("button[aria-expanded]")).find(button => button.textContent?.includes("GitHub branch"));
    expect(warningRow()?.textContent).toContain("Source unavailable");
    expect(warningRow()?.getAttribute("aria-expanded")).toBe("false");
    const panel = () => document.getElementById(row().getAttribute("aria-controls")!)!;
    expect(panel().hasAttribute("inert")).toBe(true);
    click(row());
    await expect.poll(() => panel().querySelector("strong")?.textContent).toBe("Ready for review.");
    expect(row().getAttribute("aria-expanded")).toBe("true");
    expect(row().querySelector("svg")?.classList.contains("rotate-90")).toBe(true);
    expect(panel().hasAttribute("inert")).toBe(false);
    expect(panel().querySelector("table")).toBeNull();
    expect(panel().querySelector("img")).toBeNull();
    click(button(panel(), "Current draft"));
    expect(panel().querySelector("table td")?.textContent).toBe("Build");
    expect(panel().querySelector("time")?.getAttribute("datetime")).toBe("2026-12-04T14:01:22.868Z");
    expect(panel().textContent).not.toContain("2026-12-04T14:01:22.868Z");
    click(row());
    expect(panel().hasAttribute("inert")).toBe(true);
    expect(panel().classList.contains("grid-rows-[0fr]")).toBe(true);
    click(row());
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
