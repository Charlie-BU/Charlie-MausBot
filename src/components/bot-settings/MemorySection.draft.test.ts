// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { fetchMemoryDoc, saveMemoryDoc, type MemoryDoc } from "@/lib/memory";
import { MemorySection } from "./MemorySection";

vi.mock("../DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { host: { platform: "other" } } }),
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: {}, dispatch: vi.fn() }) }));
vi.mock("@/lib/memory", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/memory")>(),
  fetchMemoryOverview: async () => overview,
  fetchMemoryDoc: vi.fn(),
  saveMemoryDoc: vi.fn(),
  fetchMemoryJournal: async () => [],
  fetchUpkeepStatus: async () => null,
}));

const overview = {
  botId: "pepper", workspacePath: "/fixture", topics: [], logs: [],
  index: { lines: 1, bytes: 4, loadedLines: 1, loadedBytes: 4, maxLines: 100, maxBytes: 24000, truncated: false, hash: "a" },
};
const initial: MemoryDoc = { path: "MEMORY.md", text: "file", hash: "a", exists: true };
const bot = { id: "pepper", name: "Pepper" } as Bot;
let host: HTMLDivElement;
let root: Root;
const render = (active: boolean) => act(async () => {
  root.render(createElement(MemorySection, { bot, active, onToggle: vi.fn() }));
});
function typeText(text: string) {
  const area = host.querySelector("textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, text);
  area.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.mocked(fetchMemoryDoc).mockResolvedValue(initial);
  await render(true);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("keeps typing done before a section reload resolved and across subsequent visits", async () => {
  const reload = Promise.withResolvers<MemoryDoc>();
  vi.mocked(fetchMemoryDoc).mockReturnValueOnce(reload.promise);
  await render(false);
  await render(true);
  expect(fetchMemoryDoc).toHaveBeenCalledTimes(2);
  await act(async () => typeText("draft"));
  await act(async () => reload.resolve(initial));
  await render(false);
  await render(true);
  expect(host.querySelector("textarea")?.value).toBe("draft");
  expect(fetchMemoryDoc).toHaveBeenCalledTimes(2);
  expect(saveMemoryDoc).not.toHaveBeenCalled();
});

it("advances the revision after saving without erasing later edits", async () => {
  const save = Promise.withResolvers<Awaited<ReturnType<typeof saveMemoryDoc>>>();
  vi.mocked(saveMemoryDoc).mockReturnValue(save.promise);
  const submit = () => act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Save")!.click());
  await act(async () => typeText("first"));
  await submit();
  await act(async () => typeText("second"));
  await act(async () => save.resolve({ ok: true, doc: { ...initial, text: "first", hash: "b" }, overview }));
  expect(host.querySelector("textarea")?.value).toBe("second");
  await submit();
  expect(saveMemoryDoc).toHaveBeenLastCalledWith("pepper", initial.path, "second", "b");
});
