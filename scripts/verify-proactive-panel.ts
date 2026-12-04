import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProactiveV2, proactiveWatchKey } from "../server/host/proactive-v2.ts";
import { launchVerificationServer, runControlOmb } from "./control-omb.ts";
import { mountPreview, type MountedPreview } from "./testing/preview-fixture.ts";

const playwrightModule = process.env.OMB_VERIFY_PLAYWRIGHT;
if (!playwrightModule) throw new Error("Set OMB_VERIFY_PLAYWRIGHT to your installed Playwright module.");
const { chromium } = await import(playwrightModule);
const fixture = await launchVerificationServer();
const evidence = mkdtempSync(join(tmpdir(), "proactive-panel-"));
let preview: MountedPreview | undefined;
try {
  for (const name of ["Test Atlas", "Test Juniper"]) await runControlOmb(["new-bot", "--name", name, "--url", fixture.info.url]);
  const { bots } = await fetch(fixture.info.url + "/api/bots").then(r => r.json()) as { bots: { id: string; threadId: string; name: string }[] };
  const atlas = bots.find(bot => bot.name === "Test Atlas")!, juniper = bots.find(bot => bot.name === "Test Juniper")!;
  const engine = createProactiveV2({ dataDir: fixture.info.dataDir, botIds: () => bots.map(bot => bot.id), deliver: () => false });
  const watch = { source: "gmail" as const, query: "booking receipt" };
  let id: string;
  try {
    const matter = engine.apply(atlas.id, atlas.threadId, {
      eventId: "booking", title: "December trip", summary: "Flight time corrected", reason: "The carrier changed the departure time.",
      draft: "Revised itinerary\nPack passport", wakes: [{ key: "bag", at: Date.now() + 3_600_000, text: "Pack tonight" }],
      watches: [watch], evidence: [{ source: "Booking receipt", id: "ticket", text: "06:55 from Beijing T2", url: "https://example.invalid/receipt" }],
    });
    id = matter.id;
    engine.recordCheck(atlas.id, id, proactiveWatchKey(watch), { at: Date.now(), status: "unavailable", detail: "Mail provider offline", retryAt: Date.now() + 600_000 });
  } finally { engine.stop(); }
  const once = "Hidden one-time task", recurring = "Shown repeat task";
  for (const [name, schedule] of [[once, { type: "once", at: Date.now() + 7_200_000 }], [recurring, { type: "daily", time: "09:00", weekdays: [1] }]]) {
    const res = await fetch(fixture.info.url + "/api/routines", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ botId: atlas.id, name, prompt: "Check the itinerary.", enabled: false, schedule }) });
    assert.ok(res.ok, await res.text());
  }
  preview = await mountPreview(fixture, { entry: "/src/testing/bot-settings.tsx", route: "/__followup-panel.html", title: "Follow-up acceptance" });
  const browser = await chromium.launch({ executablePath: process.env.AGENT_BROWSER_EXECUTABLE_PATH, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(preview.previewUrl);
    await page.getByRole("button", { name: /\d+: Test Atlas/ }).click();
    await page.getByRole("button", { name: "Open settings", exact: true }).click();
    const section = (name: string) => page.locator(`[data-bot-settings-section="${name}"]`);
    await section("routines").getByRole("button", { name: "Routines", exact: true }).click();
    await section("routines").getByText(recurring, { exact: true }).waitFor();
    assert.equal(await section("routines").getByText(once, { exact: true }).count(), 0);

    await section("followups").getByRole("button", { name: "Follow-ups" }).click();
    const row = section("followups").locator("details").filter({ has: page.locator("summary", { hasText: "December trip" }) });
    await row.locator("summary").click();
    await row.getByRole("heading", { name: "Current draft" }).waitFor();
    const text = await row.innerText();
    for (const part of ["06:55 from Beijing T2", "Revised itinerary\nPack passport", "Pack tonight", "Mail provider offline", "The carrier changed"]) assert.ok(text.includes(part), text);
    assert.equal(await row.getByRole("link", { name: "Booking receipt" }).getAttribute("href"), "https://example.invalid/receipt");
    const panel = page.getByRole("dialog", { name: "Test Atlas" });
    await panel.screenshot({ path: join(evidence, "desktop-dark.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.dataset.skin = "daylight"; });
    assert.ok(await panel.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1));
    await panel.screenshot({ path: join(evidence, "mobile-light.png") });

    await row.getByRole("button", { name: "Stop following" }).click();
    await row.locator("summary").getByText("Stopped", { exact: false }).waitFor();
    const list = async (botId: string) => (await fetch(`${fixture.info.url}/api/bots/${botId}/followups`).then(r => r.json())).matters;
    assert.equal((await list(atlas.id)).find((item: { id: string }) => item.id === id).status, "stopped");
    assert.deepEqual(await list(juniper.id), []);

    await panel.locator("[data-side-panel-close]").click();
    await page.getByRole("button", { name: /\d+: Test Juniper/ }).click();
    await page.getByRole("button", { name: "Open settings", exact: true }).click();
    const nav = section("followups").getByRole("button", { name: "Follow-ups" });
    if (await nav.getAttribute("aria-expanded") !== "true") await nav.click();
    await section("followups").getByText("No follow-ups yet.", { exact: false }).waitFor();
    assert.equal(await section("followups").getByText("December trip", { exact: false }).count(), 0);
    console.log(JSON.stringify({ passed: true, evidence, serverLog: fixture.info.logPath }));
  } finally { await browser.close(); }
} finally { await preview?.close(); await fixture.close(); }
