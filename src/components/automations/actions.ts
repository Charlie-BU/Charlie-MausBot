// What a person can do to an automation, the same from the page, its panel and the chat card.
import { useRef, useState } from "react";

import { automationRunThread, type Automation } from "@/lib/automations";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import type { RoutineRun } from "@/lib/routines";
import { useShowThreads } from "@/lib/thread-preferences";
import { loadWebhookCredentials, removeWebhookCredential, saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import type { WebhookCredential } from "@/lib/webhooks";
import { api, openThread, useStore, type Action } from "@/state/store";

export function requestRoutineDeletion(dispatch: (action: Action) => void, routineId: string) {
  return new Promise<void>((resolve, reject) => {
    dispatch({ type: "deleteRoutine", routineId, onDeleted: resolve, onError: reject });
  });
}

export function useAutomationActions() {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const running = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  /** What the error is about, e.g. "toggle:<id>", so it shows beside the thing that was clicked. */
  const [errorFor, setErrorFor] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const attempt = async (key: string, work: () => Promise<unknown>) => {
    // State alone cannot block another activation before React commits disabled.
    if (running.current) return false;
    running.current = true;
    setBusy(key);
    setError("");
    setErrorFor(null);
    try { await work(); return true; }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); setErrorFor(key); return false; }
    finally { running.current = false; setBusy(null); }
  };

  const toggle = (automation: Automation) => attempt(`toggle:${automation.id}`, async () => {
    if (automation.kind === "schedule") {
      const response = await api(`/api/routines/${automation.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !automation.enabled }) });
      dispatch({ type: "routinePatched", routine: response.routine });
      return;
    }
    const response = await api(`/api/webhooks/${automation.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !automation.enabled, verificationPending: false }) });
    dispatch({ type: "webhookPatched", webhook: response.webhook });
  });

  const runNow = (automation: Automation, onStarted?: (run: RoutineRun) => void) => attempt(`run:${automation.id}`, async () => {
    if (automation.kind === "schedule") {
      const run = await new Promise<RoutineRun>((resolve, reject) => {
        dispatch({ type: "runRoutine", routineId: automation.id, onStarted: resolve, onError: reject });
      });
      onStarted?.(run);
      return;
    }
    await api(`/api/webhooks/${automation.id}/test`, {
      method: "POST", body: JSON.stringify({ event: "openmaus.test", message: "A test run from Automations" }),
    });
  });

  const deleteConfirmed = async (automation: Automation): Promise<boolean> => {
    if (automation.kind === "schedule") {
      return attempt(`delete:${automation.id}`, () => requestRoutineDeletion(dispatch, automation.id));
    }
    return attempt(`delete:${automation.id}`, async () => {
      await api(`/api/webhooks/${automation.id}`, { method: "DELETE" });
      dispatch({ type: "webhookDeleted", webhookId: automation.id });
      removeWebhookCredential(webhookCredentialStore(), automation.id);
    });
  };

  /** The address another app sends to, as the server keeps it: the owning bot may already have given it to an app, so
   * copying never replaces it. Only one from before addresses were kept, and not copied here before, gets a new one. */
  const copyAddress = (webhookId: string, replace = false) => attempt(`copy:${webhookId}`, async () => {
    let credential: WebhookCredential | undefined;
    if (!replace) {
      credential = await api(`/api/webhooks/${webhookId}/address`).then((response) => response.credential as WebhookCredential, () => undefined)
        ?? loadWebhookCredentials(webhookCredentialStore())[webhookId];
      if (credential) saveWebhookCredential(webhookCredentialStore(), webhookId, credential);
    }
    if (!credential) {
      const response = await api(`/api/webhooks/${webhookId}/rotate`, { method: "POST" });
      credential = response.credential as WebhookCredential;
      dispatch({ type: "webhookPatched", webhook: response.webhook });
      saveWebhookCredential(webhookCredentialStore(), webhookId, credential);
    }
    if (await copyText(credential.url) !== "copied") throw new Error(t("automations.address.copyAddressFailed"));
    setCopied(webhookId);
    setTimeout(() => setCopied((current) => (current === webhookId ? null : current)), 1_800);
  });

  const runThread = (run: RoutineRun) => automationRunThread([...state.bots, ...state.groups], run);
  const openRun = (automation: Automation, run: RoutineRun | undefined) => {
    const threadId = run && runThread(run);
    if (threadId) openThread(dispatch, { botId: automation.botId, threadId }, state, showThreads);
  };

  /** Stops a run that waits on the person, for when the question it waits on was settled somewhere else. */
  const cancelRun = (automation: Automation, run: RoutineRun) => attempt(`cancel:${automation.id}`, async () => {
    const response = await api(`/api/routine-runs/${run.id}/cancel`, { method: "POST" });
    if (response.run) dispatch({ type: "routineRunPatched", run: response.run });
  });

  return { attempt, busy, error, errorFor, setError, copied, toggle, runNow, deleteConfirmed, copyAddress, runThread, openRun, cancelRun };
}
