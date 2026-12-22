// Opt-in native acceptance. Called only by the disposable browser launcher.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { BrowserRuntime } from "../../server/browser-runtime.ts";

export async function verifyBrowserRecovery(input: {
  binaryPath: string; executablePath: string; dataDir: string; previewUrl: string; testPage: string;
  screenshotPath: string;
}) {
  const playwrightPath = process.env.OMB_VERIFY_PLAYWRIGHT;
  if (!playwrightPath) throw new Error("Set OMB_VERIFY_PLAYWRIGHT to an installed Playwright module for --recovery.");
  const { chromium } = await import(playwrightPath);
  const runtime = new BrowserRuntime();
  const session = `recovery-${randomUUID()}`;
  const env = {
    HOME: input.dataDir, USERPROFILE: input.dataDir, PATH: process.env.PATH,
    AGENT_BROWSER_SESSION: session, AGENT_BROWSER_HEADLESS: "1",
    AGENT_BROWSER_EXECUTABLE_PATH: input.executablePath, AGENT_BROWSER_NO_WEBMCP: "1",
  };
  const spec = { command: input.binaryPath, args: ["mcp", "--tools", "core", "--no-webmcp"], env };
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await runtime.agentRpc(session, spec, "tools/call", { name: `agent_browser_${name}`, arguments: args }) as { isError?: boolean };
    assert(!result.isError, JSON.stringify(result));
    return JSON.stringify(result);
  };
  const browser = await chromium.launch({ executablePath: input.executablePath, headless: true });
  try {
    await call("open", { url: input.testPage });
    await call("fill", { selector: "#name", text: "Preserved after idle" });
    await call("eval", { script: "window.fixtureIdentity = crypto.randomUUID(); window.fixtureIdentity" });
    const identity = await call("eval", { script: "window.fixtureIdentity" });
    // This wait is deliberately longer than the production 60-second timeout.
    const idle = delay(65_000);
    console.log("Native form filled; waiting across the production idle boundary while testing the real preview.");

    const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    await page.addInitScript(() => {
      const Original = window.EventSource;
      (window as any).fixtureSources = [];
      window.EventSource = class extends Original {
        constructor(url: string | URL, options?: EventSourceInit) {
          super(url, options);
          if (new URL(this.url).pathname.endsWith("/browser/live")) (window as any).fixtureSources.push(this);
        }
      };
    });
    const actions: Array<Record<string, unknown>> = [];
    page.on("request", (request: any) => {
      if (request.url().endsWith("/browser/action")) actions.push(request.postDataJSON());
    });
    const painted = () => page.waitForFunction(() => (document.querySelector<HTMLCanvasElement>("[data-browser-surface] canvas[width]")?.width ?? 0) > 0, undefined, { timeout: 30_000 });
    await page.goto(input.previewUrl);
    await painted();
    await page.getByRole("textbox", { name: "Browser address" }).fill(input.testPage);
    const action = async (type: string, trigger: () => Promise<void>) => {
      const [response] = await Promise.all([
        page.waitForResponse((reply: any) => reply.url().endsWith("/browser/action") && reply.request().postDataJSON()?.type === type),
        trigger(),
      ]);
      assert(response.ok(), `Browser ${type} returned ${response.status()}: ${await response.text()}`);
    };
    await action("navigate", () => page.getByRole("textbox", { name: "Browser address" }).press("Enter"));
    const commands = () => actions.filter((action) => action.type !== "ack" && action.type !== "resize").map((action) => action.type);
    assert.deepEqual(commands(), ["take", "navigate"]);
    const watching = page.locator('[data-pill="watching"]');
    const yours = page.locator('[data-pill="yours"]');
    const handBack = async () => {
      await action("release", () => yours.click());
      await watching.waitFor();
    };
    const reconnect = async (count: number) => {
      await page.evaluate(() => (window as any).fixtureSources.at(-1).dispatchEvent(new Event("error")));
      await page.waitForFunction((count: number) => {
        const streams: EventSource[] = (window as any).fixtureSources;
        return streams.length === count && streams.at(-2)?.readyState === EventSource.CLOSED && streams.at(-1)?.readyState === EventSource.OPEN;
      }, count);
      await painted();
      await page.waitForFunction((url: string) => document.querySelector<HTMLInputElement>('input[aria-label="Browser address"]')?.value === url, input.testPage);
    };
    await handBack();
    await reconnect(2);
    await watching.waitFor();
    assert.deepEqual(commands(), ["take", "navigate", "release"]);
    console.log("PASS: real native preview reconnects automatically, retaining the page without replaying navigation or taking control.");
    await action("take", () => watching.click());
    await yours.waitFor();
    await reconnect(3);
    await yours.waitFor();
    assert.deepEqual(commands(), ["take", "navigate", "release", "take"]);
    await handBack();
    console.log("PASS: a held view reconnects without issuing a second take and can still hand control back.");
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    }
    await page.screenshot({ path: input.screenshotPath });
    console.log(`Preview screenshot: ${input.screenshotPath}`);
    await idle;
    assert.deepEqual(commands(), ["take", "navigate", "release", "take", "release"]);
    assert.equal(await call("eval", { script: "window.fixtureIdentity" }), identity);
    assert.match(await call("snapshot", {}), /Preserved after idle/);
    await call("click", { selector: "#greeting button" });
    assert.match(await call("get_text", { selector: "#result" }), /Hello, Preserved after idle/);
    console.log("PASS: the same live document and unsaved form survive 65 seconds idle; the next agent tool call completes.");
  } finally {
    await browser.close();
    try { await promisify(execFile)(input.binaryPath, ["close"], { env, timeout: 15_000 }); }
    finally { await runtime.closeAll(); }
  }
}
