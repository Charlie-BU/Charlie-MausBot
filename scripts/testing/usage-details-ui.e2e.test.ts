import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlOmb } from "../control-omb.ts";
import { agentBrowser, sessionEnv, UI_TOOLS_DIR, type UiHandle } from "./control-omb-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const enabled = process.env.OMB_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
if (!enabled) console.log("skipping usage details UI: set OMB_UI_E2E=1 to install the pinned browser");

(enabled ? it : it.skip)("renders separate cached input, uncached input and output after a real fixture turn", async () => {
  let child: ChildProcess | undefined;
  let info: { ui: string; url: string; botId: string; logPath: string } | undefined;
  try {
    let stdout = "", stderr = "";
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-omb.ts"), "ui", "launch"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", chunk => { stdout += String(chunk); });
    child.stderr!.on("data", chunk => { stderr += String(chunk); });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) return true;
      try { info = JSON.parse(stdout); return Boolean(info?.ui); } catch { return false; }
    }, { timeout: 600_000, interval: 250 }).toBe(true);
    if (!info) throw new Error(`UI launcher exited: ${stderr}`);
    const handle = info;
    const ui = (verb: string, ...args: string[]) => runControlOmb(["ui", verb, "--ui", handle.ui, ...args]) as Promise<Record<string, any>>;
    await ui("type", "--name", "Message Pepper", "--text", "Check the fixture usage");
    await ui("press", "--keys", "Enter");
    const settled = await ui("wait-settle", "--timeout", "60");
    await ui("type", "--name", "Message Pepper", "--text", "A draft that stays editable at every width");
    await ui("click", "--name", "More");
    const read = () => ui("eval", "--js", `(() => {
      const chip = document.querySelector('[data-testid="usage-chip"]');
      return { title: chip?.dataset.buiHint, text: chip?.textContent };
    })()`);
    await expect.poll(async () => (await read()).result?.title, { timeout: 15_000 }).toContain("Last message: 10 uncached input · 2 cached input · 5 output");
    const chip = (await read()).result;
    expect(chip.text).toContain("$0.01");
    expect(chip.title).not.toContain("17 read");
    expect(chip.title).not.toContain("15 new");
    // Header actions stay usable in the consolidated menu, including a
    // denied clipboard. Only this disposable browser's clipboard is stubbed.
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const rendered = (js: string) => expect.poll(() => evaluate(js), { timeout: 10_000 });
    await evaluate(`Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async () => { throw new Error('fixture denial'); } }); document.execCommand = () => false; true`);
    await ui("click", "--name", "Copy as Markdown");
    await rendered("document.querySelector('[role=menu][aria-label=More]:not([inert]) button[data-menu-key=copy] [role=status]')?.textContent").toBe("Couldn't copy. Use Download instead.");
    await evaluate(`Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async text => { window.copiedTranscript = text; } }); true`);
    await evaluate(`document.querySelector('[role=menu][aria-label=More]:not([inert]) button[data-menu-key=copy]').click(); true`);
    await rendered("document.querySelector('[role=menu][aria-label=More]:not([inert]) button[data-menu-key=copy] [role=status]')?.textContent").toBe("Copied");
    expect(await evaluate("window.copiedTranscript")).toContain("Check the fixture usage");
    await ui("press", "--keys", "Escape");
    await rendered("Boolean(document.querySelector('[role=menu][aria-label=More]'))").toBe(false);

    const browser = JSON.parse(readFileSync(handle.ui, "utf8")) as UiHandle;
    const resize = async (width: number) => {
      await agentBrowser(browser.binary, sessionEnv(browser), ["set", "viewport", String(width), "900"]);
      // A background headless tab can defer matchMedia change delivery until a frame is painted.
      await ui("screenshot", "--out", `${handle.logPath}.resize-${width}.png`);
      await rendered("innerWidth").toBe(width);
    };
    const geometry = [];
    const header = () => evaluate(`(() => {
      const button = document.querySelector('.v2-controls button[aria-label=More]');
      const identity = document.querySelector('.v2-identity'), chat = button?.closest("main");
      if (!button || !identity || !chat) return null;
      const r = button.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return { x, y, title: identity.getBoundingClientRect().top,
        ready: button.contains(document.elementFromPoint(x, y)) && Math.abs(innerWidth - chat.getBoundingClientRect().right) < 0.5
          && !document.querySelector('[data-sidebar]')?.getAnimations().some(a => a instanceof CSSTransition) };
    })()`);
    for (const width of [390, 800, 1100, 1600]) {
      await resize(width);
      // The drawer stays underneath the chat in its closed position.
      if (width < 768) await rendered(`(() => {
        const sidebar = document.querySelector('[data-sidebar]');
        return sidebar.inert && !!sidebar.closest('[data-bot-list-stage=closed]')
          && document.querySelector('main').getBoundingClientRect().left === 0
          && !sidebar.contains(document.elementFromPoint(20, 100));
      })()`).toBe(true);
      // Entering or leaving the narrow layout animates the sidebar across the header.
      await expect.poll(async () => (await header())?.ready, { timeout: 10_000 }).toBe(true);
      const before = await header();
      await ui("click", "--name", "More");
      await rendered("Boolean(document.querySelector('[role=menu][aria-label=More]:not([inert])'))").toBe(true);
      const after = await header();
      expect(after, `opening More at ${width} must leave the trigger and title in place`).toEqual(before);
      await rendered("document.documentElement.scrollWidth").toBeLessThanOrEqual(width);
      const layout = await evaluate(`(() => {
        const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
        return { viewport: innerWidth, scroll: document.documentElement.scrollWidth,
          menu: rect('[role=menu][aria-label=More]'), editor: rect('[data-composer-editor]'),
          row: rect('[data-composer-row]'), controls: rect('[data-composer-actions]'),
          wraps: getComputedStyle(document.querySelector('[data-composer-row]')).flexWrap === 'wrap' };
      })()`);
      const controls = await evaluate("document.querySelectorAll('.v2-controls button:not([role=menu] button)').length");
      expect(controls).toBeGreaterThan(0);
      expect(controls).toBeLessThan(6);
      expect(await evaluate("document.querySelector('[data-composer-editor] [role=textbox]').innerText")).toContain("A draft that stays editable at every width");
      expect(layout.scroll).toBeLessThanOrEqual(width);
      expect(layout.viewport).toBe(width);
      expect(layout.menu.left).toBeGreaterThanOrEqual(0);
      expect(layout.menu.right).toBeLessThanOrEqual(width);
      expect(layout.controls.width).toBeGreaterThan(0);
      // Simple mode keeps the editor and its controls on one row at every width.
      if (layout.wraps && layout.row.width < 480) {
        expect(layout.editor.width).toBeGreaterThanOrEqual(layout.row.width - 1);
        expect(layout.editor.bottom).toBeLessThanOrEqual(layout.controls.top);
      }
      geometry.push({ ...layout, before, after });
      await ui("screenshot", "--out", `${handle.logPath}.header-${width}.png`);
      await ui("press", "--keys", "Escape");
      await rendered("Boolean(document.querySelector('[role=menu][aria-label=More]'))").toBe(false);
      expect(await header()).toEqual(before);
    }
    await resize(1100);
    const density = await evaluate("localStorage.getItem('openmausbot.sidebarDensity')");
    const activate = async (selector: string) => {
      await rendered(`(() => {
        const button = document.querySelector(${JSON.stringify(selector)});
        if (!button) return false;
        button.focus();
        return document.activeElement === button;
      })()`).toBe(true);
      await ui("press", "--keys", "Enter");
    };
    const openMore = () => activate('.v2-controls button[aria-label="More"][aria-expanded="false"]');
    const openUsage = async () => {
      await openMore();
      await activate('[role="menu"][aria-label="More"] button[data-menu-key="usage"]');
    };
    await openUsage();
    await rendered("document.querySelector('[data-sidebar]').getBoundingClientRect().width").toBe(92);
    expect(await evaluate("localStorage.getItem('openmausbot.sidebarDensity')")).toBe(density);
    await rendered("Boolean(document.querySelector('[data-right-side-panel=bot-settings]'))").toBe(true);
    await rendered("Boolean(document.querySelector('[data-bot-settings-detail=usage]'))").toBe(true);
    await ui("screenshot", "--out", `${handle.logPath}.settings-1100.png`);
    await ui("press", "--keys", "Escape");
    await rendered("Boolean(document.querySelector('[data-right-side-panel=bot-settings]:not([inert]) [data-bot-settings-section=usage]')) && !document.querySelector('[data-bot-settings-detail=usage]')").toBe(true);
    await ui("press", "--keys", "Escape");
    await rendered("document.querySelector('[data-sidebar]').getBoundingClientRect().width").toBe(280);
    await openMore();
    await activate('[role="menu"][aria-label="More"] button[data-menu-key="inspector"]');
    await rendered("Boolean(document.querySelector('[aria-label=Inspector]'))").toBe(true);
    await openUsage();
    await rendered("document.querySelector('[data-right-side-panel=bot-settings]') && getComputedStyle(document.querySelector('[data-right-side-panel=bot-settings]')).position").toBe("absolute");
    expect(await evaluate("document.querySelector('main').getBoundingClientRect().width")).toBeGreaterThan(400);
    await ui("screenshot", "--out", `${handle.logPath}.two-panels-1100.png`);
    await resize(1600);
    await rendered(`(() => {
      const panel = document.querySelector('[data-right-side-panel=bot-settings]');
      return [innerWidth, getComputedStyle(panel).position, panel.getBoundingClientRect().left >= document.querySelector('main').getBoundingClientRect().right - 1];
    })()`).toEqual([1600, "static", true]);
    await ui("screenshot", "--out", `${handle.logPath}.two-panels-1600.png`);
    await ui("press", "--keys", "Escape");
    await rendered("Boolean(document.querySelector('[data-bot-settings-detail=usage]'))").toBe(false);
    await ui("press", "--keys", "Escape");
    await rendered("Boolean(document.querySelector('[data-right-side-panel=bot-settings]'))").toBe(false);
    expect(await evaluate("Boolean(document.querySelector('[aria-label=Inspector]:not([inert])'))")).toBe(true);
    const consoleResult = await ui("console");
    expect((consoleResult.messages ?? []).filter((row: { type?: string }) => row.type === "error")).toEqual([]);
    const evidence = handle.logPath + ".usage-details.json";
    writeFileSync(evidence, JSON.stringify({ url: handle.url, botId: handle.botId, settled, chip, geometry, consoleResult }, null, 2));
    console.log(`Usage details renderer evidence: ${evidence}`);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 });
  }
}, 660_000);
