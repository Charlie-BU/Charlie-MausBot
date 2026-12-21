import { BuiButton, BuiDisclosure, BuiInput } from "@/beautiful";
import { useEffect, useRef, useState } from "react";
import type { ManagedDesktopState, ManagedMessageCode } from "../../electron/managed-desktop.mjs";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { Card, LearnMore, SettingRow, SettingsField, SettingsFoldRow, SettingsRows } from "./SettingsPrimitives";
import { CompanyModels } from "./CompanyModels";

const providerNames: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", openrouter: "OpenRouter" };
const DEFAULT_PORTAL_ORIGIN = "https://admin.openmausbot.com";
const STATUS_TEXT: Record<ManagedMessageCode, LocaleKey> = {
  clearFailed: "organization.status.clearFailed",
  disconnected: "organization.status.disconnected",
  runtimeRunning: "organization.status.runtimeRunning",
  portalUnreachable: "organization.status.portalUnreachable",
  confirmStopped: "organization.status.confirmStopped",
  expired: "organization.status.expired",
  accessEnded: "organization.status.accessEnded",
  retrying: "organization.status.retrying",
  codeExpired: "organization.status.codeExpired",
  denied: "organization.status.denied",
  completeFailed: "organization.status.completeFailed",
  removed: "organization.status.removed",
  restoreFailed: "organization.status.restoreFailed",
  startFailed: "organization.status.startFailed",
};

export function connectionMessage(connection: Pick<ManagedDesktopState, "message" | "messageCodes">): string | undefined {
  const codes = connection.messageCodes;
  if (!codes?.length || !codes.every((code) => Object.hasOwn(STATUS_TEXT, code))) return connection.message;
  return codes.map((code) => t(STATUS_TEXT[code])).join(" ");
}

/** Security: only the trusted desktop bridge can enroll this computer or hold its token. */
export function OrganizationSettings() {
  const bridge = window.ogb?.remoteClient?.active ? undefined : window.ogb?.organization;
  const [connection, setConnection] = useState<ManagedDesktopState | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [more, setMore] = useState(false);
  const [custom, setCustom] = useState(false);
  const pending = useRef(false);
  const generation = useRef(0);
  const revision = useRef(0);
  const status = useRef<ManagedDesktopState["status"] | undefined>(undefined);

  const acceptConnection = (next: ManagedDesktopState) => {
    const changed = status.current !== next.status;
    status.current = next.status;
    setConnection(next);
    // Outside React's state updater: updaters must stay pure and can run during rendering.
    if (changed) setError("");
    if (next.status !== "connected" && next.status !== "reauth-required") setConfirmDisconnect(false);
  };

  useEffect(() => {
    // Acknowledges only the rendered destination, never enrollment.
    void bridge?.settingsOpened?.().catch(() => {});
    const current = ++generation.current;
    const initialRevision = revision.current;
    const receive = (next: ManagedDesktopState) => {
      if (generation.current !== current) return;
      revision.current++;
      acceptConnection(next);
    };
    const unsubscribe = bridge?.onState(receive);
    void bridge?.state().then((next) => {
      // A push can arrive while the initial snapshot is in flight.
      if (revision.current === initialRevision) receive(next);
    }).catch(() => {
      if (generation.current === current && revision.current === initialRevision) setError(t("organization.loadFailed"));
    });
    return () => { generation.current++; unsubscribe?.(); };
  }, [bridge]);

  const perform = async (action: () => Promise<ManagedDesktopState>) => {
    if (!bridge || pending.current) return;
    pending.current = true;
    setBusy(true); setError("");
    const current = generation.current;
    const startedRevision = revision.current;
    try {
      const next = await action();
      if (generation.current === current && revision.current === startedRevision) {
        acceptConnection(next);
      }
    } catch {
      // IPC exceptions can contain internal paths; display only product copy.
      if (generation.current === current && revision.current === startedRevision) setError(t("organization.actionFailed"));
    } finally {
      pending.current = false;
      if (generation.current === current) setBusy(false);
    }
  };

  if (!bridge) return <p className="text-[13px] text-bui-muted">{t("organization.desktopOnly")}</p>;
  const enrolled = connection?.status === "connected" || connection?.status === "reauth-required" || connection?.status === "unavailable" || connection?.status === "license-expired";
  const licenseExpired = connection?.status === "license-expired" || connection?.notice === "license-expired";
  const expiry = connection?.enrollment?.expiresAt ?? connection?.expiresAt;
  const date = typeof expiry === "number" && Number.isFinite(expiry) ? new Date(expiry) : null;
  const dateLabel = date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(activeLocale(), { dateStyle: "medium", timeStyle: "short" }).format(date) : null;
  if (connection?.status === "signed-out") {
    // One row: sign in with a work email; the long notes behind Learn more, the custom address behind a fold.
    return <SettingsRows>
      <SettingRow title={t("organization.signIn")} subtitle={<>{t("organization.signInShort")}{" "}<LearnMore onClick={() => setMore((open) => !open)} /></>}
        message={<>
          {more && <span data-organization-more="" className="block">{t("organization.additive")} {t("organization.privacy")} {t("cloudAccount.separate")}</span>}
          {connection.message && <span role="status" className="block">{connectionMessage(connection)}</span>}
          {licenseExpired && <span role="alert" className="block text-bui-ink">{t("organization.licenseExpired")}</span>}
          {error && <span role="alert" className="block text-bui-danger">{error}</span>}
        </>}>
        <BuiButton size="sm" disabled={busy} data-organization-sign-in="" onClick={() => void perform(() => bridge.begin({ portalOrigin: DEFAULT_PORTAL_ORIGIN }))}>
          {busy ? t("organization.working") : t("organization.useWorkSignIn")}
        </BuiButton>
      </SettingRow>
      <SettingsFoldRow id="organization-address" title={t("organization.customTitle")} open={custom} onToggle={() => setCustom((open) => !open)}>
        <form className="flex flex-col gap-2 px-4 py-3" onSubmit={(event) => {
          event.preventDefault();
          if (address.trim()) void perform(() => bridge.begin({ portalOrigin: address.trim() }));
        }}>
          <SettingsField label={t("organization.address")} hint={t("organization.advancedHelp")}>
            <BuiInput type="url" required value={address} disabled={busy} onChange={setAddress}
              placeholder={DEFAULT_PORTAL_ORIGIN} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={2048} />
          </SettingsField>
          <BuiButton htmlType="submit" size="sm" disabled={busy || !address.trim()} className="self-end">{t("organization.customSignIn")}</BuiButton>
        </form>
      </SettingsFoldRow>
    </SettingsRows>;
  }
  return <>
    <Card>
      {!connection && <p role="status" className="text-[13px] text-bui-muted">{error || t("organization.loading")}</p>}
      {connection?.message && <p role="status" className="mb-3 text-[13px] text-bui-muted">{connectionMessage(connection)}</p>}
      {licenseExpired && <p role="alert" className="mb-3 text-[13px] text-bui-ink">{t("organization.licenseExpired")}</p>}
      {connection?.status === "connecting" && <div className="flex flex-col items-start gap-3">
        <p role="status" className="text-[13px] text-bui-muted">{t("organization.browserConsent")}</p>
        {connection.enrollment && <BuiDisclosure className="w-full text-[12px] text-bui-muted" summary={t("organization.securityDetails")}>
          <p className="mt-2">{t("organization.securityDetailsHelp")}</p>
          <div className="mt-3">{t("organization.code")}</div>
          <code dir="ltr" className="mt-1 block w-fit select-all rounded-bui-control bg-bui-inset px-3 py-2 text-base tracking-widest text-bui-ink">{connection.enrollment.userCode}</code>
        </BuiDisclosure>}
        <div className="flex flex-wrap gap-2">
          {connection.enrollment && bridge.reopen && <BuiButton size="sm" disabled={busy} onClick={() => void perform(() => bridge.reopen!())}>{t("organization.reopen")}</BuiButton>}
          <BuiButton size="sm" disabled={busy} onClick={() => void perform(() => bridge.cancelEnrollment())}>{t("organization.cancel")}</BuiButton>
        </div>
      </div>}
      {enrolled && <div className="flex flex-col gap-3">
        <div>{connection.branding?.logo && <img src={connection.branding.logo} alt={t("organization.logo")} className="mb-2 size-12 rounded-bui-control object-contain" />}<div className="break-words text-[14px] font-semibold text-bui-ink">{connection.organization?.name}</div>
          <div className="break-all text-[13px] text-bui-muted">{connection.email}</div></div>
        {connection.status === "reauth-required" ? <p role="alert" className="text-[13px] text-bui-muted">{t("organization.reauth")}</p> : connection.status === "license-expired" ? <>
          {connection.providers?.some((provider) => provider.configured && provider.models.length > 0) && <ul className="divide-y divide-bui-soft">{connection.providers.filter((provider) => provider.configured && provider.models.length > 0).map((provider) => <li key={provider.id} className="flex flex-wrap justify-between gap-2 py-2 text-[13px]">
            <span className="text-bui-ink">{providerNames[provider.id] ?? provider.id}</span>
            <span className="text-bui-muted">{t("organization.companyModelsUnavailable")}</span>
          </li>)}</ul>}
        </> : connection.status === "connected" ? <>
          <p className="text-[13px] text-bui-muted">{t("organization.modelHelp")}</p>
          {connection.providers?.some((provider) => provider.configured && provider.models.length > 0) ?
            <CompanyModels providers={connection.providers} /> : <p className="text-[13px] text-bui-muted">{t("organization.noModels")}</p>}
        </> : null}
        {confirmDisconnect ? <div role="group" aria-label={t("organization.disconnectTitle")} className="rounded-bui-control border border-bui-line p-3">
          <p className="text-[13px] text-bui-ink">{t("organization.disconnectWarning")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <BuiButton size="sm" autoFocus disabled={busy} onClick={() => setConfirmDisconnect(false)}>{t("organization.keepConnection")}</BuiButton>
            <BuiButton size="sm" danger disabled={busy} onClick={() => void perform(() => bridge.disconnect())}>{t("organization.disconnectConfirm")}</BuiButton>
          </div>
        </div> : <div className="flex flex-wrap gap-2">
          {connection.status !== "reauth-required" && <BuiButton size="sm" disabled={busy} onClick={() => void perform(() => bridge.refresh())}>{t("organization.refresh")}</BuiButton>}
          <BuiButton size="sm" disabled={busy} onClick={() => setConfirmDisconnect(true)}>{t("organization.disconnect")}</BuiButton>
        </div>}
      </div>}
      {connection?.status === "unavailable" && <p role="status" className="text-[13px] text-bui-muted">{t("organization.unavailable")}</p>}
      {dateLabel && <p className="mt-3 text-[12px] text-bui-muted">{t("organization.expires", { date: dateLabel })}</p>}
      {error && connection && <p role="alert" className="mt-3 text-[13px] text-bui-danger">{error}</p>}
      {!connection && <BuiButton size="sm" disabled={busy} className="mt-3" onClick={() => void perform(() => bridge.refresh())}>{t("organization.refresh")}</BuiButton>}
    </Card>
  </>;
}
