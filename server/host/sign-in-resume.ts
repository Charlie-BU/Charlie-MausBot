// A pass sends nothing again and rewrites no notice until the AI's status, read afresh, says it is signed in, and it
// acts only on what was left before the sign-in it answers. Only refusals the driver proves never reached the model are
// kept, so sending one again repeats no work.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SIGNED_IN_AGAIN, signInNotice } from "../../shared/sign-in-notice.ts";
import { sameModelSelection } from "../../shared/thread-model.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import { writeFileAtomic } from "../atomic.ts";
import { chatNotice } from "../chat-notices.ts";
import { isFreshStart } from "../fresh-start.ts";
import type { QuotaRequest } from "../quota-switch.ts";
import { createSignInGuard, type SignInGuardDeps } from "./sign-in-guard.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import type { Message, Store } from "../store.ts";
import { nothingRan } from "../turn-outcome.ts";
import type { UsageTrigger } from "../usage-ledger.ts";

export const RESUME_WINDOW_MS = 24 * 60 * 60_000;
const NOTICE_TTL_MS = 30 * 24 * 60 * 60_000;
export const RECHECK_MS = 15_000;
const RECHECK_MAX_MS = 5 * 60_000;
/** Status reads that did not say signed in, in a row, before an AI's waiting messages wait for its next sign-in. */
export const RECHECKS_UNANSWERED = 5;

export interface SignInWait {
  botId: string;
  threadId: string;
  messageId: string;
  selection: ModelSelection;
  trigger?: UsageTrigger;
  failedAt: number;
  guard?: string;
}

export interface SignedOutNotice { instanceId: string; threadId: string; messageId: string; at: number }

interface Saved { waiting?: SignInWait[]; notices?: SignedOutNotice[] }

const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const savedWait = (row: unknown): row is SignInWait => {
  const wait = row as Partial<SignInWait> | null;
  return Boolean(wait) && text(wait!.botId) && text(wait!.threadId) && text(wait!.messageId) && Number.isFinite(wait!.failedAt)
    && text(wait!.selection?.instanceId) && typeof wait!.selection?.model === "string";
};
const savedNotice = (row: unknown): row is SignedOutNotice => {
  const notice = row as Partial<SignedOutNotice> | null;
  return Boolean(notice) && text(notice!.instanceId) && text(notice!.threadId) && text(notice!.messageId) && Number.isFinite(notice!.at);
};

export interface SignInResumeDeps {
  file?: string;
  store: Pick<Store, "activePath" | "messagesFor" | "taskByThread" | "projectBotForTask" | "patchMessage">;
  /** The AI's status, read afresh: null unless it says it is signed in, else whether the instance read still stands. */
  signedInNow(instanceId: string): Promise<(() => boolean) | null>;
  engineName(instanceId: string): string;
  /** The conversation is working or has messages queued. */
  busy(botId: string, threadId: string): boolean;
  atCapacity(botId: string, threadId: string): boolean;
  current?(wait: SignInWait, message: Message): boolean;
  /** Sends `message` again as its conversation's Retry does. */
  retry(wait: SignInWait, message: Message): Promise<unknown>;
  now?: () => number;
  after?: (ms: number, run: () => void) => void;
  log?: (line: string) => void;
}

export function createSignInResume(deps: SignInResumeDeps) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.warn(line));
  const after = deps.after ?? ((ms: number, run: () => void) => { setTimeout(run, ms).unref?.(); });
  let waiting: SignInWait[] = [];
  let notices: SignedOutNotice[] = [];
  const signedInAt = new Map<string, number>();
  const chains = new Map<string, Promise<void>>();
  const queuedPasses = new Map<string, Promise<void>>();
  const rechecks = new Map<string, { ms: number; armed: boolean; unanswered: number }>();

  const prune = (): void => {
    const at = now();
    waiting = waiting.filter((wait) => wait.failedAt <= at && at - wait.failedAt < RESUME_WINDOW_MS);
    notices = notices.filter((notice) => at - notice.at < NOTICE_TTL_MS);
  };

  if (deps.file) {
    try {
      const saved = JSON.parse(readFileSync(deps.file, "utf8")) as unknown;
      const rows = (key: keyof Saved) => saved && typeof saved === "object" && Array.isArray((saved as Saved)[key]) ? (saved as Record<string, unknown[]>)[key]! : [];
      const latest = new Map<string, SignInWait>();
      for (const wait of rows("waiting").filter(savedWait)) {
        const previous = latest.get(wait.threadId);
        if (!previous || previous.failedAt < wait.failedAt) latest.set(wait.threadId, wait);
      }
      waiting = [...latest.values()];
      notices = rows("notices").filter(savedNotice);
      const dropped = rows("waiting").length + rows("notices").length - waiting.length - notices.length;
      if (dropped) log(`sign-in resume: left out ${dropped} unreadable saved rows`);
    } catch {}
    prune();
  }

  const save = (): boolean => {
    prune();
    if (!deps.file) return true;
    try {
      writeFileAtomic(deps.file, JSON.stringify({ waiting, notices } satisfies Saved), { mode: 0o600 });
      return true;
    } catch (error) {
      log(`sign-in resume: could not save: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };

  const resumable = (wait: SignInWait): Message | "park" | null => {
    const { store } = deps;
    const task = store.taskByThread(wait.botId, wait.threadId);
    if (!task || task.archivedAt !== undefined || deps.busy(wait.botId, wait.threadId)) return null;
    const all = store.messagesFor(wait.threadId);
    if (all.some((row) => row.id !== wait.messageId && (row.role === "user" || isFreshStart(row)) && row.at >= wait.failedAt)) return null;
    const path = store.activePath(wait.threadId);
    const at = path.findIndex((message) => message.id === wait.messageId);
    const message = path[at];
    if (!message || message.role !== "user" || message.kind !== "text" || !message.text || message.peerAsk || message.relayed || message.via || message.fromApp || message.reaction ||
        message.automated || message.requestCancelled || message.pointed || message.attachments?.length) return null;
    if (deps.current && !deps.current(wait, message)) return null;
    const answered = message.replyToId ? all.find((row) => row.id === message.replyToId) : undefined;
    if (answered?.widget || answered?.app) return null;
    const since = path.slice(at + 1);
    if (since.some((row) => row.role === "user" || isFreshStart(row)) || !nothingRan(since, 0, undefined)) return null;
    if (!sameModelSelection(store.projectBotForTask(wait.botId, wait.threadId)?.modelSelection, wait.selection)) return null;
    return deps.atCapacity(wait.botId, wait.threadId) ? "park" : message;
  };

  const signedInAgainTool = (instanceId: string): NonNullable<Message["tool"]> => {
    const engine = deps.engineName(instanceId);
    return { name: `notice: ${chatNotice(SIGNED_IN_AGAIN, { engine })}`, nameCode: SIGNED_IN_AGAIN, nameParams: { engine }, ok: true };
  };

  const recheckState = (instanceId: string) => {
    const state = rechecks.get(instanceId) ?? { ms: RECHECK_MS, armed: false, unanswered: 0 };
    rechecks.set(instanceId, state);
    return state;
  };
  const resetRecheck = (instanceId: string): void => {
    const state = recheckState(instanceId);
    state.ms = RECHECK_MS;
    state.unanswered = 0;
  };

  const recheck = (instanceId: string, unanswered: boolean): void => {
    const state = recheckState(instanceId);
    state.unanswered = unanswered ? state.unanswered + 1 : 0;
    if (state.armed || state.unanswered >= RECHECKS_UNANSWERED) return;
    state.armed = true;
    after(state.ms, () => {
      if (rechecks.get(instanceId) !== state) return;
      state.armed = false;
      void pass(instanceId);
    });
    state.ms = Math.min(state.ms * 2, RECHECK_MAX_MS);
  };

  const run = async (instanceId: string): Promise<void> => {
    const signedInWhen = signedInAt.get(instanceId);
    if (signedInWhen === undefined) return;
    const mine = (row: { selection?: ModelSelection; instanceId?: string; failedAt?: number; at?: number }) =>
      (row.selection?.instanceId ?? row.instanceId) === instanceId && (row.failedAt ?? row.at ?? 0) < signedInWhen;
    if (!waiting.some(mine) && !notices.some(mine)) return;
    const state = recheckState(instanceId);
    const stands = await deps.signedInNow(instanceId).catch(() => null);
    if (rechecks.get(instanceId) !== state) return;
    if (!stands) {
      if (waiting.some(mine) || notices.some(mine)) recheck(instanceId, true);
      return;
    }
    prune();
    let parked = false;
    for (const wait of waiting.filter(mine)) {
      if (rechecks.get(instanceId) !== state) return;
      if (!stands()) break;
      if (!waiting.includes(wait)) continue;
      const message = now() - wait.failedAt < RESUME_WINDOW_MS ? resumable(wait) : null;
      if (message === "park") {
        parked = true;
        continue;
      }
      // Persist consumption before dispatch. A restart cannot know if an interrupted send reached the provider.
      waiting = waiting.filter((other) => other !== wait);
      if (save() && message) {
        try {
          await deps.retry(wait, message);
        } catch (error) {
          log(`sign-in resume: could not send ${wait.threadId}'s message again: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    if (rechecks.get(instanceId) !== state) return;
    if (!stands()) {
      save();
      recheck(instanceId, true);
      return;
    }
    for (const notice of notices.filter(mine)) {
      const row = deps.store.messagesFor(notice.threadId).find((message) => message.id === notice.messageId);
      if (row?.tool?.setup && signInNotice(row)) deps.store.patchMessage(notice.threadId, notice.messageId, { tool: signedInAgainTool(instanceId) });
      notices = notices.filter((other) => other !== notice);
    }
    save();
    if (parked) recheck(instanceId, false);
    else resetRecheck(instanceId);
  };

  const pass = (instanceId: string): Promise<void> => {
    const waitingToStart = queuedPasses.get(instanceId);
    if (waitingToStart) return waitingToStart;
    const next = (chains.get(instanceId) ?? Promise.resolve()).then(() => {
      queuedPasses.delete(instanceId);
      return run(instanceId);
    }).catch((error: unknown) => log(`sign-in resume: ${error instanceof Error ? error.message : String(error)}`));
    queuedPasses.set(instanceId, next);
    chains.set(instanceId, next);
    return next;
  };

  const signedInSince = (instanceId: string, at: number) => (signedInAt.get(instanceId) ?? -Infinity) > at;

  return {
    cancel(instanceId: string): void {
      signedInAt.delete(instanceId);
      rechecks.delete(instanceId);
      if (!waiting.some((wait) => wait.selection.instanceId === instanceId)) return;
      waiting = waiting.filter((wait) => wait.selection.instanceId !== instanceId);
      save();
    },
    waitingForSignIn(threadId: string): boolean {
      const wait = waiting.find((one) => one.threadId === threadId);
      return Boolean(wait && now() - wait.failedAt < RESUME_WINDOW_MS && resumable(wait));
    },
    /** A person's own message its AI's sign-out stopped before the model saw it, once that turn has settled and no other AI
     * carried it on. */
    waiting(wait: SignInWait): Promise<void> | undefined {
      if (waiting.some((other) => other.botId === wait.botId && other.threadId === wait.threadId && other.failedAt > wait.failedAt)) return undefined;
      waiting = waiting.filter((other) => other.botId !== wait.botId || other.threadId !== wait.threadId).concat(wait);
      save();
      return signedInSince(wait.selection.instanceId, wait.failedAt) ? pass(wait.selection.instanceId) : undefined;
    },
    /** A signed-out notice row a conversation shows. */
    noticed(notice: SignedOutNotice): Promise<void> | undefined {
      notices.push(notice);
      save();
      return signedInSince(notice.instanceId, notice.at) ? pass(notice.instanceId) : undefined;
    },
    /** Something says this AI is signed in again: a status read, or a sign-in in the app. */
    signedIn(instanceId: string): Promise<void> {
      signedInAt.set(instanceId, now());
      resetRecheck(instanceId);
      return pass(instanceId);
    },
    /** After a restart: each AI with a conversation still waiting or a notice still showing is asked once. */
    resumeSaved(): Promise<void> {
      const at = now();
      const engines = new Set([...waiting.map((wait) => wait.selection.instanceId), ...notices.map((notice) => notice.instanceId)]);
      for (const instanceId of engines) if (!signedInAt.has(instanceId)) signedInAt.set(instanceId, at);
      return Promise.all([...engines].map(pass)).then(() => undefined);
    },
  };
}

export type SignInResume = ReturnType<typeof createSignInResume>;

/** Both sign-in events, a status read that turns signed in and a sign-in in the app, clear the takeover's hold before a
 * pass, so the turn it sends again is not held at its start. */
export function createSignInResumeHost(deps: Omit<SignInResumeDeps, "file" | "signedInNow" | "retry" | "current"> & Omit<SignInGuardDeps, "engine"> & {
  dataDir: string;
  registry: Pick<ProviderRegistry, "forgetSnapshots" | "get" | "onSignedIn" | "sawSignedIn">;
  takeover: { signedIn(instanceId: string): void };
  startTurn(botId: string, text: string, opts: { threadId: string; editedMessageId: string; replyTo?: Message; dataContext?: Message["dataContext"]; trigger?: UsageTrigger; sender?: Message["sender"] }): Promise<unknown>;
  replyTarget(threadId: string, id: string): Message | undefined;
  startupRead: Promise<unknown> | null;
}) {
  const { registry } = deps;
  const guard = createSignInGuard({ ...deps, engine: (id) => registry.get(id) ?? undefined });
  const revision = new Map<string, number>();
  const resume = createSignInResume({
    ...deps, current: guard.current,
    file: join(deps.dataDir, "sign-in-resume.json"),
    signedInNow: async (instanceId) => {
      registry.forgetSnapshots();
      const instance = registry.get(instanceId);
      const snapshot = await instance?.snapshot();
      const stands = () => Boolean(instance) && registry.get(instanceId) === instance;
      return stands() && snapshot?.state === "available" && snapshot.authenticated === true ? stands : null;
    },
    retry: (wait, message) => deps.startTurn(wait.botId, message.text ?? "", {
      threadId: wait.threadId, editedMessageId: message.id, dataContext: message.dataContext,
      ...(message.replyToId ? { replyTo: deps.replyTarget(wait.threadId, message.replyToId) } : {}),
      ...(wait.trigger ? { trigger: wait.trigger } : {}), ...(message.sender ? { sender: message.sender } : {}),
    }),
  });
  const signedIn = (instanceId: string): void => {
    deps.takeover.signedIn(instanceId);
    void resume.signedIn(instanceId);
  };
  registry.onSignedIn(signedIn);
  void Promise.resolve(deps.startupRead).then(() => resume.resumeSaved());
  /** A sign-in made in the app: the status read that later finds it is the same sign-in, not another. */
  const appSignedIn = (instanceId: string): void => {
    registry.sawSignedIn(instanceId);
    signedIn(instanceId);
  };
  const cancel = (id: string) => {
    revision.set(id, (revision.get(id) ?? 0) + 1);
    resume.cancel(id);
  };
  const prepare = (botId: string, threadId: string, request: QuotaRequest, trigger?: UsageTrigger) => {
    const wait = guard.capture(botId, threadId, request, trigger, Date.now());
    if (!wait) return null;
    const id = wait.selection.instanceId;
    const version = revision.get(id);
    return () => {
      if (revision.get(id) === version && deps.request(threadId) === request && !request.stopped) void resume.waiting(wait);
    };
  };
  return { cancel, prepare, appSignedIn, waitingForSignIn: resume.waitingForSignIn, noticed: resume.noticed };
}
