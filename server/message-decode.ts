import { commandTitle, omitBinary } from "./command-preview.ts";
import type { Message } from "./store.ts";

export function rowToMessage(row: { json: string }): Message {
  const message = JSON.parse(row.json) as Message;
  const tool = message.kind === "activity" ? message.tool : undefined;
  if (tool) {
    if (typeof tool.name === "string" && tool.name.length >= 512) tool.name = commandTitle(tool.name);
    if (typeof tool.input === "string") tool.input = omitBinary(tool.input);
    if (typeof tool.output === "string") tool.output = omitBinary(tool.output);
  }
  return message;
}

export function decodeMessagePage(rows: Array<{ json: string }>, limit: number): { messages: Message[]; hasMore: boolean } {
  const hasMore = rows.length > limit;
  if (hasMore) rows.length = limit;
  return { messages: rows.reverse().map(rowToMessage), hasMore };
}
