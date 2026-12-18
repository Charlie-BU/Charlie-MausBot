import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const GLIDE_MS_VALUES = Object.freeze([120, 240, 600]);
export const APPROVAL_MODES = Object.freeze(["background-auto", "confirm-foreground", "ask-every"]);
export const AWAY_SECONDS_VALUES = Object.freeze([10, 30, 60, 120]);
export const SCREENSHOT_FORMATS = Object.freeze(["png", "jpeg"]);
export const SCREENSHOT_QUALITY_VALUES = Object.freeze([60, 75, 85, 95]);

export const DEFAULT_COMPUTER_USE_SETTINGS = Object.freeze({
  cursor: Object.freeze({ visible: true, glideMs: 240 }),
  approval: "background-auto",
  awaySeconds: 30,
  screenshot: Object.freeze({ format: "png", quality: 85 }),
  observeAfter: false,
});

const pick = (allowed, value, fallback, base) =>
  allowed.includes(value) ? value : (allowed.includes(base) ? base : fallback);

const pickBool = (value, fallback, base) =>
  typeof value === "boolean" ? value : (typeof base === "boolean" ? base : fallback);

/** Validates a full record or partial patch; invalid or omitted fields keep a valid `base`, else fall back to defaults. */
export function sanitizeComputerUseSettings(input, base = DEFAULT_COMPUTER_USE_SETTINGS) {
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const prev = base && typeof base === "object" && !Array.isArray(base) ? base : DEFAULT_COMPUTER_USE_SETTINGS;
  const cursor = src.cursor && typeof src.cursor === "object" && !Array.isArray(src.cursor) ? src.cursor : {};
  const prevCursor = prev.cursor && typeof prev.cursor === "object" ? prev.cursor : DEFAULT_COMPUTER_USE_SETTINGS.cursor;
  const shot = src.screenshot && typeof src.screenshot === "object" && !Array.isArray(src.screenshot) ? src.screenshot : {};
  const prevShot = prev.screenshot && typeof prev.screenshot === "object" ? prev.screenshot : DEFAULT_COMPUTER_USE_SETTINGS.screenshot;
  return {
    cursor: {
      visible: pickBool(cursor.visible, DEFAULT_COMPUTER_USE_SETTINGS.cursor.visible, prevCursor.visible),
      glideMs: pick(GLIDE_MS_VALUES, cursor.glideMs, DEFAULT_COMPUTER_USE_SETTINGS.cursor.glideMs, prevCursor.glideMs),
    },
    approval: pick(APPROVAL_MODES, src.approval, DEFAULT_COMPUTER_USE_SETTINGS.approval, prev.approval),
    awaySeconds: pick(AWAY_SECONDS_VALUES, src.awaySeconds, DEFAULT_COMPUTER_USE_SETTINGS.awaySeconds, prev.awaySeconds),
    screenshot: {
      format: pick(SCREENSHOT_FORMATS, shot.format, DEFAULT_COMPUTER_USE_SETTINGS.screenshot.format, prevShot.format),
      quality: pick(SCREENSHOT_QUALITY_VALUES, shot.quality, DEFAULT_COMPUTER_USE_SETTINGS.screenshot.quality, prevShot.quality),
    },
    observeAfter: pickBool(src.observeAfter, DEFAULT_COMPUTER_USE_SETTINGS.observeAfter, prev.observeAfter),
  };
}

function writeAtomic(fileSystem, file, value) {
  fileSystem.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = fileSystem.openSync(temp, "wx", 0o600);
    fileSystem.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fileSystem.fsyncSync(fd);
    fileSystem.closeSync(fd);
    fd = undefined;
    fileSystem.renameSync(temp, file);
    try {
      fileSystem.chmodSync(file, 0o600);
    } catch {
      // Windows does not expose meaningful POSIX file modes.
    }
  } catch (error) {
    if (fd !== undefined) {
      try { fileSystem.closeSync(fd); } catch {}
    }
    try { fileSystem.unlinkSync(temp); } catch {}
    throw error;
  }
}

// shortcut: Linux host descriptors reject extra mcp.env keys, upgrade to a sibling grant field when Linux UI lands.
export function withComputerUseEnv(connection, prefs = DEFAULT_COMPUTER_USE_SETTINGS) {
  if (!connection || typeof connection !== "object" || Array.isArray(connection)) return connection;
  if ((connection.mode !== "embedded" && connection.mode !== "standalone") ||
      !connection.mcpEnv || typeof connection.mcpEnv !== "object" || Array.isArray(connection.mcpEnv)) {
    return connection;
  }
  const safe = sanitizeComputerUseSettings(prefs, DEFAULT_COMPUTER_USE_SETTINGS);
  return {
    ...connection,
    mcpEnv: {
      ...connection.mcpEnv,
      OMB_CUA_GLIDE_MS: String(safe.cursor.glideMs),
      OMB_CUA_CURSOR: safe.cursor.visible ? "1" : "0",
      OMB_CUA_SHOT_FORMAT: safe.screenshot.format,
      OMB_CUA_SHOT_QUALITY: String(safe.screenshot.quality),
      OMB_CUA_APPROVAL: safe.approval,
    },
  };
}

export function createComputerUseSettings({ file, fileSystem = fs }) {
  let current = structuredClone(DEFAULT_COMPUTER_USE_SETTINGS);
  try {
    const raw = JSON.parse(fileSystem.readFileSync(file, "utf8"));
    current = sanitizeComputerUseSettings(raw, DEFAULT_COMPUTER_USE_SETTINGS);
  } catch {}
  const listeners = new Set();
  return Object.freeze({
    get() {
      return structuredClone(current);
    },
    save(patch) {
      const next = sanitizeComputerUseSettings(patch, current);
      const changed = JSON.stringify(next) !== JSON.stringify(current);
      writeAtomic(fileSystem, file, next);
      current = next;
      if (changed) {
        for (const cb of listeners) {
          try { cb(structuredClone(current)); } catch {}
        }
      }
      return structuredClone(current);
    },
    onChange(cb) {
      if (typeof cb !== "function") return () => {};
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  });
}
