import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ report: null as unknown }));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => [initial === null ? fixture.report : initial === true ? false : typeof initial === "function" ? (initial as () => unknown)() : initial, () => {}],
}));
vi.mock("@/state/store", () => ({ api: vi.fn() }));
import { PlanUsage } from "./PlanUsage";

describe("Plan usage presentation", () => {
  it("shows the model group behind each Antigravity limit", () => {
    fixture.report = {
      fetchedAt: "2026-10-02T09:00:00Z",
      providers: [{
        id: "agy", name: "Antigravity", driver: "antigravity", plan: null, ok: true, error: null,
        fiveHour: { available: true, meter: "Claude", remainingPercent: 10, usedPercent: 90, resetsAt: null },
        weekly: { available: true, meter: "Gemini", remainingPercent: 20, usedPercent: 80, resetsAt: null }, extra: [],
      }],
    };
    const html = renderToStaticMarkup(createElement(PlanUsage));
    expect(html).toContain('aria-label="Claude 5-hour"');
    expect(html).toContain('aria-label="Gemini Weekly"');
    expect(html).toContain(">Claude<");
    expect(html).toContain(">Gemini<");
  });

  it("distinguishes remaining account allowance, per-model usage, and unavailable windows", () => {
    fixture.report = {
      fetchedAt: "2026-10-02T09:00:00Z",
      providers: [{
        id: "fixture", name: "Fixture provider", driver: "claude", plan: "Pro", ok: true, error: null,
        fiveHour: { available: true, remainingPercent: 68, usedPercent: 32, resetsAt: null },
        weekly: { available: false, remainingPercent: null, usedPercent: null, resetsAt: null }, extra: [],
        models: [{ name: "Sonnet", windows: [{ label: "Weekly", remainingPercent: 30, usedPercent: 70, resetsAt: null }] }],
      }],
    };
    const html = renderToStaticMarkup(createElement(PlanUsage));
    expect(html).toContain("68% left");
    expect(html).toContain("70% used");
    expect(html).toContain("Not reported by this plan");
    expect(html).not.toContain("100% left");
    expect(html).toContain('aria-valuenow="32"');
    expect(html).toContain('aria-valuenow="70"');
  });

  it("shows a monthly budget's amounts beside how much of it is used", () => {
    fixture.report = {
      fetchedAt: "2026-10-02T09:00:00Z",
      providers: [{
        id: "fixture", name: "Fixture provider", driver: "claude", plan: "Enterprise", ok: true, error: null,
        fiveHour: { available: false, remainingPercent: null, usedPercent: null, resetsAt: null },
        weekly: { available: false, remainingPercent: null, usedPercent: null, resetsAt: null },
        extra: [{ label: "Monthly spend", remainingPercent: 90.7, usedPercent: 9.3, resetsAt: null, spend: { usedMinor: 4_631, limitMinor: 50_000, currency: "USD", exponent: 2 } }],
        models: [],
      }],
    };
    const html = renderToStaticMarkup(createElement(PlanUsage));
    expect(html).toContain("Monthly spend");
    expect(html).toContain("9% used");
    expect(html).toContain("$46.31 of $500.00 spent");
    expect(html).toContain('aria-valuenow="9"');
  });

  it("names the monthly budget in the person's language", async () => {
    const { loadLocale, setLocale } = await import("@/lib/i18n");
    await loadLocale("zh");
    try {
      expect(renderToStaticMarkup(createElement(PlanUsage))).toContain("每月支出");
    } finally {
      setLocale("en");
    }
  });

  it("shows an account error without inventing zero usage", () => {
    fixture.report = { providers: [{ id: "fixture", name: "Fixture provider", ok: false, error: "Sign in to this account." }] };
    const html = renderToStaticMarkup(createElement(PlanUsage));
    expect(html).toContain("Sign in to this account.");
    expect(html).not.toContain('role="meter"');
    expect(html).not.toContain("100% left");
  });

  it("splits multi-group Antigravity usage by model group, hides duplicate By model, and zeroes 5-hour when weekly is out", () => {
    const futureReset = new Date(Date.now() + 3 * 3_600_000).toISOString();
    const laterReset = new Date(Date.now() + 48 * 3_600_000).toISOString();
    fixture.report = {
      fetchedAt: new Date().toISOString(),
      providers: [{
        id: "agy", name: "Antigravity", driver: "antigravity", plan: null, ok: true, error: null,
        fiveHour: { available: true, meter: "Gemini Models", remainingPercent: 100, usedPercent: 0, resetsAt: futureReset },
        weekly: { available: true, meter: "Gemini Models", remainingPercent: 0, usedPercent: 100, resetsAt: laterReset },
        extra: [],
        models: [
          {
            name: "Gemini Models",
            windows: [
              { label: "5-hour", remainingPercent: 100, usedPercent: 0, resetsAt: futureReset },
              { label: "Weekly", remainingPercent: 0, usedPercent: 100, resetsAt: laterReset },
            ],
          },
          {
            name: "Claude and GPT models",
            windows: [
              { label: "5-hour", remainingPercent: 75.5, usedPercent: 24.5, resetsAt: futureReset },
              { label: "Weekly", remainingPercent: 35.8, usedPercent: 64.2, resetsAt: laterReset },
            ],
          },
        ],
      }],
    };
    const html = renderToStaticMarkup(createElement(PlanUsage));
    expect(html).toContain('data-plan-group="Gemini Models"');
    expect(html).toContain('data-plan-group="Claude and GPT models"');
    expect(html).not.toContain("By model");
    expect(html).toContain('aria-label="Gemini Models 5-hour"');
    expect(html).toContain('aria-label="Gemini Models Weekly"');
    expect(html).toContain('aria-label="Claude and GPT models 5-hour"');
    expect(html).toContain('aria-label="Claude and GPT models Weekly"');
    const geminiIdx = html.indexOf('data-plan-group="Gemini Models"');
    const claudeIdx = html.indexOf('data-plan-group="Claude and GPT models"');
    const geminiChunk = html.slice(geminiIdx, claudeIdx);
    const claudeChunk = html.slice(claudeIdx);
    // Gemini weekly is 0% left, so its 5-hour meter is zeroed to 0% left / 100% used and drops its earlier 3h reset.
    expect(geminiChunk).toContain("0% left");
    expect(geminiChunk).not.toContain("100% left");
    expect(geminiChunk).not.toContain("resets in 2h");
    expect(geminiChunk).not.toContain("resets in 3h");
    expect(geminiChunk).toContain('aria-valuenow="100"');
    // Claude and GPT models keeps its own independent 5-hour (76% left) and weekly (36% left) meters.
    expect(claudeChunk).toContain("76% left");
    expect(claudeChunk).toContain("36% left");
  });

  it("zeroes 5-hour and drops its earlier reset on single-group providers when weekly is out", () => {
    const futureReset = new Date(Date.now() + 3 * 3_600_000).toISOString();
    fixture.report = {
      fetchedAt: new Date().toISOString(),
      providers: [{
        id: "claude", name: "Claude", driver: "claude", plan: "Pro", ok: true, error: null,
        fiveHour: { available: true, remainingPercent: 80, usedPercent: 20, resetsAt: futureReset },
        weekly: { available: true, remainingPercent: 0, usedPercent: 100, resetsAt: null },
        extra: [],
      }],
    };
    const html = renderToStaticMarkup(createElement(PlanUsage));
    expect(html).not.toContain("80% left");
    expect(html).not.toContain("resets in");
    expect(html).toContain('aria-label="5-hour" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"');
  });

  it("keeps 5-hour intact when fallback headline windows come from different Antigravity meters", () => {
    const futureReset = new Date(Date.now() + 3 * 3_600_000).toISOString();
    fixture.report = {
      fetchedAt: new Date().toISOString(),
      providers: [{
        id: "agy", name: "Antigravity", driver: "antigravity", plan: null, ok: true, error: null,
        fiveHour: { available: true, meter: "Claude", remainingPercent: 80, usedPercent: 20, resetsAt: futureReset },
        weekly: { available: true, meter: "Gemini", remainingPercent: 0, usedPercent: 100, resetsAt: null },
        extra: [],
      }],
    };
    const html = renderToStaticMarkup(createElement(PlanUsage));
    expect(html).toContain("80% left");
    expect(html).toContain('aria-label="Claude 5-hour" aria-valuemin="0" aria-valuemax="100" aria-valuenow="20"');
    expect(html).toContain('aria-label="Gemini Weekly" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"');
  });
});

describe("Usage & billing in Simple mode", () => {
  const provider = (id: string, ok: boolean, used: number | null) => ({
    id, name: id, driver: id, plan: null, ok, error: null, extra: [],
    fiveHour: { available: false, remainingPercent: null, usedPercent: null, resetsAt: null },
    weekly: { available: used !== null, remainingPercent: used === null ? null : 100 - used, usedPercent: used, resetsAt: null },
  });

  it("leads with the provider whose weekly allowance is most used, and ignores providers that report none or fail", async () => {
    const { busiestWeekly } = await import("./PlanUsage");
    expect(busiestWeekly({ providers: [provider("claude", true, 34), provider("codex", true, 61), provider("grok", false, 90), provider("kimi", true, null)] }))
      .toMatchObject({ provider: { id: "codex" }, used: 61 });
    expect(busiestWeekly({ providers: [provider("grok", false, 90)] })).toBeNull();
    expect(busiestWeekly(null)).toBeNull();
  });

  it("stands a plan's monthly budget in for the weekly figure when it has none", async () => {
    const { monthlySpend } = await import("./PlanUsage");
    const budget = { label: "Monthly spend", remainingPercent: 91, usedPercent: 9, resetsAt: null };
    expect(monthlySpend({ providers: [{ ...provider("claude", true, null), extra: [budget] }] })).toMatchObject({ provider: { id: "claude" }, budget });
    expect(monthlySpend({ providers: [{ ...provider("claude", true, 40), extra: [budget] }] })).toBeNull();
    expect(monthlySpend({ providers: [{ ...provider("claude", false, null), extra: [budget] }] })).toBeNull();
    expect(monthlySpend(null)).toBeNull();
  });
});
