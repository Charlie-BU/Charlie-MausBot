import { useCallback } from "react";
import type { InboxRow, InboxView } from "../../../shared/inbox";
import { useShowThreads } from "@/lib/thread-preferences";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { openThread, useStore } from "@/state/store";
import { beginInboxResponse, closeInbox, doneInboxRow, openInbox, readInboxRow, refreshInbox, settleInboxRow } from "@/state/inbox";
import type { CardResponse } from "@/lib/card-answer";
import type { ApprovalDecision } from "../PendingApproval";
import { answerThread, closeResponse, type QuickAction } from "./inbox-view";

/** What a row's buttons do. An ask is answered through its copy's card here, which answers the card where it was asked,
 * as its buttons in the chat do; a line of news is done, or opened where it came from. */
export function useInboxActions(view: InboxView | null) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const phone = useMediaQuery(PHONE_LAYOUT);

  const decide = useCallback((row: InboxRow, action: ApprovalDecision, advance = false) => {
    const finish = beginInboxResponse(row.id);
    if (!finish) return false;
    readInboxRow(row);
    const undo = advance ? settleInboxRow(row) : undefined;
    dispatch({ ...action,
      onError: (message: string) => { action.onError?.(message); undo?.(); },
      onSettled: () => { action.onSettled?.(); void refreshInbox().finally(finish); },
    });
    return true;
  }, [dispatch]);

  const answer = useCallback((row: InboxRow, response: CardResponse, options?: { onError: () => void; advance?: boolean }) => {
    const threadId = answerThread(view, row);
    const requestId = row.card?.requestId;
    if (!threadId || !requestId) {
      options?.onError();
      return false;
    }
    return decide(row, { type: "decideRequest", threadId, requestId, behavior: response.behavior,
      ...(response.message ? { message: response.message } : {}), onError: options?.onError }, options?.advance);
  }, [view, decide]);

  const openInChat = useCallback((row: InboxRow) => {
    readInboxRow(row);
    const target = row.origin ? { botId: row.origin.botId, threadId: row.origin.threadId, messageId: row.origin.messageId }
      : view?.threadId && view.botId ? { botId: view.botId, threadId: view.threadId, messageId: row.id } : null;
    if (!target) return;
    const opened = openThread(dispatch, { botId: target.botId, threadId: target.threadId }, state, showThreads);
    if (target.messageId) dispatch({ type: "focusMessage", threadId: target.threadId, messageId: target.messageId,
      loadOlder: opened || undefined });
    // The conversation is in the main window; on a phone the inbox is a sheet over it.
    if (phone) closeInbox();
  }, [view, state, dispatch, showThreads, phone]);

  const run = useCallback((row: InboxRow, action: QuickAction) => {
    if (action === "allow" || action === "deny") answer(row, { behavior: action });
    else if (action === "close") answer(row, closeResponse(row));
    else if (action === "done") doneInboxRow(row);
    else if (action === "open") openInChat(row);
    else { readInboxRow(row); openInbox({ reading: row.id }); }
  }, [answer, openInChat]);

  /** The bot a line is from: its face leads the line's card and its colour is on the card's answer. None for a teammate's line. */
  const askerOf = (row: InboxRow) => (row.from.botId ? state.bots.find((bot) => bot.id === row.from.botId) : undefined);

  return { run, answer, decide, openInChat, askerOf };
}
