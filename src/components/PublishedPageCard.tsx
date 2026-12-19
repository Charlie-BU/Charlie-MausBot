import { BuiButton } from "@/beautiful";
import { useState } from "react";
import { ArrowUpRight, Check, Copy, Globe, Loader2, X } from "lucide-react";
import type { PublishedPageCard as Card } from "../../shared/published-page";
import { cloudPlanLabel } from "@/lib/cloud-plan";
import { useCopyFeedback } from "@/lib/copy-text";
import { usePageOpener } from "@/lib/page-open";
import { t } from "@/lib/i18n";
import { api, useStore, type Message } from "@/state/store";

const usageLine = (card: Card) => card.usage ? t("chat.page.usage", { pages: card.usage.pages, limit: card.usage.limit }) : null;

function limitLine(card: Card): string {
  const limit = card.usage?.limit;
  if (limit === undefined) return card.message ?? "";
  return card.plan === "free" ? t("chat.page.freeLimit", { limit }) : t("chat.page.planLimit", { limit, plan: cloudPlanLabel(card.plan) });
}

/** A page a bot published: its link, Copy link, Open and Unpublish; or, at the plan's limit, why not and where to get more.
 * The link and Open both open the page (usePageOpener): never a message, a turn or a chat. */
export function PublishedPageCard({ message }: { message: Message }) {
  const { dispatch } = useStore();
  const card = message.publishedPage;
  const { state: copied, copy } = useCopyFeedback(card?.url ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const openPage = usePageOpener();
  if (!card) return null;
  const bridge = window.ogb?.remoteClient?.active ? undefined : window.ogb?.cloudAccount;
  const unpublish = async () => {
    if (!card.pageId) return;
    setBusy(true);
    setFailed(false);
    try { await api(`/api/published-pages/${card.pageId}/unpublish`, { method: "POST", body: "{}" }); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };
  const usage = usageLine(card);
  return (
    <div data-published-page={card.pageId ?? "limit"} className="w-full max-w-md overflow-hidden rounded-bui-card border border-bui-line bg-bui-surface px-3 py-2.5 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <Globe size={16} className="shrink-0 text-bui-muted" aria-hidden="true" />
        <span dir="auto" className="min-w-0 truncate font-medium text-bui-ink" title={card.title}>{card.title}</span>
        {usage && <span className="ms-auto shrink-0 text-xs text-bui-muted">{usage}</span>}
      </div>
      {card.state === "live" && card.url && <>
        {card.uncertain && <p role="status" className="mt-1 text-[13px] text-bui-muted">{t("chat.page.uncertain")}</p>}
        <a href={card.url} dir="ltr" onClick={(event) => { event.preventDefault(); openPage(card.url!); }}
          className="mt-1 block truncate text-[13px] text-bui-link hover:underline">{card.url}</a>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <BuiButton size="sm" onClick={copy}>
            {copied === "copied" ? <Check size={14} /> : <Copy size={14} />}
            {t(copied === "copied" ? "chat.page.copied" : "chat.page.copyLink")}
          </BuiButton>
          <BuiButton size="sm" onClick={() => openPage(card.url!)}>
            <ArrowUpRight size={14} />{t("chat.page.open")}
          </BuiButton>
          <BuiButton danger size="sm" onClick={() => void unpublish()} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}{t("chat.page.unpublish")}
          </BuiButton>
        </div>
        {failed && <p role="alert" className="mt-1.5 text-[12px] text-bui-danger">{t("chat.page.unpublishFailed")}</p>}
      </>}
      {card.state === "unpublished" && <p className="mt-1 text-[13px] text-bui-muted">{t("chat.page.unpublished")}</p>}
      {card.state === "limit" && <>
        <p dir="auto" className="mt-1 text-[13px] leading-snug text-bui-muted">{limitLine(card)}</p>
        {card.upgrade && bridge && <BuiButton variant="primary" size="sm" className="mt-2"
          onClick={() => dispatch({ type: "openCloudAdd", source: "app_pages" })}>{t("chat.page.morePages")}</BuiButton>}
      </>}
    </div>
  );
}
