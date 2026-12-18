import { createRoot } from "react-dom/client";
import App from "../../src/App";
import { setAnalyticsEnabled, setEmailGateDone } from "../../src/lib/analytics";
import { languageChoice, setLanguageChoice } from "../../src/lib/language-preference";
import { BOAT_OFFER_NOTICE, GROK_MOVE_NOTICE, MODELGO_OFFER_NOTICE, TEAMS_NOTICE } from "../../src/lib/notices";
import { applySkin, type SkinId } from "../../src/lib/skins";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const ready = params.get("state") === "ready";
setAnalyticsEnabled(false);
setEmailGateDone("skipped");
if (languageChoice() === null) setLanguageChoice("en");
localStorage.setItem(GROK_MOVE_NOTICE, "1");
localStorage.setItem(TEAMS_NOTICE, "1");
localStorage.setItem(MODELGO_OFFER_NOTICE, "1");
localStorage.setItem(BOAT_OFFER_NOTICE, "1");
applySkin((params.get("skin") ?? "midnight") as SkinId);

let settings: ComputerUseSettings = {
  cursor: { visible: true, glideMs: 240 },
  approval: "background-auto",
  awaySeconds: 30,
  screenshot: { format: "png", quality: 85 },
  observeAfter: false,
};

const probeData = (): ComputerUseProbeResult => ({
  platform: "darwin",
  mode: ready ? "embedded" : "unavailable",
  identity: "app",
  items: [
    { id: "accessibility", required: true, status: ready ? "granted" : "denied" },
    { id: "screen", required: true, status: "granted" },
    { id: "automation", required: false, status: "on-demand" },
    { id: "fullDisk", required: false, status: "denied" },
    { id: "microphone", required: false, status: "not-determined" },
    { id: "inputMonitoring", required: false, status: "not-needed" },
  ],
});

const driverData = (): ComputerUseDriverStatus => ({
  platform: "darwin",
  version: "0.45.4",
  mode: ready ? "embedded" : "unavailable",
  running: ready,
  reason: ready ? null : "permissions",
  detail: ready ? null : "Accessibility required",
  identity: "app",
  missingPermissions: ready ? [] : ["accessibility"],
});

const sharedState: DesktopComputerSharing = {
  enabled: true,
  connected: true,
  paused: false,
  folders: [
    { id: "f1", name: "Documents", path: "/Users/me/Documents", write: true },
    { id: "f2", name: "Desktop", path: "/Users/me/Desktop", write: false },
  ],
  terminal: false,
  computer: true,
};

const sampleActivity: DesktopLendingActivity[] = [
  { at: Date.UTC(2026, 11, 18, 9, 41), action: "computer_call", detail: "click", ok: true },
  { at: Date.UTC(2026, 11, 18, 9, 38), action: "read_file", detail: "Documents/Plan.md", ok: true },
  { at: Date.UTC(2026, 11, 18, 9, 30), action: "run_command", detail: "ls -la", ok: false },
];

const ok = async () => {};
let openSettings: ((section?: string) => void) | null = null;

Object.assign(window, {
  ogb: {
    platform: "darwin",
    app: { version: "1.0.0", ownPage: true },
    remoteClient: { active: false },
    getCapabilities: async () => ({
      host: { platform: "darwin", label: "macOS", session: "unknown", packaged: true },
      windowChrome: "mac-inset",
      screenPreview: { available: false, interaction: "none" },
      dictation: { available: false, engine: "none", onDevice: false },
      localComputer: { available: true, support: "supported", enabled: true, status: ready ? "ready" : "needs-permissions" },
    }),
    onCapabilitiesChanged: () => () => {},
    onOpenAppSettings: (callback: (section?: string) => void) => {
      openSettings = callback;
      return () => {};
    },
    applySkin: ok,
    setUnreadCount: () => {},
    copyText: async () => true,
    relaunch: async () => true,
    exportDiagnostics: async () => ({ ok: true, path: "/tmp/diagnostics.zip" }),
    permStatus: async () => ({}),
    workspaces: {
      state: async () => ({ local: true, name: "This computer", origin: "" }),
      menu: ok,
      line: async () => null,
      places: async () => ({ places: [], add: { cloud: false, link: false, address: false } }),
      open: ok,
      add: ok,
      onChanged: () => () => {},
      look: async () => ({ name: "This computer", color: null, swatch: null, change: "admin" }),
    },
    environments: {
      state: async () => ({
        localOrigin: "http://127.0.0.1:1",
        remote: false,
        packaged: true,
        activeId: "local",
        environments: [
          { id: "local", kind: "local", name: "This computer", origin: "http://127.0.0.1:1" },
          { id: "srv-1", kind: "remote", name: "Charlie's MausBot", origin: "https://example.test" },
        ],
      }),
      onOpenSettings: () => () => {},
      switch: ok,
      forget: ok,
      create: ok,
      pickDir: async () => ({ ok: false }),
    },
    computerSharing: {
      servers: async () => [{ id: "srv-1", enabled: true, connected: true, paused: false }],
      state: async () => sharedState,
      chooseFolder: async () => null,
      save: async (_id: string, grant: Partial<DesktopComputerSharing>) => ({ ...sharedState, ...grant }),
      revoke: async () => ({ ...sharedState, enabled: false, connected: false }),
      activity: async () => sampleActivity,
      allow: async () => ({ enabled: true }),
      pause: ok,
      resume: ok,
    },
    computerUse: {
      get: async () => structuredClone(settings),
      save: async (patch: ComputerUseSettingsPatch) => {
        settings = {
          ...settings,
          ...patch,
          cursor: { ...settings.cursor, ...patch.cursor },
          screenshot: { ...settings.screenshot, ...patch.screenshot },
        };
        return structuredClone(settings);
      },
      probe: async () => probeData(),
      request: async () => probeData(),
      status: async () => driverData(),
      restart: async () => driverData(),
      diagnostics: async () => ({
        generatedAt: "2026-12-18T00:00:00.000Z",
        appVersion: "1.0.0",
        platform: "darwin",
        driver: driverData(),
        permissions: probeData(),
        settings: structuredClone(settings),
      }),
    },
  },
});

createRoot(document.getElementById("root")!).render(<App />);

const opened = () =>
  new Promise<void>((resolve) => {
    const tick = () => {
      if (openSettings) {
        openSettings("computer-use");
        resolve();
      } else {
        setTimeout(tick, 100);
      }
    };
    tick();
  });
void opened();
