import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createBotFollowups } from "./bot-followups.ts";
import type { Extractor } from "../extractor/index.ts";
import type { ExtractedValues } from "../extractor/types.ts";

it("asks for an ETA, checks once without assuming arrival, and closes only on shipment", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "milestone-"));
  try {
    const now = Date.now(), at = now + 3600000;
    const request = "我需要到北京之后寄快递退货 你记得跟进";
    const values: Record<string, ExtractedValues> = {
      [request]: { route: "create", delegated: true, goal: "寄出退货快递", next: "确认已寄出", prerequisite: "到达北京", action_reminder: "记得寄出退货快递。" },
      "十一点问我": { route: "update", item: 1, check_at: new Date(at).toISOString() },
      "我到北京了": { route: "complete", item: 1, final_action_done: false, milestone_now: true, evidence: "已经到京" },
      "退货快递寄出了": { route: "complete", item: 1, final_action_done: true, evidence: "用户确认寄出" },
    };
    const extract: Extractor["extract"] = async (_s, _fields, input) => ({ ok: true, provider: "openrouter", latencyMs: 0, values: values[JSON.parse(input.text!).currentUserMessage] });
    const post = vi.fn(() => "notice");
    const deps = { dataDir, bots: () => [{ id: "a", description: "" }], destination: () => "thread", ready: () => true, extract, post };
    let service = createBotFollowups(deps);
    const send = async (text: string, id: string) => (await service.prepareChat("a", "thread", text))?.(id);
    const signal = new AbortController().signal;
    expect(await send(request, "1")).toContain("预计什么时候");
    await service.tick(signal, at);
    expect(post).not.toHaveBeenCalled();
    expect(await send("十一点问我", "2")).toContain("主动在这里问你");
    service = createBotFollowups(deps);
    await service.tick(signal, at);
    await service.tick(signal, at + 1);
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]).toContain("你已经到达北京了吗？如果到了，记得寄出退货快递。");
    expect(await send("我到北京了", "3")).toBe("记得寄出退货快递。");
    expect(await send("我到北京了", "4")).not.toBe("记得寄出退货快递。");
    expect(service.list("a")).toHaveLength(1);
    expect(await send("退货快递寄出了", "5")).toContain("结束跟进");
    expect(service.list("a")).toEqual([]);
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
