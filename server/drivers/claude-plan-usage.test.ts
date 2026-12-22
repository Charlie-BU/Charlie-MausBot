import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { ClaudeDriver, type ClaudeConfig } from "./claude.ts";
import { readClaudePlanUsage } from "./claude-plan-usage.ts";

const CLI = fileURLToPath(new URL("../testing/fake-claude-cli.ts", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "omb-claude-usage-"));
const usage = { subscription_type: "max", rate_limits: { five_hour: { utilization: 20 } } };
afterAll(() => removeTempDir(dir));
afterEach(() => vi.unstubAllEnvs());

describe("the signed-in Claude CLI's plan", () => {
  async function probe(extra: Partial<ClaudeConfig>, environment: Record<string, string> = {}) {
    const home = mkdtempSync(join(dir, "home-"));
    const log = join(home, "usage.jsonl");
    const dump = join(home, "turn.json");
    const instance = await ClaudeDriver.create({
      instanceId: "claude", enabled: true, displayName: "Claude",
      environment: {
        HOME: home, USERPROFILE: home, FAKE_CLAUDE_PLAN_USAGE: JSON.stringify(usage), FAKE_CLAUDE_PLAN_USAGE_LOG: log,
        FAKE_CLAUDE_DUMP: dump, ...environment,
      },
      config: { ...ClaudeDriver.defaultConfig(), cli: CLI, ...extra },
    });
    try {
      const reading = await instance.readPlanUsage!();
      expect(existsSync(dump)).toBe(false);
      return { reading, calls: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line)) : [] };
    } finally {
      await instance.dispose();
    }
  }

  it("asks get_usage without an inherited API key and never sends a prompt", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "fixture-parent");
    const result = await probe({});
    expect(result).toEqual({ reading: usage, calls: [{ request: { subtype: "get_usage" }, apiKey: null }] });
  });

  it("never uses a subscription for a metered or routed account", async () => {
    for (const result of [await probe({ requireApiKey: true }), await probe({ bedrock: true }),
      await probe({}, { ANTHROPIC_API_KEY: "fixture" }), await probe({ endpointModels: ["custom"] })]) {
      expect(result).toEqual({ reading: null, calls: [] });
    }
  });

  it("distinguishes an unsupported control request from a crashed or stalled CLI", async () => {
    expect(await probe({}, { FAKE_CLAUDE_PLAN_USAGE: "" })).toMatchObject({ reading: null });
    await expect(probe({}, { FAKE_CLAUDE_PLAN_USAGE: "exit" })).rejects.toThrow("Claude could not read its usage");
    await expect(readClaudePlanUsage(CLI, { ...process.env, ANTHROPIC_API_KEY: undefined,
      FAKE_CLAUDE_CONTEXT_USAGE_LATE: "1", FAKE_CLAUDE_PLAN_USAGE: JSON.stringify(usage) }, 300)).rejects.toThrow("Claude could not read its usage");
  });
});
