import { useState } from "react";
import { Check, Minus, X } from "lucide-react";
import { useStore, visibleMessages, type Message } from "@/state/store";
import { BuiChoiceRow, BuiIconButton, useBuiScope } from "@/beautiful";
import { AnswerField } from "./AnswerField";
import { t } from "@/lib/i18n";
import { mcpRequestActionLabel } from "@/lib/mcp-request-label";
import { isPersistentQuestionCard, parseChoices } from "../../shared/ask-question";
import { moveChoiceFocus, returnFocusToComposer } from "./AskCard";
import { ExpandableText } from "./ExpandableText";

const MAX_CHOICES = 6;

export function isOnboardingCard(message: Message): boolean {
  return message.kind === "options" && !!message.card && !message.card.requestId;
}

export function shouldHideOnboardingCard(message: Message, transcript: Message[]): boolean {
  if (!isOnboardingCard(message) || !message.card) return false;
  if (message.card.dismissed || message.card.answered) return true;
  const index = transcript.findIndex((entry) => entry.id === message.id);
  if (index < 0) return false;
  return transcript.slice(index + 1).some((later) => later.role === "user" && later.kind === "text");
}

export function canDismissOptionCard(card: NonNullable<Message["card"]>): boolean {
  if (card.requestId && isPersistentQuestionCard(card)) return card.answered === "answer" && !card.dismissed;
  return true;
}

/** A card of choices that is not a bot's own question: a first-run quiz, an offer to switch engines, a watcher's note. */
export function OptionCard({
  botId,
  threadId,
  message,
  groupId,
}: {
  botId: string;
  threadId?: string;
  message: Message;
  groupId?: string;
}) {
  const { state, dispatch } = useStore();
  const [custom, setCustom] = useState("");
  const scope = useBuiScope("bui-options");
  const card = message.card;
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const panel = state.forkPanel;
  const transcript = panel && panel.threadId === threadId && panel.ownerId === groupId
    ? visibleMessages(panel)
    : groupId
      ? state.groups.find((group) => group.id === groupId && group.threadId === threadId)?.messages ?? []
      : bot && (!threadId || bot.threadId === threadId) ? visibleMessages(bot) : [];
  // Full thread, not the mounted window: a search-focus slice can omit the later message that hides this quiz.
  if (!card || shouldHideOnboardingCard(message, transcript) || (card.requestId && card.dismissed && card.answered)) return null;

  const options = parseChoices(card.options, MAX_CHOICES) ?? [];
  const optionLabel = (option: string): string => {
    if (!card.mcpRequest) return option;
    if (option === "Cancel") return t("mcp.cancel");
    return option === options[0] ? mcpRequestActionLabel(card.mcpRequest.action) : option;
  };
  const labels = options.map(optionLabel);
  const index = transcript.findIndex((entry) => entry.id === message.id);
  const quiet = !card.answered && index >= 0 && transcript.slice(index + 1).some((later) => later.role === "user" && later.kind === "text");

  const answer = (text: string) => {
    if (!text.trim()) return;
    dispatch({ type: "answerCard", botId, threadId, messageId: message.id, answer: text.trim(), groupId });
    if (card.requestId) returnFocusToComposer();
  };

  const dismiss = canDismissOptionCard(card)
    ? () => dispatch({ type: "dismissCard", botId, threadId, messageId: message.id, groupId })
    : undefined;

  const close = dismiss && <BuiIconButton label={t("onboarding.card.dismiss")} icon={<X size={14} aria-hidden />} size="sm" onClick={dismiss} />;
  if (card.requestId && card.answered) {
    const closed = !card.answeredText && (card.answered === "deny" || card.answered === "unavailable");
    const picked = closed ? undefined : card.answeredText ?? (card.answered === "answer" || card.answered === "allow" ? "" : card.answered);
    const value = picked && optionLabel(picked);
    return (
      <div {...scope} role="group" aria-label={card.title} data-ask-card="settled" data-look="ask-card" data-tone={closed ? "closed" : "done"}>
        {closed ? <Minus size={14} aria-hidden /> : <Check size={14} aria-hidden />}
        <span dir="auto" aria-live="polite">
          {closed ? t("question.status.closed") : value ? <>{t(labels.includes(value) ? "ask.settled.chose" : "ask.settled.answered")} <bdi>{value}</bdi></>
            : <>{card.title} · {t("question.status.answered")}</>}
        </span>
        {close}
      </div>
    );
  }

  const selected = card.answeredText ?? card.answered;
  return (
    <div {...scope} role="group" aria-label={card.title} data-ask-card="pending" data-look="ask-card"
      onKeyDown={(event) => {
        if (!dismiss || event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}>
      <div className="bui-options-title"><bdi dir="auto">{card.title}</bdi>{close}</div>
      {card.subtitle && <ExpandableText text={card.subtitle} className="bui-muted" />}
      {options.length > 0 && (
        <div className="bui-options-list" data-quiet={quiet || undefined} role="radiogroup" aria-label={card.title} onKeyDown={moveChoiceFocus}>
          {labels.map((label, index) => (
            <BuiChoiceRow key={options[index]} title={label} disabled={!!card.answered} checked={!!selected && optionLabel(selected) === label}
              onClick={() => answer(options[index]!)} />
          ))}
        </div>
      )}
      {!card.answered && !card.tool && !card.fixedOptions && (
        <AnswerField label={t("onboarding.card.custom")} placeholder={t(options.length ? "question.somethingElse" : "onboarding.card.custom")}
          value={custom} onChange={setCustom} onSend={answer} />
      )}
    </div>
  );
}
