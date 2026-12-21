export function isReceipt(message: { kind: string }): boolean {
  return message.kind === "digest" || message.kind === "compaction" || message.kind === "call";
}

/** Sidebar timestamps follow conversation content, including cards, on both loaded and metadata-only rows. */
export function countsForSidebarTime(message: { kind: string }): boolean {
  return message.kind !== "activity" && message.kind !== "screen" && !isReceipt(message);
}

export function lastNonReceipt<T extends { kind: string }>(messages: readonly T[] | undefined): T | undefined {
  if (!messages) return undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (!isReceipt(messages[i]!)) return messages[i];
  }
  return undefined;
}
