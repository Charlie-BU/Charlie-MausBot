import { withCompanion } from "./companion.mjs";
import { withReceipts } from "./receipts.mjs";
import { spawn } from "node:child_process";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { startFakeOpenAiLive } from "../../../server/testing/fake-openai-live.ts";
import { launchVerificationServer } from "../../../scripts/control-omb.ts";

const binary = process.argv[2];
if (!binary) throw Error("Pass a compiled Verification/Smoke.swift executable");
const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

const modes = {
  voice: { FAKE_CLAUDE_MODE: "happy" },
  companion: { FAKE_CLAUDE_MODE: "happy" },
  basic: { FAKE_CLAUDE_MODE: "happy" },
  relaunch: { FAKE_CLAUDE_MODE: "happy" },
  documents: {
    FAKE_CLAUDE_MODE: "happy",
    FAKE_CLAUDE_REPLIES: JSON.stringify([
      "可以查看[本周的记录](ios-assets/%E8%B5%84%E6%96%99%20A.txt)和[插图](ios-assets/illustration.png)。",
    ]),
  },
  receipts: {
    FAKE_CLAUDE_MODE: "happy",
    FAKE_CLAUDE_REPLIES: JSON.stringify(Array.from({ length: 24 }, (_, i) => "已完成测试 " + (i + 1))),
  },
  stream: {
    FAKE_CLAUDE_MODE: "happy",
    FAKE_CLAUDE_STREAM_CADENCE: "4:65",
    FAKE_CLAUDE_REPLIES: JSON.stringify(["Swift 流式测试 🐭 ".repeat(8) + "完成。"]),
  },
  goal: { FAKE_CLAUDE_MODE: "hang" },
  request: {
    FAKE_CLAUDE_MODE: "hang",
    FAKE_CLAUDE_ELICIT: JSON.stringify({
      mcp_server_name: "fixture", message: "核对这条虚拟记录？", mode: "form",
      requested_schema: { type: "object", properties: {} },
    }),
  },
};

modes.sample = {
  FAKE_CLAUDE_MODE: "happy",
  FAKE_CLAUDE_STREAM_CADENCE: "3:70",
  FAKE_CLAUDE_REPLIES: JSON.stringify([
    "周五 **14:00–15:00** 大家都有空。小绘上午在外面拍照，下午可以赶回来。",
    "## 产品走查\n周五 · 14:00–15:00\n\n- **14:00** 过一遍本周上线的改动\n- **14:15** 体验第一次配对和发送消息\n- **14:45** 确认问题和跟进人\n\n需要我把议程放进日历邀请吗？",
    "可以试着右滑一条气泡来引用它，或者点按消息打开操作栏。\n\n这是一次临时预览，我不会实际发送邀请。",
    "这是一条本地样例回复。你可以切换 Bot，试试搜索、修改形象或在群聊中输入 **@**。",
  ]),
};
if (process.argv[3] === "preview") modes.preview = modes.sample;
if (process.argv[3] === "compare") modes.compare = modes.sample;

for (const entry of process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(modes)) {
  if (!Object.hasOwn(modes, entry)) throw Error("Unknown fixture mode");
  await test(entry);
}

async function test(entry) {
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("FAKE_") && !key.startsWith("OMB_")));
  const live = entry === "voice" ? await startFakeOpenAiLive() : null;
  const audio = live ? { OMB_OPENAI_LIVE_URL: live.url, OMB_OPENAI_LIVE_KEY: "sk-fake-local-ios", OMB_PRO_PLAN: "1" } : {};
  const fixture = await launchVerificationServer({ ...environment, ...modes[entry], ...audio }, controller.signal)
    .catch(async error => { await live?.stop(); throw error; });
  const { url } = fixture.info;

  async function code(scopes) {
    const response = await fetch(url + "/api/auth/pairing", {
      method: "POST",
      headers: { origin: url, "content-type": "application/json" },
      body: JSON.stringify({
        scopes, label: "MausBot iOS verification", ttlMs: 300_000,
        tokenTtlMs: entry === "preview" ? 8 * 60 * 60 * 1_000 : 300_000,
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw Error("Fixture pairing failed with HTTP " + response.status);
    return (await response.json()).code;
  }

  try {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw Error("Expected an isolated loopback fixture");
    if (entry === "documents") {
      const { bots } = await fetch(url + "/api/bots").then(r => r.json());
      if (!/^[\w-]+$/.test(bots[0]?.id ?? "")) throw Error("Missing fixture bot");
      const folder = join(fixture.info.dataDir, "workspaces", bots[0].id, "ios-assets");
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "资料 A.txt"), "周五下午两点。", { flag: "wx" });
      await copyFile(new URL("../MausBot/Resources/Images.xcassets/AppIcon.appiconset/AppIcon.png", import.meta.url),
        join(folder, "illustration.png"));
    }
    if (entry === "request") {
      const { bots } = await fetch(url + "/api/bots").then(r => r.json());
      const { id } = bots[0];
      const ask = await fetch(url + "/api/bots/" + id, {
        method: "PATCH",
        headers: { origin: url, "content-type": "application/json" },
        body: JSON.stringify({ approvalMode: "ask" }),
      });
      if (!ask.ok) throw Error("Cannot set the fixture to Ask mode: HTTP " + ask.status);
    }
    if (entry === "receipts") {
      const codeForClient = await code(["client"]);
      await withReceipts(url, address => run(address, codeForClient, "", entry));
    } else if (entry === "compare") {
      await run(url, await code(["client", "admin"]), "", "sample");
      console.log("Sample is ready for Web comparison at " + url + ". Press Ctrl+C to stop.");
      if (!controller.signal.aborted) await once(controller.signal, "abort");
    } else if (entry === "preview" || entry === "sample" || entry === "voice") {
      await run(url, await code(["client", "admin"]), "", entry);
    } else if (entry === "companion") {
      await withCompanion(url, (qr, relay) => run(url, qr, relay ?? "", relay ? "relay" : entry));
    } else {
      await run(url, await code(["client"]), await code(["client", "admin"]), entry);
    }
  } finally {
    await fixture.close();
    await live?.stop();
  }
}

async function run(url, client, admin, entry) {
  const runner = spawn(resolve(binary), [], {
    cwd: entry === "preview" ? new URL("../", import.meta.url) : undefined,
    stdio: ["pipe", "inherit", "inherit"],
    signal: controller.signal,
    timeout: entry === "preview" ? 0 : 180000,
  });
  const ended = once(runner, "close");
  runner.stdin.end([url, client, admin, entry, ""].join("\n"));
  try {
    const [status] = await ended;
    if (status !== 0) throw Error("Failed " + entry + " smoke checks");
  } catch (error) {
    if (entry !== "preview" || !controller.signal.aborted) throw error;
  }
}
