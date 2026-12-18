import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createComputerUsePermissions } from "./computer-use-permissions.mjs";
import { installComputerUse } from "./computer-use-ipc.mjs";
import { openPrivacySettings } from "./privacy-settings.mjs";

const validMacConnection = (mode = "embedded") => ({
  mode,
  socketPath: "/tmp/cua-omb.sock",
  mcpCommand: "/Applications/OpenMausBot.app/Contents/Resources/cua-driver",
  mcpArgs: ["mcp"],
  mcpEnv: { CUA_DRIVER_RS_TELEMETRY_ENABLED: "0" },
});

test("probes embedded macOS permissions from Electron APIs and TCC.db without prompting", async () => {
  const trustCalls = [];
  const accessPaths = [];
  let execOpts = null;
  const perms = createComputerUsePermissions({
    platform: "darwin",
    wantEmbedded: true,
    home: "/Users/tester",
    connection: () => validMacConnection("embedded"),
    systemPreferences: {
      isTrustedAccessibilityClient(prompt) {
        trustCalls.push(prompt);
        return true;
      },
      getMediaAccessStatus(kind) {
        return kind === "screen" ? "denied" : "not-determined";
      },
    },
    fs: {
      async access(target) {
        accessPaths.push(target);
        throw Object.assign(new Error("permission denied"), { code: "EACCES" });
      },
    },
    resolveBinary: () => "/app/cua-driver",
    execFile: async (_bin, _args, opts) => {
      execOpts = opts;
      return { stdout: "cua-driver 0.45.4\n" };
    },
    appVersion: "1.2.3",
  });

  const result = await perms.probe();
  assert.deepEqual(trustCalls, [false]);
  assert.deepEqual(accessPaths, [path.join("/Users/tester", "Library", "Application Support", "com.apple.TCC", "TCC.db")]);
  assert.equal(result.platform, "darwin");
  assert.equal(result.identity, "app");
  assert.deepEqual(result.items, [
    { id: "accessibility", required: true, status: "granted" },
    { id: "screen", required: true, status: "denied" },
    { id: "automation", required: false, status: "on-demand" },
    { id: "fullDisk", required: false, status: "denied" },
    { id: "microphone", required: false, status: "not-determined" },
    { id: "inputMonitoring", required: false, status: "not-needed" },
  ]);

  const status = await perms.status();
  assert.equal(status.version, "0.45.4");
  assert.equal(execOpts.windowsHide, true);
  assert.equal(status.running, true);
  assert.equal(status.mode, "embedded");
  assert.equal(status.identity, "app");

  const diag = await perms.diagnostics();
  assert.equal(diag.appVersion, "1.2.3");
  assert.equal(diag.driver.version, "0.45.4");
  assert.equal(diag.permissions.items.length, 6);
});

test("falls back to TimeMachine.plist when user TCC.db returns ENOENT", async () => {
  const checked = [];
  const perms = createComputerUsePermissions({
    platform: "darwin",
    wantEmbedded: true,
    home: "/Users/tester",
    connection: () => validMacConnection("embedded"),
    systemPreferences: { isTrustedAccessibilityClient: () => true, getMediaAccessStatus: () => "granted" },
    fs: {
      async access(target) {
        checked.push(target);
        if (target.endsWith("TCC.db")) throw Object.assign(new Error("missing"), { code: "ENOENT" });
        throw Object.assign(new Error("blocked"), { code: "EPERM" });
      },
    },
  });

  const res = await perms.probe();
  assert.deepEqual(checked, [
    path.join("/Users/tester", "Library", "Application Support", "com.apple.TCC", "TCC.db"),
    "/Library/Preferences/com.apple.TimeMachine.plist",
  ]);
  assert.equal(res.items.find((item) => item.id === "fullDisk").status, "denied");
});

test("probes standalone macOS permissions from cua-driver JSON including unknown shape", async () => {
  let driverReply = { available: true, accessibility: true, screen_recording: false };
  const perms = createComputerUsePermissions({
    platform: "darwin",
    wantEmbedded: false,
    connection: () => validMacConnection("standalone"),
    cuaPermissionsStatus: async () => driverReply,
    systemPreferences: { getMediaAccessStatus: () => "granted" },
    fs: { async access() {} },
  });

  const first = await perms.probe();
  assert.equal(first.identity, "driver");
  assert.equal(first.items.find((item) => item.id === "accessibility").status, "granted");
  assert.equal(first.items.find((item) => item.id === "screen").status, "denied");
  assert.equal(first.items.find((item) => item.id === "fullDisk").status, "granted");

  driverReply = { available: true, daemon_running: false, status: "unknown" };
  const second = await perms.probe();
  assert.equal(second.items.find((item) => item.id === "accessibility").status, "unknown");
  assert.equal(second.items.find((item) => item.id === "screen").status, "unknown");
});

test("request handles openPrivacySettings rejections safely and triggers macOS registration", async () => {
  const opened = [];
  const trustCalls = [];
  let screenCaptureCalls = 0;
  let micAsked = 0;

  const perms = createComputerUsePermissions({
    platform: "darwin",
    wantEmbedded: true,
    connection: () => ({ mode: "unavailable", reason: "Accessibility and Screen Recording required" }),
    systemPreferences: {
      isTrustedAccessibilityClient(prompt) {
        trustCalls.push(prompt);
        return false;
      },
      getMediaAccessStatus: () => "denied",
    },
    desktopCapturer: {
      async getSources(opts) {
        screenCaptureCalls += 1;
        assert.deepEqual(opts, { types: ["screen"], thumbnailSize: { width: 1, height: 1 } });
        return [];
      },
    },
    fs: { async access() { throw Object.assign(new Error("no"), { code: "EPERM" }); } },
    openPrivacySettings: async (pane) => {
      opened.push(pane);
      if (pane === "fullDisk") throw new Error("scheme open failed");
      return true;
    },
    askForMicrophone: async () => { micAsked += 1; return false; },
  });

  await perms.request("accessibility");
  await perms.request("screen");
  await perms.request("microphone");
  await perms.request("fullDisk");
  await perms.request("automation");
  await perms.request("inputMonitoring");

  assert.equal(trustCalls[0], true);
  assert.equal(screenCaptureCalls, 1);
  assert.equal(micAsked, 1);
  assert.deepEqual(opened, ["accessibility", "screen", "mic", "fullDisk", "automation", "inputMonitoring"]);
});

test("standalone request and probe both target conn.mcpCommand and fall back to privacy pane on execFile failure", async () => {
  const execCalls = [];
  const statusBinaries = [];
  const opened = [];
  let shouldFail = false;
  const perms = createComputerUsePermissions({
    platform: "darwin",
    wantEmbedded: true,
    connection: () => ({
      ...validMacConnection("standalone"),
      mcpCommand: "/Applications/CuaDriver.app/Contents/MacOS/cua-driver",
    }),
    resolveBinary: () => "/Applications/OpenMausBot.app/Contents/Resources/cua-driver",
    execFile: async (bin, args, opts) => {
      execCalls.push({ bin, args, windowsHide: opts.windowsHide });
      if (shouldFail) throw new Error("grant exited 1");
      return { stdout: "" };
    },
    openPrivacySettings: (pane) => { opened.push(pane); return true; },
    cuaPermissionsStatus: async (bin) => {
      statusBinaries.push(bin);
      return { available: true, accessibility: true, screen_recording: true };
    },
    fs: { async access() {} },
  });

  await perms.request("screen");
  assert.deepEqual(statusBinaries, ["/Applications/CuaDriver.app/Contents/MacOS/cua-driver"]);
  assert.deepEqual(execCalls, [{
    bin: "/Applications/CuaDriver.app/Contents/MacOS/cua-driver",
    args: ["permissions", "grant"],
    windowsHide: true,
  }]);
  assert.deepEqual(opened, []);

  shouldFail = true;
  await perms.request("accessibility");
  assert.deepEqual(opened, ["accessibility"]);
});

test("probes Windows helper, skips --version when blocked, and restarts on request", async () => {
  let conn = { mode: "unavailable", reason: "os error 225 virus blocked" };
  let restarted = 0;
  let execCalls = 0;
  const perms = createComputerUsePermissions({
    platform: "win32",
    connection: () => conn,
    resolveBinary: () => "C:\\OpenMausBot\\cua-driver.exe",
    execFile: async () => {
      execCalls += 1;
      return { stdout: "cua-driver 0.45.4\n" };
    },
    restartCua: async () => {
      restarted += 1;
      conn = {
        mode: "embedded",
        socketPath: "\\\\.\\pipe\\cua-omb-1",
        mcpCommand: "C:\\OpenMausBot\\cua-driver.exe",
        mcpArgs: ["mcp"],
        mcpEnv: { CUA_DRIVER_RS_TELEMETRY_ENABLED: "0" },
      };
    },
  });

  const beforeStatus = await perms.status();
  assert.equal(beforeStatus.version, null);
  assert.equal(execCalls, 0);

  const before = await perms.probe();
  assert.deepEqual(before.items, [
    { id: "helper", required: true, status: "denied" },
    { id: "running", required: true, status: "denied" },
    { id: "elevated", required: false, status: "on-demand" },
  ]);

  const after = await perms.request("running");
  assert.equal(restarted, 1);
  assert.deepEqual(after.items, [
    { id: "helper", required: true, status: "granted" },
    { id: "running", required: true, status: "granted" },
    { id: "elevated", required: false, status: "on-demand" },
  ]);
});

test("diagnostics redacts user paths and secrets from detail and reads Linux version/message", async () => {
  const mac = createComputerUsePermissions({
    platform: "darwin",
    home: "/Users/alice",
    connection: () => ({
      mode: "unavailable",
      reason: "failed at /Users/alice/secret/cua.sock with token=sk-1234567890abcdef1234567890, C:\\Users\\bob\\bin and C:/Users/eve/bin",
    }),
    fs: { async access() {} },
  });

  const diag = await mac.diagnostics();
  assert.doesNotMatch(diag.driver.detail, /alice|bob|eve|sk-1234567890/);
  assert.match(diag.driver.detail, /~/);

  const linux = createComputerUsePermissions({
    platform: "linux",
    connection: () => ({
      mode: "unavailable",
      status: "error",
      driver: { version: "0.45.4" },
      message: "Wayland blocked for /home/charlie/session",
    }),
  });
  const linuxStatus = await linux.status();
  assert.equal(linuxStatus.version, "0.45.4");
  assert.doesNotMatch(linuxStatus.detail, /charlie/);
});

test("remote paired-client mode blocks probing, prompts, and restarts", async () => {
  let prompted = 0;
  let restarted = 0;
  const perms = createComputerUsePermissions({
    platform: "darwin",
    remote: () => true,
    connection: () => ({ mode: "unavailable", reason: "local secret detail" }),
    getSettings: () => ({
      cursor: { visible: false, glideMs: 600 },
      approval: "ask-every",
      awaySeconds: 120,
      screenshot: { format: "jpeg", quality: 60 },
      observeAfter: true,
    }),
    systemPreferences: {
      isTrustedAccessibilityClient() { prompted += 1; return true; },
      getMediaAccessStatus() { prompted += 1; return "granted"; },
    },
    openPrivacySettings: () => { prompted += 1; return true; },
    restartCua: async () => { restarted += 1; },
  });

  const probed = await perms.probe();
  assert.deepEqual(probed, { platform: "darwin", mode: "unavailable", identity: "app", items: [] });

  await perms.request("accessibility");
  const restartedStatus = await perms.restart();
  assert.equal(restartedStatus.running, false);
  assert.equal(restartedStatus.reason, "unsupported");
  assert.equal(restartedStatus.detail, null);
  const diag = await perms.diagnostics();
  assert.equal(diag.driver.detail, null);
  assert.equal(diag.settings.approval, "background-auto");
  assert.equal(prompted, 0);
  assert.equal(restarted, 0);
});

test("privacy-settings opens new fullDisk, automation, and inputMonitoring anchors", () => {
  const urls = [];
  const openExternal = (url) => { urls.push(url); return true; };
  openPrivacySettings("fullDisk", { available: true, openExternal });
  openPrivacySettings("automation", { available: true, openExternal });
  openPrivacySettings("inputMonitoring", { available: true, openExternal });
  assert.deepEqual(urls, [
    "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation",
    "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent",
  ]);
});

test("installComputerUse registers all 7 channels behind localOnly and preload keeps computerUse out of REMOTE_SAFE and HOME_PAGE", () => {
  const handlers = new Map();
  const guarded = [];
  installComputerUse({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    localOnly: (channel, fn) => { guarded.push(channel); return fn; },
    app: { getPath: () => path.join("/tmp", "omb-cu-ipc-unused"), isPackaged: false, getVersion: () => "1.0.0" },
    systemPreferences: null,
    desktopCapturer: null,
    openPrivacySettings: () => false,
    askForMicrophone: async () => false,
    connection: () => null,
    cuaPermissionsStatus: async () => ({ available: false }),
    resolveBinary: () => null,
    restartCua: async () => null,
  });

  assert.deepEqual(guarded, [
    "computer-use:get",
    "computer-use:save",
    "computer-use:probe",
    "computer-use:request",
    "computer-use:status",
    "computer-use:restart",
    "computer-use:diagnostics",
  ]);
  assert.equal(handlers.size, 7);

  const remoteHandlers = new Map();
  installComputerUse({
    ipcMain: { handle: (channel, fn) => remoteHandlers.set(channel, fn) },
    localOnly: (_channel, fn) => fn,
    app: { getPath: () => path.join("/tmp", "omb-cu-ipc-remote"), isPackaged: false, getVersion: () => "1.0.0" },
    systemPreferences: null,
    desktopCapturer: null,
    openPrivacySettings: () => false,
    askForMicrophone: async () => false,
    connection: () => null,
    cuaPermissionsStatus: async () => ({ available: false }),
    resolveBinary: () => null,
    restartCua: async () => null,
    remote: () => true,
  });
  assert.equal(remoteHandlers.get("computer-use:get")().approval, "background-auto");
  assert.throws(() => remoteHandlers.get("computer-use:save")(null, { approval: "ask-every" }), /unavailable/);

  const preload = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
  const remoteSafe = preload.match(/const REMOTE_SAFE = new Set\(\[([^\]]*)\]\)/)?.[1] ?? "";
  const homePage = preload.match(/const HOME_PAGE = \[([^\]]*)\]/)?.[1] ?? "";
  assert.doesNotMatch(remoteSafe, /computerUse/);
  assert.doesNotMatch(homePage, /computerUse/);
  assert.match(preload, /!\s*desktopRemoteClient[\s\S]*?computerUse:/);
});
