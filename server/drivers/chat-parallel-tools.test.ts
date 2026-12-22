import { describe, expect, it } from "vitest";

import type { ChatToolResult, ChatToolSession } from "./chat-mcp-tools.ts";
import type { ChatToolCall } from "./openai-chat-protocol.ts";
import { dispatchToolBatch, partitionToolBatch, type ParallelReadOnlyContext } from "./chat-parallel-tools.ts";
import { ChatRepeatGuard } from "./chat-repeat-guard.ts";

const makeCall = (id: string, name: string, args: Record<string, unknown> = {}): ChatToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});

function reads(execute: ChatToolSession["execute"]): ParallelReadOnlyContext {
  return {
    tools: {
      validate: () => {},
      view: (name: string, input: Record<string, unknown>) => ({ title: name, input, ask: true }),
      isReadOnly: () => true,
      execute,
    } as unknown as ChatToolSession,
    signal: new AbortController().signal, safeText: (s) => s, preview: () => undefined,
    isFullAccess: () => true,
    onStart: () => {}, onImages: (res) => res, onComplete: () => {},
  };
}

describe("chat-parallel-tools", () => {
  it("bounds concurrent reads and checks permissions again before dispatching the next group", async () => {
    const calls = Array.from({ length: 24 }, (_, i) => makeCall(String(i), "read", { i }));
    const ran: number[] = [], gated: number[] = [];
    let full = true;
    const context = reads(async (_, args) => {
      ran.push(Number(args.i));
      await Promise.resolve();
      full = false;
      return { ok: true, text: "ok" };
    });
    context.isFullAccess = () => full;
    await dispatchToolBatch(calls, context, async (call) => { gated.push(Number(call.id)); });
    expect(ran.length).toBeGreaterThan(1);
    expect(ran.length).toBeLessThanOrEqual(4);
    expect([...ran, ...gated]).toEqual(calls.map((call) => Number(call.id)));
  });

  it("completes all started items before propagating the first error and leaves later groups untouched", async () => {
    const context = reads(async () => ({ ok: true, text: "ok" }));
    const completed: string[] = [];
    context.onComplete = ({ call }) => {
      completed.push(call.id);
      if (call.id === "1") throw new Error("stopped");
    };
    const calls = [makeCall("1", "a"), makeCall("2", "b"), makeCall("3", "ask_user")];
    await expect(dispatchToolBatch(calls, context, async () => { throw new Error("unexpected"); })).rejects.toThrow("stopped");
    expect(completed).toEqual(["1", "2"]);
  });

  it("does not count deciding whether to batch as a refused call", async () => {
    const guard = new ChatRepeatGuard();
    for (let i = 0; i < 3; i++) guard.noteAfter("read", "{}", { ok: false, text: "failed" });
    const context = reads(async () => { throw new Error("unexpected"); });
    context.repeats = guard;
    await dispatchToolBatch([makeCall("1", "read"), makeCall("2", "ask_user")], context, async ({ function: fn }) => {
      if (fn.name === "read") expect(guard.refuses(fn.name, fn.arguments)).toContain("was not run");
    });
    expect(guard.stopped).toBeNull();
  });

  it("observes a failure before deciding whether to repeat the same local call with reordered keys", async () => {
    const guard = new ChatRepeatGuard();
    const failed = { ok: false, text: "failed" };
    const calls = [makeCall("1", "read", { a: 1, b: 2 }), makeCall("2", "read", { b: 2, a: 1 })];
    for (let i = 0; i < 2; i++) guard.noteAfter("read", calls[0]!.function.arguments, failed);
    const context = reads(async () => failed);
    context.repeats = guard;
    const ran: string[] = [];
    await dispatchToolBatch(calls, context, async (call) => {
      const { name, arguments: args } = call.function;
      if (guard.refuses(name, args)) return;
      ran.push(call.id);
      guard.noteAfter(name, args, failed);
    });
    expect(ran).toEqual(["1"]);
    expect(guard.stopped).toBeNull();
  });

  it("keeps shell commands on the sequential approval path even with a read-only hint", async () => {
    const context = reads(async () => ({ ok: true, text: "ok" }));
    const gated: string[] = [];
    const calls = [makeCall("1", "read", { command: "pwd" }), makeCall("2", "read", { cmd: "pwd" })];
    await dispatchToolBatch(calls, context, async (call) => { gated.push(call.id); });
    expect(gated).toEqual(["1", "2"]);
  });

  it("partitions consecutive read-only runs into parallel groups while keeping mutating calls sequential", () => {
    const calls = [makeCall("1", "read_a"), makeCall("2", "read_b"), makeCall("3", "write_c"), makeCall("4", "read_d")];
    const groups = partitionToolBatch(calls, (call) =>
      call.function.name.startsWith("read_") ? { call, args: {}, title: call.function.name } : null,
    );
    expect([...groups].map((g) => g.kind === "parallel" ? g.calls.map((c) => c.call.id) : g.call.id)).toEqual([["1", "2"], "3", "4"]);
  });

  it("executes consecutive read-only calls concurrently and preserves exact original completion order", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const started: string[] = [];
    const completed: string[] = [];
    const delays: Record<string, number> = { r1: 45, r2: 10, r3: 25, w1: 5 };

    const tools = {
      validate: () => {},
      view: (name: string, args: Record<string, unknown>) => ({ title: name, input: args, ask: false }),
      isReadOnly: (name: string) => name.startsWith("r"),
      execute: async (name: string): Promise<ChatToolResult> => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, delays[name] ?? 5));
        inFlight -= 1;
        return { ok: true, text: `done:${name}` };
      },
    } as unknown as ChatToolSession;

    const batch = [makeCall("c1", "r1"), makeCall("c2", "r2"), makeCall("c3", "r3"), makeCall("c4", "w1")];
    await dispatchToolBatch(
      batch,
      {
        tools,
        signal: new AbortController().signal,
        safeText: (s) => s,
        preview: () => undefined,
        isFullAccess: () => true,
        onStart: (item) => started.push(item.call.id),
        onImages: (res) => res,
        onComplete: (item, res) => completed.push(`${item.call.id}:${res.text}`),
      },
      async (call) => {
        started.push(call.id);
        const res = await tools.execute(call.function.name, {}, new AbortController().signal);
        completed.push(`${call.id}:${res.text}`);
      },
    );

    // All 3 read-only calls ran concurrently despite r2 finishing before r1, and completions stayed in exact order!
    expect(maxInFlight).toBe(3);
    expect(started).toEqual(["c1", "c2", "c3", "c4"]);
    expect(completed).toEqual(["c1:done:r1", "c2:done:r2", "c3:done:r3", "c4:done:w1"]);
  });
});
