import { beforeEach, describe, expect, it, vi } from "vitest";

import { drainChannelMessages, queueChannelMessage, restoreChannelMessages } from "./channel-queue.ts";
import { acceptedSendMatch } from "./send-idempotency.ts";
import { chatFollowups, settleChatFollowups } from "./message-db.ts";
import { drainSteeredMessages, queuedSteeredMessage, queueSteeredMessage, restoreSteeredMessages, type SteerStore } from "./steer-queue.ts";
import type { BotRecord, Message } from "./store.ts";

beforeEach(() => {
  settleChatFollowups(chatFollowups().map((row) => row.id), null);
  restoreChannelMessages();
  restoreSteeredMessages();
});

function bot(id: string): BotRecord {
  return {
    id, threadId: id, name: id, title: "", description: "", notifications: false,
    color: "green", unread: false, modelSelection: { instanceId: "fake", model: "fake-model" },
    resumeCursors: {}, busy: false, createdAt: 0,
  };
}

describe.each(["throw", "reject"] as const)("queue dispatch failure: %s", (failure) => {
  function fail(): Promise<void> {
    const error = new Error("dispatch failed");
    if (failure === "throw") throw error;
    return Promise.reject(error);
  }

  it("settles the failed channel dispatch and continues other threads", async () => {
    const failed = queueChannelMessage("group", "failed", "first");
    const next = queueChannelMessage("group", "next", "second");
    const run = vi.fn(({ threadId }: { threadId: string }) => threadId === "failed" ? fail() : undefined);
    expect(() => drainChannelMessages(() => false, run)).not.toThrow();
    expect(run).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    expect(chatFollowups().find((row) => row.id === failed.id)?.status).toBe("interrupted");
    expect(chatFollowups().find((row) => row.id === next.id)).toBeUndefined();
    restoreChannelMessages();
    drainChannelMessages(() => false, run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("settles the failed bot dispatch and continues other threads", async () => {
    const bots = [bot("failed"), bot("next")];
    let messageId = 0;
    const store: SteerStore = {
      bot: (id) => bots.find((item) => item.id === id) ?? null,
      appendMessage: (_threadId, message) => ({ ...message, id: `m${++messageId}`, at: 0 }),
      patchMessage: () => null,
    };
    const failed = queueSteeredMessage("failed", "failed", "first");
    const next = queueSteeredMessage("next", "next", "second");
    const run = vi.fn((botId: string) => botId === "failed" ? fail() : undefined);
    expect(() => drainSteeredMessages(store, run)).not.toThrow();
    expect(run).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    expect(chatFollowups().find((row) => row.id === failed.id)?.status).toBe("interrupted");
    expect(chatFollowups().find((row) => row.id === next.id)).toBeUndefined();
    restoreSteeredMessages();
    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.each([0, 1])("settles an append failure on coalesced item %i and continues other threads", async (failureAt) => {
    const bots = [bot("failed"), bot("next")];
    const messages = new Map<string, Message[]>();
    let failedAppends = 0;
    const store: SteerStore = {
      bot: (id) => bots.find((item) => item.id === id) ?? null,
      appendMessage: (threadId, message) => {
        if (threadId === "failed" && failedAppends++ === failureAt) throw new Error("append failed");
        const saved = { ...message, id: `${threadId}-${messages.get(threadId)?.length ?? 0}`, at: 0 } as Message;
        messages.set(threadId, [...(messages.get(threadId) ?? []), saved]);
        return saved;
      },
      patchMessage: () => null,
      messagesFor: (threadId) => messages.get(threadId) ?? [],
    };
    const failedFirst = queueSteeredMessage("failed", "failed", "first", { sendId: "failed-first" });
    const failedSecond = queueSteeredMessage("failed", "failed", "second", { sendId: "failed-second" });
    const next = queueSteeredMessage("next", "next", "other thread", { sendId: "next" });
    const run = vi.fn();

    expect(() => drainSteeredMessages(store, run)).not.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toBe("next");
    expect((messages.get("failed") ?? []).map((message) => message.text)).toEqual(failureAt === 0 ? [] : ["first"]);
    expect((messages.get("next") ?? []).map((message) => message.text)).toEqual(["other thread"]);
    await Promise.resolve();
    expect(chatFollowups().find((row) => row.id === failedFirst.id)?.status).toBe("interrupted");
    expect(chatFollowups().find((row) => row.id === failedSecond.id)?.status).toBe("interrupted");
    expect(chatFollowups().find((row) => row.id === next.id)).toBeUndefined();

    restoreSteeredMessages();
    const firstRetry = acceptedSendMatch(messages.get("failed") ?? [], "failed-first", "first");
    if (failureAt === 0) expect(firstRetry).toEqual({ kind: "none" });
    else expect(firstRetry).toMatchObject({ kind: "match", message: { text: "first", sendId: "failed-first" } });
    expect(queuedSteeredMessage("failed", "failed", "failed-first")).toBeNull();
    expect(acceptedSendMatch(messages.get("failed") ?? [], "failed-second", "second")).toEqual({ kind: "none" });
    expect(queuedSteeredMessage("failed", "failed", "failed-second")).toBeNull();
    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect((messages.get("failed") ?? []).map((message) => message.text)).toEqual(failureAt === 0 ? [] : ["first"]);
  });
});
