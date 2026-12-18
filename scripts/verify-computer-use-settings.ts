import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launchVerificationServer, type VerificationServer } from "./control-omb.ts";
import { openHeadlessChrome, type HeadlessPage } from "./testing/headless-chrome.ts";
import { mountPreview, type MountedPreview } from "./testing/preview-fixture.ts";

const at = process.argv.indexOf("--shots");
const shotsArg = at === -1 ? "" : process.argv[at + 1] ?? "";
if (!shotsArg || shotsArg.startsWith("--")) throw new Error("--shots <dir> is required");
const shots = resolve(shotsArg);

const SHOTS = [
  { name: "computer-use-midnight.png", query: "skin=midnight&state=missing", width: 1280, height: 900, dark: true },
  { name: "computer-use-daylight.png", query: "skin=daylight&state=ready", width: 1280, height: 900, dark: false },
  { name: "computer-use-narrow.png", query: "skin=daylight&state=missing", width: 600, height: 1000, dark: false },
];

async function shoot(
  chrome: HeadlessPage,
  url: string,
  readySelector: string,
  file: string,
  { width, height, dark }: { width: number; height: number; dark: boolean },
) {
  await chrome.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  await chrome.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }],
  });
  await chrome.send("Page.navigate", { url });
  await chrome.until(`document.querySelector(${JSON.stringify(readySelector)})`);
  await delay(900);
  writeFileSync(file, await chrome.capture());
}

mkdirSync(shots, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "omb-cu-chrome-"));
let chrome: HeadlessPage | undefined;
let fixture: VerificationServer | undefined;
let ui: MountedPreview | undefined;
try {
  chrome = await openHeadlessChrome(profile);
  fixture = await launchVerificationServer();
  ui = await mountPreview(fixture, {
    entry: "/scripts/testing/computer-use-preview.tsx",
    route: "/__computer-use.html",
    title: "Isolated Computer use settings",
    logLevel: "warn",
  });
  const ready = '[data-settings-page-body="computer-use"] [data-cu-primary-action]';
  for (const shot of SHOTS) {
    const file = join(shots, shot.name);
    await shoot(chrome, `${ui.previewUrl}?${shot.query}`, ready, file, shot);
    const check = (await chrome.evaluate(`(() => {
      const body = document.querySelector('[data-settings-page-body="computer-use"]');
      if (!body) return { primaryCount: -1, hasWorkspaceWord: true };
      const primaries = [...body.querySelectorAll('.ui-button-primary, .bui-btn-primary')].filter((el) => !el.closest('[data-sharing-panel]'));
      return {
        primaryCount: primaries.length,
        hasWorkspaceWord: /\\bworkspaces?\\b/i.test(body.innerText),
      };
    })()`)) as { primaryCount: number; hasWorkspaceWord: boolean };
    if (check.primaryCount < 0 || check.primaryCount > 1) {
      throw new Error(`${shot.name}: expected <= 1 primary button outside lending panel, got ${check.primaryCount}`);
    }
    if (check.hasWorkspaceWord) {
      throw new Error(`${shot.name}: page contains retired word "workspace"`);
    }
    console.log(file, JSON.stringify(check));
  }

  const lowerFile = join(shots, "computer-use-lower.png");
  await shoot(chrome, `${ui.previewUrl}?skin=daylight&state=ready`, ready, lowerFile, {
    width: 1280,
    height: 1100,
    dark: false,
  });
  await chrome.evaluate(`(() => {
    const btn = document.querySelector('[data-settings-disclosure="lend-srv-1"] button');
    if (btn) btn.click();
    const scroller = document.querySelector('[data-settings-scroll]');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  })()`);
  await delay(600);
  await chrome.evaluate(`(() => {
    const scroller = document.querySelector('[data-settings-scroll]');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  })()`);
  await delay(300);
  writeFileSync(lowerFile, await chrome.capture());
  console.log(lowerFile);
} finally {
  chrome?.close();
  await ui?.close();
  await fixture?.close();
  await delay(500);
  rmSync(profile, { recursive: true, force: true });
}
