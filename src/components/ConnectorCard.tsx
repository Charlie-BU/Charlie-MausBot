import { BuiAlert, BuiButton, BuiInput, IconLoader } from "@/beautiful";
import { InboxRequest } from "./inbox/InboxRequest";
import { useCallback, useEffect, useRef, useState } from "react";
import { PlugZap, RefreshCw, X } from "lucide-react";

import { FIRST_HOUR_OFFER_KEY } from "../../shared/person-wait";
import { api, type Bot, type Message } from "@/state/store";
import { ApiError } from "@/state/api";
import { botButton } from "@/lib/bot-button";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { AUTHORIZATION_LINK_MS, reserveConnectionPage, reusableConnectionUrl, type PendingAuthorization } from "@/lib/connector-oauth";
import { accountAliasTaken, requiresAccountAlias } from "@/lib/connector-status";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { AskSettledLine } from "./AskCard";
import { ConnectorAlsoUseful } from "./ConnectorAlsoUseful";

const STATUS_CHECK_MS = 4_000;
/** Composio marks an unfinished account EXPIRED shortly after its link lapses; the card keeps asking until it can say so. */
const STATUS_WATCH_MS = AUTHORIZATION_LINK_MS + 2 * 60 * 1_000;

export function ConnectorCard({ botId, threadId, message, inbox, color }: { inbox?: boolean; botId: string; color?: Bot["color"]; threadId: string; message: Message }) {
  const connector = message.connector!;
  const gone = connector.dismissed || connector.superseded;
  const isMcp = connector.source === "mcp";
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | { key: LocaleKey } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [authorization, setAuthorization] = useState<(PendingAuthorization & { target: string }) | null>(null);
  const [label, setLabel] = useState("");
  const polling = useRef(false);
  const opening = useRef<ReturnType<typeof reserveConnectionPage> | null>(null);

  const endpoint = `/api/bots/${encodeURIComponent(botId)}/connector-cards/${encodeURIComponent(message.id)}`;
  const target = `${endpoint}?threadId=${encodeURIComponent(threadId)}`;
  const currentTarget = useRef(target);
  currentTarget.current = target;
  const pendingAuthorization = authorization?.target === target && connector.status !== "failed" && connector.status !== "connected" && !gone
    ? authorization : null;
  const authorizationUrl = reusableConnectionUrl(pendingAuthorization);
  useEffect(() => {
    setBusy(false);
    setLocalError(null);
    setRefusal(null);
    setAuthorization(null);
    setLabel("");
    return () => {
      opening.current?.cancel();
      opening.current = null;
    };
  }, [target, gone]);
  const checkStatus = useCallback(async () => {
    const result = await api(`${endpoint}/status?threadId=${encodeURIComponent(threadId)}`);
    return Boolean(result.connected);
  }, [endpoint, threadId]);

  useEffect(() => {
    if (connector.status !== "authorizing" || gone) return;
    polling.current = true;
    const startedAt = Date.now();
    const check = () => {
      if (!polling.current) return;
      void checkStatus()
        .then((connected) => {
          if (connected) polling.current = false;
        })
        .catch(() => {});
    };
    const timer = setInterval(() => {
      if (Date.now() - startedAt >= STATUS_WATCH_MS) clearInterval(timer);
      else check();
    }, STATUS_CHECK_MS);
    const onReturn = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      polling.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [checkStatus, gone, connector.status]);

  if (gone) return null;

  const connect = async (alias?: string) => {
    if (busy || opening.current) return;
    const launch = reserveConnectionPage();
    opening.current = launch;
    const isCurrent = () => opening.current === launch && currentTarget.current === target;
    setBusy(true);
    setLocalError(null);
    setRefusal(null);
    try {
      const reusableUrl = alias ? null : reusableConnectionUrl(pendingAuthorization);
      const createdAt = reusableUrl ? pendingAuthorization!.createdAt : Date.now();
      const result = reusableUrl ? { url: reusableUrl } : await api(`${endpoint}/authorize`, {
          method: "POST",
          body: JSON.stringify(alias ? { threadId, alias } : { threadId }),
        });
      if (!isCurrent()) return;
      const url = mcpSignInLink(typeof result.url === "string" ? result.url : null);
      if (!url) throw new Error(t("connectors.invalidAuthorizationUrl"));
      setAuthorization({ target, url, createdAt });
      if (!await launch.open(url) && isCurrent()) {
        setLocalError({ key: "connectors.card.popupBlocked" });
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (isMcp && error instanceof ApiError && error.status === 409) setRefusal(error.message);
      else setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      launch.cancel();
      if (isCurrent()) {
        opening.current = null;
        setBusy(false);
      }
    }
  };

  const resume = async () => {
    setBusy(true);
    setLocalError(null);
    try {
      await api(`${endpoint}/resume`, { method: "POST", body: JSON.stringify({ threadId }) });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    opening.current?.cancel();
    opening.current = null;
    setBusy(false);
    setAuthorization(null);
    const request = api(`${endpoint}/dismiss`, { method: "POST", body: JSON.stringify({ threadId }) });
    return inbox ? request : request.catch(() => {});
  };

  const connected = connector.status === "connected";
  const authorizing = connector.status === "authorizing";
  const error = localError ?? connector.error;
  const stopped = connector.stopped === true;
  const errorText = typeof error === "string" ? error : "";
  const labelNeeded = !authorizing && (requiresAccountAlias(errorText) || accountAliasTaken(errorText));

  if (stopped && !connected) {
    return (
      <AskSettledLine icon={<X size={13} />} ariaLabel={connector.label}>
        <span className="text-bui-muted">{connector.label}</span>
        <span> · {t("chat.turnStopped")}</span>
      </AskSettledLine>
    );
  }

  if (connected) {
    return (
      <AskSettledLine
        ariaLabel={connector.label}
        action={!connector.resumed && !stopped && (
          <BuiButton icon={<RefreshCw size={14} />} loading={Boolean(busy)} variant="link" onClick={() => void resume()} disabled={busy} className="inline-flex items-center gap-1">
            {t("connectors.card.continueTask")}
          </BuiButton>
        )}
        detail={error && <p role="alert" className="ms-[19px] mt-1 text-[12px] text-bui-danger">{typeof error === "string" ? error : t(error.key)}</p>}
      >
        <span className="text-bui-muted" title={connector.resumed ? t("connectors.card.resumed") : t("connectors.card.paused")}>
          {connector.label}
        </span>
        <span> · {t("connectors.card.connected")}{connector.resumed ? ` · ${t("connectors.card.continuing")}` : stopped ? ` · ${t("chat.turnStopped")}` : ""}</span>
      </AskSettledLine>
    );
  }

  return (
    <InboxRequest
      chat={!inbox}
      tour="connector"
      ariaLabel={connector.label}
      stays={!connector.resumeKey.startsWith(FIRST_HOUR_OFFER_KEY)}
      icon={<PlugZap size={15} />}
      title={isMcp ? t("connectors.card.signInTo", { label: connector.label }) : connector.label}
      explanation={connector.description}
      onDismiss={dismiss}
      dismissLabel={t("connectors.card.notNow")}
      footer={
        <>
          <span className="bui-meta">
            {authorizing && <IconLoader size={12} className="shrink-0" />}
            {authorizing ? t("connectors.card.waiting") : t("connectors.card.requested")}
          </span>
          <BuiButton size="sm" variant="primary"
            {...botButton(inbox ? undefined : color, "", "")}
            onClick={() => void connect(labelNeeded ? label.trim() : undefined)}
            disabled={busy || (labelNeeded && !label.trim())}
          >
            {busy ? <IconLoader size={14} /> : authorizing ? <RefreshCw size={14} /> : <PlugZap size={14} />}
            {authorizing
              ? t("connectors.card.openAgain")
              : connector.status === "failed"
                ? t("connectors.card.tryAgain")
                : t(isMcp ? "connectors.card.signIn" : "connectors.card.connectSecurely")}
          </BuiButton>
        </>
      }
    >
      <p className="bui-meta">{t(isMcp ? "connectors.card.mcpSignInHint" : "connectors.card.signInHint")}</p>
      {refusal && <p role="status" className="bui-meta">{refusal}</p>}
      {labelNeeded ? (
        <form
          className="mt-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (label.trim()) void connect(label.trim());
          }}
        >
          <BuiAlert type="error" content={t(requiresAccountAlias(errorText) ? "connectors.aliasNeeded" : "connectors.aliasTaken")} />
          <BuiInput value={label} maxLength={64} onChange={setLabel} placeholder={t("connectors.aliasPlaceholder")}
            aria-label={t("connectors.aliasAriaAnother", { service: connector.label })} />
        </form>
      ) : error && <BuiAlert type="error" content={typeof error === "string" ? error : t(error.key)} />}
      {authorizationUrl && (
        <a href={authorizationUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => {
          if (!reusableConnectionUrl(pendingAuthorization)) {
            event.preventDefault();
            void connect();
          }
        }} className="bui-link">
          {t("connectors.openAuthorizationPage")}
        </a>
      )}
      {!isMcp && <ConnectorAlsoUseful botId={botId} slug={connector.slug} inbox={inbox} />}
    </InboxRequest>
  );
}
