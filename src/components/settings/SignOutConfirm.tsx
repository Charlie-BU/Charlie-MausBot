import { useState } from "react";
import { BuiAlert, BuiButton } from "@/beautiful";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { SettingsDialog } from "./SettingsDialog";

export function SignOutConfirm({
  here,
  cloud,
  browser = false,
  onConfirm,
  onClose,
}: {
  here: string;
  cloud?: string | null;
  browser?: boolean;
  onConfirm: () => Promise<unknown> | void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const line = browser
    ? t("settings.signOut.browserLine", { place: here })
    : cloud
      ? t("settings.signOut.keepRunningBoth", { here, cloud })
      : t("settings.signOut.keepRunning");
  return (
    <SettingsDialog
      title={t(browser ? "settings.signOut.browserTitle" : "settings.signOut.title", { app: productName() })}
      onClose={onClose}
      footer={
        <>
          <BuiButton data-autofocus="" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </BuiButton>
          <BuiButton
            variant="primary"
            danger
            loading={busy}
            disabled={busy}
            data-sign-out-confirm=""
            onClick={() => {
              setBusy(true);
              setFailed(false);
              void Promise.resolve(onConfirm()).then(onClose, () => {
                setBusy(false);
                setFailed(true);
              });
            }}
          >
            {t("settings.account.signOutShort")}
          </BuiButton>
        </>
      }
    >
      <p className="bui-setting-section-desc">{line}</p>
      {failed && <BuiAlert type="error" content={t("cloudAccount.actionFailed")} />}
    </SettingsDialog>
  );
}
