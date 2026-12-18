import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createComputerUseSettings,
  DEFAULT_COMPUTER_USE_SETTINGS,
  sanitizeComputerUseSettings,
} from "./computer-use-settings.mjs";

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "omb-cu-settings-"));
}

test("returns defaults when file is absent and persists atomically with mode 0600", () => {
  const dir = tempDir();
  const file = path.join(dir, "profile", "computer-use.json");
  try {
    const store = createComputerUseSettings({ file });
    assert.deepEqual(store.get(), DEFAULT_COMPUTER_USE_SETTINGS);

    const saved = store.save({
      cursor: { visible: false, glideMs: 120 },
      approval: "confirm-foreground",
      awaySeconds: 60,
      screenshot: { format: "jpeg", quality: 75 },
      observeAfter: true,
    });
    assert.deepEqual(saved, {
      cursor: { visible: false, glideMs: 120 },
      approval: "confirm-foreground",
      awaySeconds: 60,
      screenshot: { format: "jpeg", quality: 75 },
      observeAfter: true,
    });

    if (process.platform !== "win32") {
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    }

    const reloaded = createComputerUseSettings({ file });
    assert.deepEqual(reloaded.get(), saved);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("defaults invalid disk values and preserves saved valid values on invalid partial patches", () => {
  const dir = tempDir();
  const file = path.join(dir, "computer-use.json");
  try {
    fs.writeFileSync(file, JSON.stringify({
      cursor: { visible: "yes", glideMs: 999 },
      approval: "yolo",
      awaySeconds: 5,
      screenshot: { format: "webp", quality: 100 },
      observeAfter: 1,
      extra: "ignored",
    }), "utf8");

    const store = createComputerUseSettings({ file });
    assert.deepEqual(store.get(), DEFAULT_COMPUTER_USE_SETTINGS);

    store.save({ approval: "ask-every", awaySeconds: 120 });
    const patched = store.save({ cursor: { glideMs: 600 }, approval: null, awaySeconds: 999 });
    assert.deepEqual(patched, {
      cursor: { visible: true, glideMs: 600 },
      approval: "ask-every",
      awaySeconds: 120,
      screenshot: { format: "png", quality: 85 },
      observeAfter: false,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("falls back to defaults on corrupt JSON and notifies onChange only when values change", () => {
  const dir = tempDir();
  const file = path.join(dir, "computer-use.json");
  try {
    fs.writeFileSync(file, "{not-json", "utf8");
    const store = createComputerUseSettings({ file });
    assert.deepEqual(store.get(), DEFAULT_COMPUTER_USE_SETTINGS);

    const seen = [];
    const off = store.onChange((next) => seen.push(next));

    store.save({ observeAfter: false });
    assert.equal(seen.length, 0);

    store.save({ observeAfter: true });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].observeAfter, true);

    const snapshot = store.get();
    snapshot.cursor.visible = false;
    assert.equal(store.get().cursor.visible, true);

    off();
    store.save({ approval: "ask-every" });
    assert.equal(seen.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("sanitizeComputerUseSettings handles non-object inputs safely", () => {
  assert.deepEqual(sanitizeComputerUseSettings(null), DEFAULT_COMPUTER_USE_SETTINGS);
  assert.deepEqual(sanitizeComputerUseSettings([]), DEFAULT_COMPUTER_USE_SETTINGS);
});
