import { shellCommandOfToolCall } from "../safety-floor-gate.ts";
import { ASK_USER_TOOL } from "../../shared/ask-question.ts";
import type { ChatToolResult, ChatToolSession } from "./chat-mcp-tools.ts";
import { ChatToolSessionError } from "./chat-mcp-tools.ts";
import type { ChatRepeatGuard } from "./chat-repeat-guard.ts";
import type { ChatToolCall } from "./openai-chat-protocol.ts";
import { toolArguments } from "./openai-chat-protocol.ts";

export interface PreparedReadOnlyCall {
  call: ChatToolCall;
  args: Record<string, unknown>;
  title: string;
  inputPreview?: string;
}

export type ToolBatchGroup =
  | { kind: "parallel"; calls: PreparedReadOnlyCall[] }
  | { kind: "sequential"; call: ChatToolCall };

const MAX_PARALLEL_READS = 4;

export function* partitionToolBatch(
  toolCalls: readonly ChatToolCall[],
  prepareReadOnly: (call: ChatToolCall) => PreparedReadOnlyCall | null,
  repeats?: Pick<ChatRepeatGuard, "parallelKey">,
): Generator<ToolBatchGroup> {
  // An earlier question or approval may have changed access. Only authorize the group about to run.
  for (let start = 0; start < toolCalls.length;) {
    const run: PreparedReadOnlyCall[] = [];
    const seen = new Set<string>();
    if (start + 1 < toolCalls.length) {
      for (let i = start; i < toolCalls.length && run.length < MAX_PARALLEL_READS; i++) {
        const call = toolCalls[i]!;
        const prepared = prepareReadOnly(call);
        if (!prepared) break;
        if (repeats) {
          const key = repeats.parallelKey(call.function.name, call.function.arguments);
          if (key === null || seen.has(key)) break;
          seen.add(key);
        }
        run.push(prepared);
      }
    }
    if (run.length >= 2) {
      yield { kind: "parallel", calls: run };
      start += run.length;
    } else {
      yield { kind: "sequential", call: toolCalls[start++]! };
    }
  }
}

export interface ParallelReadOnlyContext {
  tools: ChatToolSession;
  signal: AbortSignal;
  safeText: (text: string) => string;
  preview: (value: unknown) => string | undefined;
  isFullAccess: () => boolean;
  repeats?: Pick<ChatRepeatGuard, "parallelKey">;
  onStart: (item: PreparedReadOnlyCall) => void;
  onImages: (result: ChatToolResult) => ChatToolResult;
  onComplete: (item: PreparedReadOnlyCall, result: ChatToolResult, fatal?: Error) => void;
}

export async function dispatchToolBatch(
  toolCalls: readonly ChatToolCall[],
  ctx: ParallelReadOnlyContext,
  runSequential: (call: ChatToolCall) => Promise<void>,
): Promise<void> {
  const groups = partitionToolBatch(toolCalls, (call) => {
    if (call.function.name === ASK_USER_TOOL) return null;
    let args: Record<string, unknown>;
    try {
      args = toolArguments(call.function.arguments, ctx.safeText);
      ctx.tools.validate(call.function.name, args);
    } catch {
      return null;
    }
    if (!ctx.tools.isReadOnly(call.function.name, args)) return null;
    const shown = ctx.tools.view(call.function.name, args);
    if (shown.ask && !ctx.isFullAccess()) return null;
    // Shell commands must pass through the normal safety floor regardless of MCP readOnlyHint.
    if (shellCommandOfToolCall(shown.input) !== undefined) return null;
    const shownPreview = ctx.preview(shown.input);
    return { call, args, title: shown.title, ...(shownPreview ? { inputPreview: shownPreview } : {}) };
  }, ctx.repeats);

  for (const group of groups) {
    ctx.signal.throwIfAborted();
    if (group.kind === "sequential") {
      await runSequential(group.call);
      continue;
    }
    for (const item of group.calls) ctx.onStart(item);
    const outcomes = await Promise.all(
      group.calls.map(async (item): Promise<{ item: PreparedReadOnlyCall; result: ChatToolResult; fatal?: Error }> => {
        try {
          const raw = await ctx.tools.execute(item.call.function.name, item.args, ctx.signal);
          return { item, result: ctx.onImages(raw) };
        } catch (error) {
          const err = error instanceof Error ? error : new Error(String(error));
          return {
            item,
            fatal: err instanceof ChatToolSessionError ? err : undefined,
            result: {
              ok: false,
              text: ctx.signal.aborted
                ? "Tool interrupted; an operation already dispatched may have taken effect. Verify its state before retrying."
                : ctx.safeText(err.message).slice(0, 2_000),
            },
          };
        }
      }),
    );
    let failure: { error: unknown } | undefined;
    for (const { item, result, fatal } of outcomes) {
      try { ctx.onComplete(item, result, fatal); }
      catch (error) { failure ??= { error }; }
    }
    if (failure) throw failure.error;
  }
}
