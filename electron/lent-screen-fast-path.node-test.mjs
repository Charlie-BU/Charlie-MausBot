import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createComputerSharing } from "./computer-sharing.mjs";
import { SCREEN_LOCKED } from "./lent-screen-failures.mjs";
import { SharedComputers } from "../server/shared-computers.ts";
import { lentScreenResult } from "../server/lent-screen-guidance.ts";

async function scratch(t) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "omb-lent-fast-path-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function fakeDriver(dir) {
  const log = path.join(dir, "driver-calls.jsonl");
  const script = path.join(dir, "driver.mjs");
  await writeFile(script, `
import readline from "node:readline";
import fs from "node:fs";
let snap = 0;
const windows = {
  Notes: [{ window_id: 101, pid: 50, app_name: "Notes", title: "Plan", is_on_screen: true }],
  Finder: [
    { window_id: 201, pid: 60, app_name: "Finder", title: "Desktop", is_on_screen: true },
    { window_id: 202, pid: 60, app_name: "Finder", title: "Downloads", is_on_screen: true },
  ],
};
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (!m.id) return;
  if (m.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "cua-driver", version: "0.45.4" } } }) + "\\n");
    return;
  }
  if (m.method === "tools/list") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { tools: [
      { name: "list_windows", inputSchema: { type: "object", properties: { app: { type: "string" }, pid: { type: "integer" } } } },
      { name: "get_window_state", inputSchema: { type: "object", properties: { pid: { type: "integer" }, window_id: { type: "integer" }, since: { type: "string" }, include_screenshot: { type: "boolean" } }, required: ["pid", "window_id"] } },
      { name: "click", inputSchema: { type: "object", properties: { pid: { type: "integer" }, window_id: { type: "integer" }, element_token: { type: "string" } } } },
    ] } }) + "\\n");
    return;
  }
  const { name, arguments: args } = m.params;
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ name, arguments: args }) + "\\n");
  let result;
  if (name === "start_session") {
    result = { content: [{ type: "text", text: "started" }] };
  } else if (name === "list_windows") {
    result = { content: [], structuredContent: { windows: windows[args.app] ?? [] } };
  } else if (name === "get_window_state") {
    if (args.window_id === 999 && args.since === "latest") process.exit(1);
    const id = "s" + (++snap);
    const diff = args.since === "latest";
    result = {
      content: [{ type: "text", text: diff ? "~ [1] Button Done" : "[1] Button Save" }],
      structuredContent: { snapshot_id: id, pid: args.pid, window_id: args.window_id },
    };
  } else if (name === "click") {
    result = args.element_token === "bad"
      ? { isError: true, content: [{ type: "text", text: "stale_element_token" }] }
      : { content: [{ type: "text", text: "clicked" }], structuredContent: { ok: true } };
  } else {
    result = { content: [{ type: "text", text: "ok" }] };
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\\n");
});
`);
  return {
    connection: { mcpCommand: process.execPath, mcpArgs: [script], mcpEnv: {} },
    calls: async () => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean).map(line => JSON.parse(line)),
  };
}

async function setupBridge(t, dir, { screenLocked = () => false } = {}) {
  const broker = new SharedComputers(() => true);
  t.after(() => broker.close());
  const sessionId = randomUUID();
  const environmentId = randomUUID();
  const person = "person-1";
  const env = { id: "cloud-1", name: "Test Cloud", origin: "https://cloud.fixture.test" };
  let polls = 0;
  let jobsDispatched = 0;
  const json = (value, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    body: (async function* () { yield Buffer.from(JSON.stringify(value)); })(),
  });
  const fetchImpl = async (url, init) => {
    const route = new URL(url).pathname;
    if (route === "/api/auth/session") return json({ kind: "session", id: sessionId });
    if (route === "/.well-known/openmausbot/environment") return json({ environmentId, capabilities: { sharedComputers: true } });
    const body = init?.body ? JSON.parse(init.body) : {};
    const secret = init?.headers?.["x-omb-computer-secret"] ?? "";
    if (route === "/api/shared-computers/connect") {
      broker.register(body, { session: sessionId, person }, secret);
      return json({});
    }
    const match = /^\/api\/shared-computers\/([^/]+)\/(poll|lease|result|disconnect)$/.exec(route);
    if (!match) throw new Error(`unexpected route ${route}`);
    const [, id, action] = match;
    if (action === "poll") {
      polls += 1;
      const job = await broker.poll(id, sessionId, secret, init?.signal, person);
      if (job) jobsDispatched += 1;
      return json({ job });
    }
    if (action === "lease") return json({ active: broker.liveJob(id, sessionId, secret, body.jobId) });
    if (action === "result") { broker.complete(id, sessionId, secret, body.jobId, body.result); return json({}); }
    if (action === "disconnect") { broker.disconnect(id, sessionId, secret, body.paused === true); return json({}); }
    throw new Error(`unhandled ${action}`);
  };

  const driver = await fakeDriver(dir);
  const sharing = createComputerSharing({
    file: path.join(dir, "profile", "computer-sharing.json"),
    fetch: fetchImpl,
    environments: () => [env],
    enabled: async () => true,
    cuaConnection: async () => driver.connection,
    home: path.join(dir, "home"),
    screenLocked,
    hostControl: async () => ({ renew: async () => {}, release: async () => {} }),
  });
  t.after(() => sharing.close());
  await sharing.save(env, { folders: [], terminal: false, computer: true }, await sharing.identity(env));
  const deadline = Date.now() + 5_000;
  while (broker.list(person).length === 0 && Date.now() < deadline) await new Promise(r => setTimeout(r, 20));
  const computerId = broker.list(person)[0]?.id;
  assert.ok(computerId, "desktop must register with SharedComputers");

  const run = async operation => {
    const raw = await broker.request({ computer_id: computerId, ...operation }, person, () => true);
    return lentScreenResult(operation, raw);
  };
  return { broker, sharing, driver, run, counts: () => ({ polls, jobsDispatched }) };
}

test("lent-screen fast paths complete discovery and action+observe in one remote job each, without extra start_session or auto-picking", async t => {
  const dir = await scratch(t);
  let locked = false;
  const { driver, run, counts } = await setupBridge(t, dir, { screenLocked: () => locked });

  const first = await run({ action: "computer_call", tool_name: "get_window_state", arguments: { app: "Notes" } });
  assert.equal(first.isError, undefined);
  assert.equal(first.content[0].text, "[1] Button Save");
  assert.deepEqual(first.structuredContent, { snapshot_id: "s1", pid: 50, window_id: 101 });
  assert.equal(counts().jobsDispatched, 1);
  assert.deepEqual((await driver.calls()).map(c => c.name), ["start_session", "list_windows", "get_window_state"]);

  const acted = await run({
    action: "computer_call",
    tool_name: "click",
    arguments: { pid: 50, window_id: 101, element_token: "s1:1", observe_after: true },
  });
  assert.equal(acted.isError, undefined);
  assert.deepEqual(acted.structuredContent, { ok: true });
  assert.deepEqual(acted.content, [
    { type: "text", text: "clicked" },
    { type: "text", text: "After the action this window reads (snapshot_id s2: use it in element tokens):" },
    { type: "text", text: "~ [1] Button Done" },
  ]);
  assert.equal(counts().jobsDispatched, 2);
  assert.deepEqual((await driver.calls()).map(c => c.name), [
    "start_session", "list_windows", "get_window_state", "click", "get_window_state",
  ]);

  const ambiguous = await run({ action: "computer_call", tool_name: "get_window_state", arguments: { app: "Finder" } });
  assert.equal(ambiguous.isError, undefined);
  const parsedAmbiguous = JSON.parse(ambiguous.content[0].text);
  assert.equal(parsedAmbiguous.windows.length, 2);
  assert.match(parsedAmbiguous.note, /Several windows match/);
  assert.deepEqual((await driver.calls()).map(c => c.name), [
    "start_session", "list_windows", "get_window_state", "click", "get_window_state", "list_windows",
  ]);

  const failedClick = await run({
    action: "computer_call",
    tool_name: "click",
    arguments: { pid: 50, window_id: 101, element_token: "bad", observe_after: true },
  });
  assert.equal(failedClick.isError, true);
  assert.equal(failedClick.content[0].text, "stale_element_token");
  assert.deepEqual((await driver.calls()).map(c => c.name), [
    "start_session", "list_windows", "get_window_state", "click", "get_window_state", "list_windows", "click",
  ]);

  const exitedDuringObserve = await run({
    action: "computer_call",
    tool_name: "click",
    arguments: { pid: 50, window_id: 999, element_token: "s2:1", observe_after: true },
  });
  assert.equal(exitedDuringObserve.isError, undefined);
  assert.equal(exitedDuringObserve.content[0].text, "clicked");
  assert.match(exitedDuringObserve.content[1].text, /The action ran; reading the window afterwards failed: Computer-control transport closed\./);

  const recovered = await run({ action: "computer_call", tool_name: "get_window_state", arguments: { app: "Notes" } });
  assert.equal(recovered.isError, undefined);
  assert.equal(recovered.content[0].text, "[1] Button Save");

  locked = true;
  const whileLocked = await run({
    action: "computer_call",
    tool_name: "click",
    arguments: { pid: 50, window_id: 101, element_token: "s2:1", observe_after: true },
  });
  assert.equal(whileLocked.isError, true);
  assert.equal(whileLocked.content[0].text, SCREEN_LOCKED);
  assert.deepEqual((await driver.calls()).map(c => c.name), [
    "start_session", "list_windows", "get_window_state",
    "click", "get_window_state",
    "list_windows",
    "click",
    "click", "get_window_state",
    "start_session", "list_windows", "get_window_state",
  ]);
});
