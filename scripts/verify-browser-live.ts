// Actual browser + actual BrowserPanel, always in a disposable fixture HOME.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { launchVerificationServer, runControlOmb } from "./control-omb.ts";
import { startBrowserTestPage } from "./testing/browser-test-page.ts";
import { fixtureApi, mountPreview, parkUntilSignal, type MountedPreview } from "./testing/preview-fixture.ts";

const binaryPath = process.env.OMB_VERIFY_BROWSER_BINARY;
const executablePath = process.env.OMB_VERIFY_BROWSER_CHROME;
if (!binaryPath || !executablePath) throw new Error("Set OMB_VERIFY_BROWSER_BINARY and OMB_VERIFY_BROWSER_CHROME to explicit installed binaries.");
const fixture = await launchVerificationServer(process.env, undefined, undefined, { binaryPath, executablePath });
let ui: MountedPreview | undefined;
let page: Awaited<ReturnType<typeof startBrowserTestPage>> | undefined;
try {
  page = await startBrowserTestPage();
  const api = fixtureApi(fixture.info.url);
  await runControlOmb(["new-bot", "--name", "Pepper", "--url", fixture.info.url]);
  const { bots } = await api("GET", "/api/bots");
  await api("PUT", "/api/config", { features: { browser: true }, browserEngine: page.browserEngine });
  await api("PATCH", `/api/bots/${bots[0].id}`, { browser: true });
  ui = await mountPreview(fixture, {
    entry: "/scripts/testing/browser-preview.tsx", route: "/__browser-preview.html", title: "Isolated Browser Preview",
  });
  console.log(JSON.stringify({ ...fixture.info, botId: bots[0].id, previewUrl: ui.previewUrl, testPage: page.url }, null, 2));
  if (process.argv.includes("--recovery")) {
    const { verifyBrowserRecovery } = await import("./testing/browser-recovery-smoke.ts");
    await verifyBrowserRecovery({ binaryPath, executablePath, dataDir: fixture.info.dataDir,
      previewUrl: ui.previewUrl, testPage: page.url,
      screenshotPath: fixture.info.logPath.replace(/\.log$/, "-browser.png") });
  } else await parkUntilSignal();
} finally {
  page?.close();
  await ui?.close();
  // close --all is scoped to this fixture's HOME, never the operator's.
  await promisify(execFile)(binaryPath, ["close", "--all"], { env: { HOME: fixture.info.dataDir, USERPROFILE: fixture.info.dataDir, PATH: process.env.PATH }, timeout: 15_000 }).catch(() => {});
  await fixture.close();
}
