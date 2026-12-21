import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Check, Clock3, LoaderCircle, Square, X } from "lucide-react";
import { BuiButton, BuiTextArea } from "@/beautiful";
import { botButton, type BotButton } from "@/lib/bot-button";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { MausColor } from "@/lib/mascot";
import { imeComposing } from "@/lib/send-key";
import type { Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { ELEVATED_CARD, ELEVATED_FLOAT } from "./elevated";

/** The bot a card asks for: its face and name lead the card. */
export type Asker = Pick<Bot, "name" | "color"> & Partial<Pick<Bot, "avatarUrl" | "avatarCrop" | "avatarZoom" | "avatarFocusX" | "avatarFocusY" | "mascotBody" | "mascotFaceColor">>;

export function AskHeader({ asker, line, origin }: { asker: Asker; line: string; origin?: { label: string; hint: string; open(): void } }) {
  return (
    <div data-ask-header="" className="flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-bui-muted">
      <span aria-hidden="true" className="flex shrink-0"><BotAvatar bot={asker} state="happy" size={16} animated={false} motion="none" motionKey={0} label="" /></span>
      <span dir="auto" className="min-w-0 truncate">{line}</span>
      {origin && (
        <BuiButton variant="text" onClick={origin.open} aria-label={origin.hint} title={origin.hint}
          className="-ms-1 h-auto min-w-0 shrink truncate rounded-md px-1 py-0 font-normal text-bui-faint shadow-none hover:no-underline interaction:bg-bui-hover hover:text-bui-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bui-brand">
          · {origin.label}
        </BuiButton>
      )}
    </div>
  );
}

export function AskCard({
  header,
  icon,
  title,
  meta,
  explanation,
  onDismiss,
  dismissLabel,
  ariaLabel,
  tour,
  children,
  footer,
  onKeyDown,
  stays = false,
}: {
  /** An AskHeader: who asks, above the question. */
  header?: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  explanation?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  ariaLabel: string;
  tour?: string;
  children?: ReactNode;
  footer?: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Work rests on this card and the person's answer alone moves it: it stays in view however far the chat scrolls. */
  stays?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-tour={tour}
      data-ask-card="pending" data-look="ask-card"
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.isDefaultPrevented() && event.key === "Escape" && onDismiss) {
          event.preventDefault();
          event.stopPropagation();
          onDismiss();
        }
      }}
      className={cn("w-full max-w-[560px] rounded-[18px] px-4 pb-3.5 pt-3 text-start", stays ? `sticky top-[60px] bottom-[72px] z-10 ${ELEVATED_FLOAT}` : ELEVATED_CARD)}
    >
      {header && <div className="mb-1.5 pe-6">{header}</div>}
      <div className="flex min-w-0 items-start gap-2">
        {icon && <span aria-hidden="true" className="mt-[3px] flex shrink-0 text-bui-muted">{icon}</span>}
        <div className="min-w-0 flex-1 break-words text-[15px] font-medium leading-[22px] text-bui-ink">
          <bdi dir="auto">{title}</bdi>
        </div>
        {meta && <span className="mt-0.5 shrink-0 text-[12px] tabular-nums text-bui-faint">{meta}</span>}
        {onDismiss && dismissLabel && (
          <BuiButton
            variant="ghost"
            size="xs"
            onClick={onDismiss}
            aria-label={dismissLabel}
            title={dismissLabel}
            className={cn(
              "-me-1.5 flex size-7 shrink-0 items-center justify-center rounded-full p-0 text-bui-faint interaction:bg-bui-hover hover:text-bui-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bui-brand pointer-coarse:size-9",
              header ? "-mt-7" : "-mt-0.5",
            )}
          >
            <X size={15} />
          </BuiButton>
        )}
      </div>
      {explanation && <div className="mt-1 text-[14px] leading-5 text-bui-muted">{explanation}</div>}
      {children && <div className="mt-3">{children}</div>}
      {footer && <div className="mt-3 flex flex-wrap items-center justify-end gap-2">{footer}</div>}
    </div>
  );
}

/** A command, a link or a quoted message beside the question: a quiet block that folds after three lines. */
export function AskDetail({ text, mono = false, label }: { text: string; mono?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 180 || text.split("\n").length > 3;
  return (
    <div className="mt-2">
      <div
        dir="auto"
        aria-label={label}
        className={cn("rounded-xl bg-bui-inset px-3 py-2 text-bui-muted [overflow-wrap:anywhere]",
          mono ? "font-mono text-[12px] leading-[18px] whitespace-pre-wrap" : "whitespace-pre-wrap text-[13px] leading-5",
          long && !open && "line-clamp-3")}
      >
        {text}
      </div>
      {long && (
        <BuiButton variant="text" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={cn(ASK_QUIET_BUTTON, "mt-1 -ms-2 hover:no-underline")}>
          {open ? t("question.showLess") : t("ask.detail.more")}
        </BuiButton>
      )}
    </div>
  );
}

export type AskChoice = { label: string; description?: string };

/** The answers a question offers, one button each, stacked so a long label wraps instead of being cut. */
export function AskChoices({ choices, label, onPick, sending = null, picked = [], multi = false, disabled = false, quiet = false, tag }: {
  choices: readonly AskChoice[];
  /** The question, for screen readers. */
  label: string;
  onPick(label: string): void;
  /** The choice on its way: it shows that it is being sent, and the others wait. */
  sending?: string | null;
  picked?: readonly string[];
  multi?: boolean;
  disabled?: boolean;
  /** The person has written past this card: its choices recede but still answer. */
  quiet?: boolean;
  /** A data attribute each choice carries with its label, for the surface that shows it. */
  tag?: `data-${string}`;
}) {
  return (
    <div role={multi ? "group" : "radiogroup"} aria-label={label} onKeyDown={moveChoiceFocus} className="flex flex-col gap-1.5">
      {choices.map((choice) => {
        const on = picked.includes(choice.label) || sending === choice.label;
        return (
          <BuiButton
            key={choice.label}
            variant="text"
            data-ask-choice=""
            {...(tag ? { [tag]: choice.label } : {})}
            role={multi ? "checkbox" : "radio"}
            aria-checked={on}
            aria-busy={sending === choice.label || undefined}
            disabled={disabled || (sending !== null && sending !== choice.label)}
            onClick={() => onPick(choice.label)}
            className={cn(ASK_CHOICE, "h-auto justify-between whitespace-normal font-normal shadow-none hover:no-underline", on ? "bg-bui-hover ring-bui-strong" : "enabled:interaction:bg-bui-hover", quiet && !on && "text-bui-muted")}
          >
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block break-words [unicode-bidi:plaintext]">{choice.label}</span>
              {choice.description && <span dir="auto" className="mt-0.5 block break-words text-[13px] leading-[18px] text-bui-muted [unicode-bidi:plaintext]">{choice.description}</span>}
            </span>
            {sending === choice.label
              ? <LoaderCircle size={16} aria-hidden="true" className="shrink-0 text-bui-muted motion-safe:animate-spin" />
              : on && <Check size={16} strokeWidth={2.4} aria-hidden="true" className="shrink-0 text-bui-ink" />}
          </BuiButton>
        );
      })}
    </div>
  );
}

/** The person's own words: a field and a send button in the asking bot's colour. */
export function AskReply({ label, placeholder, color, onSend, sending = false, value, onChange, maxLength, multiline = false }: {
  label: string;
  placeholder: string;
  color: MausColor | undefined;
  onSend(text: string): void;
  sending?: boolean;
  value: string;
  onChange(text: string): void;
  maxLength?: number;
  multiline?: boolean;
}) {
  const ready = value.trim().length > 0 && !sending;
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (ready) onSend(value.trim());
  };
  const button = askPrimary(color, ASK_ICON_SHAPE);
  return (
    <form onSubmit={send} className="flex items-end gap-2 rounded-[16px] bg-bui-inset py-1 pe-1 ps-3 ring-[0.5px] ring-bui-line focus-within:ring-bui-strong">
      <BuiTextArea
        unstyled
        dir="auto"
        rows={1}
        value={value}
        maxLength={maxLength}
        aria-label={label}
        placeholder={placeholder}
        disabled={sending}
        onChange={(next) => onChange(next)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || imeComposing(event.nativeEvent)) return;
          event.preventDefault();
          send();
        }}
        className={cn("block min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[14px] leading-5 text-bui-ink outline-none placeholder:text-bui-faint [field-sizing:content] pointer-coarse:min-h-9",
          multiline ? "max-h-40" : "max-h-28")}
      />
      <BuiButton htmlType="submit" variant="text" disabled={!ready} aria-label={t("chat.send")} title={t("chat.send")} aria-busy={sending || undefined} className={cn(button.className, "p-0 hover:no-underline")} style={button.style}>
        {sending ? <LoaderCircle size={16} aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowUp size={16} strokeWidth={2.4} aria-hidden="true" />}
      </BuiButton>
    </form>
  );
}

/** Why an answer did not go, under the card, until the next try. */
export function AskError({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-2 text-[13px] leading-[18px] text-bui-danger">{children}</p>;
}

export type AskSettledTone = "done" | "closed" | "stopped" | "expired";

const SETTLED_ICON: Record<AskSettledTone, ReactNode> = {
  done: <Check size={13} strokeWidth={2.4} className="text-bui-success" />,
  closed: <X size={13} />,
  stopped: <Square size={11} strokeWidth={2.4} />,
  expired: <Clock3 size={13} />,
};

export function AskSettledLine({
  icon,
  tone = "done",
  children,
  action,
  detail,
  ariaLabel,
}: {
  icon?: ReactNode;
  tone?: AskSettledTone;
  children: ReactNode;
  action?: ReactNode;
  detail?: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-ask-card="settled" data-look="ask-card"
      data-tone={tone}
      className="w-full max-w-[560px] text-start text-[13px] leading-[18px] text-bui-faint"
    >
      <div className="flex min-w-0 items-baseline gap-1.5">
        <span aria-hidden="true" className="w-4 shrink-0 text-center [&>svg]:inline-block [&>svg]:align-middle">
          {icon ?? SETTLED_ICON[tone]}
        </span>
        <span dir="auto" aria-live="polite" className="min-w-0 truncate">{children}</span>
        {action}
      </div>
      {detail}
    </div>
  );
}

/** "You chose: …" when the answer is one of the choices, "You answered: …" for the person's own words. */
export function settledAnswer(answer: string, choices: readonly string[]): ReactNode {
  const label = t(choices.includes(answer) ? "ask.settled.chose" : "ask.settled.answered");
  return <><span>{label}</span> <span className="text-bui-muted">{answer}</span></>;
}

/**
 * A fixed height with a centered line box keeps Arabic and Latin labels on one baseline band; vertical padding lets
 * each script's font metrics push text off center.
 */
const ASK_SHAPE =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium leading-5 transition-colors [&>svg]:shrink-0 disabled:cursor-not-allowed pointer-coarse:h-9";
/** A card's answers: at least 36px tall, 44 on a touch screen, and a label that wraps rather than being cut. */
export const ASK_BUTTON_SHAPE =
  "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-center text-[14px] font-medium leading-5 transition-colors [&>svg]:shrink-0 disabled:cursor-not-allowed pointer-coarse:min-h-11";
export const ASK_ICON_SHAPE = "inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed pointer-coarse:size-9";
const ASK_LOOK = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bui-brand disabled:opacity-40";
const ASK_CONTROL = `${ASK_SHAPE} ${ASK_LOOK}`;
const ASK_PRIMARY_LOOK = `${ASK_LOOK} bui-btn-primary bg-bui-ink text-bui-contrast hover:opacity-90`;

export const ASK_PRIMARY_BUTTON = `${ASK_SHAPE} ${ASK_PRIMARY_LOOK}`;

/** The answer a card waits for, in the asking bot's own button; the plain primary when no single bot asked. */
export function askPrimary(color: MausColor | undefined, shape = ASK_BUTTON_SHAPE): BotButton {
  return botButton(color, shape, ASK_PRIMARY_LOOK);
}

/** A card's other answers: Deny, Cancel, Not now. */
export const ASK_SECONDARY_BUTTON = `${ASK_BUTTON_SHAPE} ${ASK_LOOK} bg-bui-inset text-bui-ink enabled:interaction:bg-bui-hover`;
/** An extra option that should not compete with the answer: Always allow, Details. */
export const ASK_QUIET_ANSWER = `${ASK_BUTTON_SHAPE} ${ASK_LOOK} text-bui-muted enabled:interaction:bg-bui-hover enabled:hover:text-bui-ink`;

const ASK_CHOICE = `flex min-h-10 w-full items-center gap-2.5 rounded-[12px] px-3.5 py-2 text-start text-[14px] leading-5 text-bui-ink ring-[0.5px] ring-bui-line transition-colors ${ASK_LOOK} disabled:cursor-default pointer-coarse:min-h-11`;

export const ASK_CHIP = `${ASK_CONTROL} max-w-full border`;
export const ASK_CHIP_IDLE = "border-bui-line bg-bui-inset text-bui-ink interaction:bg-bui-hover";
export const ASK_CHIP_PICKED = "border-bui-ink bg-bui-ink text-bui-contrast";

export const STATUS_TEXT_ACTION = "inline-block h-auto shrink-0 whitespace-nowrap bg-transparent p-0 font-normal text-bui-muted shadow-none underline-offset-2 enabled:hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-bui-brand disabled:opacity-60 [&>svg]:me-1 [&>svg]:inline-block [&>svg]:align-middle";

export const ASK_SMALL_PILL = ASK_CONTROL;
export const ASK_QUIET_BUTTON = `${ASK_SMALL_PILL} -my-1 bg-transparent shadow-none text-bui-faint interaction:bg-bui-hover hover:text-bui-muted`;

export const ASK_FIELD =
  "h-7 rounded-full border border-bui-line bg-bui-inset px-3 text-[13px] leading-5 text-bui-ink outline-none placeholder:text-bui-faint focus:border-bui-strong disabled:opacity-60 pointer-coarse:h-9";

export function returnFocusToComposer(): void {
  if (typeof requestAnimationFrame !== "function") return;
  requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-tour="composer"] [role=textbox]')?.focus());
}

export function moveChoiceFocus(event: KeyboardEvent<HTMLElement>): void {
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const group = event.currentTarget;
  const items = Array.from(group.querySelectorAll<HTMLElement>("[data-ask-choice]:not([disabled])"));
  if (!items.length) return;
  const current = items.indexOf(document.activeElement as HTMLElement);
  const rtl = getComputedStyle(group).direction === "rtl";
  const forward = event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight");
  const backward = event.key === "ArrowUp" || event.key === (rtl ? "ArrowRight" : "ArrowLeft");
  let next = current;
  if (event.key === "Home") next = 0;
  else if (event.key === "End") next = items.length - 1;
  else if (forward) next = current < 0 ? 0 : (current + 1) % items.length;
  else if (backward) next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
  event.preventDefault();
  items[next]?.focus();
}
