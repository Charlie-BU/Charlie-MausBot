import { BuiButton } from "@/beautiful";
import { useId, useState } from "react";
import { Gift, Mail } from "lucide-react";
import { track } from "@/lib/analytics";
import { openEmailDraft } from "@/lib/app-links";
import { BOAT_OFFER, boatClaimMailto, boatOfferRuns } from "@/lib/boat-offer";
import { brandStatus } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { LinkButton, NoticeCard, NotNowButton, PRIMARY_BUTTON } from "./NoticeCard";

export type BoatOfferAction = "get_boat" | "claim" | "not_now" | "close";
type BoatOfferPlace = "card" | "settings";

export function reportBoatOffer(action: BoatOfferAction | "shown", place: BoatOfferPlace) {
  track("boat_offer", { action, place });
}

function BoatOfferWords() {
  return <>
    <p className="mt-1 text-[13px] leading-[18px] text-bui-muted">{t("boatOffer.body")}</p>
    <p data-boat-offer-yourself className="mt-2 text-[13px] font-semibold leading-[18px] text-bui-ink">{t("boatOffer.yourself")}</p>
  </>;
}

function ClaimButton({ onOpened, className }: { onOpened?: () => void; className?: string }) {
  const [failed, setFailed] = useState(false);
  return <div>
    <BuiButton data-boat-claim className={className} icon={<Mail size={14} aria-hidden="true" />} onClick={() => {
      setFailed(false);
      void openEmailDraft(boatClaimMailto()).then(onOpened, () => setFailed(true));
    }}>
      {t("boatOffer.claim")}
    </BuiButton>
    {failed && <p role="alert" className="mt-2 text-[12px] text-bui-danger">{t("boatOffer.mailFailed", { address: BOAT_OFFER.claimTo })}</p>}
  </div>;
}

export function BoatOfferCard({ onDone }: { onDone: (action: BoatOfferAction) => void }) {
  return <NoticeCard titleId="boat-offer-title" notice="boat-offer" icon={Gift} title={t("boatOffer.title")} onDismiss={() => onDone("close")}>
    <BoatOfferWords />
    <div className="mt-3 flex flex-col gap-2">
      <LinkButton url={BOAT_OFFER.url} label={t("boatOffer.get")} className={cn(PRIMARY_BUTTON, "w-full")} onOpened={() => onDone("get_boat")} />
      <ClaimButton className="w-full" onOpened={() => onDone("claim")} />
      <NotNowButton onClick={() => onDone("not_now")} />
    </div>
  </NoticeCard>;
}

export function BoatOfferPanel() {
  const titleId = useId();
  if (!boatOfferRuns(Date.now()) || brandStatus().source === "file") return null;
  // A plain row in the key's own card: title, its line, and Get Boat; no tinted box of its own.
  return <section data-boat-offer aria-labelledby={titleId} className="flex flex-col gap-2 pt-1">
    <div className="flex items-center gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 id={titleId} className="text-[14px] leading-5 text-bui-ink">{t("boatOffer.title")}</h3>
        <p className="text-[13px] leading-[18px] text-bui-muted">{t("boatOffer.body")}</p>
        <p data-boat-offer-yourself className="mt-1 text-[12px] leading-4 text-bui-muted">{t("boatOffer.yourself")}</p>
      </div>
      <LinkButton url={BOAT_OFFER.url} label={t("boatOffer.get")} className="bui-btn shrink-0" onOpened={() => reportBoatOffer("get_boat", "settings")} />
    </div>
    <div className="flex items-center justify-end">
      <ClaimButton onOpened={() => reportBoatOffer("claim", "settings")} />
    </div>
  </section>;
}
