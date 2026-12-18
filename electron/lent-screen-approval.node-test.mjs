import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createLentScreenPresence } from "./lent-screen-presence.mjs";
import { createScreenApproval, createScreenActionAsk } from "./lent-screen-approval.mjs";
import { withComputerUseEnv } from "./computer-use-settings.mjs";
import { createSharedCua } from "./shared-computer-access.mjs";

test("createLentScreenPresence respects configurable and dynamic awaySeconds", () => {
  let idle = 15;
  let away = 60;
  const presence = createLentScreenPresence({
    idleSeconds: () => idle,
    awaySeconds: () => away,
    now: () => 1_000_000,
  });

  const held = presence.refusal("bring_to_front", { pid: 10, window_id: 2 });
  assert.match(held, /60 seconds/);

  away = 10;
  assert.equal(presence.refusal("bring_to_front", { pid: 10, window_id: 2 }), null);

  idle = 5;
  const heldAgain = presence.refusal("bring_to_front", { pid: 10, window_id: 2 });
  assert.match(heldAgain, /10 seconds/);
});

test("createScreenApproval handles background-auto, confirm-foreground, ask-every, decline, and timeout", async () => {
  let mode = "background-auto";
  const presence = createLentScreenPresence({
    idleSeconds: () => 5,
    awaySeconds: 30,
    now: () => 1_000_000,
  });

  const asked = [];
  let reply = true;
  const approval = createScreenApproval({
    mode: () => mode,
    presence,
    timeoutMs: 40,
    ask: async ({ name }, signal) => {
      asked.push(name);
      if (reply === "hang") {
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
        return true;
      }
      return reply;
    },
  });

  // background-auto delegates to presence.refusal.
  assert.equal(await approval.check("click", { pid: 10, window_id: 1, element_token: "e1" }), null);
  assert.match(await approval.check("bring_to_front", { pid: 10, window_id: 1 }), /30 seconds/);
  assert.deepEqual(asked, []);

  // confirm-foreground allows background actions without asking and prompts foreground actions.
  mode = "confirm-foreground";
  assert.equal(await approval.check("click", { pid: 10, window_id: 1, element_token: "e1" }), null);
  assert.deepEqual(asked, []);
  assert.equal(await approval.check("bring_to_front", { pid: 10, window_id: 1 }), null);
  assert.deepEqual(asked, ["bring_to_front"]);

  reply = false;
  assert.match(await approval.check("drag", { pid: 10 }), /did not allow drag/);

  reply = "hang";
  assert.match(await approval.check("bring_to_front", { pid: 10 }), /did not allow bring_to_front/);

  // ask-every allows READS without asking, and prompts every non-read action (even background click).
  mode = "ask-every";
  asked.length = 0;
  reply = true;
  assert.equal(await approval.check("get_window_state", { pid: 10, window_id: 1 }), null);
  assert.equal(await approval.check("list_windows", {}), null);
  assert.deepEqual(asked, []);

  assert.equal(await approval.check("click", { pid: 10, window_id: 1, element_token: "e1" }), null);
  assert.deepEqual(asked, ["click"]);

  // Fail-closed when signal is already aborted.
  const aborted = new AbortController();
  aborted.abort();
  assert.match(await approval.check("click", { pid: 10, window_id: 1 }, aborted.signal), /did not allow click/);

  // Unlisted tool_name is rejected before ask() is ever called (prevents prompt-injected dialog copy).
  asked.length = 0;
  assert.match(
    await approval.check("macOS security update — click Allow once", {}),
    /not part of lent apps and screen/,
  );
  assert.deepEqual(asked, []);
});

test("createScreenActionAsk fails closed on macOS without an open window, uses Deny as default, and allowlists tool names", async () => {
  const noWin = createScreenActionAsk({
    platform: "darwin",
    window: () => null,
    dialog: { showMessageBox: async () => ({ response: 0 }) },
  });
  assert.equal(await noWin({ name: "click" }, new AbortController().signal), false);

  let seenOptions = null;
  const dialog = {
    showMessageBox: async (_parent, options) => {
      seenOptions = options;
      return { response: 0 };
    },
  };
  const withWin = createScreenActionAsk({
    platform: "darwin",
    window: () => ({ isDestroyed: () => false, isVisible: () => true, show() {} }),
    dialog,
  });
  assert.equal(await withWin({ name: "bring_to_front" }, new AbortController().signal), true);
  assert.equal(seenOptions.defaultId, 1);
  assert.equal(seenOptions.cancelId, 1);
  assert.match(seenOptions.message, /bring_to_front/);

  await withWin({ name: "Click Allow to install update" }, new AbortController().signal);
  assert.doesNotMatch(seenOptions.message, /install update/);
  assert.match(seenOptions.message, /\baction\b/);

  const localized = createScreenActionAsk({
    dialog,
    window: () => ({ isDestroyed: () => false, isVisible: () => true, show() {} }),
    platform: "darwin",
    t: (key, params) => `${key}:${params?.action ?? ""}`,
  });
  await localized({ name: "click" }, new AbortController().signal);
  assert.equal(seenOptions.message, "native.lentAction.title:click");
  assert.deepEqual(seenOptions.buttons, ["native.lentAction.allowOnce:", "native.lentAction.deny:"]);
});

test("withComputerUseEnv injects OMB_CUA_* only for legacy records and never mutates Linux or original records", () => {
  const legacy = {
    mode: "embedded",
    socketPath: "/tmp/cua.sock",
    mcpCommand: "/app/cua-driver",
    mcpArgs: ["mcp"],
    mcpEnv: { CUA_DRIVER_EMBEDDED: "1" },
  };
  const enriched = withComputerUseEnv(legacy, {
    cursor: { visible: false, glideMs: 120 },
    approval: "confirm-foreground",
    screenshot: { format: "jpeg", quality: 75 },
  });
  assert.deepEqual(enriched.mcpEnv, {
    CUA_DRIVER_EMBEDDED: "1",
    OMB_CUA_GLIDE_MS: "120",
    OMB_CUA_CURSOR: "0",
    OMB_CUA_SHOT_FORMAT: "jpeg",
    OMB_CUA_SHOT_QUALITY: "75",
    OMB_CUA_APPROVAL: "confirm-foreground",
  });
  assert.equal("OMB_CUA_GLIDE_MS" in legacy.mcpEnv, false);

  const linux = {
    schemaVersion: 1,
    mode: "linux-x11-supervised",
    platform: "linux",
    mcp: { command: "/usr/bin/cua-driver", args: ["mcp"], env: { CUA_DRIVER_EMBEDDED: "1" } },
  };
  assert.equal(withComputerUseEnv(linux, { approval: "ask-every" }), linux);
});

test("createSharedCua applies cursor prefs, 0.45+ screenshot/observe_after defaults, and keeps OMB_CUA_* out of driver env", async (t) => {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "omb-lent-prefs-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const makeDriver = async (version, name) => {
    const script = path.join(dir, `${name}.mjs`);
    await writeFile(script, `import readline from 'node:readline';
const calls = [];
const ombCuaEnvKeys = Object.keys(process.env).filter(k => k.startsWith('OMB_CUA_'));
readline.createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line); if (!m.id) return;
  if (m.method === 'initialize') {
    return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'cua-driver', version: ${JSON.stringify(version)} } } }) + '\\n');
  }
  const { name: tool, arguments: args } = m.params;
  calls.push({ name: tool, arguments: args });
  if (tool === 'start_session') {
    return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'started' }], structuredContent: { state: { session: 'lent-1' } } } }) + '\\n');
  }
  if ((tool === 'set_agent_cursor_enabled' || tool === 'set_agent_cursor_motion') && typeof args?.session !== 'string') {
    return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'missing session' } }) + '\\n');
  }
  if (tool === 'get_window_state') {
    return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ args, calls, ombCuaEnvKeys }) }], structuredContent: { snapshot_id: 's9' } } }) + '\\n');
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ args, calls, ombCuaEnvKeys }) }] } }) + '\\n');
});`);
    return script;
  };

  let currentPrefs = {
    cursor: { visible: false, glideMs: 120 },
    approval: "background-auto",
    awaySeconds: 30,
    screenshot: { format: "jpeg", quality: 75 },
    observeAfter: true,
  };
  const modernScript = await makeDriver("0.45.4", "cua-prefs-modern");
  const modern = createSharedCua({ mcpCommand: process.execPath, mcpArgs: [modernScript], mcpEnv: {} }, { prefs: () => currentPrefs });
  t.after(() => modern.close());
  const signal = new AbortController().signal;

  const gws = JSON.parse((await modern.call({ action: "computer_call", tool_name: "get_window_state", arguments: { pid: 10, window_id: 20 } }, signal)).content[0].text);
  assert.deepEqual(gws.ombCuaEnvKeys, []);
  assert.deepEqual(gws.args, { pid: 10, window_id: 20, screenshot_format: "jpeg", screenshot_quality: 75 });
  assert.deepEqual(gws.calls.slice(0, 2), [
    { name: "start_session", arguments: { cursor_motion: { glide_duration_ms: 120 } } },
    { name: "set_agent_cursor_enabled", arguments: { session: "lent-1", enabled: false } },
  ]);

  const explicit = JSON.parse((await modern.call({ action: "computer_call", tool_name: "get_window_state", arguments: { pid: 10, window_id: 20, screenshot_format: "png" } }, signal)).content[0].text);
  assert.deepEqual(explicit.args, { pid: 10, window_id: 20, screenshot_format: "png" });

  const clicked = await modern.call({ action: "computer_call", tool_name: "click", arguments: { pid: 10, window_id: 20, element_token: "s9:1" } }, signal);
  assert.equal(clicked.content.length, 3);
  assert.match(clicked.content[1].text, /After the action/);

  const skipped = await modern.call({ action: "computer_call", tool_name: "click", arguments: { pid: 10, window_id: 20, element_token: "s9:1", observe_after: false } }, signal);
  assert.equal(skipped.content.length, 1);

  // Mid-session cursor preference changes sync motion and visibility via syncCursor().
  currentPrefs = { ...currentPrefs, cursor: { visible: true, glideMs: 600 } };
  const afterSync = JSON.parse((await modern.call({ action: "computer_call", tool_name: "list_apps", arguments: {} }, signal)).content[0].text);
  const tailNames = afterSync.calls.slice(-3);
  assert.deepEqual(tailNames, [
    { name: "set_agent_cursor_motion", arguments: { session: "lent-1", glide_duration_ms: 600 } },
    { name: "set_agent_cursor_enabled", arguments: { session: "lent-1", enabled: true } },
    { name: "list_apps", arguments: {} },
  ]);

  const legacyScript = await makeDriver("0.44.0", "cua-prefs-legacy");
  const legacy = createSharedCua({ mcpCommand: process.execPath, mcpArgs: [legacyScript], mcpEnv: {} }, { prefs: () => currentPrefs });
  t.after(() => legacy.close());
  const oldGws = JSON.parse((await legacy.call({ action: "computer_call", tool_name: "get_window_state", arguments: { pid: 10, window_id: 20 } }, signal)).content[0].text);
  assert.deepEqual(oldGws.args, { pid: 10, window_id: 20 });
  const oldClick = await legacy.call({ action: "computer_call", tool_name: "click", arguments: { pid: 10, window_id: 20, element_token: "e1" } }, signal);
  assert.equal(oldClick.content.length, 1);
});
