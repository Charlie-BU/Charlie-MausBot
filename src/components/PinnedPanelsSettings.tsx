import { useState } from "react";
import { BuiAlert, BuiButton, BuiInput } from "@/beautiful";

import { t } from "@/lib/i18n";
import { setWebPanels, useWebPanels } from "@/lib/web-panel-preferences";
import { MAX_WEB_PANELS, MAX_WEB_PANEL_NAME, newWebPanelId, validateWebPanel } from "@/lib/web-panels";

import { OverlayPresence } from "./ModalPresence";
import { SettingRow, SettingsEmptyRow, SettingsField, SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { SettingsDialog } from "./settings/SettingsDialog";

export function PinnedPanelsSettings() {
  const panels = useWebPanels();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<"name" | "url" | "self" | "">("");
  const full = panels.length >= MAX_WEB_PANELS;

  const [adding, setAdding] = useState(false);
  const add = (): boolean => {
    const check = validateWebPanel({ name, url }, window.location.origin);
    if (!check.ok) {
      setError(check.error);
      return false;
    }
    setWebPanels([...panels, { id: newWebPanelId(panels), name: check.name, url: check.url }]);
    setName("");
    setUrl("");
    setError("");
    return true;
  };

  const close = () => { setAdding(false); setName(""); setUrl(""); setError(""); };
  return (
    <SettingsGroup label={t("webPanels.settings.title")} block="pinned-panels" description={t("webPanels.settings.short")}
      actions={<BuiButton size="sm" disabled={full} onClick={() => setAdding(true)}>{t("webPanels.settings.addPage")}</BuiButton>}
      footnote={full ? t("webPanels.settings.full", { max: MAX_WEB_PANELS }) : t("webPanels.settings.help")}>
      <SettingsRows>
        {panels.length === 0 && <SettingsEmptyRow>{t("webPanels.settings.empty")}</SettingsEmptyRow>}
        {panels.map((panel) => (
          <SettingRow key={panel.id} title={panel.name} subtitle={<span className="block truncate" title={panel.url}>{panel.url ?? t("webPanels.settings.chatPage")}</span>}>
            <BuiButton variant="ghost" size="sm" danger onClick={() => setWebPanels(panels.filter((entry) => entry.id !== panel.id))}>
              {t("webPanels.settings.remove")}
            </BuiButton>
          </SettingRow>
        ))}
      </SettingsRows>
      <OverlayPresence>
        {adding && (
          <SettingsDialog title={t("webPanels.settings.addPage")} onClose={close}
            footer={<>
              <BuiButton size="sm" onClick={close}>{t("common.cancel")}</BuiButton>
              <BuiButton variant="primary" size="sm" disabled={full} onClick={() => { if (add()) close(); }}>{t("webPanels.settings.add")}</BuiButton>
            </>}>
            <SettingsField label={t("webPanels.settings.name")}>
              <BuiInput
                value={name}
                maxLength={MAX_WEB_PANEL_NAME}
                aria-invalid={error === "name"}
                onChange={(value) => { setName(value); setError(""); }}
              />
            </SettingsField>
            <SettingsField label={t("webPanels.settings.url")}>
              <BuiInput
                placeholder="https://"
                type="url"
                inputMode="url"
                value={url}
                aria-invalid={error === "url" || error === "self"}
                onChange={(value) => { setUrl(value); setError(""); }}
                onKeyDown={(event) => { if (event.key === "Enter" && add()) close(); }}
              />
            </SettingsField>
            {error && (
              <BuiAlert
                type="error"
                content={t(error === "name" ? "webPanels.settings.nameInvalid" : error === "self" ? "webPanels.settings.urlSelf" : "webPanels.settings.urlInvalid", { max: MAX_WEB_PANEL_NAME })}
              />
            )}
          </SettingsDialog>
        )}
      </OverlayPresence>
    </SettingsGroup>
  );
}
