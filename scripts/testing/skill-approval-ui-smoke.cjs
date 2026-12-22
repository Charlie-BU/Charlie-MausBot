const { BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { mkdirSync, writeFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const captureApprovalWindow = require("./capture-approval-window.cjs");
const { pathToFileURL } = require("node:url");
const { randomBytes, randomUUID } = require("node:crypto");

async function ownerHeaders(root, request, restart) {
  const { cloudPairingSignature } = await import(pathToFileURL(join(root, "server/cloud-home.ts")).href);
  const host = "omb-t-0123456789ab.fly.dev";
  const secret = randomBytes(32).toString("base64url");
  await restart({ OMB_CLOUD_ROLE: "home", OMB_CLOUD_MACHINE_ID: randomUUID(), OMB_CLOUD_ADMIN_URL: "https://cloud.example.test",
    OMB_CLOUD_BOOTSTRAP_SECRET: secret, OMB_PUBLIC_URL: `https://${host}` });
  const edge = { host, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" };
  const timestamp = String(Math.floor(Date.now() / 1000)), nonce = randomBytes(16).toString("base64url");
  const body = { label: "OpenMausBot app (Cloud)", ttlSeconds: 300 };
  const pair = await request("/api/cloud/pairing", "POST", body, { ...edge, "x-omb-cloud-timestamp": timestamp,
    "x-omb-cloud-nonce": nonce, "x-omb-cloud-signature": `v1=${cloudPairingSignature(secret, timestamp, nonce, JSON.stringify(body))}` });
  assert.ok(pair.body.code, `Cloud pairing returned ${pair.status}`);
  const headers = { ...edge, origin: `https://${host}` };
  const owner = await request("/api/auth/pair", "POST", { code: pair.body.code }, headers);
  assert.ok(owner.body.token, `Owner pairing returned ${owner.status}`);
  return { ...headers, authorization: `Bearer ${owner.body.token}` };
}

module.exports = async function verifySkillApprovalUi({ root, home, url, api: request, until, capability, restart }) {
  const { mountPreview } = await import(pathToFileURL(join(root, "scripts/testing/preview-fixture.ts")).href);
  let proxyHeaders;
  const api = (path, method, body) => request(path, method, body, proxyHeaders);
  const bot = (await api("/api/bots", "POST", { name: "Sprout fixture", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).body.bot;
  const savedThreadId = bot.threadId;
  const readBot = async () => (await api("/api/bots")).body.bots.find(candidate => candidate.id === bot.id);
  const send = async (threadId, text) => {
    assert.equal((await api(`/api/bots/${bot.id}/messages`, "POST", { threadId, text })).status, 202);
    await until(async () => !(await readBot()).busy);
  };
  await send(savedThreadId, "Keep this conversation");
  const kept = (await readBot()).messages;
  const keptMessageIds = kept.map(message => message.id);
  const keptReplyId = kept.find(message => message.role === "bot" && message.text === "hello from fake claude")?.id;
  assert.ok(keptReplyId);
  const code = (await api("/api/auth/pairing", "POST", { label: "Guest", scopes: ["client"] })).body.code;
  const guest = (await api("/api/auth/pair", "POST", { code })).body.token;
  assert.ok(guest);
  const guestHeaders = { authorization: `Bearer ${guest}` };
  const pendingTask = (await request(`/api/bots/${bot.id}/tasks`, "POST", { title: "Pending skill" }, guestHeaders)).body.task;
  assert.equal((await request(`/api/bots/${bot.id}/messages`, "POST", { threadId: pendingTask.threadId, text: "Pending skill" }, guestHeaders)).status, 202);
  await until(async () => !(await readBot()).busy);
  proxyHeaders = await ownerHeaders(root, request, restart);
  const stage = async () => {
    const minted = await capability(bot.id, pendingTask.threadId);
    assert.equal(minted.status, 201);
    const result = await request("/api/internal/skills/stage", "POST", {
      fromBotId: bot.id, fromThreadId: pendingTask.threadId, action: "create", source: "conversation",
      skill_md: "---\nname: fixture-review\ndescription: Review the fixture checklist.\n---\n\n# Fixture review\n\nRead the synthetic checklist and report what passed.\n",
    }, { authorization: `Bearer ${minted.body.token}` });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(result.body.state, "pending");
    const messages = (await api(`/api/threads/${pendingTask.threadId}/messages`)).body.messages;
    const card = messages.find(message => message.card?.skillRequest?.stagedId === result.body.stagedId);
    assert.ok(card);
    return card;
  };
  const first = await stage();
  const preview = await mountPreview({ info: { url } }, {
    entry: "/scripts/testing/skill-approval-preview.tsx", route: "/__skill-approval.html", title: "Isolated skill approvals", logLevel: "silent", proxyHeaders,
  });
  const windows = [0, 1].map(() => new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { contextIsolation: true, sandbox: true } }));
  const evaluate = (window, js) => window.webContents.executeJavaScript(js);
  const pending = window => evaluate(window, "document.querySelector('[aria-label=\"Pending skill confirmation\"]') !== null");
  const click = (window, label) => evaluate(window, `(() => {
    const button = [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent.trim()) === ${JSON.stringify(label)});
    if (!button || button.disabled) throw new Error('Missing enabled button: ' + ${JSON.stringify(label)});
    button.click(); return true;
  })()`);
  const state = window => evaluate(window, "({ ...JSON.parse(document.querySelector('#fixture-state').textContent), messageIds: [...document.querySelectorAll('[data-mid]')].map(node => node.dataset.mid) })");
  const row = `document.querySelector('[data-sidebar-thread-row="${pendingTask.threadId}"]')`;
  const editor = "document.querySelector('[data-tour=composer] [contenteditable=true]')";
  const evidence = join(root, ".omb-scratch/verify-evidence/skill-approval");
  mkdirSync(evidence, { recursive: true });
  try {
    for (const window of windows) await window.loadURL(`${preview.previewUrl}?bot=${bot.id}`);
    for (const window of windows) await until(async () => {
      const current = await state(window);
      return current.threadId === savedThreadId && !current.pending && current.messageIds.includes(keptReplyId);
    });
    for (const window of windows) {
      await until(() => evaluate(window, `Boolean(${row})`));
      await evaluate(window, `${row}.click(); true`);
      await until(() => pending(window));
    }
    writeFileSync(join(evidence, "pending.png"), await captureApprovalWindow(windows[0]));
    await click(windows[0], "Deny");
    for (const window of windows) await until(async () => !await pending(window));
    assert.equal((await api(`/api/threads/${pendingTask.threadId}/messages`)).body.messages.find(message => message.id === first.id).card.answered, "deny");

    // A missing stage must also remain dismissible; no reviewed code is run.
    await stage();
    await until(() => pending(windows[0]));
    writeFileSync(join(home, "skill-state", bot.id, "staged.json"), JSON.stringify({ writes: {} }));
    await click(windows[0], "Deny");
    for (const window of windows) await until(async () => !await pending(window));

    // Reusing the name proves Deny did not leave an invisible reservation.
    const deletedCard = await stage();
    for (const window of windows) await until(() => pending(window));
    await evaluate(windows[0], `${row}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 50 })); true`);
    for (const scope of ["[data-thread-overlay]", "[role=alertdialog]"]) {
      const remove = `[...document.querySelectorAll('${scope} button')].find(b => b.textContent.trim() === 'Delete thread' && !b.disabled)`;
      await until(() => evaluate(windows[0], `Boolean(${remove})`));
      await evaluate(windows[0], `${remove}.click(); true`);
    }
    await until(async () => !(await readBot()).tasks.some(task => task.threadId === pendingTask.threadId));
    // The second client receives only SSE, not the DELETE response.
    for (const window of windows) {
      await until(async () => (await state(window)).threadId === savedThreadId && !await pending(window));
      await until(async () => (await state(window)).messageIds.includes(keptReplyId));
      assert.equal((await state(window)).messageIds.includes(deletedCard.id), false);
      assert.equal(await evaluate(window, `${editor}?.isContentEditable`), true);
    }
    assert.deepEqual(JSON.parse(readFileSync(join(home, "skill-state", bot.id, "staged.json"), "utf8")).writes, {});
    assert.deepEqual((await readBot()).messages.map(message => message.id), keptMessageIds);
    await evaluate(windows[0], `${editor}.focus(); true`);
    await windows[0].webContents.insertText("Still here after deleting the skill thread");
    await until(() => evaluate(windows[0], "!!document.querySelector('button[aria-label=\"Send message\"]:not(:disabled)')"));
    await click(windows[0], "Send message");
    await until(async () => (await readBot()).messages.some(message => message.role === "user" && message.text === "Still here after deleting the skill thread"));
    const reply = await until(async () => {
      const current = await readBot();
      return !current.busy && current.messages.find(message => !keptMessageIds.includes(message.id) && message.role === "bot" && message.kind === "text" && message.text === "hello from fake claude");
    });
    for (const window of windows) await until(async () => (await state(window)).messageIds.includes(reply.id));
    writeFileSync(join(evidence, "after-delete.png"), await captureApprovalWindow(windows[0]));
    const result = { deny: true, missingStageDeny: true, activeThreadDeletion: true, secondClient: true, savedConversationIntact: true, sentAfterDeletion: true, botRetained: true };
    writeFileSync(join(evidence, "results.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, evidence }));
  } catch (error) {
    writeFileSync(join(evidence, "failure.json"), JSON.stringify({ bot: await readBot(), ui: await state(windows[0]) }, null, 2));
    writeFileSync(join(evidence, "failure.png"), await captureApprovalWindow(windows[0]));
    throw error;
  } finally {
    for (const window of windows) window.destroy();
    await preview.close();
  }
};
