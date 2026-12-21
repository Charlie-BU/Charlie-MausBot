import { BuiButton } from "@/beautiful";
import { useState } from "react";
import { Merge } from "lucide-react";
import { ipcErrorText } from "@/lib/cloud-send";
import { t } from "@/lib/i18n";
import type { TwoPlacesSuggestion } from "@/lib/two-places";
import { NoticeCard, NotNowButton } from "./NoticeCard";

/** Bots on this computer and on another place of the person's can't work together: the card offers to bring them
 * together there, and the one-time move starts only once the person confirms what it does; Cancel changes nothing.
 * Not now or the close button never asks again for that place. */
export function TwoPlacesCard({ suggest, onBring, onDismiss }: { suggest: TwoPlacesSuggestion; onBring: () => Promise<void>; onDismiss: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Cancel removes the focused button, so focus goes back to "Bring them together" as it reappears.
  const [cancelled, setCancelled] = useState(false);
  const cancel = () => { if (busy) return; setConfirming(false); setCancelled(true); setFailed(null); };
  const bring = () => {
    if (busy) return;
    setBusy(true); setFailed(null);
    void onBring().catch((cause: unknown) => { setBusy(false); setFailed(ipcErrorText(cause) ?? t("twoPlaces.failed")); });
  };
  return <NoticeCard titleId="two-places-title" notice="two-places" icon={Merge} title={t("twoPlaces.title")} onDismiss={onDismiss}>
    <p className="mb-3 mt-1 text-[13px] text-bui-muted">{t("twoPlaces.body", { place: suggest.name })}</p>
    {failed && <p role="alert" className="mb-3 text-[12px] text-bui-danger">{failed}</p>}
    {confirming ? <div role="group" aria-label={t("twoPlaces.confirmTitle", { place: suggest.name })} className="rounded-bui-control bg-bui-inset p-3 shadow-bui-hairline"
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); } }}>
      <p className="text-[13px] font-medium text-bui-ink">{t("twoPlaces.confirmTitle", { place: suggest.name })}</p>
      <p className="mt-1 text-[13px] leading-5 text-bui-muted">{t("twoPlaces.confirm", { place: suggest.name })}</p>
      {suggest.kind === "cloud" && <p className="mt-1 text-[13px] leading-5 text-bui-muted">{t("twoPlaces.undo")}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <BuiButton variant="primary" data-two-places-move loading={busy} disabled={busy} onClick={bring}>
          {t("twoPlaces.move")}
        </BuiButton>
        <BuiButton autoFocus disabled={busy} onClick={cancel}>{t("common.cancel")}</BuiButton>
      </div>
    </div> : <div className="flex flex-wrap items-center gap-3">
      <BuiButton variant="primary" data-two-places-bring autoFocus={cancelled} onClick={() => setConfirming(true)}>{t("twoPlaces.bring")}</BuiButton>
      <NotNowButton onClick={onDismiss} />
    </div>}
  </NoticeCard>;
}
