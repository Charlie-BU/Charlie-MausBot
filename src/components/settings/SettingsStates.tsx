import { useEffect, useState } from "react";
import { BuiAlert, BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import { SettingsRows } from "../SettingsPrimitives";

export function SettingsSkeletonCard({ place }: { place: string }) {
  const [shown, setShown] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const show = window.setTimeout(() => setShown(true), 200);
    const late = window.setTimeout(() => setSlow(true), 8_000);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(late);
    };
  }, []);
  return (
    <div data-settings-skeleton="" aria-busy="true" className={shown ? undefined : "invisible"}>
      <SettingsRows>
        <SkeletonRow />
        <SkeletonRow />
        {slow && (
          <div role="status" className="bui-setting-empty">
            {t("settings.state.stillLoading", { place })}
          </div>
        )}
      </SettingsRows>
    </div>
  );
}

function SkeletonRow() {
  return (
    <div
      data-settings-skeleton-row=""
      className="bui-setting-row"
      style={{ flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: 8, minHeight: 60 }}
    >
      <span className="bui-skeleton-bar" style={{ height: 12, width: "40%" }} />
      <span className="bui-skeleton-bar" style={{ height: 9, width: "66%" }} />
    </div>
  );
}

export function SettingsSkeletonRows() {
  return (
    <div aria-busy="true" className="contents">
      <SkeletonRow />
      <SkeletonRow />
    </div>
  );
}

export function SettingsUnreachable({ place, onRetry }: { place: string; onRetry: () => void }) {
  return (
    <div data-settings-unreachable="">
      <BuiAlert
        type="warning"
        content={t("settings.state.unreachable", { place })}
        action={
          <BuiButton size="sm" onClick={onRetry}>
            {t("settings.state.tryAgain")}
          </BuiButton>
        }
      />
    </div>
  );
}
