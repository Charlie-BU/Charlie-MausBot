import { execFile as execFileCallback } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import capabilitiesModule from "./capabilities.cjs";
import { DEFAULT_COMPUTER_USE_SETTINGS } from "./computer-use-settings.mjs";
import { redactSecretsInLine } from "./diagnostics.mjs";
import { missingPermissions } from "./lent-screen-failures.mjs";
import { screenStatus } from "./screen-status.mjs";

const { driverBlocked } = capabilitiesModule;
const execFileAsync = promisify(execFileCallback);
const CUA_ENV = { CUA_DRIVER_RS_TELEMETRY_ENABLED: "0" };
const DETAIL_MAX_CHARS = 300;

function normalizeMediaStatus(value) {
  if (value === "granted") return "granted";
  if (value === "denied" || value === "restricted") return "denied";
  if (value === "not-determined") return "not-determined";
  return "unknown";
}

function boolToStatus(value) {
  if (value === true) return "granted";
  if (value === false) return "denied";
  return "unknown";
}

function parseDriverVersion(stdout) {
  const first = String(stdout ?? "").split(/\r?\n/, 1)[0]?.trim() ?? "";
  const match = /\b(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\b/.exec(first);
  return match ? match[1] : null;
}

function sanitizeDetail(raw, home) {
  if (typeof raw !== "string") return null;
  let text = raw.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (typeof home === "string" && home.length > 1) {
    text = text.split(home).join("~");
  }
  text = text
    .replace(/\/(?:Users|home)\/[^/\s"'`]+/g, "~")
    .replace(/[A-Za-z]:[/\\]Users[/\\][^/\\\s"'`]+/g, "~");
  text = redactSecretsInLine(text).trim();
  return text ? text.slice(0, DETAIL_MAX_CHARS) : null;
}

export function createComputerUsePermissions({
  platform = process.platform,
  systemPreferences = null,
  desktopCapturer = null,
  fs = fsp,
  execFile = execFileAsync,
  home = os.homedir(),
  connection = () => null,
  wantEmbedded = true,
  resolveBinary = () => null,
  cuaPermissionsStatus = async () => ({ available: false }),
  openPrivacySettings = () => false,
  askForMicrophone = async () => false,
  restartCua = async () => null,
  appVersion = "",
  getSettings = () => DEFAULT_COMPUTER_USE_SETTINGS,
  remote = false,
} = {}) {
  let cachedVersion = null;
  let cachedBinary = null;

  const isRemote = () => (typeof remote === "function" ? Boolean(remote()) : Boolean(remote));

  const currentConnection = async () => {
    try { return await Promise.resolve(connection()); } catch { return null; }
  };

  const binaryFor = (conn) =>
    typeof conn?.mcpCommand === "string" && conn.mcpCommand.trim() ? conn.mcpCommand : resolveBinary();

  const identityFor = (conn) => {
    if (platform !== "darwin") return "app";
    if (conn?.mode === "standalone") return "driver";
    if (conn?.mode === "embedded") return "app";
    return wantEmbedded ? "app" : (binaryFor(conn) ? "driver" : "app");
  };

  const openPane = (pane) => Promise.resolve().then(() => openPrivacySettings(pane)).catch(() => false);

  const probeFullDisk = async () => {
    // User TCC.db is absent on some macOS installs; TimeMachine.plist is FDA-gated without prompting.
    const candidates = [
      path.join(home, "Library", "Application Support", "com.apple.TCC", "TCC.db"),
      "/Library/Preferences/com.apple.TimeMachine.plist",
    ];
    for (const target of candidates) {
      try {
        await fs.access(target, fsConstants.R_OK);
        return "granted";
      } catch (error) {
        if (error?.code === "EACCES" || error?.code === "EPERM") return "denied";
        if (error?.code === "ENOENT" || error?.code === "ENOTDIR") continue;
        return "unknown";
      }
    }
    return "unknown";
  };

  const readVersion = async (conn) => {
    if (typeof conn?.driver?.version === "string" && conn.driver.version.trim()) {
      return conn.driver.version.trim();
    }
    const rawReason = conn?.reason ?? conn?.message;
    if (driverBlocked(rawReason)) return null;
    const binary = binaryFor(conn);
    if (!binary) return null;
    if (cachedVersion && cachedBinary === binary) return cachedVersion;
    try {
      const out = await execFile(binary, ["--version"], {
        encoding: "utf8",
        timeout: 5_000,
        maxBuffer: 8_192,
        killSignal: "SIGKILL",
        windowsHide: true,
        env: { ...process.env, ...CUA_ENV },
      });
      const version = parseDriverVersion(out?.stdout);
      if (version) {
        cachedVersion = version;
        cachedBinary = binary;
      }
      return version;
    } catch {
      return null;
    }
  };

  const probeWith = async (conn) => {
    const remoteActive = isRemote();
    if (remoteActive) return { platform, mode: "unavailable", identity: "app", items: [] };
    const mode = typeof conn?.mode === "string" ? conn.mode : "unavailable";
    const identity = identityFor(conn);

    if (platform === "darwin") {
      let accessibility = "unknown";
      let screen = "unknown";
      if (identity === "driver") {
        const driverPerms = await cuaPermissionsStatus(binaryFor(conn)).catch(() => null);
        accessibility = boolToStatus(driverPerms?.accessibility);
        const sr = typeof driverPerms?.screen_recording === "boolean"
          ? driverPerms.screen_recording
          : driverPerms?.screenRecording;
        screen = boolToStatus(sr);
      } else {
        if (typeof systemPreferences?.isTrustedAccessibilityClient === "function") {
          try { accessibility = systemPreferences.isTrustedAccessibilityClient(false) ? "granted" : "denied"; } catch {}
        }
        if (typeof systemPreferences?.getMediaAccessStatus === "function") {
          try { screen = normalizeMediaStatus(systemPreferences.getMediaAccessStatus("screen")); } catch {}
        }
      }
      let microphone = "unknown";
      if (typeof systemPreferences?.getMediaAccessStatus === "function") {
        try { microphone = normalizeMediaStatus(systemPreferences.getMediaAccessStatus("microphone")); } catch {}
      }
      const fullDisk = await probeFullDisk();
      return {
        platform,
        mode,
        identity,
        items: [
          { id: "accessibility", required: true, status: accessibility },
          { id: "screen", required: true, status: screen },
          { id: "automation", required: false, status: "on-demand" },
          { id: "fullDisk", required: false, status: fullDisk },
          { id: "microphone", required: false, status: microphone },
          { id: "inputMonitoring", required: false, status: "not-needed" },
        ],
      };
    }

    if (platform === "win32") {
      const ss = screenStatus({ platform: "win32", connection: conn, remote: false });
      const helperOk = Boolean(binaryFor(conn)) && !driverBlocked(conn?.reason);
      const running = ss.ready ? "granted" : ss.reason === "starting" ? "not-determined" : "denied";
      return {
        platform,
        mode,
        identity: "app",
        items: [
          { id: "helper", required: true, status: helperOk ? "granted" : "denied" },
          { id: "running", required: true, status: running },
          { id: "elevated", required: false, status: "on-demand" },
        ],
      };
    }

    return { platform, mode, identity: "app", items: [] };
  };

  const probe = async () => probeWith(await currentConnection());

  const requestStandaloneGrant = async (pane, conn) => {
    const binary = binaryFor(conn);
    if (binary) {
      try {
        await execFile(binary, ["permissions", "grant"], {
          encoding: "utf8",
          timeout: 15_000,
          maxBuffer: 65_536,
          killSignal: "SIGKILL",
          windowsHide: true,
          env: { ...process.env, ...CUA_ENV },
        });
        return;
      } catch {}
    }
    await openPane(pane);
  };

  const request = async (id) => {
    if (isRemote() || typeof id !== "string") return probe();
    const conn = await currentConnection();
    const identity = identityFor(conn);

    if (platform === "darwin") {
      if (id === "accessibility") {
        if (identity === "driver") {
          await requestStandaloneGrant("accessibility", conn);
        } else {
          try { systemPreferences?.isTrustedAccessibilityClient?.(true); } catch {}
          await openPane("accessibility");
        }
      } else if (id === "screen") {
        if (identity === "driver") {
          await requestStandaloneGrant("screen", conn);
        } else {
          // One tiny capture registers OpenMausBot in macOS Screen Recording before opening System Settings.
          try { await desktopCapturer?.getSources?.({ types: ["screen"], thumbnailSize: { width: 1, height: 1 } }); } catch {}
          await openPane("screen");
        }
      } else if (id === "microphone") {
        const granted = await askForMicrophone().catch(() => false);
        if (!granted) await openPane("mic");
      } else if (id === "fullDisk" || id === "automation" || id === "inputMonitoring") {
        await openPane(id);
      }
      return probe();
    }

    if (platform === "win32" && (id === "helper" || id === "running")) {
      await Promise.resolve(restartCua()).catch(() => null);
      return probe();
    }

    return probe();
  };

  const statusWith = async (conn) => {
    const remoteActive = isRemote();
    const version = remoteActive ? null : await readVersion(conn);
    const ss = screenStatus({ platform, connection: conn, remote: remoteActive });
    const mode = remoteActive ? "unavailable" : (typeof conn?.mode === "string" ? conn.mode : "unavailable");
    const rawDetail = conn?.reason ?? conn?.message;
    return {
      platform,
      version,
      mode,
      running: ss.ready,
      reason: ss.ready ? null : ss.reason,
      detail: remoteActive || ss.ready ? null : sanitizeDetail(rawDetail, home),
      identity: remoteActive ? "app" : identityFor(conn),
      missingPermissions: !remoteActive && platform === "darwin" ? missingPermissions(conn?.reason) : [],
    };
  };

  const status = async () => statusWith(await currentConnection());

  const restart = async () => {
    if (isRemote()) return status();
    await Promise.resolve(restartCua()).catch(() => null);
    return status();
  };

  const diagnostics = async () => {
    const conn = await currentConnection();
    const [driver, permissions] = await Promise.all([statusWith(conn), probeWith(conn)]);
    return {
      generatedAt: new Date().toISOString(),
      appVersion,
      platform,
      driver,
      permissions,
      settings: isRemote() ? DEFAULT_COMPUTER_USE_SETTINGS : getSettings(),
    };
  };

  return Object.freeze({ probe, request, status, restart, diagnostics });
}
