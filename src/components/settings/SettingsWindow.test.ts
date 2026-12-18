import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { AppSettingsSection } from "@/state/store";
import type { Switch } from "../SettingsPrimitives";

const fixture = vi.hoisted(() => ({
  section: "overview" as AppSettingsSection,
  admin: true as boolean | null,
  config: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  switches: [] as Array<{ "aria-labelledby"?: string; checked: boolean; onClick?: (event: never) => void }>,
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(() => new Promise(() => {})),
  useStore: () => ({
    state: {
      appSettingsSection: fixture.section,
      appSettingsPhonePairing: 0,
      appSettingsCloudLink: 0,
      instances: [],
      bots: [],
      config: fixture.config,
      activeView: "chat",
    },
    dispatch: fixture.dispatch,
  }),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("@/lib/analytics", () => ({ analyticsEnabled: () => false, setAnalyticsEnabled: vi.fn(), track: vi.fn() }));
vi.mock("../DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { host: { platform: "darwin" } } }),
  windowFramed: () => false,
}));
vi.mock("../SettingsPrimitives", async (importOriginal) => {
  const original = await importOriginal<typeof import("../SettingsPrimitives")>();
  return {
    ...original,
    Switch: (props: ComponentProps<typeof Switch>) => {
      fixture.switches.push(props as never);
      return createElement(original.Switch, props);
    },
  };
});

import { SettingsModal } from "../SettingsModal";
import { profileMenuItems } from "../SidebarProfileMenu";

const COMPANION = { state: () => new Promise(() => {}) };
const desktopHere = (extra: Record<string, unknown> = {}) => ({
  ogb: { platform: "darwin", companion: COMPANION, environments: { state: () => new Promise(() => {}) }, ...extra },
});

beforeEach(() => {
  vi.clearAllMocks();
  fixture.section = "overview";
  fixture.admin = true;
  fixture.config = {};
  fixture.switches = [];
  vi.stubGlobal("window", desktopHere());
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  vi.stubGlobal("location", { host: "studio.example.com" });
  setLocale("en");
});
afterEach(() => {
  vi.unstubAllGlobals();
  setLocale("en");
});

const render = (section: AppSettingsSection = fixture.section) => {
  fixture.section = section;
  return renderToStaticMarkup(createElement(SettingsModal));
};
const navPages = (html: string) => [...html.matchAll(/data-settings-page="([a-z-]+)"/g)].map((match) => match[1]);

describe("the Beautiful UI Settings window", () => {
  it("opens with Current place and Device & app groups, 12 desktop pages, and zero legacy SaaS tabs", () => {
    const html = render();
    expect(navPages(html)).toEqual([
      "overview",
      "bots",
      "skills",
      "ai",
      "desktops",
      "vault",
      "usage",
      "data",
      "general",
      "appearance",
      "phone",
      "computer-use",
      "app",
    ]);
    expect(html).toContain("Current place");
    expect(html).toContain("Device &amp; app");
    expect(html).toContain("This computer");
    expect(html).toContain("This app");
    expect(html).not.toContain("Your account");
    expect(html).not.toContain("Plan &amp; billing");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('data-settings-look="bui"');
  });

  it(" renders Overview KPI stat cards and never shows legacy analytics, Boat, or SaaS billing", () => {
    const html = render("overview");
    expect(html).toMatch(/<h2[^>]*>This computer<\/h2>/);
    expect(html).toContain("At a glance");
    expect(html).toContain('data-glance="ai"');
    expect(html).toContain('data-glance="phone"');
    expect(html).toContain('data-glance="apps"');
    expect(html).toContain('data-glance="usage"');
    expect(render("general")).not.toContain("PostHog");
    expect(render("desktops")).not.toContain("Boat");
    expect(render("app")).toContain("Charlie-BU/Charlie-MausBot");
  });

  it("shows scope badges on place and device pages and redirects legacy account/plan sections cleanly", () => {
    expect(render("ai")).toContain("This computer");
    expect(render("account")).toContain('data-settings-page-open="bots"');
    expect(render("plan")).toContain('data-settings-page-open="usage"');
    expect(render("appearance")).toContain("MausBot on this device");
  });

  const order = (html: string, marks: string[]) => marks.map((mark) => html.indexOf(mark));
  const ascending = (places: number[]) => places.every((at, index) => at >= 0 && (index === 0 || at > places[index - 1]!));

  describe("Data & backup", () => {
    it("converges data import, encrypted backup, and storage in one coherent tab", () => {
      const html = render("data");
      expect(html).toMatch(/data-settings-page="data"[^>]*>[\s\S]*?Data &amp; backup/);
      expect(html).toMatch(/<h2[^>]*>Data &amp; backup<\/h2>/);
      expect(
        ascending(
          order(html, [
            'data-settings-block="bring-in"',
            'data-import-section="grok"',
            "Import from GrokBot",
            'data-import-section="apps"',
            "From your AI apps",
            "Import backup",
            'data-settings-block="take-out"',
            "Export full backup",
            'data-settings-block="storage"',
          ]),
        ),
      ).toBe(true);
      expect(html).not.toContain("https://x.ai/bot/");
    });

    it("draws the GrokBot mark in the row's leading slot and opens nothing until Start is pressed", () => {
      const html = render("data");
      const row = html.slice(html.indexOf('data-import-section="grok"'), html.indexOf('data-import-section="apps"'));
      expect(row).toMatch(/data-settings-slot=""[^>]*>\s*<span aria-hidden="true"[^>]*>\s*<svg[^>]*viewBox="0 0 70 70"/);
      expect(row).toMatch(/data-grok-move-open[^>]*aria-expanded="false"|aria-expanded="false"[^>]*data-grok-move-open/);
      expect(row).not.toContain("data-grok-import-modal");
    });

    it("redirects legacy transfer, import, and backups links to Data & backup", () => {
      expect(render("transfer")).toMatch(/data-settings-page-open="data"/);
      expect(render("import")).toMatch(/data-settings-page-open="data"/);
      expect(render("backups")).toMatch(/data-settings-page-open="data"/);
    });

    it("shows to a team's admin and hides from a team's member", () => {
      vi.stubGlobal("window", {});
      fixture.config = { cloudHome: true, team: { name: "Acme" } };
      expect(navPages(render("overview"))).toContain("data");
      expect(render("data")).toContain("Import from GrokBot");
      fixture.admin = false;
      expect(navPages(render("overview"))).not.toContain("data");
      const member = render("import");
      expect(member).toMatch(/data-settings-page-open="overview"/);
      expect(member).not.toContain("Import from GrokBot");
      expect(member).not.toContain("data-backup-export");
    });
  });

  it("converges sidebar appearance, theme settings, and chat display inside Appearance", () => {
    const html = render("appearance");
    expect(html).toContain("Chat width");
    expect(html).toContain("Light or dark");
    expect(html).toContain("Browse themes");
    expect(html).toContain("Sidebar appearance");
    expect(html).not.toContain('data-settings-door="sidebar-color"');
  });

  it("renders Devices & connections with local pairing and connected servers", () => {
    vi.stubGlobal("ogb", desktopHere().ogb);
    const html = render("phone");
    expect(html).toContain('data-phone-pairing="computer"');
    expect(html).toMatch(/<h2[^>]*>Devices &amp; connections<\/h2>/);
    expect(html).not.toContain("data-pair-with-cloud");
  });

  it("marks device-only rows inert when viewing a non-home remote server inside the desktop app", () => {
    fixture.config = { cloudHome: true };
    const remotePage = (home: boolean) =>
      vi.stubGlobal("window", {
        ogb: {
          platform: "darwin",
          workspaces: { state: () => new Promise(() => {}), places: () => new Promise(() => {}) },
          rail: { openComputer: () => Promise.resolve() },
          ...(home
            ? {
                home: {},
                openAtLogin: { state: () => new Promise(() => {}), set: () => new Promise(() => {}) },
                exportDiagnostics: () => Promise.resolve(),
              }
            : {}),
        },
      });
    remotePage(false);
    expect(render("general")).toContain('data-settings-inert=""');
    expect(render("app")).toMatch(/Logs and diagnostics[\s\S]*data-settings-reason/);
    remotePage(true);
    expect(render("general")).not.toContain('data-settings-inert=""');
  });

  it("in a browser: renders This browser scope with no desktop startup or window frame rows", () => {
    vi.stubGlobal("window", {});
    fixture.config = { cloudHome: true };
    const general = render("general");
    expect(general).toContain("This browser");
    expect(general).toContain("Saved in this browser");
    expect(general).not.toContain("Open at login");
    expect(render("appearance")).not.toContain("Window frame");
  });

  it("offers a team's member no AI page (an old link lands on Overview and says so), and shows People to admins only", () => {
    vi.stubGlobal("window", {});
    fixture.config = { cloudHome: true, team: { name: "Acme" } };
    fixture.admin = false;
    expect(render("ai")).toContain("AI &amp; models isn&#x27;t on Acme.");
    expect(navPages(render("overview"))).not.toContain("ai");
    expect(navPages(render("overview"))).not.toContain("people");
    fixture.admin = true;
    expect(navPages(render("overview"))).toContain("people");
  });

  it("opens an old page's link on its new page", () => {
    expect(render("decisionModel")).toMatch(/data-settings-page-open="ai"/);
    expect(render("companion")).toMatch(/data-settings-page-open="phone"/);
    expect(render("logins")).toMatch(/data-settings-page-open="vault"/);
  });
});

describe("the outer menu", () => {
  const items = (simple: boolean) =>
    profileMenuItems({
      phone: { key: "phone-devices", label: "Phone & devices", onSelect: () => {} },
      update: null,
      header: { name: "Ada Lovelace", line: "Not signed in", avatar: null, onOpen: () => {} },
      plan: { key: "plan", label: "Plan & billing", onSelect: () => {} },
      ...(simple ? { simple: { tools: [{ key: "automations", label: "Automations", onSelect: () => {} }] } } : {}),
      onSettings: () => {},
      onShortcuts: () => {},
      onAbout: () => {},
      onHelp: () => {},
      onFeedback: () => {},
    }).map((item) => item.key);

  it("puts your account first, then Phone & devices and Settings, in both modes", () => {
    expect(items(false)).toEqual(["account", "phone-devices", "settings", "plan", "support"]);
    expect(items(true)).toEqual(["account", "phone-devices", "settings", "automations", "plan", "support"]);
  });
});
