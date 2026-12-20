import { BuiButton, BuiIconButton, useBuiScope } from "@/beautiful";
import { Check, CornerUpLeft, ExternalLink, Split, X, type LucideIcon } from "lucide-react";
import type { InboxRow } from "../../../shared/inbox";
import { t } from "@/lib/i18n";
import { useInboxResponding } from "@/state/inbox";
import type { LocaleKey } from "@/locales";
import { InboxSender } from "../InboxLine";
import { threadUpdatedLabel } from "../SidebarThreadRow";
import { choicesLine, headlineOf, snippetOf } from "./inbox-answer";
import { placeOf, quickActions, senderLabel, subjectOf, textOf, type QuickAction } from "./inbox-view";

const ACTION_LOOK: Record<QuickAction, { Icon: LucideIcon; label: LocaleKey }> = {
  allow: { Icon: Check, label: "approval.action.allowOnce" },
  deny: { Icon: X, label: "approval.action.deny" },
  reply: { Icon: CornerUpLeft, label: "chat.reply" },
  close: { Icon: Check, label: "common.done" },
  done: { Icon: Check, label: "common.done" },
  open: { Icon: ExternalLink, label: "inbox.action.openInChat" },
};

export function InboxRowItem({ row, now, onOpen, onAction, inCard = false }: {
  row: InboxRow;
  now: number;
  onOpen(row: InboxRow): void;
  onAction(row: InboxRow, action: QuickAction): void;
  /** On the inbox's card in the chat, which is wider than the panel and draws its own dividers. */
  inCard?: boolean;
}) {
  const subject = subjectOf(row);
  const actions = quickActions(row);
  const responding = useInboxResponding(row.id);
  const sender = senderLabel(row);
  const place = row.origin?.title === sender ? null : placeOf(row);
  const headline = inCard ? "" : headlineOf(row);
  const choices = inCard ? null : choicesLine(row);
  const snippet = inCard || choices || row.card?.tool ? null : snippetOf(row);
  const scope = useBuiScope("bui-mail is-card");
  const when = <span className="bui-mail-time">{threadUpdatedLabel(row.at, now)}</span>;
  return (
    <div {...(inCard ? scope : { className: "bui-mail", role: "listitem", "data-glide-row": "" })} data-inbox-row={row.id}
      data-tab={row.tab} aria-busy={responding || undefined} data-unread={row.unread ? "" : undefined}>
      <BuiButton variant="ghost" className="bui-mail-open" onClick={() => onOpen(row)}
        data-hint-truncated="" data-bui-hint={[sender, inCard ? subject : headline, place].filter(Boolean).join(" · ")}>
        {row.tab === "needs-you"
          ? <span data-inbox-waits className="bui-mail-dot" role="img" aria-label={t("inbox.waitsOnYou")} />
          : !inCard && <span data-inbox-unread-dot={row.unread ? "" : undefined} className="bui-mail-dot" aria-hidden />}
        <span className="bui-mail-face" aria-hidden><InboxSender from={row.from} size={inCard ? 20 : 21} /></span>
        {inCard ? (
          <>
            <span className="bui-mail-name" dir="auto">{row.from.name}</span>
            <span className="bui-mail-line"><span data-truncate="">{subject}</span><span dir="auto">{textOf(row)}</span></span>
            {when}
          </>
        ) : (
          <span className="bui-mail-body">
            <span className="bui-mail-byline">
              <span data-inbox-from data-truncate="" dir="auto">{sender}</span>
              {place && <span data-inbox-place data-truncate="" dir="auto">{place}</span>}
              {when}
            </span>
            <span data-inbox-subject data-truncate="" dir="auto">{headline}</span>
            {choices ? (
              <span data-inbox-choices className="bui-mail-preview">
                <Split size={12} aria-hidden /><span dir="auto">{choices}</span>
              </span>
            ) : snippet && <span className="bui-mail-preview" dir="auto">{snippet}</span>}
          </span>
        )}
      </BuiButton>
      <span className="bui-mail-actions">
        {actions.map((action) => {
          const { Icon, label } = ACTION_LOOK[action];
          return <BuiIconButton key={action} size="sm" data-inbox-action={action} label={t(label)} disabled={responding}
            onClick={() => onAction(row, action)} icon={<Icon size={14} aria-hidden />} />;
        })}
      </span>
    </div>
  );
}
