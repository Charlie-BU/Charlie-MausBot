import { BuiAlert, BuiButton, BuiCheckbox, BuiChoiceRow, IconLoader } from "@/beautiful";
import { InboxRequest, InboxPrimary, InboxAction } from "./inbox/InboxRequest";
import { useRef, useState, type ReactNode } from "react";
import { Check, KeyRound, LockKeyhole, LogIn, RefreshCw, X } from "lucide-react";

export { SignInBanner } from "./SignInBanner";
import { browserMatesOf } from "../../shared/logins";
import { signInOutcome } from "../../shared/sign-in-request";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { cardSaveTarget, saveLoginFromCard } from "@/lib/logins";
import { answerSignIn, signInHostIsHere } from "@/lib/sign-in";
import { useStore, type Bot, type Message } from "@/state/store";
import { ASK_CHIP, ASK_CHIP_IDLE, askPrimary, STATUS_TEXT_ACTION, AskCard, AskSettledLine, returnFocusToComposer } from "./AskCard";
import { LoginForm } from "./LoginForm";
import { VaultChoices } from "./VaultChoices";

// Security: a saved login is encrypted on the server and filled by fill_login; neither the bot nor any screen ever gets
// it back.

const WHERE = {
  browser: "signIn.where.browser",
  vm: "signIn.where.vm",
  cloud: "signIn.where.cloud",
  local: "signIn.where.local",
  host: "signIn.where.host",
} as const;

export function SignInRequestCard({
  botId,
  botName,
  color,
  threadId,
  message,
  inbox,
}: {
  inbox?: boolean;
  botId: string;
  botName: string;
  color?: Bot["color"];
  threadId: string;
  message: Message;
}) {
  const { state, dispatch } = useStore();
  const card = message.signIn!;
  // A login saved here is kept to every bot this browser signs in (server/bot-logins.ts cardBots).
  const mates = browserMatesOf(state.bots, botId).flatMap((id) => state.bots.find((bot) => bot.id === id)?.name ?? []);
  const [pending, setPending] = useState<"done" | "cancel" | null>(null);
  const answering = useRef(false);
  const [explained, setExplained] = useState(false);
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState<{ site: string; signInHost?: string } | null>(null);
  const [alsoThere, setAlsoThere] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const error = localError ?? card.error;
  const outcome = signInOutcome(card);
  const ref = { botId, threadId, messageId: message.id, place: card.place };
  const here = signInHostIsHere();

  // A sign-in page on another site is added only when the person ticks it, seeing its host named.
  const startSaving = () => {
    setSaving(true);
    setAlsoThere(false);
    setTarget(null);
    cardSaveTarget(ref).then(setTarget, () => setTarget(null));
  };

  const answer = async (choice: "done" | "cancel") => {
    if (answering.current) return;
    answering.current = true;
    setPending(choice);
    setLocalError(null);
    try {
      await answerSignIn(ref, choice);
      if (!inbox) returnFocusToComposer();
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      answering.current = false;
      setPending(null);
    }
  };

  const stopped = card.stopped === true;

  if (card.answeredInChat) {
    return (
      <AskSettledLine ariaLabel={t("signIn.title")}>
        <span className="text-bui-muted">{card.site}</span>
        <span> · {t("signIn.answeredInChat")}</span>
      </AskSettledLine>
    );
  }

  if (card.superseded || (stopped && !outcome)) {
    return (
      <AskSettledLine icon={<X size={13} />} ariaLabel={t("signIn.title")}>
        <span className="text-bui-muted">{card.site}</span>
        <span> · {t(card.superseded ? "signIn.superseded" : "chat.turnStopped")}</span>
      </AskSettledLine>
    );
  }

  if (outcome) {
    const retry = !card.resumed && !stopped && error ? (
      <BuiButton variant="text" onClick={() => void answer(outcome === "done" ? "done" : "cancel")} disabled={pending !== null}
        className={cn(STATUS_TEXT_ACTION, "text-bui-link")}>
        {pending ? <IconLoader size={14} /> : <RefreshCw size={14} />}
        {t("signIn.retry")}
      </BuiButton>
    ) : undefined;
    return (
      <AskSettledLine
        ariaLabel={t("signIn.title")}
        icon={outcome === "cancelled" ? <X size={13} className="text-bui-faint" /> : card.resumed || stopped ? undefined : error ? <LogIn size={13} /> : <IconLoader size={13} />}
        action={retry}
        detail={error && <p role="alert" className="ms-[19px] mt-1 text-[12px] text-bui-danger">{error}</p>}
      >
        <span className="text-bui-muted">{card.savedLogin
          ? t("signIn.settled.saved", { site: card.savedLogin })
          : t(outcome === "done" ? "signIn.settled.done" : "signIn.settled.cancelled", { site: card.site })}</span>
        <span> · {card.resumed ? t("signIn.settled.resumed", { name: botName }) : stopped ? t("chat.turnStopped") : error ? t("signIn.settled.failed") : t("signIn.settled.waiting")}</span>
      </AskSettledLine>
    );
  }

  const where = WHERE[card.place === "local" && !here ? "host" : card.place];
  const open = () => {
    if (card.place === "local") setExplained(true);
    else dispatch({ type: "openSignIn", botId, messageId: message.id, url: card.url, site: card.site, place: card.place });
  };
  // fill_login reaches only the built-in browser (and My Chrome); a desktop paired to another host relays no passwords.
  const canSave = card.place === "browser" && window.ogb?.remoteClient?.active !== true;
  let pageHost = card.site;
  try { pageHost = new URL(card.url).hostname; } catch {}
  const Card = inbox ? InboxRequest : AskCard;
  const primaryLook = askPrimary(color);
  const renderAction = (onClick: () => void, icon: ReactNode, label: string) => inbox ? (
    <InboxAction type="button" onClick={onClick} disabled={pending !== null}>{icon}{label}</InboxAction>
  ) : (
    <BuiButton variant="text" onClick={onClick} disabled={pending !== null} className={cn(ASK_CHIP, ASK_CHIP_IDLE, "hover:no-underline")}>{icon}{label}</BuiButton>
  );
  return (
    <Card
      ariaLabel={t("signIn.cardLabel", { name: botName, site: card.site })}
      icon={<LogIn size={15} />}
      title={t("signIn.title")}
      stays
      footer={saving ? undefined : <>
        {renderAction(() => void answer("cancel"), pending === "cancel" ? <IconLoader size={14} /> : <X size={14} />, t("signIn.cancel"))}
        {renderAction(open, <LogIn size={14} />, t("signIn.open"))}
        {canSave && renderAction(startSaving, <KeyRound size={14} />, t("signIn.saveLogin"))}
        {inbox ? (
          <InboxPrimary type="button" onClick={() => void answer("done")} disabled={pending !== null}>
            {pending === "done" ? <IconLoader size={14} /> : <Check size={14} />}
            {t("signIn.done")}
          </InboxPrimary>
        ) : (
          <BuiButton variant="text" onClick={() => void answer("done")} disabled={pending !== null} className={cn(primaryLook.className, "h-auto hover:no-underline")} style={primaryLook.style}>
            {pending === "done" ? <IconLoader size={14} /> : <Check size={14} />}
            {t("signIn.done")}
          </BuiButton>
        )}
      </>}
    >
      <div dir="ltr" className={inbox ? undefined : "break-all text-[20px] font-semibold leading-7 text-bui-ink"} data-testid="sign-in-site">{card.site}</div>
      {card.reason && (
        <blockquote className={inbox ? undefined : "mt-1.5 border-s-2 border-bui-line ps-2.5 text-[13px] leading-snug text-bui-muted"}>
          <bdi dir="auto">“{card.reason}”</bdi> <span className={inbox ? "bui-meta" : "text-bui-faint"}>— {botName}</span>
        </blockquote>
      )}
      {canSave && !saving && <div className="mt-2.5"><VaultChoices inbox={inbox} kind="login" botId={botId} botName={botName} threadId={threadId} messageId={message.id} /></div>}
      {saving ? (
        <div className="mt-2.5" data-testid="sign-in-save">
          <p className={inbox ? "bui-meta" : "mb-2 text-[13px] leading-snug text-bui-muted"}>{mates.length
            ? t("signIn.save.noteShared", { name: botName, site: target?.site ?? pageHost, bots: mates.join(", ") })
            : t("signIn.save.note", { name: botName, site: target?.site ?? pageHost })}</p>
          <LoginForm inbox={inbox} submitLabel={t("signIn.save.submit")} autoFocus onCancel={() => setSaving(false)}
            onSubmit={async (fields) => {
              await saveLoginFromCard({ botId, threadId, messageId: message.id }, fields, alsoThere ? target?.signInHost : undefined);
              setSaving(false);
              if (!inbox) returnFocusToComposer();
            }}>
            {target?.signInHost && (inbox ? (
              <BuiChoiceRow multi checked={alsoThere} title={t("signIn.save.elsewhere", { host: target.signInHost })}
                data-testid="sign-in-save-elsewhere" onClick={() => setAlsoThere(!alsoThere)} />
            ) : (
              <label className="flex items-start gap-2 text-[13px] leading-snug text-bui-ink" data-testid="sign-in-save-elsewhere">
                <BuiCheckbox name="signInHost" className="mt-[2px]" checked={alsoThere} onChange={(event) => setAlsoThere(event.target.checked)} />
                <span dir="auto">{t("signIn.save.elsewhere", { host: target.signInHost })}</span>
              </label>
            ))}
          </LoginForm>
        </div>
      ) : <p className={inbox ? "bui-meta" : "mt-2 text-[13px] leading-snug text-bui-muted"}>{t(where, { name: botName })}</p>}
      {explained && (
        <p role="note" className={inbox ? "bui-meta" : "mt-1.5 text-[13px] leading-snug text-bui-ink"}>{t(here ? "signIn.local.explain" : "signIn.local.explainHost", { name: botName })}</p>
      )}
      {!saving && (
        <p className={inbox ? "bui-meta" : "mt-2 flex items-center gap-1 text-[12px] text-bui-faint"}>
          <LockKeyhole size={11} aria-hidden="true" /> {t("signIn.private")}
        </p>
      )}
      {error && (inbox ? <BuiAlert type="error" content={error} /> : <p role="alert" className="mt-2 text-[12px] text-bui-danger">{error}</p>)}
    </Card>
  );
}
