import { useLayoutEffect, useRef } from "react";
import { BuiButton, BuiIconButton } from "@/beautiful";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, MoreHorizontal, UserRound, X } from "lucide-react";
import type { InboxRow, InboxView } from "../../../shared/inbox";
import { t } from "@/lib/i18n";
import { closeInbox, markAllInboxRead, readInboxLine, useInboxMarkingAll, useInboxResponding } from "@/state/inbox";
import { NotificationBell } from "../NotificationsPanel";
import { focusWithinPanel, RightSidePanelHeader } from "../RightSidePanel";
import { ChatMarkdown } from "../ChatMarkdown";
import { InboxSender } from "../InboxLine";
import { ActionMenu, type SidebarMenuItem } from "../SidebarPopoverMenu";
import { threadUpdatedLabel } from "../SidebarThreadRow";
import { accessRequestWords } from "../bot-access/access-card";
import { InboxAnswer } from "./InboxAnswer";
import { answerKindOf, headlineOf, singleQuestion } from "./inbox-answer";
import { askOf, closeResponse, senderLabel, textOf } from "./inbox-view";
import { useAskContext } from "./use-ask-context";
import { useInboxActions } from "./use-inbox-actions";

function settledLabel(row: InboxRow): string {
  if (row.kind !== "ask") return t("common.done");
  const card = row.card;
  if (card?.stopped) return t("ask.settled.stopped");
  if (card?.expired) return t(card.tool ? "approval.status.expired" : "ask.settled.expired");
  if (card?.answered === "allow") return t("approval.status.allowed");
  if (card?.answered === "deny") return t("approval.status.denied");
  return card?.answered === "answer" && !card.dismissed ? t("question.status.answered") : t("question.status.closed");
}

/** What the line itself says, drawn after the bot's words before it: a question's question, news as it came. An approval,
 * a password or a sign-in says it on its own card. */
function ownWords(row: InboxRow): string | null {
  if (row.secret || row.signIn || row.connector) return null;
  if (row.kind !== "ask") return textOf(row);
  if (row.card?.tool) return null;
  const question = singleQuestion(row);
  return question ? accessRequestWords(row.card)?.question ?? question.question : row.card?.questionRequest ? null : row.card?.subtitle || row.text;
}

export function InboxReading({ view, row, now, position, onStep, onBack, notifications, transition = "forward" }: {
  view: InboxView;
  row: InboxRow;
  now: number;
  notifications?: boolean;
  /** Where the line is in the list the person came from; null when it has left it. */
  position: { index: number; count: number } | null;
  onStep(by: -1 | 1): void;
  onBack?: () => void;
  transition?: "forward" | "next" | "prev";
}) {
  const { answer, openInChat, run, askerOf } = useInboxActions(view);
  const asker = askerOf(row);
  const marking = useInboxMarkingAll();
  const responding = useInboxResponding(row.id);
  const context = useAskContext(row);
  const kind = answerKindOf(row);
  const headline = headlineOf(row);
  const words = ownWords(row);
  const said = context.filter((message) => message.text?.trim() !== words?.trim());
  const menu: SidebarMenuItem[] = [
    ...(row.origin || view.threadId ? [{ key: "open", label: t("inbox.action.openInChat"), icon: <ExternalLink size={16} />, onSelect: () => openInChat(row) }] : []),
    ...(row.tab === "info" ? [{ key: "done", disabled: responding, label: t("common.done"), icon: <Check size={16} />, onSelect: () => run(row, "done") }] : []),
    ...(askOf(row) === "question" ? [{ key: "close", disabled: responding, label: t("inbox.action.closeQuestion"), icon: <X size={16} />, onSelect: () => answer(row, closeResponse(row)) }] : []),
    ...(view.rows.some((item) => item.unread) ? [{
      key: "mark-all", label: t("inbox.markAllRead"), disabled: marking, separatorBefore: true, icon: <Check size={16} />, onSelect: markAllInboxRead,
    }] : []),
  ];
  const place = row.origin?.title || senderLabel(row);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => focusWithinPanel(back.current), [row.id]);
  return (
    <article data-inbox-reading={row.id} data-inbox-transition={transition} aria-label={`${senderLabel(row)} · ${headline}`} className="bui-reading">
      <RightSidePanelHeader label={t("inbox.action.closePanel")} onClose={closeInbox} className="bui-feed-head">
        <BuiButton ref={back} data-autofocus="" onClick={() => (onBack ? onBack() : readInboxLine(null))} aria-label={t("inbox.action.back")} data-bui-hint={t("inbox.action.back")}
          variant="ghost" size="sm" icon={<ChevronLeft size={15} aria-hidden className="rtl:rotate-180" />}>
          <span className="truncate">{t("inbox.panel.title")}</span>
        </BuiButton>
        {position && <span data-inbox-position className="bui-meta bui-count">{t("inbox.position", { index: position.index + 1, count: position.count })}</span>}
        <BuiIconButton size="sm" onClick={() => onStep(-1)} disabled={!position || position.index === 0}
          label={t("inbox.action.previous")} icon={<ChevronUp size={16} aria-hidden />} />
        <BuiIconButton size="sm" onClick={() => onStep(1)} disabled={!position || position.index >= position.count - 1}
          label={t("inbox.action.next")} icon={<ChevronDown size={16} aria-hidden />} />
        {menu.length > 0 && (
          <ActionMenu items={menu} ariaLabel={t("inbox.action.more")} align="end"
            triggerTitle={t("inbox.action.more")} icon={<MoreHorizontal size={16} aria-hidden />} />
        )}
        {notifications && <NotificationBell />}
      </RightSidePanelHeader>
      <nav aria-label={t("inbox.breadcrumb")} className="bui-meta">
        <BuiButton variant="link" data-inbox-action="open" onClick={() => openInChat(row)} data-bui-hint={t("inbox.action.openInChat")}
          className="bui-link truncate" dir="auto">{place}</BuiButton>
        <ChevronRight size={12} aria-hidden className="rtl:rotate-180" />
        <span className="truncate" data-bui-hint={headline} data-hint-truncated="" dir="auto">{headline}</span>
      </nav>
      <div className="bui-feed-scroll bui-scroll">
        <section aria-label={senderLabel(row)}>
          <div className="bui-reading-person">
            <span aria-hidden><InboxSender from={row.from} size={22} /></span>
            <strong className="truncate" dir="auto">{senderLabel(row)}</strong>
            <span className="bui-mail-time">{threadUpdatedLabel(row.at, now)}</span>
          </div>
          {row.via && <p className="bui-meta" dir="auto">{t("inbox.via", { name: row.via.name })}</p>}
          {(said.length > 0 || words) && (
            <div data-inbox-words>
              {said.map((message) => <ChatMarkdown key={message.id} text={message.text!} />)}
              {words && <ChatMarkdown text={words} />}
            </div>
          )}
        </section>
        {row.answers?.map((given) => (
          <div key={given.at} className="bui-answer-note">
            <span className="bui-meta">{t(given.by === "assistant" ? "inbox.assistantAnswered" : "inbox.youReplied")}</span>
            <p dir="auto">{given.text}</p>
          </div>
        ))}
        <section data-inbox-you aria-label={t("inbox.you")}>
          <div className="bui-reading-person">
            <span className="bui-reader-face" aria-hidden><UserRound size={14} /></span>
            <strong>{t("inbox.you")}</strong>
            {row.tab === "done" && <span className="bui-meta"><Check size={14} aria-hidden />{settledLabel(row)}</span>}
          </div>
          <InboxAnswer kind={kind} view={view} row={row} asker={asker} />
        </section>
      </div>
    </article>
  );
}
