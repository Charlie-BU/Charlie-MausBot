// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({
  request: vi.fn(),
  state: { config: { experimental: { skillAuthoring: true } } },
}));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: fixture.state, dispatch: vi.fn() }),
}));
vi.mock("./BotEditorContext", () => ({
  useBotEditor: () => ({ request: fixture.request, draft: false }),
}));
vi.mock("./WriteCommandCard", () => ({ WriteCommandCard: () => null }));
vi.mock("./OrgSkillsCard", () => ({ OrgSkillsCard: () => null }));

const { SkillsSection } = await import("./SkillsSection");

const bot = { id: "maus", name: "Maus" } as Bot;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  fixture.request.mockReset();
  fixture.request.mockImplementation(async (url: string) => {
    if (url === "/api/bots/maus/skills") {
      return {
        skills: [
          {
            name: "lark-apps",
            description: "妙搭（Spark/Miaoda）应用开发与托管：应用创建、本地全栈开发、云端生成迭代",
            enabled: true,
            source: "Charlie 提供的 Feishu-Skills.zip",
            warnings: [],
            origin: "library",
          },
        ],
        staged: [],
        library: [],
        assignedSkills: ["lark-apps"],
      };
    }
    if (url === "/api/skills-library/lark-apps") {
      return { text: "# lark-apps\nSkill contents" };
    }
    return {};
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("bot-settings SkillsSection row layout", () => {
  it("stacks skill title/badge, description and metadata vertically inside the clickable row button", async () => {
    await act(async () => root.render(createElement(SkillsSection, { bot })));
    await act(async () => {});

    const row = host.querySelector<HTMLElement>('[data-bot-skill-row="lark-apps"]')!;
    expect(row).not.toBeNull();

    const trigger = row.querySelector<HTMLButtonElement>("button.bui-btn-text")!;
    expect(trigger).not.toBeNull();
    // Must override .bui-btn horizontal inline-flex so title, description, and meta never crush into columns.
    expect(trigger.className).toContain("flex-col");
    expect(trigger.className).toContain("items-start");

    const badge = trigger.querySelector<HTMLElement>(".bui-badge")!;
    expect(badge).not.toBeNull();
    expect(badge.className).toContain("shrink-0");
    expect(badge.className).toContain("whitespace-nowrap");
    expect(row.querySelector('[role="switch"]')).not.toBeNull();

    await act(async () => trigger.click());
    await act(async () => {});
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Skill contents");
  });
});
