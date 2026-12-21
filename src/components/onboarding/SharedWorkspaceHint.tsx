import { BuiButton } from "@/beautiful";
import { useId, useState } from "react";
import { MausAvatar } from "@/components/Avatar";
import { t } from "@/lib/i18n";

const DISMISSED_KEY = "omb.onboarding.sharedWorkspaceHint";

export function sharedHintDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberDismissed(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
  }
}

export function SharedWorkspaceHint({
  replay,
  onClose,
}: {
  replay: boolean;
  onClose: () => void;
}) {
  const [dismissed, setDismissed] = useState(sharedHintDismissed);
  const titleId = useId();
  if (dismissed && !replay) return null;
  const close = () => {
    rememberDismissed();
    setDismissed(true);
    onClose();
  };
  return (
    <aside
      aria-labelledby={titleId}
      className="bui-flyout fixed left-[calc(var(--rail-beside,0px)_+_0.75rem)] right-3 top-14 z-40 flex items-start gap-3 p-3.5 sm:inset-x-auto sm:right-5 sm:top-16 sm:w-[360px]"
    >
      <div className="shrink-0">
        <MausAvatar color="green" state="happy" size={36} trackPointer={false} />
      </div>
      <div className="min-w-0 flex-1">
        <h2 id={titleId} className="text-[14px] font-semibold text-bui-ink">
          {t("onboarding.shared.title")}
        </h2>
        <p className="mt-1 text-[13px] leading-5 text-bui-muted">{t("onboarding.shared.body")}</p>
        <BuiButton variant="primary" size="sm" onClick={close} className="mt-2.5">
          {t("onboarding.spot.gotIt")}
        </BuiButton>
      </div>
    </aside>
  );
}
