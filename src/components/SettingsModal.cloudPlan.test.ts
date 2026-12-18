import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettingsSection } from "@/state/store";
import { SettingsModal } from "./SettingsModal";

const fixture = vi.hoisted(() => ({
  section: "cloudAccount" as AppSettingsSection,
  config: undefined as { cloudHome?: boolean } | undefined,
}));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }) }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(() => new Promise(() => {})),
  useStore: () => ({
    state: {
      appSettingsSection: fixture.section,
      config: fixture.config,
      instances: [],
      bots: [],
      appSettingsCloudLink: 0,
      appSettingsPhonePairing: 0,
    },
    dispatch: vi.fn(),
  }),
}));

const plan = { state: vi.fn(), manage: vi.fn() };
beforeEach(() => {
  fixture.section = "cloudAccount";
  fixture.config = undefined;
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});
const render = () => renderToStaticMarkup(createElement(SettingsModal));

describe("retired Cloud Plan & billing section redirects to Usage & spending", () => {
  it("redirects legacy cloudAccount and plan sections to Usage & spending with zero SaaS plan UI", () => {
    vi.stubGlobal("window", { ogb: { cloudAccount: {}, cloudPlan: plan } });
    fixture.config = { cloudHome: true };
    const fromCloudAccount = render();
    expect(fromCloudAccount).toContain('data-settings-page-open="usage"');
    expect(fromCloudAccount).not.toContain('data-settings-page="plan"');

    fixture.section = "plan";
    const fromPlan = render();
    expect(fromPlan).toContain('data-settings-page-open="usage"');
    expect(fromPlan).not.toContain('data-settings-page="plan"');
  });
});
