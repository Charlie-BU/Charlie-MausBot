import { createContext, useContext, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { BuiAlert, BuiBadge, BuiChoiceRow, BuiIconButton } from "@/beautiful";
import { AnswerField } from "../AnswerField";
import { formatQuestionAnswers, MAX_CUSTOM_ANSWER, type AskQuestion } from "../../../shared/ask-question";
import type { InboxRow } from "../../../shared/inbox";
import { t } from "@/lib/i18n";
import { useInboxResponding } from "@/state/inbox";
import type { CardResponse } from "@/lib/card-answer";
import { moveChoiceFocus } from "../AskCard";
import { cardAnswerFor } from "../bot-access/access-card";
import { recommendedOf } from "./inbox-answer";
import { closeResponse } from "./inbox-view";

export type FailedDrafts = Map<string, { picked: string[]; note: string }>;
export const FailedAnswers = createContext<FailedDrafts | null>(null);

const KEYED_CHOICES = 9;

export function questionResponse(row: InboxRow, question: AskQuestion, picked: readonly string[], note: string): CardResponse | null {
  const words = note.trim();
  if (!picked.length && !words) return null;
  if (row.card?.questionRequest) {
    const message = formatQuestionAnswers([question], [[...picked, ...(words ? [words] : [])]]);
    return message ? { behavior: "answer", message } : null;
  }
  const chosen = picked.map((label) => cardAnswerFor(row.card, label)).join(", ");
  return { behavior: "answer", message: chosen && words ? `${chosen}\n\n${words}` : chosen || words };
}

const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function InboxQuestionAnswer({ row, question, onAnswer }: {
  row: InboxRow;
  question: AskQuestion;
  /** Sends the answer; `failed` runs when it didn't reach the card. */
  onAnswer(response: CardResponse, failed: () => void): void;
}) {
  const drafts = useContext(FailedAnswers);
  const request = row.card?.requestId ?? row.id;
  const retry = drafts?.get(request);
  const [picked, setPicked] = useState<string[]>(() => retry?.picked ?? []);
  const [note, setNote] = useState(() => retry?.note ?? "");
  const busy = useRef(false);
  const sending = useInboxResponding(row.id);
  const [failed, setFailed] = useState(!!retry);
  const multi = question.multiSelect === true;
  const freeText = question.custom !== false;
  const response = questionResponse(row, question, picked, note);

  const toggle = (label: string) => {
    if (sending) return;
    setPicked((now) => (now.includes(label) ? now.filter((one) => one !== label) : multi ? [...now, label] : [label]));
  };
  const send = (answer: CardResponse | null = response) => {
    if (!answer || busy.current || sending) return;
    busy.current = true;
    drafts?.delete(request);
    setFailed(false);
    onAnswer(answer, () => {
      drafts?.set(request, { picked, note });
      busy.current = false;
      setFailed(true);
    });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || editable(event.target)) return;
      if (document.querySelector(':is(dialog[open], [aria-modal="true"], [role="menu"], [role="listbox"]):not([data-inbox-panel], [inert], [inert] *)')) return;
      if (event.target instanceof Element && event.target !== document.body && !event.target.closest("[data-inbox-panel]")) return;
      const index = Number(event.key) - 1;
      const option = Number.isInteger(index) && index >= 0 && index < KEYED_CHOICES ? question.options[index] : undefined;
      if (!option) return;
      event.preventDefault();
      toggle(option.label);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div data-inbox-answer="question" className="bui-answer">
      {question.options.length > 0 && (
        <div className="bui-answer-choices">
          <div role={multi ? "group" : "radiogroup"} onKeyDown={moveChoiceFocus} aria-label={question.question} className="bui-options-list">
            {question.options.map((option, index) => {
              const { label, recommended } = recommendedOf(option.label);
              return (
                <BuiChoiceRow key={option.label} multi={multi} checked={picked.includes(option.label)}
                  tabIndex={multi || (picked[0] ? picked[0] === option.label : index === 0) ? 0 : -1}
                  data-inbox-option={label} disabled={sending} onClick={() => toggle(option.label)}
                  title={<>{label}{recommended && <BuiBadge data-inbox-recommended>{t("inbox.recommended")}</BuiBadge>}</>}
                  description={option.description && <span dir="auto">{option.description}</span>}
                  trailing={index < KEYED_CHOICES && <kbd className="bui-kbd" aria-hidden>{index + 1}</kbd>} />
              );
            })}
          </div>
          <BuiIconButton label={t("inbox.action.closeQuestion")} icon={<X size={15} aria-hidden />} size="xs"
            data-inbox-action="close" onClick={() => send(closeResponse(row))} disabled={sending} />
        </div>
      )}
      <AnswerField inbox label={freeText ? question.options.length ? t("inbox.note") : question.question : undefined}
        placeholder={question.options.length ? t("inbox.note") : t("question.answerPlaceholder")}
        value={note} onChange={setNote} onSend={() => send()} maxLength={MAX_CUSTOM_ANSWER} canSend={!!response} sending={sending} />
      {failed && <BuiAlert type="error" content={t("ask.error")} />}
    </div>
  );
}
