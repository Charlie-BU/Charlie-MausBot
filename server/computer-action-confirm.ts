import { newId } from "./contracts.ts";
import { CONTROL_HANDED_BACK, CONTROL_WAITED, type ControlState } from "./control-client.ts";
import { buildNotification, type Notification } from "./notify.ts";
import type { BotRecord, Store } from "./store.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";
import {
  cleanComputerAction,
  YOUR_COMPUTER_TOOL,
  yourComputerQuestion,
  yourComputerText,
  type YourComputerCall,
} from "../shared/your-computer.ts";

export interface YourComputerBus {
  store: Store;
  notify?: (notification: Notification | null) => void;
}

export type YourComputerBot = Pick<BotRecord, "id" | "name" | "color" | "avatarUrl" | "notifications">;

export const ACTION_CONFIRM_TTL_MS = 2 * 60_000;
const FP_HEX = /^[a-f0-9]{16,64}$/;
const TURN_ENDED_TEXT = "This turn no longer has this computer, so this call was not performed.";

export interface ComputerActionConfirmQuery {
  action?: string;
  fp: string;
}

export interface ActionConfirmGateOptions {
  askedAt: number;
  deadline: number;
  actWithinMs: number;
  signal?: AbortSignal;
  helpOpen: boolean;
  active: () => boolean;
  heldByPerson: () => boolean;
  now?: () => number;
}

interface PendingConfirm {
  entryKey: string;
  threadId: string;
  generation: string;
  messageId: string;
  botId?: string;
  store: Store;
  settled: Promise<void>;
  notifySettled: () => void;
}

const pending = new Map<string, PendingConfirm>();
const pendingByKey = new Map<string, string>();
const allowed = new Map<string, number>();
const denied = new Map<string, number>();

export function postYourComputerCard(
  bus: YourComputerBus,
  bot: YourComputerBot | undefined,
  threadId: string,
  call?: YourComputerCall,
): { requestId: string; messageId: string } {
  const { store } = bus;
  const { key, params } = yourComputerQuestion(call);
  const title = yourComputerText(key, params);
  const name = bot?.name ?? "The bot";
  const room = store.groupByThread(threadId);
  const requestId = newId();
  const action = cleanComputerAction(call?.action);
  const yourComputer = action
    ? { action }
    : call?.files
      ? { files: true }
      : call
        ? { ...(call.app ? { app: call.app } : {}), ...(call.site ? { site: call.site } : {}) }
        : {};
  const message = store.appendMessage(threadId, {
    role: "bot",
    kind: "options",
    ...(room && bot ? { from: { botId: bot.id, name: bot.name, color: bot.color } } : {}),
    card: {
      title,
      subtitle: yourComputerText("approval.yourComputer.detail", { name }),
      options: ["Allow once", "Deny"],
      requestId,
      requestType: "permission",
      tool: YOUR_COMPUTER_TOOL,
      yourComputer,
    },
  });
  if (bot) {
    const task = store.projectBotForTask(bot.id, threadId);
    if (task?.busy) store.setTaskActivity(bot.id, threadId, "waiting-on-you");
    bus.notify?.(buildNotification("approval", bot, threadId, title, {
      avatarUrl: bot.avatarUrl, ...(room && !room.dm ? { group: { id: room.id, name: room.name } } : {}),
    }));
  }
  return { requestId, messageId: message.id };
}

export function settleYourComputerCard(
  entry: { store: Store; threadId: string; messageId: string; botId?: string },
  answer: "allow" | "deny",
  source: "user" | "system",
): void {
  const card = entry.store.messagesFor(entry.threadId).find((message) => message.id === entry.messageId)?.card;
  if (card && !card.answered) {
    entry.store.patchMessage(entry.threadId, entry.messageId, {
      card: { ...card, answered: answer, dismissed: source !== "user" },
    });
  }
  const task = entry.botId ? entry.store.projectBotForTask(entry.botId, entry.threadId) : null;
  if (turnWaitedOnPerson(task)) entry.store.setTaskActivity(task.id, entry.threadId, "working");
}

export function computerActionWaitingText(action?: string): string {
  const what = action ? `"${action}"` : "this computer action";
  return `OpenMausBot is asking the person whether to allow ${what} on their computer, and they have not answered yet, so this call was NOT performed. Do not ask them again in chat: the confirmation card is already in front of them. Retry the exact same call to keep waiting (each call waits up to 45 seconds).`;
}

export function computerActionDeniedText(action?: string): string {
  const what = action ? `"${action}"` : "this computer action";
  return `The person denied ${what} on their computer, so it was not performed. Do not retry it without asking them first.`;
}

function purgeExpired(now: number): void {
  for (const [key, expiresAt] of allowed) if (expiresAt <= now) allowed.delete(key);
  for (const [key, expiresAt] of denied) if (expiresAt <= now) denied.delete(key);
}

function waitWithin(promise: Promise<void>, ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    timer.unref?.();
    signal?.addEventListener("abort", finish, { once: true });
    void promise.then(finish, finish);
  });
}

function openOrFindPending(
  bus: YourComputerBus,
  bot: YourComputerBot | undefined,
  owner: { threadId: string; generation: string },
  entryKey: string,
  action: string | undefined,
): PendingConfirm {
  const existingId = pendingByKey.get(entryKey);
  const existing = existingId ? pending.get(existingId) : undefined;
  if (existing) return existing;

  const { requestId, messageId } = postYourComputerCard(bus, bot, owner.threadId, action ? { action } : {});
  let notifySettled = () => {};
  const settled = new Promise<void>((resolve) => { notifySettled = resolve; });
  const created: PendingConfirm = {
    entryKey,
    threadId: owner.threadId,
    generation: owner.generation,
    messageId,
    botId: bot?.id,
    store: bus.store,
    settled,
    notifySettled,
  };
  pending.set(requestId, created);
  pendingByKey.set(entryKey, requestId);
  return created;
}

/** Null when allowed (consuming one-time grant); otherwise a held ControlState with waiting or denied guidance. */
export function checkComputerActionConfirm(
  bus: YourComputerBus,
  bot: YourComputerBot | undefined,
  owner: { threadId: string; generation: string },
  confirm: ComputerActionConfirmQuery,
  now: () => number = Date.now,
): ControlState | null {
  if (!confirm || typeof confirm.fp !== "string" || !FP_HEX.test(confirm.fp)) {
    return { held: true, helpOpen: false, blockedReason: computerActionDeniedText() };
  }
  const action = cleanComputerAction(confirm.action);
  purgeExpired(now());

  const entryKey = `${owner.threadId}\0${owner.generation}\0${confirm.fp}`;
  if (allowed.has(entryKey)) {
    allowed.delete(entryKey);
    return null;
  }
  if (denied.has(entryKey)) {
    return { held: true, helpOpen: false, blockedReason: computerActionDeniedText(action) };
  }
  openOrFindPending(bus, bot, owner, entryKey, action);
  return { held: true, helpOpen: false, blockedReason: computerActionWaitingText(action) };
}

/** Waits up to `deadline` for the person's answer so the LLM never spin-loops or cancels the card before they click. */
export async function gateComputerActionConfirm(
  bus: YourComputerBus,
  bot: YourComputerBot | undefined,
  owner: { threadId: string; generation: string },
  confirm: ComputerActionConfirmQuery,
  options: ActionConfirmGateOptions,
): Promise<ControlState> {
  const now = options.now ?? Date.now;
  if (!confirm || typeof confirm.fp !== "string" || !FP_HEX.test(confirm.fp)) {
    return { held: true, helpOpen: false, blockedReason: computerActionDeniedText() };
  }
  const action = cleanComputerAction(confirm.action);
  purgeExpired(now());
  const entryKey = `${owner.threadId}\0${owner.generation}\0${confirm.fp}`;

  if (allowed.has(entryKey)) {
    if (now() - options.askedAt > options.actWithinMs) {
      return { held: true, helpOpen: options.helpOpen, blockedReason: CONTROL_WAITED };
    }
    allowed.delete(entryKey);
    return { held: false, helpOpen: options.helpOpen };
  }
  if (denied.has(entryKey)) {
    return { held: true, helpOpen: false, blockedReason: computerActionDeniedText(action) };
  }

  const entry = openOrFindPending(bus, bot, owner, entryKey, action);
  await waitWithin(entry.settled, options.deadline - now(), options.signal);
  purgeExpired(now());

  if (options.signal?.aborted || !options.active()) {
    return { held: true, helpOpen: options.helpOpen, blockedReason: TURN_ENDED_TEXT };
  }
  if (options.heldByPerson()) {
    return { held: true, helpOpen: options.helpOpen, blockedReason: CONTROL_HANDED_BACK };
  }
  if (denied.has(entryKey)) {
    return { held: true, helpOpen: false, blockedReason: computerActionDeniedText(action) };
  }
  if (allowed.has(entryKey)) {
    // Allow arrived past actWithinMs: keep the single-use grant unconsumed so the immediate retry proceeds.
    if (now() - options.askedAt > options.actWithinMs) {
      return { held: true, helpOpen: options.helpOpen, blockedReason: CONTROL_WAITED };
    }
    allowed.delete(entryKey);
    return { held: false, helpOpen: options.helpOpen };
  }
  return { held: true, helpOpen: false, blockedReason: computerActionWaitingText(action) };
}

export function resolveComputerActionConfirm(
  requestId: string,
  behavior: string | undefined,
  now: () => number = Date.now,
): boolean {
  const entry = pending.get(requestId);
  if (!entry) return false;
  pending.delete(requestId);
  if (pendingByKey.get(entry.entryKey) === requestId) pendingByKey.delete(entry.entryKey);
  const ok = behavior === "allow";
  settleYourComputerCard(entry, ok ? "allow" : "deny", "user");
  const expiresAt = now() + ACTION_CONFIRM_TTL_MS;
  if (ok) {
    denied.delete(entry.entryKey);
    allowed.set(entry.entryKey, expiresAt);
  } else {
    allowed.delete(entry.entryKey);
    denied.set(entry.entryKey, expiresAt);
  }
  entry.notifySettled();
  return true;
}

export function cancelComputerActionConfirms(threadId: string, generation?: string): void {
  const prefix = generation !== undefined ? `${threadId}\0${generation}\0` : `${threadId}\0`;
  for (const [requestId, entry] of pending) {
    if (entry.threadId !== threadId || (generation !== undefined && entry.generation !== generation)) continue;
    pending.delete(requestId);
    if (pendingByKey.get(entry.entryKey) === requestId) pendingByKey.delete(entry.entryKey);
    settleYourComputerCard(entry, "deny", "system");
    entry.notifySettled();
  }
  for (const key of allowed.keys()) if (key.startsWith(prefix)) allowed.delete(key);
  for (const key of denied.keys()) if (key.startsWith(prefix)) denied.delete(key);
}

export function hasPendingComputerActionConfirm(requestId: string): boolean {
  return pending.has(requestId);
}

export function resetComputerActionConfirms(): void {
  for (const entry of pending.values()) entry.notifySettled();
  pending.clear();
  pendingByKey.clear();
  allowed.clear();
  denied.clear();
}
