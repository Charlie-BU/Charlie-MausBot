import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createMacDmgUpdater, readUpdateRepoConfig, selectMacDmgAsset, selectMacUpdateAsset } from "./mac-dmg-updater.mjs";
import { createUpdaterCoordinator } from "./updater-coordinator.mjs";

function makeToken() {
  const emitter = new EventEmitter();
  return {
    cancelled: false,
    cancel() {
      if (this.cancelled) return;
      this.cancelled = true;
      emitter.emit("cancel");
    },
    onCancel(fn) {
      if (this.cancelled) fn();
      else emitter.once("cancel", fn);
    },
    removeListener(event, fn) {
      emitter.removeListener(event, fn);
    },
    dispose() {
      emitter.removeAllListeners();
    },
  };
}

test("readUpdateRepoConfig reads owner/repo from app-update.yml and falls back to Charlie-BU/Charlie-MausBot", () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-repo-cfg-"));
  try {
    assert.deepEqual(readUpdateRepoConfig(dir), { owner: "Charlie-BU", repo: "Charlie-MausBot" });
    writeFileSync(join(dir, "app-update.yml"), "provider: github\nowner: Acme\nrepo: CustomBot\n");
    assert.deepEqual(readUpdateRepoConfig(dir), { owner: "Acme", repo: "CustomBot" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("selectMacDmgAsset chooses architecture-appropriate https DMG assets", () => {
  const assets = [
    { name: "OpenMausBot-1.0.1-setup.exe", browser_download_url: "https://example.test/setup.exe" },
    { name: "OpenMausBot-1.0.1-arm64.dmg", browser_download_url: "https://example.test/arm64.dmg" },
    { name: "OpenMausBot-1.0.1-x64.dmg", browser_download_url: "https://example.test/x64.dmg" },
  ];
  assert.equal(selectMacDmgAsset(assets, "arm64")?.name, "OpenMausBot-1.0.1-arm64.dmg");
  assert.equal(selectMacDmgAsset(assets, "x64")?.name, "OpenMausBot-1.0.1-x64.dmg");
  assert.equal(
    selectMacDmgAsset([{ name: "OpenMausBot-1.0.1-arm64.dmg", browser_download_url: "http://insecure.test/a.dmg" }], "arm64"),
    null,
  );
});

test("selectMacUpdateAsset prefers matching arch .zip when preferZip is enabled and falls back to .dmg", () => {
  const assets = [
    { name: "OpenMausBot-1.0.2-arm64.dmg", browser_download_url: "https://example.test/arm64.dmg" },
    { name: "OpenMausBot-1.0.2-arm64.zip", digest: `sha256:${"a".repeat(64)}`, browser_download_url: "https://example.test/arm64.zip" },
    { name: "OpenMausBot-1.0.2-x64.zip", digest: `sha256:${"a".repeat(64)}`, browser_download_url: "https://example.test/x64.zip" },
  ];
  assert.deepEqual(selectMacUpdateAsset(assets, "arm64", { preferZip: true }), {
    asset: assets[1],
    installMode: "restart",
  });
  assert.deepEqual(selectMacUpdateAsset(assets, "x64", { preferZip: true }), {
    asset: assets[2],
    installMode: "restart",
  });
  assert.deepEqual(selectMacUpdateAsset([assets[0], { ...assets[1], digest: undefined }], "arm64", { preferZip: true }), {
    asset: assets[0],
    installMode: "dmg",
  });
  assert.deepEqual(selectMacUpdateAsset(assets, "arm64", { preferZip: false }), {
    asset: assets[0],
    installMode: "dmg",
  });
});

test("macOS DMG updater checks GitHub Releases, waits for manual download, supports cancel, and opens DMG", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "omb-mac-dmg-"));
  try {
    const payload = Buffer.from("fake-dmg-bytes-for-test-1234567890");
    const sha256 = createHash("sha256").update(payload).digest("hex");
    let downloadCalls = 0;

    const fetchImpl = async (url, options = {}) => {
      if (String(url).includes("/releases/latest")) {
        return new Response(
          JSON.stringify({
            tag_name: "v1.0.1",
            draft: false,
            prerelease: false,
            html_url: "https://github.com/Charlie-BU/Charlie-MausBot/releases/tag/v1.0.1",
            body: "- Faster replies\n- Cancellable update downloads",
            assets: [
              {
                name: "OpenMausBot-1.0.1-arm64.dmg",
                size: payload.length,
                digest: `sha256:${sha256}`,
                browser_download_url: "https://github.com/Charlie-BU/Charlie-MausBot/releases/download/v1.0.1/OpenMausBot-1.0.1-arm64.dmg",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      downloadCalls += 1;
      if (downloadCalls === 1) {
        // First download hangs until aborted by cancel().
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(payload.subarray(0, 8));
            options.signal?.addEventListener("abort", () => {
              controller.error(Object.assign(new Error("aborted"), { name: "AbortError" }));
            });
          },
        });
        return new Response(stream, { status: 200, headers: { "content-length": String(payload.length) } });
      }

      return new Response(payload, { status: 200, headers: { "content-length": String(payload.length) } });
    };

    const states = [];
    let state = { status: "idle", installMode: "dmg" };
    const setState = (patch) => {
      state = { ...state, ...patch };
      states.push({ ...state });
    };

    const opened = [];
    const updater = createMacDmgUpdater({
      currentVersion: "1.0.0",
      cacheDir,
      arch: "arm64",
      fetchImpl,
      repoConfig: { owner: "Charlie-BU", repo: "Charlie-MausBot" },
    });
    const coordinator = createUpdaterCoordinator(updater, setState, {
      autoDownload: false,
      createCancellationToken: makeToken,
      openInstaller: async (files) => {
        opened.push(...files);
      },
      nativeStaging: false,
    });

    await coordinator.check(true);
    assert.equal(state.status, "available");
    assert.equal(state.version, "1.0.1");
    assert.match(state.releaseNotes ?? "", /Faster replies/);
    assert.equal(downloadCalls, 0, "check must not auto-download");

    // Start download, then cancel mid-stream.
    coordinator.download();
    assert.equal(state.status, "downloading");
    await new Promise((r) => setTimeout(r, 30));
    coordinator.cancel();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(state.status, "available", "cancel returns cleanly to available state");
    assert.equal(existsSync(join(cacheDir, "OpenMausBot-1.0.1-arm64.dmg.part")), false, "partial file is removed");

    // Start download again and let it complete.
    coordinator.download();
    for (let i = 0; i < 40 && state.status !== "downloaded"; i += 1) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(state.status, "downloaded");
    assert.equal(state.version, "1.0.1");
    const dmgPath = join(cacheDir, "OpenMausBot-1.0.1-arm64.dmg");
    assert.equal(readFileSync(dmgPath).equals(payload), true);
    assert.equal(coordinator.installable(), null, "DMG updates never quiet-auto-relaunch");

    coordinator.install();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(opened, [dmgPath]);
    assert.equal(state.status, "downloaded");
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

test("macOS DMG updater rejects checksum mismatch and deletes partial file", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "omb-mac-dmg-bad-"));
  try {
    const payload = Buffer.from("corrupted-bytes");
    const fetchImpl = async (url) => {
      if (String(url).includes("/releases/latest")) {
        return new Response(
          JSON.stringify({
            tag_name: "v1.0.2",
            draft: false,
            prerelease: false,
            assets: [
              {
                name: "OpenMausBot-1.0.2-arm64.dmg",
                size: payload.length,
                digest: `sha256:${"0".repeat(64)}`,
                browser_download_url: "https://github.com/Charlie-BU/Charlie-MausBot/releases/download/v1.0.2/OpenMausBot-1.0.2-arm64.dmg",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(payload, { status: 200, headers: { "content-length": String(payload.length) } });
    };

    const updater = createMacDmgUpdater({
      currentVersion: "1.0.0",
      cacheDir,
      arch: "arm64",
      fetchImpl,
      repoConfig: { owner: "Charlie-BU", repo: "Charlie-MausBot" },
    });
    await updater.checkForUpdates();
    await assert.rejects(() => updater.downloadUpdate(makeToken()), /ERR_UPDATER_CHECKSUM_MISMATCH/);
    assert.equal(existsSync(join(cacheDir, "OpenMausBot-1.0.2-arm64.dmg")), false);
    assert.equal(existsSync(join(cacheDir, "OpenMausBot-1.0.2-arm64.dmg.part")), false);
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});
