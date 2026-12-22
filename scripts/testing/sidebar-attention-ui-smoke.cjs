const { BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const captureApprovalWindow = require("./capture-approval-window.cjs");
const { pathToFileURL } = require("node:url");

module.exports = async function verifySidebarAttentionUi({ root, url, api, until }) {
  const captureOnly = process.argv.includes("--capture-only");
  const { mountPreview } = await import(pathToFileURL(join(root, "scripts/testing/preview-fixture.ts")).href);
  const bot = (await api("/api/bots", "POST", { name: "Sidebar attention fixture", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).body.bot;
  await api(`/api/bots/${bot.id}/messages`, "POST", { text: "Reply once, then stay idle" });
  await until(async () => (await api("/api/bots?messages=0")).body.bots.find((candidate) => candidate.id === bot.id)
    ?.tasks.find((task) => task.threadId === bot.threadId)?.unread === true);
  const preview = await mountPreview({ info: { url } }, {
    entry: "/scripts/testing/sidebar-attention-preview.tsx",
    route: "/__sidebar-attention-preview.html",
    title: "Isolated sidebar attention",
    logLevel: "silent",
  });
  const window = new BrowserWindow({ show: false, width: 900, height: 700 });
  const evaluate = (js) => window.webContents.executeJavaScript(js).catch((error) => { throw new Error(`${error.message}: ${js}`); });
  const evidence = join(root, ".omb-scratch/verify-evidence/sidebar-attention");
  mkdirSync(evidence, { recursive: true });
  const measure = (icons) => evaluate(`(() => {
    const sidebar = document.querySelector('[data-sidebar]');
    const bot = sidebar?.querySelector('[data-sidebar-bot-row="${bot.id}"]');
    if (!bot) return null;
    const panel = sidebar.querySelector('[data-testid="sidebar-attention-panel"]');
    const rows = panel?.querySelectorAll('[aria-label*="Sidebar attention fixture"]');
    const title = panel?.querySelector('h3');
    const dot = bot.nextElementSibling;
    if (${icons} ? !dot : !title || !rows?.length) return null;
    const rect = element => {
      const { left, right, width, height } = element.getBoundingClientRect();
      return { left, right, width, height };
    };
    return {
      sidebar: rect(sidebar), bot: rect(bot), overflow: document.documentElement.scrollWidth - innerWidth,
      panel: Boolean(panel),
      ...(${icons} ? { label: bot.getAttribute('aria-label'), dot: rect(dot) }
        : { title: title.textContent, list: rect(panel), heading: rect(title), clipped: title.scrollWidth > title.clientWidth,
            rows: rows.length, row: rect(rows[0]), label: rows[0].getAttribute('aria-label') }),
    };
  })()`);
  const results = {};
  try {
    for (const [density, width] of [["comfortable", 280], ["icons", 92]]) {
      const icons = density === "icons";
      await window.loadURL(`${preview.previewUrl}?density=${density}`);
      const size = await until(async () => {
        const bounds = await measure(icons);
        return bounds && Math.abs(bounds.sidebar.width - width) < 0.5 && bounds.bot.height > 0 && bounds;
      });
      writeFileSync(join(evidence, `${density}.png`), await captureApprovalWindow(window));
      results[density] = size;
      if (captureOnly) continue;
      assert.ok(size.sidebar.left >= 0 && size.overflow <= 0, JSON.stringify(size));
      const inside = box => assert.ok(box.left >= size.sidebar.left && box.right <= size.sidebar.right &&
        box.width > 0 && box.height > 0, JSON.stringify(size));
      inside(size.bot);
      assert.match(size.label, /Sidebar attention fixture/);
      if (icons) {
        assert.equal(size.panel, false);
        inside(size.dot);
        assert.equal(size.dot.width, 8);
        assert.equal(size.dot.height, 8);
      } else {
        assert.equal(size.rows, 1);
        assert.match(size.label, /Unread/i);
        assert.equal(size.title, "Active Threads");
        assert.equal(size.clipped, false);
        inside(size.list);
        inside(size.heading);
        inside(size.row);
        await evaluate("document.querySelector('[data-testid=sidebar-attention-panel] button[aria-label=Unpin]').click(); true");
        await until(() => evaluate("!document.querySelector('[data-testid=sidebar-attention-panel]')"));
      }
    }
    console.log(JSON.stringify({ captureOnly, ...results, evidence }));
  } finally {
    window.destroy();
    await preview.close();
  }
};
