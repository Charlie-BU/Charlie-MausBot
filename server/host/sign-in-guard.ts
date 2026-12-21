import { createHash } from "node:crypto";

import { approvalModeFor } from "../../shared/approval-mode.ts";
import type { Message, Store } from "../store.ts";
import { ownRequest, type QuotaRequest } from "../quota-switch.ts";
import type { UsageTrigger } from "../usage-ledger.ts";
import type { SignInWait } from "./sign-in-resume.ts";

type Engine = { driverKind: string; instanceId: string; enabled?: boolean };
export interface SignInGuardDeps {
  store: Pick<Store, "activePath" | "bot" | "taskByThread" | "projectBotForTask">;
  home(): { admin: string | null } | null;
  request(threadId: string): QuotaRequest | undefined;
  engine(instanceId: string): Engine | undefined;
  configured(instanceId: string): unknown;
  enabled(): boolean;
  refusal(instance: Engine): string | undefined;
}

/** A sign-in authorizes neither a different request nor a change of owner, permissions, engine or working folder. */
export function createSignInGuard(deps: SignInGuardDeps) {
  const live = new WeakMap<SignInWait, { request: QuotaRequest; engine: Engine }>();
  const fingerprint = (wait: SignInWait, message: Message): string | undefined => {
    const { botId, threadId, messageId, selection, trigger } = wait;
    const home = deps.home();
    const engine = deps.engine(selection.instanceId);
    const bot = deps.store.bot(botId);
    const task = deps.store.taskByThread(botId, threadId);
    const current = deps.store.projectBotForTask(botId, threadId);
    if (!home || !deps.enabled() || !engine || engine.enabled === false || deps.refusal(engine) ||
        !bot || bot.hidden || !current || !task || task.archivedAt !== undefined ||
        message.id !== messageId || (trigger && trigger.kind !== "user" && trigger.kind !== "owner")) return;
    const original = live.get(wait);
    const request = deps.request(threadId);
    if (original && (original.engine !== engine || original.request !== request)) return;
    if (request && (!ownRequest(request, undefined, false) || request.messageId !== messageId || request.generations.size !== 1)) return;
    return createHash("sha256").update(JSON.stringify([
      home.admin, botId, threadId, messageId, message.at, message.text, message.replyToId, message.sender, message.dataContext,
      wait.failedAt, trigger, selection, engine.driverKind, deps.configured(selection.instanceId), approvalModeFor(current),
      current.alwaysAllow, current.approvalGrant, task.projectId, task.cwd === undefined ? bot.cwd : task.cwd,
      current.home, current.movedTo, current.section, current.managedSections, current.chiefOfStaff, current.visibility,
      current.computer, current.cloudBackend, current.autoStartVps, current.vpsAlias, current.browser, current.browserProfile,
      current.composio, current.connectorScopes, current.connectorTools, current.phoneApps, current.teamFilesEdit, current.outbound,
      current.mcpServers, current.toolScope, current.toolsOff, current.assignedSkills, current.fallback,
    ])).digest("hex");
  };
  return {
    capture(botId: string, threadId: string, request: QuotaRequest, trigger: UsageTrigger | undefined, failedAt: number): SignInWait | null {
      const selection = deps.store.projectBotForTask(botId, threadId)?.modelSelection;
      if (!request.messageId || !selection || deps.request(threadId) !== request) return null;
      const engine = deps.engine(selection.instanceId);
      const message = deps.store.activePath(threadId).findLast((row) => row.role === "user");
      if (!engine || !message) return null;
      const wait: SignInWait = { botId, threadId, messageId: request.messageId, selection: { ...selection }, failedAt, trigger };
      live.set(wait, { request, engine });
      wait.guard = fingerprint(wait, message);
      return wait.guard ? wait : null;
    },
    current(wait: SignInWait, message: Message): boolean {
      return Boolean(wait.guard) && wait.guard === fingerprint(wait, message);
    },
  };
}
