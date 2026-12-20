import { BuiButton, BuiCard, BuiDisclosure, BuiInput, BuiTextArea } from "@/beautiful";
import { useRef, useState } from "react";
import { Bell, ChevronLeft, ListChecks } from "lucide-react";

import { api, useStore, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { useCaptionChrome } from "@/components/DesktopCapabilities";
import { RightSidePanel, RightSidePanelHeader, useRightSidePanelEscape } from "./RightSidePanel";
import { FollowupsSection } from "./bot-settings/FollowupsSection";
import { VoiceSettings } from "./VoiceSettings";
import { Switch } from "./SettingsPrimitives";
import { GlyphPicker } from "./GlyphPicker";
import { BotAvatar } from "./Avatar";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { t } from "@/lib/i18n";

type RemoteProfilePatch = Partial<
  Pick<Bot, "name" | "title" | "description" | "color" | "mascotBody" | "voice" | "speakReplies" | "notifications">
>;

export function RemoteAgentSettingsPanel({ bot, closing = false, overlay = false }: {
  bot: Bot;
  overlay?: boolean;
  closing?: boolean;
}) {
  const { dispatch } = useStore();
  const { dragProps } = useCaptionChrome();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pendingPatch = useRef<RemoteProfilePatch | null>(null);
  const patchQueue = useRef<Promise<void> | null>(null);

  const close = () => dispatch({ type: "toggleSettings", open: false });
  useRightSidePanelEscape("bot-settings", !closing, close);
  const patch = (next: RemoteProfilePatch): Promise<void> => {
    pendingPatch.current = { ...pendingPatch.current, ...next };
    if (patchQueue.current) return patchQueue.current;
    setSaving(true);
    setError("");
    const drain = async () => {
      while (pendingPatch.current) {
        const current = pendingPatch.current;
        pendingPatch.current = null;
        setError("");
        try {
          const result: { bot: Bot } = await api(`/api/bots/${bot.id}/profile`, {
            method: "PATCH",
            body: JSON.stringify(current),
          });
          dispatch({ type: "botPatched", bot: result.bot });
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : t("remoteAgent.updateFailed"));
        }
      }
    };
    patchQueue.current = drain().finally(() => {
      patchQueue.current = null;
      setSaving(false);
    });
    return patchQueue.current;
  };

  return (
    <RightSidePanel data-side-panel-motion={closing ? "out" : "in"} inert={closing} aria-hidden={closing || undefined}
      data-right-side-panel="bot-settings" role="dialog" aria-label={t("remoteAgent.title")}
      className={cn("[--side-panel-width:min(400px,42vw)] absolute inset-0 z-40 min-w-0 max-md:w-full!",
        overlay ? "md:left-auto md:shadow-bui-overlay" : "md:relative md:z-20")}>
      <RightSidePanelHeader {...dragProps} onClose={close} label={t("remoteAgent.close")} className="border-b border-dashed border-bui-line pb-3">
        <BuiButton variant="ghost" size="sm" onClick={close} aria-label={t("remoteAgent.collapse")} icon={<ChevronLeft size={16} className="rtl:-scale-x-100" />} />
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-7">{t("remoteAgent.title")}</span>
      </RightSidePanelHeader>

      <div className="bui-scroll min-h-0 flex-1 overflow-y-auto p-4">
        <div className="flex flex-col gap-4">
          <BuiCard>
            <div className="mb-4 space-y-3">
              <div className="flex justify-center"><BotAvatar bot={bot} size={64} /></div>
              <fieldset disabled={saving}><GlyphPicker bot={bot} onPatch={({ mascotBody }) => void patch({ mascotBody })} /></fieldset>
            </div>
            <label className="block text-[12px] font-medium text-bui-muted">{t("botSettings.identity.name")}
              <BuiInput key={bot.id} defaultValue={bot.name} maxLength={BOT_PROFILE_LIMITS.name} onBlur={(event) => { const name = event.currentTarget.value.trim(); if (name && name !== bot.name) void patch({ name }); }} className="mt-1 w-full" />
            </label>
            <label className="mt-3 block text-[12px] font-medium text-bui-muted">{t("botSettings.identity.title")}
              <BuiInput key={bot.id} defaultValue={bot.title ?? ""} maxLength={BOT_PROFILE_LIMITS.title} onBlur={(event) => { if (event.currentTarget.value !== (bot.title ?? "")) void patch({ title: event.currentTarget.value }); }} className="mt-1 w-full" />
            </label>
            <label className="mt-3 block text-[12px] font-medium text-bui-muted">{t("remoteAgent.description")}
              <BuiTextArea key={bot.id} defaultValue={bot.description ?? ""} maxLength={BOT_PROFILE_LIMITS.description} rows={4} onBlur={(event) => { if (event.currentTarget.value !== (bot.description ?? "")) void patch({ description: event.currentTarget.value }); }} className="mt-1 w-full resize-y" />
            </label>
          </BuiCard>

          <BuiDisclosure lazy data-bot-settings-section="followups" className="rounded-bui-card data-[disclosure=open]:bg-bui-surface"
            triggerClassName="ms-0 min-h-10 w-full px-3 text-[13px] text-bui-ink"
            summary={<span className="flex items-center gap-2"><ListChecks size={15} aria-hidden="true" />{t("followups.title")}</span>}>
            <div className="px-3 pb-3 pt-2.5"><FollowupsSection key={bot.id} botId={bot.id} /></div>
          </BuiDisclosure>

          <VoiceSettings
            bot={bot}
            workspaceConfigurationLocked
            onPatch={(next) => void patch(next)}
          />

          <BuiCard bodyClassName="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <Bell size={16} className="mt-0.5 shrink-0 text-bui-muted" />
              <div>
                <div className="text-[14px] font-semibold text-bui-ink">{t("notifications.title")}</div>
                <div className="mt-0.5 text-[12px] leading-relaxed text-bui-muted">
                  {t("remoteAgent.notificationsHint")}
                </div>
              </div>
            </div>
            <Switch
              checked={bot.notifications}
              disabled={saving}
              aria-label={t("remoteAgent.notifications")}
              onClick={() => void patch({ notifications: !bot.notifications })}
            />
          </BuiCard>

          {error ? <div role="alert" className="text-[12px] text-bui-danger">{error}</div> : null}
        </div>
      </div>
    </RightSidePanel>
  );
}
