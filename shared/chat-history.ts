import { isStoppedTurnName } from "./client-cancel.ts";
import { failedTurnCause } from "./failed-turn.ts";
import { signInNotice } from "./sign-in-notice.ts";

export function inChatHistory(message: { kind: string; dataResult?: unknown; comm?: unknown; relay?: unknown; roomRequest?: unknown; threadRef?: unknown; tool?: { name: string; setup?: boolean; nameCode?: string } }, recentWork = false) {
  return message.kind !== "activity" || Boolean(message.dataResult || message.comm || message.relay || message.roomRequest || message.threadRef)
    || (message.tool !== undefined && (recentWork || failedTurnCause(message.tool.name) !== null ||
      isStoppedTurnName(message.tool.name) || signInNotice(message)));
}
