// Asking before a bot uses the person's own computer. When a turn reaches this computer without the person having
// picked it as the place, its first screen call waits on one plain card, Allow once or Deny, at every approval level
// except Full access, which is the person's grant to act without asking. The answer covers that turn
// only. Pending asks live in memory; a card left by a previous run is closed.
import { optionCardsForTools } from "./message-db.ts";
import type { Store } from "./store.ts";
import {
  cleanAppName,
  cleanComputerAction,
  cleanSiteName,
  YOUR_COMPUTER_TOOL,
  type YourComputerCall,
} from "../shared/your-computer.ts";
import {
  cancelComputerActionConfirms,
  gateComputerActionConfirm,
  hasPendingComputerActionConfirm,
  postYourComputerCard,
  resolveComputerActionConfirm,
  settleYourComputerCard,
  type ComputerActionConfirmQuery,
  type YourComputerBot,
  type YourComputerBus,
} from "./computer-action-confirm.ts";

export { gateComputerActionConfirm, type YourComputerBus };

export type YourComputerGateCall = YourComputerCall & { confirm?: ComputerActionConfirmQuery };

export const YOUR_COMPUTER_WAITING =
  "OpenMausBot is asking the person whether you may use their own computer, and they have not answered yet, so this call was NOT performed and nothing happened on their screen. Do not ask them again in chat: the question is already in front of them. To keep waiting, take a screenshot (each call waits up to 45 seconds); meanwhile you may work on anything that does not need their computer.";

/** The claim fails with this, so the turn is told why without a failed-turn row: the person chose, nothing broke. */
export const YOUR_COMPUTER_DECLINED =
  "the person said no to using their own computer. Finish without it: use your own browser, a cloud computer or a connected app, or give them the links to do it themselves";
const YOUR_COMPUTER_ENDED = "the request ended before the person answered whether you may use their computer";

export class YourComputerDeclined extends Error {
  readonly declined = true;
  constructor(message: string) {
    super(message);
    this.name = "YourComputerDeclined";
  }
}

export function yourComputerDeclined(error: unknown): boolean {
  return error instanceof YourComputerDeclined;
}

interface Pending {
  threadId: string;
  generation: string;
  messageId: string;
  botId?: string;
  store: Store;
  resolve: (allowed: boolean, why?: string) => void;
}

const pending = new Map<string, Pending>();

/** The cleaned call a computer-control request carries in its query, or nothing. */
export function yourComputerCallFrom(query: URLSearchParams): YourComputerGateCall | undefined {
  const app = cleanAppName(query.get("app"));
  const site = cleanSiteName(query.get("site"));
  const action = cleanComputerAction(query.get("action"));
  // Any confirm=1 query always populates `confirm` so invalid or missing fp fails closed in gateComputerActionConfirm.
  const confirm = query.get("confirm") === "1"
    ? { ...(action ? { action } : {}), fp: query.get("fp") ?? "" }
    : undefined;
  if (query.get("files") === "1") return { files: true, ...(confirm ? { confirm } : {}) };
  return app || site || confirm
    ? { ...(app ? { app } : {}), ...(site ? { site } : {}), ...(confirm ? { confirm } : {}) }
    : undefined;
}

/** Resolves when the person allows; rejects with YourComputerDeclined when they deny or the request ends first. */
export function askToUseYourComputer(
  bus: YourComputerBus,
  bot: YourComputerBot | undefined,
  owner: { threadId: string; generation: string },
  call?: YourComputerCall,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    // The card exists before the entry, so an answer or a cancellation can always settle it.
    const { requestId, messageId } = postYourComputerCard(bus, bot, owner.threadId, call);
    pending.set(requestId, {
      threadId: owner.threadId, generation: owner.generation, messageId, botId: bot?.id, store: bus.store,
      resolve: (allowed, why) => (allowed ? resolve() : reject(new YourComputerDeclined(why ?? YOUR_COMPUTER_DECLINED))),
    });
  });
}

/** True when it settled one of these asks; call before handing an answer to the engine. */
export function resolveYourComputerAsk(requestId: string, behavior: string | undefined): boolean {
  const entry = pending.get(requestId);
  if (!entry) return resolveComputerActionConfirm(requestId, behavior);
  pending.delete(requestId);
  const allowed = behavior === "allow";
  settleYourComputerCard(entry, allowed ? "allow" : "deny", "user");
  entry.resolve(allowed);
  return true;
}

/** Closes what a request left open: every ask in the thread, or only its own generation's. */
export function cancelYourComputerAsks(threadId: string, generation?: string): void {
  cancelComputerActionConfirms(threadId, generation);
  for (const [requestId, entry] of pending) {
    if (entry.threadId !== threadId || (generation !== undefined && entry.generation !== generation)) continue;
    pending.delete(requestId);
    settleYourComputerCard(entry, "deny", "system");
    entry.resolve(false, YOUR_COMPUTER_ENDED);
  }
}

/** What the screen call is told while the person has not answered this generation's ask. */
export function yourComputerWaiting(threadId: string, generation: string): string | undefined {
  for (const entry of pending.values()) if (entry.threadId === threadId && entry.generation === generation) return YOUR_COMPUTER_WAITING;
  return undefined;
}

/** Asks live in memory only: a card a previous run left open can never be answered, so it is closed at startup. */
export function dismissStaleYourComputerCards(store: Store): number {
  let dismissed = 0;
  for (const { threadId, messageId } of optionCardsForTools([YOUR_COMPUTER_TOOL])) {
    const card = store.messagesFor(threadId).find((message) => message.id === messageId)?.card;
    if (!card?.requestId || card.answered || card.dismissed || pending.has(card.requestId) || hasPendingComputerActionConfirm(card.requestId)) continue;
    if (store.patchMessage(threadId, messageId, { card: { ...card, answered: "deny", dismissed: true } })) dismissed += 1;
  }
  return dismissed;
}

/**
 * Asks before waiting for this computer, and once more after the wait if the turn dropped below Full access while
 * it waited, so a thread switched to Ask mid-wait never gets the screen without a card. In that rare case the host
 * stays held while the person answers; a Deny fails the claim and no screen call runs.
 */
export async function claimWithYourComputerConsent(askNow: () => boolean, ask: () => Promise<void>, bind: () => Promise<void>): Promise<void> {
  const askedFirst = askNow();
  if (askedFirst) await ask();
  await bind();
  if (!askedFirst && askNow()) await ask();
}
