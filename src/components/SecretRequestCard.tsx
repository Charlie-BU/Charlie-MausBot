import { BuiAlert, BuiButton, BuiInput, BuiSecretInput, IconLoader } from "@/beautiful";
import { InboxRequest, InboxPrimary } from "./inbox/InboxRequest";
import { useRef, useState, type FormEvent } from "react";
import { ExternalLink, KeyRound, LockKeyhole, RefreshCw, X } from "lucide-react";

import { CUSTOM_SECRET_TARGET, credentialResumeOutcome, credentialSaveRequest, desktopCredentialSlot, isConfigCredentialTarget, isProviderCredentialTarget } from "../../shared/credential-request";
import { credentialProvider } from "@/lib/analytics-allowlist";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { keySaved, keySaveFailure, savedKeyResult } from "@/lib/product-events";
import { api, useStore, type Bot, type ConfigStatus, type Message } from "@/state/store";
import { ASK_FIELD, askPrimary, STATUS_TEXT_ACTION, AskCard, AskSettledLine, returnFocusToComposer } from "./AskCard";
import { EmailConnectForm, type EmailConnectRefusal } from "./EmailCard";
import { EmailOutgoingRequestForm, EmailRequestSettled } from "./EmailRequestCard";
import type { EmailConnectRequest, EmailOutgoingFields } from "../../shared/email";
import { productName } from "@/lib/brand";
import { VaultChoices } from "./VaultChoices";
import { desktopStore } from "./keys/key-save";

// Security: the value goes straight to the host's settings, never into the chat.

export function SecretRequestCard({
  botId,
  botName,
  color,
  threadId,
  message,
  inbox,
}: {
  inbox?: boolean;
  botId: string;
  botName?: string;
  color?: Bot["color"];
  threadId: string;
  message: Message;
}) {
  const { dispatch } = useStore();
  const secret = message.secret!;
  const localize = activeLocale() !== "en";
  const greenference = localize && secret.target === "greenferenceApiKey";
  const modelgo = localize && secret.target === "modelgoApiKey";
  const gemini = localize && secret.target === "geminiTtsKey";
  const label = greenference ? t("keys.greenference.label") : modelgo ? t("keys.modelgo.label") : gemini ? t("keys.label.geminiTts") : secret.label;
  const placeholder = greenference ? t("keys.greenference.placeholder") : modelgo ? t("keys.modelgo.placeholder") : gemini ? t("voice.gemini.keyPlaceholder") : secret.placeholder;
  const parts = secret.descriptionParts;
  const suppliedDescription = localize && parts
    ? [t(parts.baseCode), parts.reason, t("server.connect.secretNeverRead", { bot: parts.bot })].filter(Boolean).join(" ")
    : secret.description;
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const email = secret.delivery === "email";
  const endpoint = `/api/bots/${encodeURIComponent(botId)}/secret-cards/${encodeURIComponent(message.id)}`;
  const error = localError ?? secret.error;
  const custom = secret.target === CUSTOM_SECRET_TARGET;
  // A page reached through a desktop paired to another computer: a key that computer keeps in its own encrypted store can
  // only be typed there. Anything its server keeps, a custom secret or a provider key, is typed here like on any page.
  const onlyOnHost = window.ogb?.remoteClient?.active === true && secret.target !== CUSTOM_SECRET_TARGET && desktopCredentialSlot(secret.target) !== null && !isProviderCredentialTarget(secret.target);
  const outcome = credentialResumeOutcome(secret);
  const provided = outcome === "provided";
  const declined = outcome === "dismissed";
  const superseded = secret.superseded === true;
  const stopped = secret.stopped === true;
  const authorName = message.from?.name ?? botName;
  const deliveryDescription = custom && !email && authorName ? t(secret.delivery === "file" ? "secretCard.delivery.fileNamed" : "secretCard.delivery.refNamed", { botName: authorName }) : null;
  const customDescription = activeLocale() !== "en" && deliveryDescription ? [secret.reason, deliveryDescription].filter(Boolean).join(" ") : suppliedDescription;
  const description = superseded
    ? t("chat.secret.superseded")
    : provided
    ? stopped
      ? t("chat.secret.saved")
      : secret.resumed
      ? t("chat.secret.savedContinuing")
      : t("chat.secret.savedWaiting")
    : declined
      ? t("chat.secret.declined", { app: productName() })
      : custom && secret.reason ? secret.reason : customDescription;
  const footerLabel = stopped
    ? t("chat.secret.stopped")
    : declined
    ? t("chat.secret.declinedFailed")
    : secret.resumed
      ? custom && (secret.delivery === "file" || email) ? t("secretCard.resumed") : t("chat.secret.resumedWithout")
      : error
        ? t("chat.secret.resumeFailed")
        : t("chat.secret.waiting");

  if (declined && (secret.resumed || !error)) return null;

  const notifyProvided = async () => {
    await api(`${endpoint}/provided`, {
      method: "POST",
      body: JSON.stringify({ threadId }),
    });
  };

  const retryResume = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setLocalError(null);
    try {
      await api(`${endpoint}/resume`, {
        method: "POST",
        body: JSON.stringify({ threadId }),
      });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  // Kept behind the card on the server, never in Settings; saving it resumes the bot, and no product event names it.
  const saveCustom = async () => {
    if (submitting.current || !value.trim()) return;
    submitting.current = true;
    setSaving(true);
    setLocalError(null);
    try {
      await api(`${endpoint}/save`, { method: "POST", body: JSON.stringify({ threadId, value: value.trim() }) });
      setValue("");
      if (!inbox) returnFocusToComposer();
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const saveEmail = async ({ password, ...fields }: EmailConnectRequest): Promise<EmailConnectRefusal | null> => {
    if (inbox) setSaving(true);
    try {
      await api(`${endpoint}/save`, { method: "POST", body: JSON.stringify({ threadId, value: password, ...fields }) });
      if (!inbox) returnFocusToComposer();
      return null;
    } catch (error) {
      const body = (error as { body?: Partial<EmailConnectRefusal> }).body;
      return { error: error instanceof Error ? error.message : String(error), ...(body?.needsServer === true ? { needsServer: true } : {}), ...(body?.signIn ? { signIn: body.signIn } : {}) };
    } finally {
      if (inbox) setSaving(false);
    }
  };

  const saveOutgoing = async (fields: EmailOutgoingFields): Promise<string | null> => {
    if (inbox) setSaving(true);
    try {
      await api(`${endpoint}/save`, { method: "POST", body: JSON.stringify({ threadId, ...fields }) });
      if (!inbox) returnFocusToComposer();
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    } finally {
      if (inbox) setSaving(false);
    }
  };

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    if (custom) return saveCustom();
    if (submitting.current || (!value.trim() && !savedLocally)) return;
    submitting.current = true;
    setSaving(true);
    setLocalError(null);
    const provider = credentialProvider(secret.target);
    let saved = savedLocally;
    try {
      if (!savedLocally && secret.target !== CUSTOM_SECRET_TARGET) {
        const next = value.trim();
        const target = secret.target;
        // The 1Password token goes to this server's Logins, which checks it with 1Password first, never the settings file.
        const request = credentialSaveRequest(target, next);
        const store = desktopStore(desktopCredentialSlot(target));
        if (isConfigCredentialTarget(target)) {
          const status: ConfigStatus = store
            ? await store(next, target === "anthropicApiKey" ? { everyClaudeBot: false } : undefined)
            : await api(request.path, { method: request.method, body: JSON.stringify(request.body) });
          dispatch({ type: "configStatus", config: status });
        } else await api(request.path, { method: request.method, body: JSON.stringify(request.body) });
        saved = true;
        keySaved(provider, "chat_request", savedKeyResult(provider));
        setValue("");
        setSavedLocally(true);
      }
      await notifyProvided();
      if (!inbox) returnFocusToComposer();
    } catch (error) {
      if (!saved) keySaved(provider, "chat_request", keySaveFailure(error));
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const dismiss = () => {
    const request = api(`${endpoint}/dismiss`, {
      method: "POST",
      body: JSON.stringify({ threadId }),
    });
    return inbox ? request : request.catch(() => {});
  };

  if (superseded) {
    return (
      <AskSettledLine icon={<X size={13} />} ariaLabel={label}>
        <span className="text-bui-muted" title={description}>{label}</span>
        <span> · {t("chat.secret.supersededShort")}</span>
      </AskSettledLine>
    );
  }

  if (stopped && !provided) {
    return (
      <AskSettledLine icon={<X size={13} />} ariaLabel={label}>
        <span className="text-bui-muted" title={customDescription}>{label}</span>
        <span> · {t("chat.secret.stopped")}</span>
      </AskSettledLine>
    );
  }

  if (provided || declined) {
    const retry = !secret.resumed && !stopped && error ? (
      <BuiButton variant="text" onClick={() => void retryResume()} disabled={saving} className={cn(STATUS_TEXT_ACTION, "text-bui-link")}>
        {saving ? <IconLoader size={14} /> : <RefreshCw size={14} />}
        {t("common.tryAgain")}
      </BuiButton>
    ) : undefined;
    const line = (
      <AskSettledLine
        ariaLabel={label}
        icon={secret.resumed || stopped
          ? undefined
          : declined
            ? <X size={13} className="text-bui-danger" />
            : error
              ? <KeyRound size={13} />
              : <IconLoader size={13} />}
        action={retry}
        detail={error && <p role="alert" className="ms-[19px] mt-1 text-[12px] text-bui-danger">{error}</p>}
      >
        <span className="text-bui-muted" title={description}>{provided ? t("chat.secret.labelSaved", { label }) : label}</span>
        <span className={declined ? "text-bui-danger" : undefined}> · {footerLabel}</span>
      </AskSettledLine>
    );
    if (email && provided && secret.address && !retry) return <EmailRequestSettled address={secret.address} label={label} settled={line} />;
    return line;
  }

  const Card = inbox ? InboxRequest : AskCard;
  const primaryLook = askPrimary(color);
  const emailLook = inbox ? { inbox } : {
    fieldClassName: cn(ASK_FIELD, "w-full"), submitClassName: primaryLook.className, submitStyle: primaryLook.style,
  };
  const submitContent = (
    <>
      {saving ? <IconLoader size={14} /> : <LockKeyhole size={14} />}
      {t(savedLocally ? "chat.secret.continue" : "chat.secret.save")}
    </>
  );
  return (
    <Card
      ariaLabel={label}
      icon={<KeyRound size={15} />}
      title={label}
      explanation={description}
      onDismiss={inbox && saving ? undefined : dismiss}
      dismissLabel={t("notice.notNow")}
      stays
    >
      {onlyOnHost ? (
        <div className={inbox ? "bui-meta" : "text-[13px] leading-relaxed text-bui-muted"}>
          {t("chat.secret.remoteClient")}
        </div>
      ) : email && secret.emailOutgoing && secret.address ? (
        <EmailOutgoingRequestForm
          address={secret.address}
          initial={secret.emailOutgoing}
          submit={saveOutgoing}
          {...emailLook}
        />
      ) : email ? (
        <EmailConnectForm
          initialAddress={secret.address ?? ""}
          reading={secret.emailReading}
          submit={saveEmail}
          {...emailLook}
          footer={<span className={inbox ? "bui-meta flex items-center gap-1" : "flex items-center gap-1 text-[12px] text-bui-faint"}><LockKeyhole size={11} aria-hidden /> {t("secretCard.email")}</span>}
        />
      ) : (<>
        {custom && <VaultChoices inbox={inbox} kind="secret" botId={botId} botName={authorName} threadId={threadId} messageId={message.id} />}
        <form onSubmit={(event) => void save(event)}>
          <div className={inbox ? "bui-request-secret" : "flex flex-wrap gap-2"}>
            {inbox ? (
              <BuiSecretInput dir="ltr" value={value} onChange={setValue} placeholder={placeholder}
                disabled={saving || savedLocally} aria-label={label} />
            ) : (
              <BuiInput
                unstyled
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                dir="ltr"
                value={value}
                onChange={setValue}
                placeholder={placeholder}
                disabled={saving || savedLocally}
                aria-label={label}
                className={cn(ASK_FIELD, "min-w-[10rem] flex-1")}
              />
            )}
            {inbox ? (
              <InboxPrimary type="submit" disabled={saving || (!value.trim() && !savedLocally)}>{submitContent}</InboxPrimary>
            ) : (
              <BuiButton htmlType="submit" variant="text" disabled={saving || (!value.trim() && !savedLocally)} className={cn(primaryLook.className, "h-auto hover:no-underline")} style={primaryLook.style}>
                {submitContent}
              </BuiButton>
            )}
          </div>
          <div className={inbox ? "bui-meta bui-request-footer" : "mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-bui-faint"}>
            <span className="flex items-center gap-1">
              <LockKeyhole size={11} />{" "}
              {!custom ? t("chat.secret.storedHint", { app: productName() }) : secret.delivery === "file" ? t("secretCard.file") : t("secretCard.ref")}
            </span>
            {secret.helpUrl && (
              <a
                href={secret.helpUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={inbox ? "bui-link" : "inline-flex items-center gap-1 text-bui-link hover:underline"}
              >
                {t("chat.secret.whereToGet")} <ExternalLink size={11} />
              </a>
            )}
          </div>
        </form>
      </>)}
      {error && (inbox ? <BuiAlert type="error" content={error} /> : <p role="alert" className="mt-2 text-[12px] text-bui-danger">{error}</p>)}
    </Card>
  );
}
