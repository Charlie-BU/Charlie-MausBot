// The setup card under a new bot's greeting (server/setup-request.ts): "What should I help you with first?" with a few
// answers, then Something else. A pick sends its words, which the server runs as setup at once; Something else is
// answered by the bot's own line, and the next thing the person types is what the bot sets itself up for. While it
// waits, a chip above the message box says so and its x stops it. Once answered, the card stays, quiet, with the answer.
// While its answers are written, at first or after the bot is renamed, it takes no pick.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Sparkles, X } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { currentReactor, useReactor } from "@/lib/cloud-guest";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api, useStore, type Bot, type Message } from "@/state/store";
import { moveChoiceFocus, returnFocusToComposer } from "./AskCard";

const blank = (bot: Pick<Bot, "soul" | "description">): boolean => !bot.soul?.trim() && !bot.description?.trim();
const LETTERS = "ABCDEFGH";
const FALLBACK_CHOICES: LocaleKey[] = [
  "chat.setupCard.research", "chat.setupCard.watch", "chat.setupCard.inbox", "chat.setupCard.errands", "chat.setupCard.data",
];
/** How long the card waits for answers being written after it first sees the wait, and how old a wait can be before it
 * is one a restart left behind: the server ends a wait within 7 s. */
const PENDING_GRACE_MS = 8_000;
const STALE_WAIT_MS = 20_000;
const PLACEHOLDER_WIDTHS = ["62%", "48%", "56%", "44%", "58%", "30%"];

/** The server closes the card once the bot is given instructions or the card is closed; the bot's own fields and the
 * transcript cover the moments before that reaches this screen. The conversation's AI must have the tools a bot sets
 * itself up with. */
export function SetupOffer({ botId, threadId, message, transcript }: { botId: string; threadId: string; message: Message; transcript: Message[] }) {
  const { state, dispatch } = useStore();
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitedOut, setWaitedOut] = useState(false);
  const [rewriteWaitedOut, setRewriteWaitedOut] = useState<number | null>(null);
  // A double click lands before the disabled buttons are drawn.
  const sending = useRef(false);
  // The list on screen changes only when a wait the card showed ends, so a letter key always picks a job on screen.
  const shown = useRef<{ id: string; choices: string[] } | null>(null);
  const showedWait = useRef(false);
  const waitedOnce = useRef(false);
  const waiting = message.setupChoicesPending === true && !waitedOut && Date.now() - message.at < STALE_WAIT_MS;
  const stamp = message.setupChoicesUpdating;
  const rewriting = stamp !== undefined && rewriteWaitedOut !== stamp && Date.now() - stamp < STALE_WAIT_MS;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaitedOut(true), PENDING_GRACE_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  useEffect(() => {
    if (!rewriting) return;
    const timer = setTimeout(() => setRewriteWaitedOut(stamp), PENDING_GRACE_MS);
    return () => clearTimeout(timer);
  }, [rewriting, stamp]);
  const bot = state.bots.find((candidate) => candidate.id === botId);
  if (closed || message.setupOffer !== true || !bot) return null;
  const selection = bot.modelSelection;
  const capable = state.instances.find((instance) => instance.instanceId === selection?.instanceId)?.capabilities?.agentsMcp === true;
  // The first line written here settles the card; it is the card's answer when it set the bot up.
  const first = transcript.find((line) => line.role === "user");
  if (first ? !first.setupRequest && !capable : !(blank(bot) && capable)) return null;
  const settled = first !== undefined;
  const answer = first?.setupRequest ? first : undefined;
  const pending = waiting && !settled;
  const updating = rewriting && !settled;
  if (pending || updating) waitedOnce.current = true;
  if (shown.current?.id !== message.id || (showedWait.current && !pending && !updating)) {
    shown.current = { id: message.id, choices: message.setupChoices?.length ? message.setupChoices : FALLBACK_CHOICES.map((key) => t(key)) };
  }
  showedWait.current = pending || updating;
  const quiet = settled || updating;
  const choices = pending ? [] : shown.current!.choices;
  const title = t("chat.setupCard.heading");

  const ask = (text?: string) => {
    if (sending.current || settled) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    void api<{ message?: Message }>(`/api/bots/${botId}/setup-request`, { method: "POST", body: JSON.stringify({ threadId, ...(text ? { text } : {}) }) })
      .then((reply) => {
        // The live update brings the same line; this one stands in if that update is lost.
        if (reply?.message) dispatch({ type: "messageAdded", threadId, message: reply.message });
        returnFocusToComposer();
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => {
        sending.current = false;
        setBusy(false);
      });
  };
  const close = () => {
    setClosed(true);
    void api(`/api/bots/${botId}/setup-request`, { method: "DELETE", body: JSON.stringify({ threadId }) }).catch(() => setClosed(false));
  };
  const options = [...choices.map((choice) => ({ label: choice, pick: () => ask(choice) })), { label: t("chat.setupCard.other"), pick: () => ask() }];
  const byLetter = (event: KeyboardEvent<HTMLElement>) => {
    const index = LETTERS.indexOf(event.key.toUpperCase());
    if (event.key.length !== 1 || index < 0 || index >= options.length || event.metaKey || event.ctrlKey || event.altKey) {
      moveChoiceFocus(event);
      return;
    }
    event.preventDefault();
    options[index]!.pick();
  };

  return (
    <section data-setup-card={message.id} aria-label={title} aria-busy={busy || pending || updating || undefined} onKeyDown={quiet || pending ? undefined : byLetter}
      className="w-full max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct))] rounded-bui-window bg-bui-surface px-2 pb-2 pt-3 shadow-bui-card">
      <div className="flex items-start justify-between gap-2 ps-3 pe-1">
        <div className="min-w-0">
          <h3 dir="auto" className="py-px text-[16px] font-semibold leading-[22px] text-bui-ink">{title}</h3>
          {!settled && <p dir="auto" className="text-[13px] leading-[18px] text-bui-muted">{t("chat.setupCard.hint", { name: bot.name })}</p>}
        </div>
        {!settled && <BuiButton variant="ghost" size="xs" onClick={close} aria-label={t("common.close")} title={t("common.close")}
          className="-mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full p-0 text-bui-faint interaction:bg-bui-hover hover:text-bui-muted">
          <X size={15} aria-hidden="true" />
        </BuiButton>}
      </div>
      {pending ? <div data-setup-waiting="" className="mt-1.5 flex flex-col">
        {PLACEHOLDER_WIDTHS.map((width) => (
          <div key={width} className="flex min-h-10 items-center px-3 py-2">
            <span className="h-4 rounded-md bg-bui-hover motion-safe:animate-pulse" style={{ width }} />
          </div>
        ))}
      </div> : <div key={choices.join("\n")} data-setup-updating={updating ? "" : undefined}
        className={cn("mt-2 flex flex-col gap-0.5", updating ? "motion-safe:animate-pulse" : waitedOnce.current && "motion-safe:animate-msg-in")}>
        {options.map((option, index) => (
          <BuiButton key={option.label} variant="text" data-ask-choice="" disabled={quiet || busy} onClick={option.pick}
            className={cn("group flex h-auto min-h-10 w-full items-center justify-between gap-3 whitespace-normal rounded-bui-control px-3 py-2 text-start font-normal shadow-none hover:no-underline",
              quiet ? "cursor-default" : "interaction:bg-bui-hover disabled:cursor-default")}>
            <span dir="auto" className={cn("min-w-0 flex-1 break-words text-[14px] leading-5", quiet ? "text-bui-faint" : "text-bui-ink")}>{option.label}</span>
            <kbd className="shrink-0 rounded-bui-chip bg-bui-inset px-1.5 py-0.5 font-mono text-[11px] text-bui-muted shadow-bui-hairline">{LETTERS[index]}</kbd>
          </BuiButton>
        ))}
      </div>}
      {settled && answer && (
        <div data-setup-answer="" className="mx-3 mb-1 mt-1.5 border-t border-dashed border-bui-line pt-2.5">
          <div className="text-[12px] leading-4 text-bui-faint">{t("chat.setupCard.answer")}</div>
          <div dir="auto" className="mt-0.5 break-words text-[14px] leading-5 text-bui-ink">{answer.text}</div>
        </div>
      )}
      {error && <p role="alert" dir="auto" className="mx-3 mb-1 mt-1 text-[12px] text-bui-danger">{error}</p>}
    </section>
  );
}

/** Waiting here, for this viewer: where people share the place only the presser sees it. `viewer` is read only then,
 * as the viewer's reactor key ("user" where one person uses the place). */
function waiting(bot: Bot | undefined, threadId: string, viewer: () => string): boolean {
  const request = bot?.tasks?.find((task) => task.threadId === threadId)?.setupRequest;
  return Boolean(request && (!request.by || request.by === viewer()));
}

/** The message box's hint while the bot waits to hear what to set itself up for. Read during the composer's render,
 * so it takes the viewer's key without a hook; the chat view subscribes to it, so it is known by then. */
export function setupRequestPlaceholder(bot: Bot | undefined, threadId: string): string | undefined {
  return bot && waiting(bot, threadId, () => currentReactor()) ? t("composer.setupRequest.placeholder", { name: bot.name }) : undefined;
}

/** "Ava is ready to be set up ×" above the message box, while this conversation waits. */
export function SetupRequestChip({ bot, threadId }: { bot: Bot; threadId: string }) {
  return bot.tasks?.find((task) => task.threadId === threadId)?.setupRequest ? <WaitingChip bot={bot} threadId={threadId} /> : null;
}

function WaitingChip({ bot, threadId }: { bot: Bot; threadId: string }) {
  const [stopping, setStopping] = useState(false);
  const viewer = useReactor();
  if (!waiting(bot, threadId, () => viewer)) return null;
  const stop = () => {
    if (stopping) return;
    setStopping(true);
    void api(`/api/bots/${bot.id}/setup-request`, { method: "DELETE", body: JSON.stringify({ threadId }) })
      .catch(() => undefined)
      .finally(() => setStopping(false));
  };
  return (
    <div data-setup-request className="mb-2 flex">
      <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-bui-brand/40 bg-bui-tint ps-2.5 pe-1 text-[13px] text-bui-ink">
        <Sparkles size={13} aria-hidden="true" className="shrink-0 text-bui-link" />
        <bdi dir="auto" className="min-w-0 truncate">{t("composer.setupRequest.waiting", { name: bot.name })}</bdi>
        <BuiButton variant="ghost" size="xs" data-setup-request-cancel="" onClick={stop} disabled={stopping}
          aria-label={t("composer.setupRequest.cancel", { name: bot.name })} title={t("composer.setupRequest.cancel", { name: bot.name })}
          className="flex size-5 shrink-0 items-center justify-center rounded-full p-0 text-bui-muted interaction:bg-bui-hover hover:text-bui-ink">
          <X size={12} />
        </BuiButton>
      </span>
    </div>
  );
}
