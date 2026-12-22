// A person's theme in a real browser against a real server (temporary home): it paints the window live, Settings lists
// it, the reset keys and ?safe-look both get back to the default look. Runs where a Chromium and playwright-core are named:
//   OMB_UI_CHROMIUM=<chrome or headless shell> OMB_UI_PLAYWRIGHT_CORE=<playwright-core dir> OMB_UI_DIST=<vite build dir>
//   [OMB_UI_SHOTS=<folder for screenshots>] vitest run server/themes.ui.e2e.test.ts
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { WELCOME_VERSION } from "../electron/onboarding-record.mjs";
import { DESKTOP_NOTICES } from "../electron/desktop-prefs.mjs";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";

const { OMB_UI_CHROMIUM: chromiumPath, OMB_UI_PLAYWRIGHT_CORE: playwrightPath, OMB_UI_DIST: dist, OMB_UI_SHOTS: shots } = process.env;
const ready = Boolean(chromiumPath && playwrightPath && dist);

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let browser: any;

beforeAll(async () => {
  if (!ready) return;
  vi.spyOn(console, "log").mockImplementation(() => {});
  fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true }, [], undefined, dist);
  const { chromium } = createRequire(join(playwrightPath!, "package.json"))("playwright-core");
  browser = await chromium.launch({ executablePath: chromiumPath, headless: true, args: ["--use-mock-keychain"] });
  if (shots) mkdirSync(shots, { recursive: true });
}, 90_000);

afterAll(async () => {
  await browser?.close();
  await fixture?.close();
  vi.restoreAllMocks();
});

it.skipIf(!ready)("paints a theme live, lists it in Settings, and the reset keys and ?safe-look both get back", async () => {
  const url = fixture.info.url;
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json().catch(() => ({})) as any };
  };
  await api("PUT", "/api/config", { onboarding: { completedAt: new Date().toISOString(), version: WELCOME_VERSION } });
  await runControlOmb(["new-bot", "--name", "Scout", "--url", url]);
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, colorScheme: "light" });
  await page.addInitScript((ids: readonly string[]) => { for (const id of ids) localStorage.setItem(id, "1"); }, DESKTOP_NOTICES);
  const remote: string[] = [];
  const track = (request: { url(): string }) => { if (new URL(request.url()).origin !== url) remote.push(request.url()); };
  page.on("request", track);
  await page.goto(url);
  await page.locator("#launch").waitFor({ state: "detached" });
  await page.getByText("Scout", { exact: true }).first().waitFor();
  const skipTour = page.getByRole("button", { name: "Skip tour" });
  if (await skipTour.isVisible().catch(() => false)) await skipTour.click();

  const css = [
    '[data-look="chat"] { background-image: linear-gradient(120deg, rgb(11, 16, 32), rgb(60, 10, 70)); animation: glow 6s infinite alternate; }',
    '[data-look="composer"] { border-radius: 3px !important; outline: 2px solid rgb(255, 43, 214); }',
    "@keyframes glow { to { filter: hue-rotate(40deg); } }",
  ].join("\n");
  expect((await api("PUT", "/api/themes/leak", { theme: { name: "Leak", css: '[data-look="sidebar"] { background: url(https://example.com/a.png) }' } })).status).toBe(400);
  expect((await api("PUT", "/api/themes/neon", { theme: { name: "Neon", canvas: "#0b1020", accent: "#ff2bd6", css } })).status).toBe(200);
  // A light background under already-dark-mode text can briefly make a selected conversation unreadable.
  await page.evaluate(`(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      if (root.dataset.buiTheme !== "dark") return;
      observer.disconnect();
      requestAnimationFrame(() => {
        const selected = document.querySelector('[data-sidebar-bot-row][aria-current="page"]');
        window.firstSelectedColor = selected && getComputedStyle(selected).backgroundColor;
      });
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-bui-theme"] });
  })()`);
  expect((await api("PUT", "/api/themes/active", { id: "neon" })).status).toBe(200);

  const look = () => page.evaluate(`({
    app: getComputedStyle(document.documentElement).getPropertyValue("--color-app").trim(),
    theme: document.documentElement.dataset.theme ?? null,
    outline: getComputedStyle(document.querySelector('[data-look="composer"]')).outlineColor,
  })`);
  await expect.poll(look, { timeout: 15_000 }).toMatchObject({ app: "#0b1020", theme: "neon", outline: "rgb(255, 43, 214)" });
  await page.waitForFunction("Boolean(window.firstSelectedColor)");
  const settled = await page.evaluate(`(async () => {
    const selected = document.querySelector('[data-sidebar-bot-row][aria-current="page"]');
    await Promise.all(selected.getAnimations().filter(a => a.transitionProperty === "background-color").map(a => a.finished));
    return getComputedStyle(selected).backgroundColor;
  })()`);
  expect(await page.evaluate("window.firstSelectedColor")).toBe(settled);
  if (shots) await page.screenshot({ path: join(shots, "theme-live.png") });

  await page.locator("button:has([data-sidebar-account])").click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.locator('[data-settings-page="appearance"]').click();
  const themes = page.locator('[data-settings-block="custom-themes"]');
  await themes.getByText("Neon", { exact: true }).scrollIntoViewIfNeeded();
  await themes.getByText("In use", { exact: true }).waitFor();
  if (shots) await page.screenshot({ path: join(shots, "theme-settings.png") });

  await page.keyboard.press("Control+Alt+Shift+KeyR");
  await expect.poll(look, { timeout: 10_000 }).toMatchObject({ theme: null });
  await expect.poll(async () => (await api("GET", "/api/themes/active")).body.id, { timeout: 10_000 }).toBeNull();
  await themes.getByRole("button", { name: "Use", exact: true }).waitFor({ timeout: 10_000 });

  expect((await api("PUT", "/api/themes/active", { id: "neon" })).status).toBe(200);
  await expect.poll(look, { timeout: 15_000 }).toMatchObject({ theme: "neon" });
  const safe = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  safe.on("request", track);
  await safe.goto(`${url}/?safe-look`);
  await safe.locator("#launch").waitFor({ state: "detached" });
  await safe.getByText("Scout", { exact: true }).first().waitFor();
  expect(await safe.evaluate("document.documentElement.dataset.theme ?? null")).toBeNull();
  await safe.close();

  expect(remote).toEqual([]);
}, 120_000);
