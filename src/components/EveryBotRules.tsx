import { useEffect, useSyncExternalStore } from "react";
import { BuiButton, BuiTextArea } from "@/beautiful";
import { t } from "@/lib/i18n";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { createAboutMeDraft } from "./about-me-draft";

const drafts = new WeakMap<object, ReturnType<typeof createAboutMeDraft>>();

export function EveryBotRules() {
  const { state, dispatch } = useStore();
  const confirmed = state.config?.everyBotRules;
  let controller = drafts.get(dispatch);
  if (!controller) {
    controller = createAboutMeDraft(confirmed ?? "", async (sent) => {
      const config = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ everyBotRules: sent }), timeoutMs: 10_000 });
      dispatch({ type: "configStatus", config });
    });
    drafts.set(dispatch, controller);
  }
  const { value, status } = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const { confirm, edit, flush } = controller;
  useEffect(() => { confirm(confirmed ?? ""); }, [confirm, confirmed]);
  useEffect(() => () => { void flush(); }, [flush]);
  // The server sends the rules only to someone who may change them.
  if (confirmed === undefined) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="profile-every-bot-rules" className="bui-setting-field-name">{t("settings.profile.everyBotRules")}</label>
      <BuiTextArea
        id="profile-every-bot-rules"
        value={value}
        rows={4}
        maxLength={24_000}
        placeholder={t("settings.profile.everyBotRulesPlaceholder")}
        onChange={edit}
        onBlur={() => void flush()}
        className="min-h-[96px] w-full"
      />
      <div className="text-[12px] leading-4 empty:hidden" role="status">
        {status === "saving" && <span className="text-bui-muted">{t("settings.profile.saving")}</span>}
        {status === "saved" && <span className="text-bui-success">{t("settings.profile.saved")}</span>}
        {status === "error" && <span className="text-bui-danger">{t("settings.profile.saveError")} {" "}
          <BuiButton variant="link" onClick={() => void flush()} className="inline h-auto p-0 align-baseline underline">{t("settings.profile.retry")}</BuiButton>
        </span>}
      </div>
    </div>
  );
}
