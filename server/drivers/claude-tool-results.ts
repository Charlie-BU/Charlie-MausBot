import { extractMcpImages, type screenToolCalls } from "../mcp-tool-images.ts";
import { toolDetailPreview } from "../tool-summary.ts";

/** Claude sends tool names in the assistant frame and returns their results later in a user frame. */
export function* claudeToolResults(blocks: unknown, screens: ReturnType<typeof screenToolCalls>) {
  if (!Array.isArray(blocks)) return;
  for (const block of blocks) {
    if (block?.type !== "tool_result") continue;
    const itemId = block.tool_use_id;
    yield { type: "item.completed", itemType: "tool", itemId, ok: !block.is_error, output: toolDetailPreview(block.content) } as const;
    if (screens.has(itemId)) continue;
    for (const image of extractMcpImages(block.content)) {
      yield { type: "item.completed", itemType: "assistant_image", data: image.data, fromTool: true } as const;
    }
  }
}
