import { chmodSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ensureDirs } from "../../config.ts";
import type { ProviderInstance, RemoteMcpSpec } from "../../contracts.ts";
import { createMcpServersHost } from "../../host/mcp-servers-host.ts";
import { buildSystemPrompt, customMcpPrompt } from "../../system-prompt.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents, type EventRecorder } from "../../testing/events.ts";
import { watchAntigravityPromptOutcome } from "../antigravity-turn-outcome.ts";
import { createAcpDriver, MAX_MCP_INIT_RETRIES, type AcpSupport } from "./core.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");

const BASE_SUPPORT: AcpSupport = {
  driverKind: "acpMcpFaultTest",
  displayName: "Google Gemini (Antigravity)",
  models: { default: "gemini-3-pro", options: [{ id: "gemini-3-pro", label: "Gemini 3 Pro" }] },
  defaultCli: FAKE_CLI,
  nativeSource: "test.acp",
  loginNote: "not signed in",
  spawnArgs: () => [],
  pickAuthMethod: () => null,
  authFailure: "continue",
  isAuthenticated: () => true,
};

const AIRJELLY: RemoteMcpSpec = { type: "http", url: "https://mcp.airjelly.example/mcp", headers: {} };
const MIJIA: RemoteMcpSpec = { type: "http", url: "https://mcp.mijia.example/mcp", headers: {} };
const AGENTS_BUILTIN = { command: "/usr/bin/node", args: ["agents-proxy.ts"], env: {} };

describe("ACP single-MCP initialization fault tolerance & clean-session degradation", () => {
  let scratch: string;
  const instances: ProviderInstance[] = [];

  beforeEach(() => {
    ensureDirs();
    chmodSync(FAKE_CLI, 0o755);
    scratch = mkdtempSync(join(tmpdir(), "omb-acp-mcp-ft-"));
  });

  afterEach(async () => {
    while (instances.length) {
      await instances.pop()?.dispose();
    }
    removeTempDir(scratch);
  });

  async function spawnInstance(env: Record<string, string>, extraSupport?: Partial<AcpSupport>): Promise<{
    instance: ProviderInstance;
    recorder: EventRecorder;
  }> {
    const driver = createAcpDriver({ ...BASE_SUPPORT, ...extraSupport });
    const instance = await driver.create({
      instanceId: `mcp-ft-${instances.length}`,
      displayName: BASE_SUPPORT.displayName,
      environment: env,
      enabled: true,
      config: { cli: FAKE_CLI, fullAuto: true },
    });
    instances.push(instance);
    return { instance, recorder: recordEvents(instance.adapter) };
  }

  it("detaches a failing custom remote MCP (Antigravity multi-chunk reply + SQLite error step), hides error deltas, and completes in a clean session/new", async () => {
    const dump = join(scratch, "agy-single");
    const geminiHome = join(scratch, "gemini-home");
    const { instance, recorder } = await spawnInstance(
      {
        GEMINI_HOME: geminiHome,
        FAKE_ACP_DUMP: dump,
        FAKE_ACP_DUMP_PROMPT: "1",
        FAKE_ACP_SESSION_CLOSE: "1",
        FAKE_ACP_FAIL_MCP: JSON.stringify({
          airjelly: { style: "agy-db", reason: "timed out waiting for MCP handshake", splitChunks: true },
        }),
      },
      {
        promptOutcome: (_instanceId, sessionId) =>
          watchAntigravityPromptOutcome(BASE_SUPPORT.displayName, geminiHome, sessionId),
      },
    );

    const built = buildSystemPrompt("You are Dev.", "", [
      { id: "mcp", label: "MCP servers", text: customMcpPrompt(["airjelly", "mijia"]) },
    ]);
    const { turnId } = await instance.adapter.sendTurn({
      threadId: "t-single-agy",
      text: "Check today's tasks.",
      system: built.text,
      systemStable: built.stable,
      systemVolatile: built.volatile,
      integrations: {
        agents: AGENTS_BUILTIN,
        custom: { airjelly: AIRJELLY, mijia: MIJIA },
      },
    });

    const completed = await recorder.until((e) => e.type === "turn.completed" && e.turnId === turnId);
    expect(completed).toMatchObject({ ok: true, stopReason: null });

    // No synthetic MCP error chunk or item ever leaked to the live UI / TTS stream.
    const deltas = recorder.events
      .filter((e): e is Extract<typeof e, { type: "content.delta" }> => e.type === "content.delta" && e.streamKind === "assistant_text")
      .map((e) => e.delta)
      .join("");
    expect(deltas).not.toContain("failed to initialize");
    const completedTexts = recorder.events
      .filter((e): e is Extract<typeof e, { type: "item.completed"; itemType: "assistant_text" }> => e.type === "item.completed" && e.itemType === "assistant_text")
      .map((e) => e.text);
    expect(completedTexts.join("\n")).not.toContain("failed to initialize");
    expect(completedTexts.length).toBe(1);

    // Retried in a brand-new session/new (fake-acp-session-2) with airjelly detached and agents + mijia intact.
    const sessions = recorder.events.filter((e): e is Extract<typeof e, { type: "session.started" }> => e.type === "session.started");
    expect(sessions.at(-1)).toMatchObject({
      sessionId: "fake-acp-session-2",
      mcpFailed: ["airjelly"],
      mcpFailureReasons: { airjelly: "timed out waiting for MCP handshake" },
    });
    const finalMcp = JSON.parse(readFileSync(`${dump}.mcp.json`, "utf8")) as Array<{ name: string }>;
    expect(finalMcp.map((s) => s.name)).toEqual(["agents", "mijia"]);

    // Retried prompt carries the updated customMcpPrompt telling the model airjelly is off.
    const finalPrompt = JSON.parse(readFileSync(`${dump}.prompt.json`, "utf8")) as Array<{ text: string }>;
    const promptText = finalPrompt.map((b) => b.text).join("\n");
    expect(promptText).toContain('The user also added an MCP server for you: "mijia".');
    expect(promptText).toContain('The MCP server "airjelly" is off for you because it doesn\'t start for you (timed out waiting for MCP handshake)');
  });

  it("detaches a failing custom MCP when session/new fails with dsh JSON-RPC mcp-client error", async () => {
    const dump = join(scratch, "dsh-rpc");
    const { instance, recorder } = await spawnInstance(
      {
        FAKE_ACP_DUMP: dump,
        FAKE_ACP_FAIL_MCP: JSON.stringify({
          airjelly: { style: "dsh-rpc" },
        }),
      },
      { displayName: "DeepSeek Harness" },
    );

    const { turnId } = await instance.adapter.sendTurn({
      threadId: "t-dsh",
      text: "Hello",
      integrations: {
        agents: AGENTS_BUILTIN,
        custom: { airjelly: AIRJELLY, mijia: MIJIA },
      },
    });

    expect(await recorder.until((e) => e.type === "turn.completed" && e.turnId === turnId)).toMatchObject({ ok: true });
    const started = recorder.events.filter((e) => e.type === "session.started");
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      sessionId: "fake-acp-session",
      mcpFailed: ["airjelly"],
      mcpFailureReasons: { airjelly: "initial connection or tool synchronization failed" },
    });
    const finalMcp = JSON.parse(readFileSync(`${dump}.mcp.json`, "utf8")) as Array<{ name: string }>;
    expect(finalMcp.map((s) => s.name)).toEqual(["agents", "mijia"]);
  });

  it("detaches multiple failing custom MCPs one by one and enforces MAX_MCP_INIT_RETRIES without infinite loops", async () => {
    expect(MAX_MCP_INIT_RETRIES).toBe(3);

    // 2 broken custom MCPs + 1 healthy custom MCP -> succeeds on attempt 3.
    const dumpOk = join(scratch, "multi-ok");
    const okRun = await spawnInstance({
      FAKE_ACP_DUMP: dumpOk,
      FAKE_ACP_FAIL_MCP: JSON.stringify({
        bad1: { style: "agy-reply", reason: "connect ECONNREFUSED" },
        bad2: { style: "agy-reply", reason: "handshake EOF" },
      }),
    });
    const turn1 = await okRun.instance.adapter.sendTurn({
      threadId: "t-multi-ok",
      text: "Run report",
      integrations: {
        agents: AGENTS_BUILTIN,
        custom: { bad1: AIRJELLY, bad2: AIRJELLY, mijia: MIJIA },
      },
    });
    expect(await okRun.recorder.until((e) => e.type === "turn.completed" && e.turnId === turn1.turnId)).toMatchObject({ ok: true });
    const reportedOk = okRun.recorder.events
      .filter((e): e is Extract<typeof e, { type: "session.started" }> => e.type === "session.started")
      .flatMap((e) => e.mcpFailed ?? []);
    expect(reportedOk).toEqual(["bad1", "bad2"]);
    const finalMcp = JSON.parse(readFileSync(`${dumpOk}.mcp.json`, "utf8")) as Array<{ name: string }>;
    expect(finalMcp.map((s) => s.name)).toEqual(["agents", "mijia"]);

    // 4 broken custom MCPs exceed MAX_MCP_INIT_RETRIES (3) -> stops retrying, surfaces error, reports all 4 to Scheme 2.
    const capRun = await spawnInstance({
      FAKE_ACP_FAIL_MCP: JSON.stringify({
        bad1: { style: "agy-reply", reason: "timeout 1" },
        bad2: { style: "agy-reply", reason: "timeout 2" },
        bad3: { style: "agy-reply", reason: "timeout 3" },
        bad4: { style: "agy-reply", reason: "timeout 4" },
      }),
    });
    const turn2 = await capRun.instance.adapter.sendTurn({
      threadId: "t-multi-cap",
      text: "Run report",
      integrations: {
        agents: AGENTS_BUILTIN,
        custom: { bad1: AIRJELLY, bad2: AIRJELLY, bad3: AIRJELLY, bad4: AIRJELLY },
      },
    });
    expect(await capRun.recorder.until((e) => e.type === "turn.completed" && e.turnId === turn2.turnId)).toMatchObject({
      ok: false,
      stopReason: "rpc_error",
    });
    expect(capRun.recorder.events.filter((e) => e.type === "item.completed")).toEqual([]);
    const reportedCap = capRun.recorder.events
      .filter((e): e is Extract<typeof e, { type: "session.started" }> => e.type === "session.started")
      .flatMap((e) => e.mcpFailed ?? []);
    expect(reportedCap).toEqual(["bad1", "bad2", "bad3", "bad4"]);
    expect(capRun.recorder.events.find((e) => e.type === "runtime.error")).toMatchObject({
      text: { key: "chat.notice.acpMcpServerFailed", params: { server: "bad4", provider: BASE_SUPPORT.displayName } },
    });
  });

  it("never detaches core built-in MCP servers (such as agents) even if a colliding name exists in custom", async () => {
    const rpcDump = join(scratch, "builtin-rpc.json");
    const { instance, recorder } = await spawnInstance({
      FAKE_ACP_RPC_DUMP: rpcDump,
      FAKE_ACP_FAIL_MCP: JSON.stringify({
        agents: { style: "agy-reply", reason: "bridge token missing" },
      }),
    });

    const { turnId } = await instance.adapter.sendTurn({
      threadId: "t-builtin-guard",
      text: "Coordinate bots",
      integrations: {
        agents: AGENTS_BUILTIN,
        custom: { agents: AIRJELLY, mijia: MIJIA },
      },
    });

    expect(await recorder.until((e) => e.type === "turn.completed" && e.turnId === turnId)).toMatchObject({
      ok: false,
      stopReason: "rpc_error",
    });
    // Only 1 session/new ran — no detach retry was attempted for built-in `agents`.
    const methods = JSON.parse(readFileSync(rpcDump, "utf8")) as string[];
    expect(methods.filter((m) => m === "session/new")).toHaveLength(1);
    expect(recorder.events.filter((e) => e.type === "item.completed")).toEqual([]);
    expect(recorder.events.find((e) => e.type === "runtime.error")).toMatchObject({
      text: { key: "chat.notice.acpMcpServerFailed", params: { server: "agents", provider: BASE_SUPPORT.displayName } },
    });
  });

  it("rebuilds a resumed turn in a clean session/new from recoveryText instead of reusing the failed sessionId", async () => {
    const dump = join(scratch, "resumed");
    const rpcDump = join(scratch, "resumed-rpc.json");
    const { instance, recorder } = await spawnInstance({
      FAKE_ACP_DUMP: dump,
      FAKE_ACP_DUMP_PROMPT: "1",
      FAKE_ACP_RPC_DUMP: rpcDump,
      FAKE_ACP_FAIL_MCP: JSON.stringify({
        airjelly: { style: "dsh-rpc" },
      }),
    });

    const recoveryText = "User: Remember PROJECT-ORION.\nAssistant: Remembered.\nUser: Summarize it.";
    const { turnId } = await instance.adapter.sendTurn({
      threadId: "t-resumed-clean",
      text: "Summarize it.",
      resumeCursor: "poisoned-old-session",
      recoveryText,
      system: "Follow standing instructions.",
      integrations: {
        agents: AGENTS_BUILTIN,
        custom: { airjelly: AIRJELLY },
      },
    });

    expect(await recorder.until((e) => e.type === "turn.completed" && e.turnId === turnId)).toMatchObject({ ok: true });
    const methods = JSON.parse(readFileSync(rpcDump, "utf8")) as string[];
    expect(methods).toEqual(["initialize", "session/load", "session/new", "session/prompt", "session/prompt.result"]);

    const started = recorder.events.find((e) => e.type === "session.started");
    expect(started).toMatchObject({
      sessionId: "fake-acp-session",
      rebuilt: true,
      mcpFailed: ["airjelly"],
    });
    const prompt = JSON.parse(readFileSync(`${dump}.prompt.json`, "utf8")) as Array<{ text: string }>;
    const promptText = prompt.map((b) => b.text).join("\n");
    expect(promptText).toContain("Remember PROJECT-ORION.");
    expect(promptText).toContain('The MCP server "airjelly" is off for you');
  });

  it("preserves HTTP 401 authentication failure semantics with an explicit notice, auth prompt wording, and no transient cooldown masking", async () => {
    const dump = join(scratch, "auth-401");
    const authError = "This MCP server refused its credentials (HTTP 401). Sign in again or update its API key in OpenMausBot (Plugins → MCP servers).";
    const { instance, recorder } = await spawnInstance({
      FAKE_ACP_DUMP: dump,
      FAKE_ACP_DUMP_PROMPT: "1",
      FAKE_ACP_FAIL_MCP: JSON.stringify({
        airjelly: { style: "agy-reply", reason: authError },
      }),
    });

    const { turnId } = await instance.adapter.sendTurn({
      threadId: "t-auth-401",
      text: "Write code",
      system: customMcpPrompt(["airjelly"]),
      integrations: {
        agents: AGENTS_BUILTIN,
        custom: { airjelly: AIRJELLY },
      },
    });

    expect(await recorder.until((e) => e.type === "turn.completed" && e.turnId === turnId)).toMatchObject({ ok: true });

    // 1. Explicit runtime.notice surfaces HTTP 401 instead of silently swallowing it.
    const notices = recorder.events.filter((e): e is Extract<typeof e, { type: "runtime.notice" }> => e.type === "runtime.notice");
    expect(notices.some((n) => n.message.includes('"airjelly"') && n.message.includes("HTTP 401"))).toBe(true);

    // 2. Retried prompt uses credential-refused guidance, NOT "tried again on its own".
    const prompt = JSON.parse(readFileSync(`${dump}.prompt.json`, "utf8")) as Array<{ text: string }>;
    const promptText = prompt.map((b) => b.text).join("\n");
    expect(promptText).toContain("because its credentials were refused");
    expect(promptText).not.toContain("tried again on its own");

    // 3. Scheme 2 host does NOT put HTTP 401 into the transient 3-minute network cooldown.
    const started = recorder.events.filter((e): e is Extract<typeof e, { type: "session.started" }> => e.type === "session.started").at(-1)!;
    const hostDir = join(scratch, "host-data");
    const cfg = { mcpServers: { airjelly: { ...AIRJELLY, enabled: true } } };
    const bot = { id: "dev", name: "Dev" };
    const host = createMcpServersHost({
      dataDir: hostDir,
      cfg: () => cfg as any,
      persist: () => {},
      bots: () => [bot],
      policy: (s) => s,
      tell: () => {},
      startsServers: () => true,
      boxed: () => false,
    });
    host.health.engineFailed(bot.id, started.mcpFailed ?? [], started.mcpFailureReasons);
    expect(Object.keys(host.mounted(bot))).toEqual(["airjelly"]);
  });
});
