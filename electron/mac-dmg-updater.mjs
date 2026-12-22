import { createHash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isNewerVersion } from "./updater-coordinator.mjs";

const DEFAULT_OWNER = "Charlie-BU";
const DEFAULT_REPO = "Charlie-MausBot";
const GITHUB_API = "https://api.github.com";

export function readUpdateRepoConfig(resourcesPath) {
  if (typeof resourcesPath === "string" && resourcesPath) {
    const file = join(resourcesPath, "app-update.yml");
    if (existsSync(file)) {
      try {
        const text = readFileSync(file, "utf8");
        const owner = /^owner:\s*([^\s#]+)/m.exec(text)?.[1]?.trim();
        const repo = /^repo:\s*([^\s#]+)/m.exec(text)?.[1]?.trim();
        if (owner && repo) return { owner, repo };
      } catch {
      }
    }
  }
  return { owner: DEFAULT_OWNER, repo: DEFAULT_REPO };
}

function pickByArch(candidates, arch) {
  if (!candidates.length) return null;
  const isArm64 = (asset) => /arm64/i.test(asset.name);
  const isX64 = (asset) => /(?:x64|x86_64|intel)/i.test(asset.name);
  if (arch === "arm64") {
    return candidates.find(isArm64) ?? candidates.find((asset) => !isX64(asset)) ?? null;
  }
  return candidates.find(isX64) ?? candidates.find((asset) => !isArm64(asset)) ?? null;
}

export function selectMacDmgAsset(assets, arch = process.arch) {
  const dmgs = (Array.isArray(assets) ? assets : []).filter(
    (asset) =>
      typeof asset?.name === "string" &&
      asset.name.toLowerCase().endsWith(".dmg") &&
      typeof asset?.browser_download_url === "string" &&
      asset.browser_download_url.startsWith("https://"),
  );
  return pickByArch(dmgs, arch);
}

export function selectMacUpdateAsset(assets, arch = process.arch, { preferZip = false } = {}) {
  if (preferZip) {
    const zips = (Array.isArray(assets) ? assets : []).filter(
      (asset) =>
        typeof asset?.name === "string" &&
        asset.name.toLowerCase().endsWith(".zip") &&
        parseSha256Digest(asset.digest) &&
        typeof asset?.browser_download_url === "string" &&
        asset.browser_download_url.startsWith("https://"),
    );
    const zip = pickByArch(zips, arch);
    if (zip) return { asset: zip, installMode: "restart" };
  }
  const dmg = selectMacDmgAsset(assets, arch);
  return dmg ? { asset: dmg, installMode: "dmg" } : null;
}

function sanitizeFileName(name, fallbackExt = ".dmg") {
  const base = basename(String(name || `update${fallbackExt}`)).replace(/[^a-zA-Z0-9._-]/g, "_");
  const lower = base.toLowerCase();
  if (lower.endsWith(".zip") || lower.endsWith(".dmg")) return base;
  return `${base}${fallbackExt}`;
}

function cancellationError() {
  const error = new Error("Update download cancelled.");
  error.name = "CancellationError";
  error.code = "ERR_UPDATER_CANCELLED";
  return error;
}

function parseSha256Digest(digest) {
  if (typeof digest !== "string") return null;
  const match = /^sha256:([a-f0-9]{64})$/i.exec(digest.trim());
  return match ? match[1].toLowerCase() : null;
}

async function hashFileSha256(file, signal) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest("hex");
}

/**
 * macOS updater backed by GitHub Releases. Prefers `.zip` for in-place atomic replace + relaunch
 * on self-signed/ad-hoc builds (where Squirrel.Mac rejects non-Apple signatures) and falls back to `.dmg`.
 */
export function createMacDmgUpdater({
  currentVersion,
  cacheDir,
  resourcesPath = process.resourcesPath,
  arch = process.arch,
  preferZip = false,
  fetchImpl = globalThis.fetch,
  logger = null,
  repoConfig = null,
} = {}) {
  const emitter = new EventEmitter();
  let pending = null;

  const repo = () => repoConfig ?? readUpdateRepoConfig(resourcesPath);

  emitter.logger = logger;
  emitter.autoDownload = false;
  emitter.autoInstallOnAppQuit = false;

  emitter.checkForUpdates = async () => {
    emitter.emit("checking-for-update");
    const { owner, repo: name } = repo();
    const url = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases/latest`;
    const response = await fetchImpl(url, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": `OpenMausBot/${currentVersion || "0.0.0"}`,
      },
    });
    if (!response.ok) {
      const error = new Error(`Failed to check updates: HTTP ${response.status}`);
      error.statusCode = response.status;
      throw error;
    }
    const release = await response.json();
    const version = String(release?.tag_name ?? "").trim().replace(/^v/i, "");
    if (!version || release?.draft || release?.prerelease || !isNewerVersion(version, currentVersion)) {
      pending = null;
      emitter.emit("update-not-available", { version: currentVersion });
      return { isUpdateAvailable: false };
    }
    const selected = selectMacUpdateAsset(release?.assets, arch, { preferZip });
    if (!selected) {
      pending = null;
      const error = new Error(`No macOS installer found for ${arch} in v${version} (404).`);
      throw error;
    }
    const { asset, installMode } = selected;
    const releaseUrl = typeof release?.html_url === "string" && release.html_url.startsWith("https://") ? release.html_url : undefined;
    const info = {
      version,
      installMode,
      releaseNotes: typeof release?.body === "string" ? release.body : undefined,
      releaseUrl,
    };
    pending = {
      info,
      assetUrl: asset.browser_download_url,
      assetName: sanitizeFileName(asset.name, installMode === "restart" ? ".zip" : ".dmg"),
      assetSize: Number.isFinite(asset.size) && asset.size > 0 ? asset.size : 0,
      sha256: parseSha256Digest(asset.digest),
    };
    emitter.emit("update-available", info);
    return { isUpdateAvailable: true, updateInfo: info };
  };

  emitter.downloadUpdate = async (cancellationToken = null) => {
    const target = pending;
    if (!target) throw new Error("No update available to download.");
    if (cancellationToken?.cancelled) throw cancellationError();

    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    const finalPath = join(cacheDir, target.assetName);

    const partPath = `${finalPath}.${randomUUID()}.part`;
    const controller = new AbortController();
    const abort = () => controller.abort();
    cancellationToken?.onCancel?.(abort);

    try {
      if (target.sha256) {
        const cached = lstatSync(finalPath, { throwIfNoEntry: false });
        if (cached?.isFile() && (!target.assetSize || cached.size === target.assetSize)) {
          const hash = await hashFileSha256(finalPath, controller.signal).catch(() => null);
          if (controller.signal.aborted) throw cancellationError();
          if (hash === target.sha256) {
            emitter.emit("download-progress", { percent: 100, transferred: cached.size, total: cached.size });
            if (controller.signal.aborted) throw cancellationError();
            emitter.emit("update-downloaded", target.info);
            return [finalPath];
          }
        }
      }

      const response = await fetchImpl(target.assetUrl, {
        headers: { "user-agent": `OpenMausBot/${currentVersion || "0.0.0"}` },
        redirect: "follow",
        signal: controller.signal,
      });
      if (cancellationToken?.cancelled) throw cancellationError();
      if (!response.ok || !response.body) {
        throw new Error(`Failed to download installer: HTTP ${response.status}`);
      }

      const contentLength = Number(response.headers.get("content-length")) || target.assetSize || 0;
      const hash = createHash("sha256");
      let transferred = 0;
      let lastPercent = -1;
      let lastEmitAt = 0;

      const bodyStream = Readable.fromWeb(response.body);
      const output = createWriteStream(partPath, { flags: "wx", mode: 0o600 });

      bodyStream.on("data", (chunk) => {
        if (cancellationToken?.cancelled) return;
        transferred += chunk.length;
        if (target.assetSize > 0 && transferred > target.assetSize) {
          bodyStream.destroy(new Error(`Downloaded installer size mismatch (exceeds ${target.assetSize} bytes).`));
          return;
        }
        hash.update(chunk);
        if (contentLength > 0) {
          const percent = Math.min(100, Math.round((transferred / contentLength) * 100));
          const now = Date.now();
          if (percent !== lastPercent && (percent === 100 || now - lastEmitAt >= 120)) {
            lastPercent = percent;
            lastEmitAt = now;
            emitter.emit("download-progress", { percent, transferred, total: contentLength });
          }
        }
      });

      await pipeline(bodyStream, output, { signal: controller.signal });
      if (cancellationToken?.cancelled) throw cancellationError();

      if (target.assetSize > 0 && transferred !== target.assetSize) {
        throw new Error(`Downloaded installer size mismatch (${transferred} != ${target.assetSize}): checksum verification failed.`);
      }
      if (target.sha256) {
        const actual = hash.digest("hex");
        if (actual !== target.sha256) {
          throw new Error("Downloaded installer checksum mismatch (ERR_UPDATER_CHECKSUM_MISMATCH).");
        }
      }

      renameSync(partPath, finalPath);
      emitter.emit("download-progress", { percent: 100, transferred, total: contentLength || transferred });
      if (controller.signal.aborted) throw cancellationError();
      emitter.emit("update-downloaded", target.info);
      return [finalPath];
    } catch (error) {
      rmSync(partPath, { force: true });
      if (cancellationToken?.cancelled || error?.name === "AbortError") {
        throw cancellationError();
      }
      throw error;
    } finally {
      cancellationToken?.removeListener?.("cancel", abort);
    }
  };

  return emitter;
}
