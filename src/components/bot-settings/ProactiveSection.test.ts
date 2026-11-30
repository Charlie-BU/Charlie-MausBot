// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProactiveSection } from "./ProactiveSection";
import { BOT_SECTIONS } from "./sections";
import { api } from "@/state/store";

vi.mock("@/state/store", () => ({ api: vi.fn() }));

it("cancels, reports failure, deletes after confirmation and reloads scoped items", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const item = { id: "one", title: "Shipment", updatedAt: 100 };
  let items = [item];
  let fail = true;
  vi.mocked(api).mockImplementation(async (path, init) => {
    if (init?.method === "DELETE") {
      if (fail) throw Error("offline");
      items = [];
      return { removed: true };
    }
    return { items: path.includes("/b/") ? [] : items };
  });
  const show = (id: string) => act(async () => root.render(createElement(ProactiveSection, { key: id, botId: id })));
  const click = (button: HTMLButtonElement) => act(async () => button.click());
  const open = () => click(host.querySelector("li button")!);
  const confirm = () => click([...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(button => button.textContent === "Delete")!);
  try {
    const ids = BOT_SECTIONS.map(section => section.id);
    expect(ids.slice(ids.indexOf("routines"), ids.indexOf("access") + 1)).toEqual(["routines", "proactive", "access"]);
    await show("a");
    await open();
    expect(document.body.textContent).toContain("stops future checks");
    await click([...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Cancel")!);
    expect(api).toHaveBeenCalledTimes(1);
    await open();
    await confirm();
    expect(host.textContent).toContain("Couldn’t delete");
    expect(host.querySelector("li")?.textContent).toContain("Shipment");
    await show("b");
    expect(host.textContent).toContain("No active follow-ups");
    await show("a");
    fail = false;
    await open();
    await confirm();
    expect(api).toHaveBeenCalledWith("/api/bots/a/followups/one", { method: "DELETE" });
    expect(host.textContent).toContain("No active follow-ups");
    await show("b");
    await show("a");
    expect(host.querySelector("li")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
