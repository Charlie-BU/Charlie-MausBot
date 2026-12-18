// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BuiProvider } from "@/beautiful";
import { setLocale, t } from "@/lib/i18n";
import { GROK_EXPORT_FORMAT } from "../../../shared/grok-import";
import { SettingsGrokImportModal } from "./SettingsGrokImportModal";

const apiMock = vi.hoisted(() => vi.fn());
const dispatchMock = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", () => ({
  api: (...args: unknown[]) => apiMock(...args),
  useStore: () => ({
    state: { bots: [], config: { cloudHome: false } },
    dispatch: dispatchMock,
  }),
}));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

describe("SettingsGrokImportModal", () => {
  it("walks through local prompt export, paste preview, and import report with zero upstream x.ai promo URL", async () => {
    apiMock.mockImplementation(async (url: string) => {
      if (url === "/api/setup-import/grok") return { files: [], bots: [] };
      if (url === "/api/mcp/servers") return { servers: [] };
      if (url === "/api/teams/import?mode=add") {
        return {
          bots: [{ id: "bot-1", name: "Researcher" }],
          groups: [],
          routines: [],
        };
      }
      return {};
    });

    const onClose = vi.fn();
    await act(async () => {
      root.render(
        createElement(BuiProvider, {
          theme: "dark",
          children: createElement(SettingsGrokImportModal, { onClose }),
        }),
      );
    });

    expect(document.querySelector("[data-grok-move]")?.getAttribute("data-grok-move")).toBe("start");
    expect(document.body.innerHTML).not.toContain("https://x.ai/bot/");

    const textarea = document.querySelector<HTMLTextAreaElement>(
      `textarea[aria-label="${t("grokMove.replyLabel")}"]`,
    )!;
    expect(textarea).not.toBeNull();

    const payload = JSON.stringify({
      format: GROK_EXPORT_FORMAT,
      version: 1,
      bots: [
        {
          name: "Researcher",
          title: "Analyst",
          instructions: "Research markets thoroughly.",
          memories: ["Tracks AI launches"],
          user_facts: [],
          skills: [],
          routines: [],
          apps: [],
        },
      ],
    });

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(textarea, payload);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const continueBtn = document.querySelector<HTMLButtonElement>("[data-grok-move-continue]")!;
    expect(continueBtn.disabled).toBe(false);

    await act(async () => {
      continueBtn.click();
    });

    expect(document.querySelector("[data-grok-move]")?.getAttribute("data-grok-move")).toBe("preview");
    expect(document.body.textContent).toContain("Researcher");

    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-grok-move-import]")!.click();
    });

    expect(apiMock).toHaveBeenCalledWith(
      "/api/teams/import?mode=add",
      expect.objectContaining({ method: "POST" }),
    );
    expect(document.querySelector("[data-grok-move]")?.getAttribute("data-grok-move")).toBe("report");
    expect(dispatchMock).toHaveBeenCalledWith({ type: "select", id: "bot-1" });

    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-grok-move-done]")!.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
