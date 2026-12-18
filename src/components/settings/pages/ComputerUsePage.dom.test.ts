// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { SettingsLook } from "../../SettingsPrimitives";
import { fullContext } from "../settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings-shell";

const storeMock = vi.hoisted(() => ({ dispatch: vi.fn(), config: { features: { sharedComputers: true } } }));
vi.mock("@/state/store", () => ({
  useStore: () => ({ state: { config: storeMock.config }, dispatch: storeMock.dispatch }),
}));

const { ComputerUsePage } = await import("./ComputerUsePage");

const DEFAULT_SETTINGS: ComputerUseSettings = {
  cursor: { visible: true, glideMs: 240 },
  approval: "background-auto",
  awaySeconds: 30,
  screenshot: { format: "png", quality: 85 },
  observeAfter: false,
};

const MAC_PROBE_MISSING: ComputerUseProbeResult = {
  platform: "darwin",
  mode: "unavailable",
  identity: "app",
  items: [
    { id: "accessibility", required: true, status: "denied" },
    { id: "screen", required: true, status: "denied" },
    { id: "automation", required: false, status: "on-demand" },
    { id: "fullDisk", required: false, status: "denied" },
    { id: "microphone", required: false, status: "not-determined" },
    { id: "inputMonitoring", required: false, status: "not-needed" },
  ],
};

const MAC_DRIVER_MISSING: ComputerUseDriverStatus = {
  platform: "darwin",
  version: "0.45.4",
  mode: "unavailable",
  running: false,
  reason: "permissions",
  detail: "Accessibility and Screen Recording required",
  identity: "app",
  missingPermissions: ["accessibility", "screen"],
};

let host: HTMLDivElement;
let root: Root;
const goMock = vi.fn();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

async function renderPage() {
  const shell: SettingsShell = {
    ctx: fullContext(),
    place: { kind: "computer", name: "This computer", color: null, named: false },
    page: "computer-use",
    anchor: null,
    go: goMock,
  };
  await act(async () => {
    root.render(
      createElement(
        SettingsLook.Provider,
        { value: true },
        createElement(SettingsShellContext.Provider, { value: shell }, createElement(ComputerUsePage)),
      ),
    );
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
  setLocale("en");
});

function installOgb(overrides: Record<string, unknown> = {}) {
  let settings: ComputerUseSettings = structuredClone(DEFAULT_SETTINGS);
  let probe: ComputerUseProbeResult = structuredClone(MAC_PROBE_MISSING);
  let driver: ComputerUseDriverStatus = structuredClone(MAC_DRIVER_MISSING);

  const computerUse = {
    get: vi.fn(async () => structuredClone(settings)),
    save: vi.fn(async (patch: ComputerUseSettingsPatch) => {
      settings = {
        ...settings,
        ...patch,
        cursor: { ...settings.cursor, ...patch.cursor },
        screenshot: { ...settings.screenshot, ...patch.screenshot },
      };
      return structuredClone(settings);
    }),
    probe: vi.fn(async () => structuredClone(probe)),
    request: vi.fn(async () => structuredClone(probe)),
    status: vi.fn(async () => structuredClone(driver)),
    restart: vi.fn(async () => structuredClone(driver)),
    diagnostics: vi.fn(async () => ({
      generatedAt: "2026-12-18T00:00:00.000Z",
      appVersion: "1.0.0",
      platform: probe.platform,
      driver,
      permissions: probe,
      settings,
    })),
  };

  const ogb = {
    copyText: vi.fn(async () => true),
    relaunch: vi.fn(async () => true),
    computerUse,
    ...overrides,
  };
  vi.stubGlobal("ogb", ogb);
  Object.defineProperty(window, "ogb", { value: ogb, configurable: true, writable: true });

  return {
    ogb,
    computerUse,
    setProbe(next: ComputerUseProbeResult) { probe = next; },
    setDriver(next: ComputerUseDriverStatus) { driver = next; },
  };
}

describe("ComputerUsePage", () => {
  it("renders macOS permissions, polls every 2 s after Grant access, and shows relaunch row when Screen Recording needs restart", async () => {
    vi.useFakeTimers();
    const { ogb, computerUse, setProbe, setDriver } = installOgb();
    await renderPage();

    expect(host.textContent).toContain("Permissions needed");
    expect(host.querySelector('[data-perm-row="inputMonitoring"]')?.textContent).toContain("Not needed");
    expect(host.querySelector('[data-perm-action="inputMonitoring"]')).toBeNull();
    expect(host.querySelector('[data-cu-identity="app"]')).not.toBeNull();

    // Click Grant access on Accessibility -> invokes request() and starts 2s polling.
    const grantBtn = host.querySelector<HTMLButtonElement>('[data-perm-action="accessibility"]')!;
    await act(async () => {
      grantBtn.click();
    });
    expect(computerUse.request).toHaveBeenCalledWith("accessibility");

    // Simulate user granting Screen Recording while driver still lacks it -> relaunch row appears.
    setProbe({
      ...MAC_PROBE_MISSING,
      items: MAC_PROBE_MISSING.items.map((item) =>
        item.id === "accessibility" || item.id === "screen" ? { ...item, status: "granted" } : item,
      ),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    const relaunchBtn = host.querySelector<HTMLButtonElement>("[data-cu-relaunch]")!;
    expect(relaunchBtn).not.toBeNull();
    await act(async () => {
      relaunchBtn.click();
    });
    expect(ogb.relaunch).toHaveBeenCalledOnce();

    // Once driver is running, polling stops cleanly.
    setDriver({ ...MAC_DRIVER_MISSING, mode: "embedded", running: true, reason: null, detail: null, missingPermissions: [] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    const probeCallsWhenReady = computerUse.probe.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(computerUse.probe.mock.calls.length).toBe(probeCallsWhenReady);
  });

  it("prompts Grant access (not relaunch) when Accessibility is denied even if Screen Recording is granted", async () => {
    const { setProbe, setDriver } = installOgb();
    setProbe({
      ...MAC_PROBE_MISSING,
      items: MAC_PROBE_MISSING.items.map((item) =>
        item.id === "screen" ? { ...item, status: "granted" } : item,
      ),
    });
    setDriver({
      ...MAC_DRIVER_MISSING,
      reason: "permissions",
      missingPermissions: ["accessibility"],
    });
    await renderPage();

    expect(host.querySelector("[data-cu-primary-action]")?.textContent).toBe("Grant access");
    expect(host.querySelector("[data-cu-relaunch]")).toBeNull();
  });

  it("shows secondary relaunch row on macOS whenever Screen Recording is missing even if cached probe still says denied, and skips polling for on-demand Automation", async () => {
    vi.useFakeTimers();
    const { computerUse, setProbe, setDriver } = installOgb();
    setProbe(MAC_PROBE_MISSING);
    setDriver({
      ...MAC_DRIVER_MISSING,
      reason: "permissions",
      missingPermissions: ["screen"],
    });
    await renderPage();

    expect(host.querySelector("[data-cu-primary-action]")?.textContent).toBe("Grant access");
    expect(host.querySelector("[data-cu-relaunch]")).not.toBeNull();

    const probesBefore = computerUse.probe.mock.calls.length;
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-perm-action="automation"]')!.click();
    });
    expect(computerUse.request).toHaveBeenCalledWith("automation");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(computerUse.probe.mock.calls.length).toBe(probesBefore);
  });

  it("saves cursor, approval, screenshot, and observe_after preferences and copies diagnostics", async () => {
    const { computerUse, setProbe, setDriver } = installOgb();
    setProbe({
      ...MAC_PROBE_MISSING,
      items: MAC_PROBE_MISSING.items.map((item) => (item.required ? { ...item, status: "granted" } : item)),
    });
    setDriver({ ...MAC_DRIVER_MISSING, mode: "embedded", running: true, reason: null, detail: null, missingPermissions: [] });
    await renderPage();

    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-cu-cursor-visible]")!.click();
    });
    expect(computerUse.save).toHaveBeenCalledWith({ cursor: { visible: false } });

    const fastRadio = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((el) => el.textContent === "Fast")!;
    await act(async () => {
      fastRadio.click();
    });
    expect(computerUse.save).toHaveBeenCalledWith({ cursor: { glideMs: 120 } });

    const approvalSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Computer action approval"]')!;
    await act(async () => {
      approvalSelect.value = "confirm-foreground";
      approvalSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(computerUse.save).toHaveBeenCalledWith({ approval: "confirm-foreground" });

    const jpegRadio = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((el) => el.textContent === "JPEG")!;
    await act(async () => {
      jpegRadio.click();
    });
    expect(computerUse.save).toHaveBeenCalledWith({ screenshot: { format: "jpeg" } });

    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-cu-observe-after]")!.click();
    });
    expect(computerUse.save).toHaveBeenCalledWith({ observeAfter: true });

    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-cu-copy-diagnostics]")!.click();
    });
    expect(computerUse.diagnostics).toHaveBeenCalledOnce();
    expect(host.querySelector("[data-cu-copy-diagnostics]")?.textContent).toBe("Copied");

    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-cu-restart]")!.click();
    });
    expect(computerUse.restart).toHaveBeenCalledOnce();
  });

  it("renders Windows checks and handles lending save, revoke, pause, and activity disclosure", async () => {
    const sharing = {
      servers: vi.fn(async () => [{ id: "srv-1", enabled: true, connected: true, paused: false }]),
      state: vi.fn(async () => ({
        enabled: true,
        connected: true,
        paused: false,
        folders: [{ id: "f1", name: "Work", path: "/Users/me/Work", write: false }],
        terminal: false,
        computer: true,
      })),
      chooseFolder: vi.fn(async () => null),
      save: vi.fn(async (_id: string, grant: Record<string, unknown>) => ({ enabled: true, connected: true, ...grant })),
      revoke: vi.fn(async () => ({ enabled: false, connected: false, folders: [], terminal: false, computer: false })),
      activity: vi.fn(async () => [{ at: Date.now(), action: "computer_call", detail: "click", ok: true }]),
      allow: vi.fn(async () => ({ enabled: true })),
      pause: vi.fn(async () => {}),
      resume: vi.fn(async () => {}),
    };
    const environments = {
      state: vi.fn(async () => ({
        localOrigin: "http://127.0.0.1:1",
        remote: false,
        packaged: true,
        activeId: "local",
        environments: [{ id: "srv-1", kind: "remote", name: "My Server", origin: "https://srv.example.test" }],
      })),
      onOpenSettings: () => () => {},
    };
    const { setProbe, setDriver } = installOgb({ computerSharing: sharing, environments });
    setProbe({
      platform: "win32",
      mode: "embedded",
      identity: "app",
      items: [
        { id: "helper", required: true, status: "granted" },
        { id: "running", required: true, status: "granted" },
        { id: "elevated", required: false, status: "on-demand" },
      ],
    });
    setDriver({ platform: "win32", version: "0.45.4", mode: "embedded", running: true, reason: null, detail: null, identity: "app", missingPermissions: [] });

    await renderPage();

    expect(host.textContent).toContain("Control helper");
    expect(host.textContent).toContain("Administrator windows");
    expect(host.textContent).toContain("My Server");

    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-cu-lend-pause]")!.click();
    });
    expect(sharing.pause).toHaveBeenCalledOnce();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-settings-disclosure="lend-srv-1"] button')!.click();
    });
    expect(sharing.state).toHaveBeenCalledWith("srv-1");

    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-sharing-terminal]")!.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-sharing-save]")!.click();
    });
    expect(sharing.save).toHaveBeenCalledWith("srv-1", expect.objectContaining({ terminal: true, computer: true }));

    await act(async () => {
      host.querySelector<HTMLButtonElement>("[data-sharing-revoke]")!.click();
    });
    expect(sharing.revoke).toHaveBeenCalledWith("srv-1");
  });

  it("reads lending status for non-own eligible servers from sharing.state", async () => {
    const sharing = {
      servers: vi.fn(async () => []),
      state: vi.fn(async () => ({
        enabled: true,
        connected: true,
        paused: false,
        folders: [],
        terminal: false,
        computer: true,
      })),
      chooseFolder: vi.fn(async () => null),
      save: vi.fn(async () => ({ enabled: true, connected: true, folders: [], terminal: false, computer: true })),
      revoke: vi.fn(async () => ({ enabled: false, connected: false, folders: [], terminal: false, computer: false })),
      activity: vi.fn(async () => []),
      pause: vi.fn(async () => {}),
      resume: vi.fn(async () => {}),
    };
    const environments = {
      state: vi.fn(async () => ({
        localOrigin: "http://127.0.0.1:1",
        remote: false,
        packaged: true,
        activeId: "local",
        environments: [{ id: "srv-2", kind: "remote", name: "Team Server", origin: "https://team.example.test" }],
      })),
      onOpenSettings: () => () => {},
    };
    const { setProbe, setDriver } = installOgb({ computerSharing: sharing, environments });
    setProbe({
      ...MAC_PROBE_MISSING,
      items: MAC_PROBE_MISSING.items.map((item) => (item.required ? { ...item, status: "granted" } : item)),
    });
    setDriver({ ...MAC_DRIVER_MISSING, mode: "embedded", running: true, reason: null, detail: null, missingPermissions: [] });

    await renderPage();

    expect(sharing.state).toHaveBeenCalledWith("srv-2");
    expect(host.querySelector('[data-settings-disclosure="lend-srv-2"]')?.textContent).toContain("Sharing");
  });

  it("shows elsewhere notice cleanly when window.ogb.computerUse is absent or remoteClient is active", async () => {
    Object.defineProperty(window, "ogb", { value: {}, configurable: true, writable: true });
    await renderPage();
    expect(host.textContent).toContain("Managed on this computer");

    installOgb({ remoteClient: { active: true } });
    await renderPage();
    expect(host.textContent).toContain("Managed on this computer");
  });
});
