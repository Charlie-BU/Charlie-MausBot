import { BuiButton, BuiIconButton, BuiModal } from "@/beautiful";
import { X } from "lucide-react";
import { track } from "@/lib/analytics";
import { t } from "@/lib/i18n";
import { MausAvatar } from "./Avatar";
import { GrokBotMark } from "./GrokBotMark";
import { NotNowButton } from "./NoticeCard";

export const GROK_MOVE_POPUP = "[data-grok-move-popup]";
const TITLE = "grok-move-popup-title";
const BODY = "grok-move-popup-body";

export type GrokMovePopupAction = "start" | "not_now" | "close";

export function reportGrokMovePopup(action: GrokMovePopupAction | "shown"): void {
  track("grok_move_popup", { action });
}

/** Once per person (AppNotices): the two marks and one way in. Not now, × and Escape close it for good; the dialog stays in
 * Settings → Import. */
export function GrokMovePopup({ onDone }: { onDone: (action: GrokMovePopupAction) => void }) {
  return (
    <BuiModal
      open
      inline
      composed
      closable={false}
      maskClosable={false}
      width="min(380px, calc(100vw - 32px))"
      labelledBy={TITLE}
      describedBy={BODY}
      backdropProps={{ "data-bui-scrim": "" }}
      dataAttributes={{ "data-grok-move-popup": "" }}
      className="relative flex flex-col items-center px-6 pb-3 pt-8 text-center"
      onClose={() => onDone("close")}
    >
      <div aria-hidden="true" className="flex items-center gap-5">
        <GrokBotMark size={44} />
        <MausAvatar color="chrome" size={52} state="idle" animated={false} />
      </div>
      <h2 id={TITLE} className="mt-5 text-[19px] font-semibold leading-6 tracking-[-0.012em]">{t("settings.import.grokTitle")}</h2>
      <p id={BODY} className="mt-1.5 text-[14px] leading-5 text-bui-muted [text-wrap:pretty]">{t("grokMove.popup.body")}</p>
      <BuiButton variant="primary" block data-primary="" data-autofocus="" onClick={() => onDone("start")} className="mt-5">{t("grokMove.popup.start")}</BuiButton>
      <div className="mt-1"><NotNowButton onClick={() => onDone("not_now")} /></div>
      <BuiIconButton size="sm" onClick={() => onDone("close")} label={t("common.close")} icon={<X size={16} />} className="absolute end-3 top-3" />
    </BuiModal>
  );
}
