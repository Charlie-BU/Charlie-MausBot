import { BuiAlert, BuiButton, BuiDisclosure, BuiInput, BuiModal, BuiTextArea, SegmentedControl } from "@/beautiful";
// The editor for an automation that runs when another app sends something: who does it and what it does, with the
// rest under More. The words a person sees never say webhook, endpoint or payload.
import { useState } from "react";
import { Cloud, Laptop } from "lucide-react";

import { BotPicker } from "@/components/automations/BotPicker";
import { useOverlayPhase } from "@/components/ModalPresence";
import { t } from "@/lib/i18n";
import { boatCapableEngine } from "@/lib/remote-desktop";
import type { RoutineRunOn } from "@/lib/routines";
import { WEBHOOK_DEFAULT_MAX_PENDING_RUNS, WEBHOOK_MAX_PENDING_RUNS_LIMIT, webhookActivationDefaults, webhookMaxPendingRunsInput, type WebhookCredential, type WebhookTrigger, type WebhookTriggerInput } from "@/lib/webhooks";
import { api, useStore, type Bot } from "@/state/store";

/** A name when the person gives none: the instructions' first words, or the bot's. */
export function suggestedName(prompt: string, bot?: Bot) {
  const first = prompt.trim().split(/[.!?\n]/)[0]?.trim().slice(0, 60);
  return first || `${bot?.name ?? "Bot"} automation`;
}


export function WebhookEditor({ webhook, bots, initialBotId, onClose, onCredential }: { webhook?: WebhookTrigger; bots: Bot[]; initialBotId?: string; onClose: () => void; onCredential: (credential: WebhookCredential, webhookId: string) => void }) {
  const { state, dispatch } = useStore();
  const [botId, setBotId] = useState(webhook?.botId ?? (initialBotId && bots.some((bot) => bot.id === initialBotId) ? initialBotId : bots[0]?.id) ?? "");
  const [name, setName] = useState(webhook?.name ?? "");
  const [prompt, setPrompt] = useState(webhook?.prompt ?? "");
  const [runOn, setRunOn] = useState<RoutineRunOn>(webhook?.runOn ?? "maus");
  const [eventTypes, setEventTypes] = useState((webhook?.eventTypes ?? []).join(", "));
  const [maxPendingRuns, setMaxPendingRuns] = useState(webhook?.maxPendingRuns?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const open = useOverlayPhase() !== "out";
  const cloudReady = Boolean(state.config?.box.configured && boatCapableEngine(state.instances, bots.find((bot) => bot.id === botId)?.modelSelection.instanceId)?.snapshot.state === "available");

  const save = async () => {
    const bot = bots.find((candidate) => candidate.id === botId);
    const pendingLimit = webhookMaxPendingRunsInput(maxPendingRuns);
    if (pendingLimit === undefined) {
      setError(t("automations.editor.app.limitError", { max: WEBHOOK_MAX_PENDING_RUNS_LIMIT }));
      return;
    }
    const input: WebhookTriggerInput = { name: name.trim() || suggestedName(prompt, bot), prompt: prompt.trim(), botId, runOn, ...webhookActivationDefaults(webhook), eventTypes: eventTypes.split(",").map((value) => value.trim()).filter(Boolean), maxPendingRuns: pendingLimit };
    setSaving(true);
    setError("");
    try {
      const response = await api(webhook ? `/api/webhooks/${webhook.id}` : "/api/webhooks", { method: webhook ? "PATCH" : "POST", body: JSON.stringify(input) });
      dispatch({ type: "webhookPatched", webhook: response.webhook });
      onClose();
      if (response.credential) onCredential(response.credential, response.webhook.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BuiModal open={open} blur={false} inline width="min(560px, 100%)" backdropLayer="z-50" busy={saving} allowCloseWhileBusy
      title={webhook ? t("automations.editor.app.editTitle") : t("automations.editor.app.title")} onClose={onClose} closeLabel={t("automations.newBox.cancel")}
      footer={<>
          <BuiButton variant="ghost" onClick={onClose}>{t("automations.newBox.cancel")}</BuiButton>
          <BuiButton variant="primary" loading={saving} disabled={!botId} onClick={() => void save()}>{webhook ? t("automations.editor.app.save") : t("automations.editor.app.create")}</BuiButton>
      </>}>
        <div className="space-y-5">
          <p className="text-[13px] text-bui-muted">{t("automations.editor.app.subtitle")}</p>
          <div>
            <div className="mb-2 text-[13px] font-medium text-bui-ink">{t("automations.editor.app.who")}</div>
            <BotPicker bots={bots} selected={[botId]} multiple={false} onChange={([id]) => setBotId(id)} />
          </div>
          <label className="block">
            <span className="mb-2 block text-[13px] font-medium text-bui-ink">{t("automations.editor.app.what")}</span>
            <BuiTextArea autoFocus value={prompt} onChange={setPrompt} rows={3} placeholder={t("automations.editor.app.whatPlaceholder")} className="min-h-24" />
          </label>
          <BuiDisclosure className="rounded-bui-card border border-bui-soft bg-bui-inset px-4 py-3" summary={t("automations.more")}>
            <div className="mt-4 space-y-4">
              <label className="block"><span className="mb-1.5 block text-[12px] font-medium text-bui-muted">{t("automations.editor.app.name")}</span><BuiInput value={name} onChange={setName} placeholder={suggestedName(prompt, bots.find((bot) => bot.id === botId))} /></label>
              <div>
                <div className="mb-2 text-[12px] font-medium text-bui-muted">{t("automations.editor.app.runOn")}</div>
                <SegmentedControl<"maus" | "cloud"> label={t("automations.editor.app.runOn")} roleMode="buttons"
                  className="bui-segments-fill" value={runOn} onChange={setRunOn}
                  options={[
                    { value: "maus", label: <><Laptop size={14} />{t("automations.editor.app.thisComputer")}</> },
                    { value: "cloud", disabled: !cloudReady && runOn !== "cloud", label: <><Cloud size={14} />{t("automations.editor.app.cloud")}</> },
                  ]} />
              </div>
              <label className="block"><span className="mb-1.5 block text-[12px] font-medium text-bui-muted">{t("automations.editor.app.events")}</span><BuiInput value={eventTypes} onChange={setEventTypes} placeholder="push, workflow_run" /><span className="mt-1.5 block text-[11px] text-bui-muted">{t("automations.editor.app.eventsHelp")}</span></label>
              <label className="block"><span className="mb-1.5 block text-[12px] font-medium text-bui-muted">{t("automations.editor.app.limit")}</span><BuiInput type="number" inputMode="numeric" min={1} max={WEBHOOK_MAX_PENDING_RUNS_LIMIT} step={1} value={maxPendingRuns} onChange={setMaxPendingRuns} placeholder={String(WEBHOOK_DEFAULT_MAX_PENDING_RUNS)} /><span className="mt-1.5 block text-[11px] text-bui-muted">{t("automations.editor.app.limitHelp", { count: WEBHOOK_DEFAULT_MAX_PENDING_RUNS })}</span></label>
            </div>
          </BuiDisclosure>
          {error && <BuiAlert type="error" content={error} />}
        </div>
    </BuiModal>
  );
}
