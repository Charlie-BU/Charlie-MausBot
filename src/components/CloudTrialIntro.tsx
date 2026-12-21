import { BuiButton } from "@/beautiful";
import { Check, Cloud } from "lucide-react";
import type { CloudOffer } from "../../electron/cloud-home.mjs";
import { cn } from "@/lib/cn";
import { cloudIntroView } from "@/lib/cloud-plan";
import { t } from "@/lib/i18n";
import { LINK, Tag } from "./cloud-buy/parts";
import { NoticeCard, NotNowButton } from "./NoticeCard";

export function CloudTrialIntroCard({ offer, onStart, onHowTo, onSignIn, onNotNow, onDismiss }: {
  offer: CloudOffer;
  onStart: () => void; onHowTo: () => void;
  onSignIn?: () => void;
  onNotNow: () => void; onDismiss: () => void;
}) {
  const view = cloudIntroView(offer);
  if (!view) return null;
  return <NoticeCard titleId="cloud-intro-title" notice="cloud-intro" icon={Cloud} title={t("cloudIntro.title")} onDismiss={onDismiss}>
    <Tag className="mt-2">{view.badge}</Tag>
    <p className="mt-2 text-[13px] leading-5 text-bui-muted">{t("cloudIntro.body")}</p>
    <ul className="mt-2 flex flex-col gap-1.5 text-[13px] text-bui-ink">
      {view.points.map(point => <li key={point} className="flex items-start gap-2"><Check size={14} className="mt-0.5 shrink-0 text-bui-muted" aria-hidden="true" />{point}</li>)}
    </ul>
    <p className="mt-2.5 text-[12px] text-bui-muted">{view.price}</p>
    {view.moneyBack && <p className="text-[12px] text-bui-muted">{view.moneyBack}</p>}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <BuiButton variant="primary" onClick={onStart}>{t("cloudIntro.start")}</BuiButton>
      <BuiButton onClick={onHowTo}>{t("cloudIntro.howTo")}</BuiButton>
    </div>
    <div className="mt-1 flex items-center justify-between gap-3">
      {onSignIn ? <BuiButton variant="link" className={cn(LINK, "py-2 text-start text-[12px]")} onClick={onSignIn}>{t("cloudAccount.signIn")}</BuiButton> : <span />}
      <NotNowButton onClick={onNotNow} />
    </div>
  </NoticeCard>;
}
