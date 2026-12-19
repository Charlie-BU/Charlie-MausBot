// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { schedulePlace } from "./RoutineScheduleNote";

describe("where a routine runs, said where it is scheduled", () => {
  const free = { kind: "free" } as const, paid = { kind: "paid", label: "Pro", checking: false } as const;
  it("My Cloud runs it 24/7; another server, a browser or companion mode while that server runs", () => {
    expect(schedulePlace({ cloudHome: true, local: false, plan: null, ready: false, offersAllowed: true })).toEqual({ kind: "cloud" });
    expect(schedulePlace({ cloudHome: false, local: false, plan: free, ready: false, offersAllowed: true })).toEqual({ kind: "server" });
  });
  it("This computer: Add a Cloud for someone who may buy where it is offered, Open the Cloud once it is ready, else the note alone", () => {
    expect(schedulePlace({ cloudHome: false, local: true, plan: free, ready: false, offersAllowed: true })).toEqual({ kind: "local", next: "add-cloud" });
    expect(schedulePlace({ cloudHome: false, local: true, plan: { kind: "signed-out" }, ready: false, offersAllowed: true })).toEqual({ kind: "local", next: "add-cloud" });
    expect(schedulePlace({ cloudHome: false, local: true, plan: free, ready: false, offersAllowed: false })).toEqual({ kind: "local", next: null });
    expect(schedulePlace({ cloudHome: false, local: true, plan: paid, ready: true, offersAllowed: true })).toEqual({ kind: "local", next: "open-cloud" });
    expect(schedulePlace({ cloudHome: false, local: true, plan: paid, ready: false, offersAllowed: true })).toEqual({ kind: "local", next: null });
    for (const plan of [{ kind: "attention", label: "Pro" }, { kind: "unknown" }, { kind: "reauth", label: "Pro", reason: "expired" }] as const) {
      expect(schedulePlace({ cloudHome: false, local: true, plan, ready: false, offersAllowed: true })).toEqual({ kind: "local", next: null });
    }
    expect(schedulePlace({ cloudHome: false, local: true, plan: null, ready: false, offersAllowed: true })).toEqual({ kind: "local", next: null });
  });
});

describe("the note's way to My Cloud", () => {
  it("says it in plain words with Open the Cloud as the link, and asks before leaving the routine being edited", async () => {
    const { createElement } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { flushSync } = await import("react-dom");
    const { vi } = await import("vitest");
    vi.resetModules();
    const connectHome = vi.fn(async () => ({}));
    vi.stubGlobal("ogb", { cloudAccount: { connectHome } });
    vi.doMock("@/state/store", () => ({ useStore: () => ({ state: { config: { cloudHome: false } }, dispatch: vi.fn() }) }));
    vi.doMock("./ProIntroduction", () => ({ useCloudPlan: () => ({ view: { kind: "paid", label: "Pro", checking: false }, account: { machine: { status: "ready" } } }) }));
    vi.doMock("./onboarding/WelcomeGate", () => ({ localDesktopPage: () => true }));
    vi.doMock("@/lib/brand", () => ({ brandStatus: () => ({ source: "default" }), productName: () => "MausBot" }));
    const { RoutineScheduleNote } = await import("./RoutineScheduleNote");
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    try {
      flushSync(() => root.render(createElement(RoutineScheduleNote)));
      expect(host.textContent).toContain("To run routines 24/7, create them in the Cloud. Open the Cloud");
      const open = host.querySelector("button")!;
      expect(open.textContent).toBe("Open the Cloud");
      const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')!;
      flushSync(() => open.click());
      expect(dialog().textContent).toContain("Open the Cloud? This routine isn't saved, so it closes without saving.");
      flushSync(() => dialog().querySelector("button")!.click());
      await Promise.resolve();
      expect(connectHome).not.toHaveBeenCalled();
      flushSync(() => open.click());
      const confirm = Array.from(dialog().querySelectorAll("button")).find(button => button.textContent === "Open the Cloud")!;
      flushSync(() => confirm.click());
      await Promise.resolve();
      expect(connectHome).toHaveBeenCalledOnce();
    } finally {
      root.unmount();
      host.remove();
    }
    vi.unstubAllGlobals();
    vi.doUnmock("@/state/store"); vi.doUnmock("./ProIntroduction"); vi.doUnmock("./onboarding/WelcomeGate"); vi.doUnmock("@/lib/brand");
  });
});
