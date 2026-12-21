import { execFile as execFileCallback, spawn as spawnProcess } from "node:child_process";
import { once } from "node:events";
import { accessSync, constants as fsConstants, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFileCallback);

export const MAC_APP_BUNDLE_ID = "com.openmausbot.app";

const MAC_BUNDLE_EXEC_RE = /^(.+\.app)\/Contents\/MacOS\/[^/]+$/;

// All paths are passed as positional arguments ($1..$7) so nothing in a user path is shell-expanded.
export const MAC_REPLACE_SCRIPT = [
  "set -u",
  'OLD_PID="$1"',
  'TARGET_APP="$2"',
  'STAGED_APP="$3"',
  'STAGE_DIR="$4"',
  'ZIP_PATH="$5"',
  'LOG_FILE="$6"',
  'LAUNCH_BIN="$7"',
  'log() { printf \'[%s] [mac-self-installer] %s\\n\' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" >> "$LOG_FILE" 2>/dev/null || true; }',
  'log "waiting for pid $OLD_PID to exit"',
  "i=0",
  'while kill -0 "$OLD_PID" 2>/dev/null; do',
  "  i=$((i + 1))",
  '  if [ "$i" -ge 600 ]; then',
  '    log "timed out waiting for pid $OLD_PID; aborting swap"',
  "    exit 1",
  "  fi",
  "  sleep 0.1",
  "done",
  'PARENT_DIR="$(dirname "$TARGET_APP")"',
  'APP_NAME="$(basename "$TARGET_APP")"',
  'launch() {',
  '  if [ -n "$LAUNCH_BIN" ]; then',
  '    "$LAUNCH_BIN" "$TARGET_APP"',
  "  else",
  '    /usr/bin/open -n "$TARGET_APP" || /usr/bin/open "$TARGET_APP"',
  "  fi",
  "}",
  'reopen() { launch >> "$LOG_FILE" 2>&1 || true; exit 1; }',
  'SWAP_DIR="$(mktemp -d "$PARENT_DIR/.${APP_NAME}.swap.XXXXXXXX")" || reopen',
  'NEW_APP="$SWAP_DIR/new.app"',
  'BACKUP_APP="$SWAP_DIR/old.app"',
  'if ! mv "$STAGED_APP" "$NEW_APP" 2>/dev/null; then',
  '  log "staging across volumes via ditto"',
  '  if ! /usr/bin/ditto "$STAGED_APP" "$NEW_APP" >> "$LOG_FILE" 2>&1; then',
  '    log "failed to stage new app into $PARENT_DIR"',
  '    rm -rf "$SWAP_DIR" "$STAGE_DIR" 2>/dev/null || true',
  "    reopen",
  "  fi",
  "fi",
  'if [ -e "$TARGET_APP" ]; then',
  '  if ! mv "$TARGET_APP" "$BACKUP_APP" >> "$LOG_FILE" 2>&1; then',
  '    log "failed to move existing app aside; aborting"',
  '    rm -rf "$SWAP_DIR" "$STAGE_DIR" 2>/dev/null || true',
  "    reopen",
  "  fi",
  "fi",
  'if ! mv "$NEW_APP" "$TARGET_APP" >> "$LOG_FILE" 2>&1; then',
  '  log "failed to move new app into place; rolling back"',
  '  if [ -e "$BACKUP_APP" ]; then mv "$BACKUP_APP" "$TARGET_APP" >> "$LOG_FILE" 2>&1 || exit 1; fi',
  '  rm -rf "$SWAP_DIR" "$STAGE_DIR" 2>/dev/null || true',
  "  reopen",
  "fi",
  'if ! launch >> "$LOG_FILE" 2>&1; then',
  '  log "relaunch failed; restoring previous application"',
  '  if [ -d "$BACKUP_APP" ] && mv "$TARGET_APP" "$NEW_APP" && mv "$BACKUP_APP" "$TARGET_APP"; then',
  '    rm -rf "$SWAP_DIR" "$STAGE_DIR"',
  '    launch >> "$LOG_FILE" 2>&1 || true',
  "  fi",
  "  exit 1",
  "fi",
  'rm -rf "$SWAP_DIR" "$STAGE_DIR" "$ZIP_PATH" 2>/dev/null || true',
].join("\n");

/** Resolves the running macOS `.app` bundle path if it is a normal on-disk install eligible for in-place replacement. */
export function resolveMacAppBundle(execPath = process.execPath) {
  if (typeof execPath !== "string" || !execPath || /[\0\r\n]/.test(execPath)) return null;
  const match = MAC_BUNDLE_EXEC_RE.exec(execPath);
  if (!match) return null;
  const appPath = resolve(match[1]);
  if (!appPath.endsWith(".app")) return null;
  if (appPath.includes("/AppTranslocation/") || appPath.startsWith("/Volumes/")) return null;
  return appPath;
}

/** True when the running macOS app lives in a writable location where in-place swap can succeed without Finder hand-off. */
export function canSelfInstallMacApp({ execPath = process.execPath, access = accessSync } = {}) {
  const appPath = resolveMacAppBundle(execPath);
  if (!appPath) return false;
  try {
    access(appPath, fsConstants.W_OK);
    access(dirname(appPath), fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function extractCertLeafHash(requirementText) {
  if (typeof requirementText !== "string") return null;
  const match = /certificate\s+leaf\s*=\s*H"([0-9a-fA-F]{40,64})"/i.exec(requirementText);
  return match ? match[1].toLowerCase() : null;
}

async function readDesignatedRequirement(appPath, execFile) {
  const { stdout, stderr } = await execFile("/usr/bin/codesign", ["-d", "-vv", "-r-", appPath], {
    encoding: "utf8",
    timeout: 30_000,
  });
  return `${stdout ?? ""}\n${stderr ?? ""}`;
}

async function readPlistKey(plistPath, key, execFile) {
  const { stdout } = await execFile("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plistPath], {
    encoding: "utf8",
    timeout: 15_000,
  });
  return String(stdout ?? "").trim();
}

/**
 * Extracts and validates a downloaded macOS `.zip` update BEFORE quitting the running app,
 * so corrupt archives or mismatched signatures fail safely without interrupting the session.
 */
export async function stageMacZipUpdate({
  zipPath,
  cacheDir,
  targetApp,
  expectedVersion,
  expectedBundleId = MAC_APP_BUNDLE_ID,
  execFile = execFileAsync,
} = {}) {
  if (typeof zipPath !== "string" || !zipPath.toLowerCase().endsWith(".zip")) {
    throw new Error("Expected a macOS .zip update archive.");
  }
  if (typeof expectedVersion !== "string" || !expectedVersion.trim()) throw new Error("Missing expected update version.");
  const stageDir = mkdtempSync(join(cacheDir, "stage-"));
  try {
    // ditto preserves macOS symlinks inside Electron.framework and code signature metadata.
    await execFile("/usr/bin/ditto", ["-x", "-k", "--sequesterRsrc", zipPath, stageDir], {
      timeout: 120_000,
    });
    const apps = readdirSync(stageDir).filter((name) => name.endsWith(".app"));
    if (apps.length !== 1) {
      throw new Error(`Expected one .app bundle in update archive, found ${apps.length}.`);
    }
    const stagedApp = join(stageDir, apps[0]);
    if (!lstatSync(stagedApp).isDirectory() || lstatSync(stagedApp).isSymbolicLink()) {
      throw new Error("Staged update bundle is not a regular directory.");
    }

    const plistPath = join(stagedApp, "Contents", "Info.plist");
    const bundleId = await readPlistKey(plistPath, "CFBundleIdentifier", execFile);
    if (bundleId !== expectedBundleId) {
      throw new Error(`Update bundle identifier mismatch (${bundleId || "missing"} != ${expectedBundleId}).`);
    }
    const version = await readPlistKey(plistPath, "CFBundleShortVersionString", execFile);
    if (version !== expectedVersion) throw new Error(`Update bundle version mismatch (${version || "missing"} != ${expectedVersion}).`);
    const executableName = await readPlistKey(plistPath, "CFBundleExecutable", execFile);
    if (!executableName || basename(executableName) !== executableName) {
      throw new Error("Update bundle executable name is missing or invalid.");
    }
    const executablePath = join(stagedApp, "Contents", "MacOS", executableName);
    const execStat = lstatSync(executablePath);
    if (!execStat.isFile() || execStat.isSymbolicLink() || (execStat.mode & 0o111) === 0) {
      throw new Error("Update bundle main executable is missing or not executable.");
    }

    const requirement = await readDesignatedRequirement(targetApp, execFile);
    const currentLeaf = extractCertLeafHash(requirement);
    if (!currentLeaf && !/^Signature=adhoc$/m.test(requirement)) {
      throw new Error("Cannot determine the installed application's signing identity.");
    }
    const verify = ["--verify", "--deep", "--strict"];
    if (currentLeaf) {
      verify.push("-R", `=certificate leaf = H"${currentLeaf}"`);
    }
    await execFile("/usr/bin/codesign", [...verify, stagedApp], { timeout: 60_000 });

    return { stagedApp, stageDir };
  } catch (error) {
    rmSync(stageDir, { recursive: true, force: true });
    throw error;
  }
}

export async function spawnMacReplaceAndRelaunch({
  pid = process.pid,
  targetApp,
  stagedApp,
  stageDir,
  zipPath,
  logFile = "/dev/null",
  launchBin = "",
  spawn = spawnProcess,
} = {}) {
  const child = spawn(
    "/bin/sh",
    ["-c", MAC_REPLACE_SCRIPT, "openmausbot-updater", String(pid), targetApp, stagedApp, stageDir, zipPath, logFile, launchBin],
    {
      detached: true,
      stdio: "ignore",
    },
  );
  await once(child, "spawn");
  child.unref?.();
  return child;
}
