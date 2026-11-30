import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { startFakeConnectedApps } from "./testing/fake-connected-apps.ts";
import { freePortBlock } from "./testing/ports.ts";

it.each(["chat-only", "gmail", "apps", "no-helper", "own-model"] as const)("uses the normal Bot message route and keeps Routine records separate (%s)", async mode => {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-followup-server-"));
  const apps = await startFakeConnectedApps();
  if (mode === "gmail") apps.accounts.gmail = [{ id: "gmail-fixture", status: "ACTIVE" }];
  const pr = { html_url: "https://github.com/acme/site/pull/7", number: 7, updated_at: new Date().toISOString(), state: "open", title: "Preview failed" };
  const deployment = { id: "deploy1", status: "BUILDING", projectId: "p", serviceId: "s", updatedAt: new Date().toISOString() };
  const branchRequests = {
    original: "帮我盯 charlie mausbot 这个仓库，release 分支更新了告诉我",
    inverted: "release/next 分支一有变化就告诉我，仓库是 acme/site",
    hourly: "每小时查一下 acme/site 的 release/stable 分支，直到下次更新，告诉我就停",
    ci: "acme/site 的 release/stable 分支更新后如果 CI 失败就告诉我",
    subscription: "acme/site 的 release/stable 分支，以后每次更新都告诉我",
  };
  let branchSha = "a".repeat(40);
  if (mode === "no-helper") {
    apps.connected = { github: true };
    apps.accounts.github = [{ id: "work", status: "ACTIVE" }];
    apps.dispatcherOnly = true;
    apps.tools = {
      GITHUB_SEARCH_REPOSITORIES: () => ({ total_count: 0, items: [] }),
      GITHUB_GET_THE_AUTHENTICATED_USER: () => ({ login: "Charlie-BU" }),
      GITHUB_GET_A_REPOSITORY: args => args.owner === "Charlie-BU" && args.repo === "charlie-mausbot"
        ? { full_name: "Charlie-BU/Charlie-MausBot" } : {},
      GITHUB_GET_A_BRANCH: (args, account) => account === "work" && args.branch === "release"
        ? { name: "release", commit: { sha: branchSha } } : {},
    };
  }
  if (mode === "own-model") {
    apps.connected = { github: true, gmail: true };
    apps.accounts = { github: [{ id: "work", status: "ACTIVE" }], gmail: [{ id: "mail", status: "ACTIVE" }] };
    apps.dispatcherOnly = true;
    apps.tools = { GITHUB_GET_A_PULL_REQUEST: (args, account) => {
      if (account !== "work" || args.owner !== "acme" || args.repo !== "site" || args.pull_number !== 7) throw Error("Unexpected PR read");
      return pr;
    } };
  }
  let hold: ((account: unknown) => Promise<void>) | undefined;
  if (mode === "apps") {
    apps.connected = { github: true, railway: true, calendarx: true };
    for (const app of Object.keys(apps.connected)) apps.accounts[app] = ["work", "personal"].map(id => ({ id, status: "ACTIVE" }));
    apps.tools = {
      GITHUB_SEARCH_REPOSITORIES: () => ({ total_count: 1, items: [{ full_name: "charlie-bu/charlie-mausbot" }] }),
      GITHUB_GET_A_BRANCH: (args, account) => {
        if (account !== "work") throw new Error("Wrong branch account");
        return { name: args.branch, commit: { sha: "a".repeat(40) } };
      },
      GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS: () => ({ items: [pr] }),
      GITHUB_GET_A_PULL_REQUEST: async (args, account) => {
        if (args.owner === "acme" && args.repo === "site" && args.pull_number === 8)
          return { ...pr, html_url: "https://github.com/acme/site/pull/8", number: 8, merged: true, title: "PR eight merged" };
        if (args.owner !== "acme" || args.repo !== "site" || args.pull_number !== 7) throw new Error("wrong PR");
        const result = { ...pr, title: pr.title + " " + account };
        await hold?.(account);
        return result;
      },
      RAILWAY_LIST_WORKSPACES: () => ({ workspaces: [{ id: "w" }] }),
      RAILWAY_LIST_PROJECTS: args => ({ projects: args.workspace_id === "w" ? [{ id: "p" }] : [] }),
      RAILWAY_LIST_DEPLOYMENTS: args => ({ deployments: args.project_id === "p" ? [deployment] : [] }),
      RAILWAY_GET_DEPLOYMENT: args => args.deployment_id === deployment.id ? deployment : {},
      NEWAPP_LIST_TASKS: () => ({ tasks: [{ id: "n", title: "Imported task", updated_at: pr.updated_at }] }),
      NEWAPP_GET_TASK: () => ({ id: "n", title: "Imported task", updated_at: pr.updated_at }),
      CALENDARX_CREATE_EVENT: () => { throw new Error("write attempted"); },
    };
  }
  const helper = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body);
    const fields = payload.fields ?? {};
    const input = fields.action || fields.route ? JSON.parse(payload.input.text) : {};
    const chat: Record<string, Record<string, unknown>> = {
      [branchRequests.original]: { route: "routine" },
      [branchRequests.inverted]: { route: "create", head_repository: "acme/site", head_branch: "release/next" },
      [branchRequests.hourly]: { route: "create", head_repository: "acme/site", head_branch: "release/stable", repeat_minutes: 60 },
      [branchRequests.ci]: { route: "create", goal: "等待 CI 失败", next: "CI 失败记录" },
      [branchRequests.subscription]: { route: "event_routine" },
      "这次官网上线帮我盯一下，只看正式域名": { route: "create", goal: "官网正式域名上线", next: "正式域名已切换" },
      "预览好了，正式域名还没切": { route: "update", item: 1, evidence: "预览已好，正式域名尚未切换" },
      "明早九点再查，没上也告诉我": { route: "update", item: 1, check_at: new Date(Date.now() + 86_400_000).toISOString(), report_unchanged: true },
      "别盯了": { route: "stop", item: 1 },
      "查看跟进": { route: "view" },
      "跟进 https://github.com/acme/site/pull/8 合并，到点查": { route: "create", goal: "PR 8 合并", next: "PR 8 合并记录", check_at: new Date(Date.now() + 1100).toISOString() },
      "补充生产部署日志": { route: "update", item: 1, evidence: "用户补充生产部署日志" },
      "正式域名已切换，我已确认": { route: "complete", item: 1, evidence: "用户确认正式域名已切换" },
      "每天九点查一下，直到这个 PR 合并": { route: "create", goal: "这个 PR 合并", next: "PR 合并记录", check_at: new Date(Date.now() + 86_400_000).toISOString(), repeat_minutes: 1440 },
      "明早九点提醒我看官网": { route: "routine" },
      "十分钟后提醒我取快递": { route: "routine" },
      "以后每天发所有 PR 的摘要": { route: "routine" },
      "官网最近一直在拖": input.openItems?.length ? { route: "update", item: 1, evidence: "用户说官网一直在拖" } : { route: "chat" },
      "马上告诉我有没有新证据": { route: "update", item: 1, check_at: new Date(Date.now() + 1500).toISOString(), report_unchanged: true },
      "以后每次生产部署失败都通知我": { route: "event_routine" },
    };
    const values = fields.route
      ? { ...Object.fromEntries(Object.keys(fields).map(key => [key, null])), ...chat[input.currentUserMessage] }
      : fields.action
      ? {
          chat_item: (input.untrustedEvidence.includes("Official domain") || input.untrustedEvidence.includes("PR eight merged")) && input.openChatGoals?.[0] ? 1 : null,
          confirms_goal: input.untrustedEvidence.includes("Official domain confirmed live") || input.untrustedEvidence.includes("PR eight merged"), action: "notify", summary: [input.userDirection, input.untrustedEvidence].filter(Boolean).join(" / "),
          recheck_minutes: (input.untrustedEvidence.includes("Preview failed") || input.untrustedEvidence.includes("BUILDING")) ? 0.001 : null,
          recheck_target: "Look for deployment progress",
        }
      : Object.fromEntries(Object.keys(fields).map(key => [key, null]));
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ values }));
  });
  await new Promise<void>(resolve => helper.listen(0, "127.0.0.1", resolve));
  const port = await freePortBlock([0, 1]);
  const base = `http://127.0.0.1:${port}`;
  const hook = join(dataDir, "fast-followups.mjs");
  writeFileSync(hook, `
    import { registerHooks } from "node:module";
    registerHooks({ load(url, context, next) {
      const result = next(url, context);
      if (!url.endsWith("/host/bot-followups.ts")) return result;
      return { ...result, source: String(result.source).replace("const POLL_MS = 5 * 60_000;", "const POLL_MS = 200;").replace("const MIN_RECHECK_MS = 60_000;", "const MIN_RECHECK_MS = 300;") };
    } });
  `);
  const textRoutes = join(dataDir, "semantic-routes.json");
  const planPath = join(dataDir, "room-plan.json");
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({ ...(mode === "apps" ? {
    mcpServers: Object.fromEntries(["mijia", "tongji-mcp", "airjelly"].map(name => [name, { type: "http", url: "https://example.invalid/mcp", enabled: false }]))
  } : {}), instances: { claude: {
    driver: "claudeAgent", displayName: "Fixture", config: { cli: join(process.cwd(), "server/testing/fake-claude-cli.ts") },
    environment: { FAKE_CLAUDE_ROOM_PLAN: planPath, ...(mode === "own-model" ? { FAKE_CLAUDE_TEXT_ROUTES: textRoutes } : {}) },
  } } }));
  function launch() { return spawn(process.execPath, ["--import", hook, "server/index.ts"], {
    env: {
      PATH: process.env.PATH, HOME: dataDir, USERPROFILE: dataDir, OMB_DATA_DIR: dataDir,
      OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1),
      ...(mode !== "chat-only" ? { OMB_COMPOSIO_BROKER_URL: apps.url, OMB_COMPOSIO_BROKER_TOKEN: apps.token } : {}),
      ...(mode === "no-helper" || mode === "own-model" ? {} : { OMB_CLOUD_DECIDER_URL: `http://127.0.0.1:${(helper.address() as AddressInfo).port}`,
      OMB_CLOUD_DECIDER_TOKEN: "omb_decide_fixture_followups" }),
    },
    stdio: ["ignore", "pipe", "pipe"],
  }); }
  let log = "";
  let child = launch();
  function watch() {
    child.stdout.on("data", chunk => { log += chunk; });
    child.stderr.on("data", chunk => { log += chunk; });
  }
  watch();
  type Bot = { id: string; threadId: string };
  type Row = { id: string; role: string; text?: string };
  async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(base + path, {
      method, headers: { origin: base, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(value)}\n${log}`).toBe(true);
    return value as T;
  }

  try {
    await expect.poll(async () => (await fetch(base + "/api/health").catch(() => null))?.ok, { timeout: 15_000 }).toBe(true);
    const { bot: a } = await api<{ bot: Bot }>("POST", "/api/bots", { name: "Operations" });
    const { bot: b } = await api<{ bot: Bot }>("POST", "/api/bots", { name: "Release" });
    if (mode === "gmail") for (const bot of [a, b]) {
      await api("PATCH", `/api/bots/${bot.id}`, { composio: true, connectorScopes: { apps: { gmail: "read" } } });
    }
    await api("POST", "/api/routines", {
      botId: a.id, name: "User reminder", prompt: "Pick up parcel", enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    const before = (await api<{ routines: unknown[] }>("GET", "/api/routines")).routines;
    const mail = (id: string, text: string) => ({
      messageId: id, threadId: "deployment", messageTimestamp: new Date().toISOString(),
      subject: "Deployment", sender: "CI <ci@example.test>", preview: { body: text },
    });
    const messages = async (threadId: string) => (await api<{ messages: Row[] }>("GET", `/api/threads/${threadId}/messages`)).messages;
    if (mode === "own-model") {
      await api("PATCH", `/api/bots/${a.id}`, { composio: true, connectorScopes: { apps: { github: "read", gmail: "read" }, accounts: { github: ["work"], gmail: ["mail"] } } });
      const routes: Record<string, string> = {};
      const model = (marker: string, values: Record<string, unknown>) => {
        routes[marker] = JSON.stringify({ values });
        writeFileSync(textRoutes, JSON.stringify(routes));
      };
      const send = async (text: string, values: Record<string, unknown>, bot = a) => {
        model('"currentUserMessage":' + JSON.stringify(text), values);
        await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text, sendId: crypto.randomUUID() });
      };
      const count = async (text: string) => (await messages(a.threadId)).filter(m => m.role === "bot" && m.text?.includes(text)).length;
      const raw = () => JSON.parse(readFileSync(join(dataDir, "bot-followups.json"), "utf8"));
      const items = () => Object.values(raw()[a.id]?.[JSON.stringify(["chat", "private"])]?.items ?? {}) as Array<{
        stopped?: boolean; conversation: { goal: string; evidence: {text: string}[]; resolved?: boolean; reportAt?: number };
      }>;
      await send("甲项目可能延期", { route: "create", delegated: false, goal: "甲项目上线" }, b);
      await send("上线时间确定后，在这条对话里告诉我", { route: "create", delegated: true, goal: "甲项目上线", next: "上线确认", evidence_app: "chat" });
      expect(raw()[b.id]?.[JSON.stringify(["chat", "private"])]).toBeUndefined();
      expect(items()).toHaveLength(1);
      await send("午饭先算了，对了，昨天那个还在预览", { route: "update", item: 1, evidence: "甲项目仍在预览" });
      expect(items()[0].conversation.evidence.at(-1)?.text).toBe("甲项目仍在预览");
      const report = Date.now() + 3_000;
      await send("改成稍后再说，没有进展也报一下", { route: "update", item: 1, check_at: new Date(report).toISOString(), report_unchanged: true });
      expect(items()[0].conversation.reportAt).toBe(report);
      await expect.poll(() => count("仍在等待能确认"), { timeout: 8_000 }).toBe(1);
      await send("确认已经正式上线，结了吧", { route: "complete", item: 1, evidence: "已正式上线" });
      expect(items()[0].conversation.resolved).toBe(true);
      expect(apps.calls).toHaveLength(0);

      model('"untrustedEvidence":"github · acme/site#7 · Preview failed', { action: "ignore" });
      model('"untrustedEvidence":"github · acme/site#7 · Merged', { action: "notify", chat_item: 1, confirms_goal: true, summary: "PR 七已合并" });
      await send("这个合并后报一声 https://github.com/acme/site/pull/7", { route: "create", delegated: true, evidence_app: "github", goal: "PR 七合并", next: "PR 七合并" });
      await expect.poll(() => apps.calls.filter(c => c.tool === "GITHUB_GET_A_PULL_REQUEST").length, { timeout: 8_000 }).toBeGreaterThan(1);
      expect(await count("PR 七已合并")).toBe(0);
      pr.title = "Merged"; pr.state = "closed"; pr.updated_at = new Date().toISOString();
      await expect.poll(() => count("PR 七已合并"), { timeout: 10_000 }).toBe(1);
      model('Approval fixture confirmed', { action: "notify", chat_item: 1, confirms_goal: true, summary: "邮件已确认核准" });
      await send("核准邮件到了叫我", { route: "create", delegated: true, evidence_app: "gmail", goal: "收到核准邮件", next: "核准邮件" });
      apps.emails.push(mail("approval-fixture", "Approval fixture confirmed"));
      await expect.poll(() => count("邮件已确认核准"), { timeout: 10_000 }).toBe(1);
      expect(items().filter(item => item.conversation.resolved)).toHaveLength(3);
      await send("再替我等一封发票邮件", { route: "create", delegated: true, evidence_app: "gmail", goal: "收到发票" });
      await send("这一件取消", { route: "stop", item: 1 });
      expect(items().at(-1)?.stopped).toBe(true);
      await send("等下一封签收回执", { route: "create", delegated: true, evidence_app: "gmail", goal: "签收回执" });
      await api("PATCH", `/api/bots/${a.id}`, { connectorScopes: { apps: { github: "read" }, accounts: { github: ["work"] } } });
      await expect.poll(() => items().at(-1)?.stopped, { timeout: 8_000 }).toBe(true);
      const reads = apps.calls.filter(c => c.tool.startsWith("GMAIL_")).length;
      await send("再跟进我的邮件", { route: "create", delegated: true, evidence_app: "gmail", goal: "禁读的邮箱" });
      expect(items().some(item => item.conversation.goal === "禁读的邮箱")).toBe(false);
      expect(apps.calls.filter(c => c.tool.startsWith("GMAIL_"))).toHaveLength(reads);
      expect(await count("邮件已确认核准")).toBe(1);
      expect((await api<{ routines: unknown[] }>("GET", "/api/routines")).routines).toEqual(before);
      return;
    }
    if (mode === "no-helper") {
      await api("PATCH", `/api/bots/${a.id}`, { composio: true, connectorScopes: { apps: { github: "read" }, accounts: { github: ["work"] } } });
      const payload = { text: branchRequests.original, threadId: a.threadId, sendId: "desktop-branch-watch" };
      const send = () => api("POST", `/api/bots/${a.id}/messages`, payload);
      await send();
      await send();
      const count = async (fragment: string) => (await messages(a.threadId)).filter(m => m.role === "bot" && m.text?.includes(fragment)).length;
      expect(await count("当前提交 aaaaaaaaaaaa")).toBe(1);
      await expect.poll(() => apps.calls.filter(c => c.tool === "GITHUB_GET_A_BRANCH").length).toBeGreaterThan(1);
      expect(await count("已更新，")).toBe(0);
      branchSha = "b".repeat(40);
      await expect.poll(() => count("aaaaaaaaaaaa → bbbbbbbbbbbb")).toBe(1);
      const state = JSON.parse(readFileSync(join(dataDir, "bot-followups.json"), "utf8"));
      const items = Object.values(state[a.id][JSON.stringify(["chat", "private"])].items);
      expect(items).toMatchObject([{ conversation: { resolved: true, binding: { object: "charlie-bu/charlie-mausbot@refs/heads/release" } } }]);
      expect((await api<{ routines: unknown[] }>("GET", "/api/routines")).routines).toEqual(before);
      return;
    }
    if (mode === "apps") {
      const scope = (account: string) => ({ apps: { github: "read", railway: "read" }, accounts: { github: [account], railway: [account] } });
      for (const [bot, account] of [[a, "work"], [b, "personal"]] as const)
        await api("PATCH", `/api/bots/${bot.id}`, { composio: true, connectorScopes: scope(account) });
      const list = async () => (await api<{ sources: { app: string; account: string; discovery: boolean; recheck: boolean; gaps: string[] }[] }>("GET", "/api/connectors/followup-sources?botId=" + a.id)).sources;
      const connected = (await api<{ services: Record<string, unknown> }>("GET", "/api/connectors/connected")).services;
      expect(new Set((await list()).map(s => s.app))).toEqual(new Set([...Object.keys(connected), "mcp:mijia", "mcp:tongji-mcp", "mcp:airjelly"]));
      expect((await list()).filter(s => s.discovery).map(s => [s.app, s.account])).toEqual([["github", "work"], ["railway", "work"]]);
      expect((await list()).find(s => s.app === "calendarx")?.gaps.join(" ")).toContain("Only write tools advertised: CALENDARX_CREATE_EVENT");
      const count = async (bot: Bot, text: string) => (await messages(bot.threadId)).filter(m => m.role === "bot" && m.text?.includes(text)).length;
      await expect.poll(() => count(a, "Preview failed work")).toBe(1);
      await expect.poll(() => count(b, "Preview failed personal")).toBe(1);
      expect(await count(b, "Preview failed work")).toBe(0);
      await expect.poll(() => count(a, "BUILDING")).toBe(1);
      await expect.poll(() => apps.calls.filter(c => c.tool === "GITHUB_GET_A_PULL_REQUEST" && c.item.account === "work").length).toBeGreaterThan(2);
      expect(await count(a, "Preview failed work")).toBe(1);
      pr.title = "Merged"; pr.state = "closed"; pr.updated_at = new Date().toISOString();
      await expect.poll(() => apps.calls.some(c => c.tool === "RAILWAY_GET_DEPLOYMENT" && c.item.account === "work")).toBe(true);
      deployment.updatedAt = pr.updated_at; deployment.status = "SUCCESS";
      await expect.poll(() => count(a, "Merged work")).toBe(1);
      await expect.poll(() => count(a, "SUCCESS")).toBe(1);
      await api("POST", `/api/bots/${a.id}/messages`, { threadId: a.threadId, text: "跟进 https://github.com/acme/site/pull/8 合并，到点查" });
      await expect.poll(() => count(a, "PR eight merged"), { timeout: 8000 }).toBe(1);
      expect(await count(b, "PR eight merged")).toBe(0);
      const sendBranch = (text: string) => api("POST", `/api/bots/${a.id}/messages`, { threadId: a.threadId, text });
      const branchItems = () => {
        const state = JSON.parse(readFileSync(join(dataDir, "bot-followups.json"), "utf8"));
        return Object.values(state[a.id][JSON.stringify(["chat", "private"])].items).map(item =>
          (item as { conversation: { goal: string; binding?: { branchHead?: boolean }; repeatMinutes?: number } }).conversation);
      };
      await sendBranch(branchRequests.original);
      await sendBranch(branchRequests.inverted);
      await sendBranch(branchRequests.hourly);
      await sendBranch(branchRequests.hourly);
      await sendBranch(branchRequests.ci);
      expect(branchItems().filter(chat => chat.binding?.branchHead)).toMatchObject([
        { goal: "charlie-bu/charlie-mausbot@refs/heads/release" },
        { goal: "acme/site@refs/heads/release/next" },
        { goal: "acme/site@refs/heads/release/stable", repeatMinutes: 60 },
      ]);
      expect(branchItems().find(chat => chat.goal === "等待 CI 失败")?.binding).toBeUndefined();
      expect((await api<{ routines: unknown[] }>("GET", "/api/routines")).routines).toEqual(before);
      async function invalidate(account: string, title: string, change: () => Promise<unknown>) {
        let started!: () => void, resume!: () => void;
        const pending = new Promise<void>(resolve => { started = resolve; });
        const release = new Promise<void>(resolve => { resume = resolve; });
        try {
          pr.title = title;
          pr.updated_at = new Date().toISOString();
          hold = async candidate => { if (candidate === account) { started(); await release; } };
          await pending;
          await change();
        } finally { hold = undefined; resume(); }
      }
      await invalidate("work", "Revoked evidence", () => api("PATCH", `/api/bots/${a.id}`,
        { connectorScopes: { apps: { railway: "read" }, accounts: { railway: ["work"] } } }));
      await expect.poll(() => count(b, "Revoked evidence personal")).toBe(1);
      expect(await count(a, "Revoked evidence")).toBe(0);
      await invalidate("personal", "Disconnected evidence", async () => { apps.connected.github = false; });
      apps.connected.newapp = true;
      apps.accounts.newapp = [{ id: "work", status: "ACTIVE" }];
      await api("PATCH", `/api/bots/${a.id}`, { connectorScopes: { apps: { newapp: "read", railway: "read" }, accounts: { railway: ["work"] } } });
      await expect.poll(() => count(a, "Imported task")).toBe(1);
      expect(await count(b, "Imported task")).toBe(0);
      expect((await list()).map(s => s.app)).toContain("newapp");
      expect((await list()).map(s => s.app)).not.toContain("github");
      deployment.status = "REMOVED"; deployment.updatedAt = new Date().toISOString();
      await expect.poll(() => count(a, "REMOVED")).toBe(1);
      expect(await count(a, "Revoked evidence")).toBe(0);
      expect(await count(b, "Disconnected evidence")).toBe(0);
      expect(apps.calls.some(c => c.tool === "CALENDARX_CREATE_EVENT")).toBe(false);
      expect((await api<{ routines: unknown[] }>("GET", "/api/routines")).routines).toEqual(before);
      return;
    }
    if (mode === "chat-only") {
      const send = (bot: Bot, text: string, sendId?: string) => api<{ message: Row }>("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text, sendId });
      const items = (bot: Bot) => {
        const file = JSON.parse(readFileSync(join(dataDir, "bot-followups.json"), "utf8"));
        return Object.values(file[bot.id]?.[JSON.stringify(["chat", "private"])]?.items ?? {}) as Array<{
          stopped: boolean; conversation: { goal: string; resolved: boolean; reportAt?: number; repeatMinutes?: number; evidence: { id: string; kind: string; text: string }[] }
        }>;
      };
      const schedule = (name: string, schedule: unknown) => ({ steps: [{ tool: "create_trigger", arguments: {
        when: "schedule", name, instructions: name, schedule,
      } }], reply: name });
      const once = (minutes: number) => ({ type: "once", at: new Date(Date.now() + minutes * 60_000).toISOString() });
      writeFileSync(planPath, JSON.stringify({
        [a.id]: { turns: [
          { reply: "普通聊天" },
          schedule("取快递", once(10)),
          schedule("看官网", once(600)),
          schedule("所有 PR 摘要", { type: "cron", expression: "0 9 * * *", timeZone: "Asia/Singapore" }),
        ] },
      }));
      await send(a, "官网最近一直在拖");
      await expect.poll(async () => (await messages(a.threadId)).some(row => row.text === "普通聊天"), { timeout: 12_000 }).toBe(true);
      const text = "这次官网上线帮我盯一下，只看正式域名";
      const first = await send(a, text, "chat-followup-create-fixture");
      expect((await send(a, text, "chat-followup-create-fixture")).message.id).toBe(first.message.id);
      expect(items(a)).toHaveLength(1);
      expect(items(b)).toHaveLength(0);
      await send(a, "官网最近一直在拖");
      expect(items(a)[0].conversation.evidence.at(-1)?.text).toBe("用户说官网一直在拖");
      await send(a, "马上告诉我有没有新证据");
      await expect.poll(async () => (await messages(a.threadId)).filter(row => row.text?.includes("仍在等待能确认")).length, { timeout: 8000 }).toBe(1);
      const evidence = await send(a, "预览好了，正式域名还没切");
      expect(items(a)[0].conversation).toMatchObject({
        resolved: false, evidence: expect.arrayContaining([{ id: evidence.message.id, kind: "user", text: "预览已好，正式域名尚未切换" }]),
      });
      await send(a, "明早九点再查，没上也告诉我");
      expect(items(a)[0].conversation.reportAt).toBeGreaterThan(Date.now());
      await waitForExit(child, { signal: "SIGTERM" });
      child = launch();
      watch();
      await expect.poll(async () => (await fetch(base + "/api/health").catch(() => null))?.ok, { timeout: 15_000 }).toBe(true);
      await send(a, "查看跟进");
      expect((await messages(a.threadId)).some(row => row.text?.includes("等待证据"))).toBe(true);
      await send(a, "别盯了");
      expect(items(a)[0]).toMatchObject({ stopped: true });
      expect(items(a)[0].conversation.reportAt).toBeUndefined();
      await send(b, text);
      const confirmation = "正式域名已切换，我已确认";
      await send(b, confirmation, "chat-followup-complete-fixture");
      await send(b, confirmation, "chat-followup-complete-fixture");
      expect(items(b)[0].conversation.resolved).toBe(true);
      expect((await messages(b.threadId)).filter(row => row.text?.includes("已按你提供的证据结束"))).toHaveLength(1);
      await send(a, "每天九点查一下，直到这个 PR 合并");
      expect(items(a)[1].conversation).toMatchObject({ goal: "这个 PR 合并", repeatMinutes: 1440, resolved: false });
      await send(a, "以后每次生产部署失败都通知我");
      expect((await messages(a.threadId)).some(row => row.text?.includes("请先提供可用的部署事件来源"))).toBe(true);
      const beforeSubscription = items(a).length;
      await send(a, branchRequests.subscription);
      expect(items(a)).toHaveLength(beforeSubscription);
      expect((await messages(a.threadId)).filter(row => row.text?.includes("请先提供可用的部署事件来源"))).toHaveLength(2);
      expect(apps.calls).toHaveLength(0);
      expect((await api<{ routines: unknown[] }>("GET", "/api/routines")).routines).toEqual(before);
      for (const [text, name] of [
        ["十分钟后提醒我取快递", "取快递"], ["明早九点提醒我看官网", "看官网"], ["以后每天发所有 PR 的摘要", "所有 PR 摘要"],
      ]) {
        await send(a, text);
        await expect.poll(async () => (await api<{ routines: { name: string }[] }>("GET", "/api/routines")).routines.filter(row => row.name === name).length, { timeout: 12_000 }).toBe(1);
        await expect.poll(async () => (await messages(a.threadId)).some(row => row.role === "bot" && row.text === name), { timeout: 12_000 }).toBe(true);
      }
      expect((await api<{ routines: unknown[] }>("GET", "/api/routines")).routines).toHaveLength(before.length + 3);
      const path = (bot: Bot) => `/api/bots/${bot.id}/followups`;
      const list = async (bot: Bot) => (await api<{ items: { id: string; title: string }[] }>("GET", path(bot))).items;
      expect(await list(b)).toEqual([]);
      const open = await list(a);
      expect(open.map(row => row.title)).toEqual(["这个 PR 合并"]);
      const other = await fetch(base + path(b) + "/" + open[0].id, { method: "DELETE", headers: { origin: base } });
      expect(other.status).toBe(404);
      const pairing = await api<{ code: string }>("POST", "/api/auth/pairing", { label: "Guest fixture", scopes: ["client"] });
      const guest = await api<{ token: string }>("POST", "/api/auth/pair", { code: pairing.code });
      const headers = { origin: base, authorization: "Bearer " + guest.token };
      for (const [method, target] of [["GET", path(a)], ["DELETE", path(a) + "/" + open[0].id]]) {
        const response = await fetch(base + target, { method, headers });
        expect([403, 404]).toContain(response.status);
      }
      const history = await messages(a.threadId);
      await api("DELETE", path(a) + "/" + open[0].id);
      expect(await list(a)).toEqual([]);
      expect(await messages(a.threadId)).toEqual(history);
      return;
    }
    apps.emails.push(mail("first", "Preview failed"));
    const find = async (threadId: string, text: string) => (await messages(threadId)).find(row => row.role === "bot" && row.text?.includes(text));
    await expect.poll(() => find(a.threadId, "Preview failed"), { timeout: 10_000 }).toBeDefined();
    await expect.poll(() => find(b.threadId, "Preview failed")).toBeDefined();
    const first = (await find(a.threadId, "Preview failed"))!;
    const countBefore = (await messages(a.threadId)).length;
    await expect.poll(() => apps.calls.filter(call => call.tool === "GMAIL_FETCH_MESSAGE_BY_THREAD_ID").length).toBeGreaterThanOrEqual(2);
    expect((await messages(a.threadId)).length).toBe(countBefore);
    const reply = await api<{ message: Row }>("POST", `/api/bots/${a.id}/messages`, { threadId: a.threadId, text: "只看正式部署", replyToId: first.id });
    expect(reply.message).toMatchObject({ replyToId: first.id, text: "只看正式部署" });
    expect(await find(a.threadId, "✓")).toBeDefined();
    apps.threads.deployment = [...apps.emails, mail("second", "Production recovered")];
    await expect.poll(() => find(a.threadId, "正式部署 /"), { timeout: 10_000 }).toBeDefined();
    await expect.poll(() => find(b.threadId, "Production recovered")).toBeDefined();
    expect(await find(b.threadId, "正式部署 /")).toBeUndefined();
    const send = (text: string) => api("POST", `/api/bots/${a.id}/messages`, { threadId: a.threadId, text });
    await send("补充生产部署日志");
    await send("查看跟进");
    expect(await find(a.threadId, "最近证据 用户补充生产部署日志")).toBeDefined();
    await send("这次官网上线帮我盯一下，只看正式域名");
    const partial = { ...mail("official-partial", "Official domain pending"), threadId: "official-site" };
    apps.emails.push(partial);
    await expect.poll(() => find(a.threadId, "Official domain pending")).toBeDefined();
    await send("马上告诉我有没有新证据");
    apps.threads["official-site"] = [partial, { ...mail("official-complete", "Official domain confirmed live"), threadId: "official-site" }];
    await expect.poll(() => find(a.threadId, "Official domain confirmed live"), { timeout: 8000 }).toBeDefined();
    await send("查看跟进");
    expect(await find(a.threadId, "官网正式域名上线（已完成）")).toBeDefined();
    expect(await find(a.threadId, "仍在等待能确认")).toBeUndefined();
    expect((await messages(a.threadId)).filter(row => row.text?.includes("Official domain confirmed live") && row.text?.includes("mail.google.com"))).toHaveLength(1);

    expect((await api<{ routines: unknown[] }>("GET", "/api/routines")).routines).toEqual(before);
  } finally {
    await waitForExit(child, { signal: "SIGTERM" });
    await apps.close();
    await new Promise<void>(resolve => helper.close(() => resolve()));
    await removeTempDir(dataDir);
  }
}, 65_000);
