import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import type { ModelSelection, ProviderSnapshot } from "./contracts.ts";
import { Store, type BotRecord, type TaskRecord } from "./store.ts";
import { modelUnavailableReason, type ThreadEngine } from "./thread-model.ts";
import { readRegistry, writeRegistry } from "./testing/registry.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const opus: ModelSelection = { instanceId: "claude", model: "claude-opus-5" };
const codex: ModelSelection = { instanceId: "codex", model: "gpt-5-codex" };
const drivers: Record<string, string> = { claude: "claudeAgent", spare: "claudeAgent", codex: "codex" };
const open = () => new Store(() => sonnet, undefined, (instanceId) => drivers[instanceId]);
const ownModel = (store: Store, botId: string, threadId: string) => store.taskByThread(botId, threadId)?.modelSelection;
const runsOn = (store: Store, botId: string, threadId: string) => store.projectBotForTask(botId, threadId)!.modelSelection;

describe("threads follow their bot's model", () => {
  beforeEach(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("a new thread has no model of its own and follows every change of its bot's model", () => {
    const store = open();
    const bot = store.createBot();
    const first = bot.threadId;
    const second = store.createTask(bot.id, "Second")!;
    expect(ownModel(store, bot.id, first)).toBeUndefined();
    expect(ownModel(store, bot.id, second.threadId)).toBeUndefined();
    expect(runsOn(store, bot.id, second.threadId)).toEqual(sonnet);

    store.patchBot(bot.id, { modelSelection: opus });
    expect(runsOn(store, bot.id, first)).toEqual(opus);
    expect(runsOn(store, bot.id, second.threadId)).toEqual(opus);
    store.applyModelDefault(bot.id, codex);
    expect(runsOn(store, bot.id, second.threadId)).toEqual(codex);
    store.switchTaskModel(bot.id, first, sonnet, false);
    expect(ownModel(store, bot.id, first)).toBeUndefined();
    expect(runsOn(store, bot.id, second.threadId)).toEqual(sonnet);

    const reloaded = open();
    expect(ownModel(reloaded, bot.id, first)).toBeUndefined();
    expect(ownModel(reloaded, bot.id, second.threadId)).toBeUndefined();
    reloaded.patchBot(bot.id, { modelSelection: opus });
    expect(runsOn(reloaded, bot.id, second.threadId)).toEqual(opus);
    expect(readRegistry(DATA_DIR).bots[0].tasks
      .every((task: TaskRecord) => !("modelSelection" in task))).toBe(true);
  });

  it("the one-time cleanup clears the copies older builds made and discards all conversation picks", () => {
    mkdirSync(DATA_DIR, { recursive: true });
    const task = (threadId: string, modelSelection?: ModelSelection): TaskRecord => ({
      threadId, title: threadId, createdAt: 1, updatedAt: 1, resumeCursors: {}, ...(modelSelection ? { modelSelection } : {}),
    });
    const bot = {
      id: "legacy", threadId: "copy", name: "Legacy", title: "", description: "", soul: "", notifications: true, color: "#000",
      unread: false, modelSelection: sonnet, resumeCursors: {}, createdAt: 1,
      tasks: [task("copy", { ...sonnet }), task("different", codex), task("other-effort", { ...sonnet, effort: "high" })],
    } as unknown as BotRecord;
    writeRegistry(DATA_DIR, { bots: [bot] });

    const store = open();
    expect(ownModel(store, "legacy", "copy")).toBeUndefined();
    expect(ownModel(store, "legacy", "different")).toBeUndefined();
    expect(ownModel(store, "legacy", "other-effort")).toBeUndefined();
    const saved = readRegistry(DATA_DIR).bots[0].tasks as TaskRecord[];
    expect(saved.map((entry) => entry.modelSelection)).toEqual([undefined, undefined, undefined]);

    store.patchBot("legacy", { modelSelection: codex });
    const again = open();
    expect(ownModel(again, "legacy", "different")).toBeUndefined();
    again.patchBot("legacy", { modelSelection: opus });
    expect(runsOn(again, "legacy", "different")).toEqual(opus);
    expect(runsOn(again, "legacy", "copy")).toEqual(opus);
  });

  it("the cleanup waits for a bot list it can read", () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(join(DATA_DIR, "bots.json"), "{ not json");
    open();
    const bot = {
      id: "legacy", threadId: "copy", name: "Legacy", title: "", description: "", soul: "", notifications: true, color: "#000",
      unread: false, modelSelection: sonnet, resumeCursors: {}, createdAt: 1,
      tasks: [{ threadId: "copy", title: "copy", createdAt: 1, updatedAt: 1, resumeCursors: {}, modelSelection: { ...sonnet } }],
    };
    writeRegistry(DATA_DIR, { bots: [bot] });
    expect(ownModel(open(), "legacy", "copy")).toBeUndefined();
  });

  it("a following thread keeps its Full access when the bot moves to another engine that runs it (#2697)", () => {
    const store = open();
    const bot = store.createBot();
    const full = store.createTask(bot.id, "Full")!;
    store.patchTask(bot.id, full.threadId, { approvalMode: "full", autoApprove: false, alwaysAllow: ["Bash"] });
    store.patchBot(bot.id, { modelSelection: opus });
    expect(store.taskByThread(bot.id, full.threadId)).toMatchObject({ approvalMode: "full", alwaysAllow: ["Bash"] });
    store.patchBot(bot.id, { modelSelection: codex });
    expect(store.taskByThread(bot.id, full.threadId)).toMatchObject({ approvalMode: "full", alwaysAllow: ["Bash"] });
    expect(open().taskByThread(bot.id, full.threadId)?.approvalMode).toBe("full");

    const other = store.createTask(bot.id, "Full again")!;
    store.patchTask(bot.id, other.threadId, { approvalMode: "full", autoApprove: false });
    store.applyModelDefault(bot.id, sonnet);
    expect(store.taskByThread(bot.id, other.threadId)?.approvalMode).toBe("full");
  });

});

describe("modelUnavailableReason", () => {
  const snapshot = (overrides: Partial<ProviderSnapshot> = {}): ProviderSnapshot => ({ state: "available", authenticated: true, ...overrides });
  const engine = (instanceId: string, overrides: Partial<ThreadEngine> = {}): ThreadEngine => ({
    instanceId, driverKind: drivers[instanceId] ?? "claudeAgent", enabled: true, snapshot: snapshot(),
    models: { default: "claude-sonnet-5", options: [{ id: "claude-sonnet-5", label: "Sonnet" }, { id: "claude-opus-5", label: "Opus" }, { id: "gpt-5-codex", label: "Codex" }] },
    ...overrides,
  });
  const spare: ModelSelection = { instanceId: "spare", model: "claude-opus-5" };
  const engines = (overrides: Record<string, ThreadEngine | undefined>) => (instanceId: string) =>
    Object.hasOwn(overrides, instanceId) ? overrides[instanceId] : engine(instanceId);

  it("runs a model that can run as picked", () => {
    expect(modelUnavailableReason(spare, engines({}))).toBeNull();
  });

  it("gives way when the engine is gone, disabled, unavailable, or not allowed", () => {
    expect(modelUnavailableReason(spare, engines({ spare: undefined }))).toBe("unavailable");
    expect(modelUnavailableReason(spare, engines({ spare: engine("spare", { enabled: false }) }))).toBe("unavailable");
    expect(modelUnavailableReason(spare, engines({ spare: engine("spare", { snapshot: { state: "unavailable", reason: "missing" } }) }))).toBe("unavailable");
    expect(modelUnavailableReason(spare, engines({}), { refusal: (instance) => instance.instanceId === "spare" ? "not allowed" : undefined })).toBe("unavailable");
    expect(modelUnavailableReason(spare, engines({}), { allows: (selection) => selection.instanceId !== "spare" })).toBe("unavailable");
  });

  it("runs a model its engine's catalog does not list as picked: IDs are free-form", () => {
    expect(modelUnavailableReason({ ...spare, model: "claude-sonnet-4-6[1m]" }, engines({}))).toBeNull();
    expect(modelUnavailableReason({ ...spare, variant: "low" }, engines({}))).toBeNull();
  });

  it("reports a signed-out subscription and accepts a configured custom endpoint", () => {
    const out = engine("spare", { snapshot: snapshot({ authenticated: false }) });
    expect(modelUnavailableReason(spare, engines({ spare: out }))).toBe("signed-out");
    expect(modelUnavailableReason(spare, engines({ spare: { ...out, access: "custom" } }))).toBeNull();
  });
});
