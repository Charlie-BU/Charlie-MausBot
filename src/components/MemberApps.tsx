import { BuiAlert, BuiButton, BuiModal, IconLoader } from "@/beautiful";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { reserveConnectionPage } from "@/lib/connector-oauth";
import { t } from "@/lib/i18n";
import { api, useStore } from "@/state/store";
import { AppsSection } from "./AppsSection";
import { ServiceIcon } from "./ServiceIcon";

/** One app an admin made each person's own, as GET /api/team/my-connections lists it. */
export interface OwnApp { slug: string; name: string; connected: boolean; reconnect?: boolean }


/** The Apps page for a Team Cloud's member: only the apps that are theirs to connect, used by their own private chats
 * alone. What the team's admins connect for everyone isn't theirs to change, so it isn't here. */
export function MemberApps({ returnFocusRef }: { returnFocusRef?: React.RefObject<HTMLElement | null> } = {}) {
  const { state, dispatch } = useStore();
  const team = state.config?.team?.name ?? "";
  const [apps, setApps] = useState<OwnApp[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [signIn, setSignIn] = useState<{ slug: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendingPage = useRef<ReturnType<typeof reserveConnectionPage> | null>(null);
  const said = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause));
  const reads = useRef(0);
  const load = useCallback(() => {
    const read = ++reads.current;
    return api<{ apps?: OwnApp[] }>("/api/team/my-connections").then((answer) => {
      if (read !== reads.current) return;
      setApps(Array.isArray(answer.apps) ? answer.apps : []);
      setError(null);
    }, (cause) => {
      if (read !== reads.current) return;
      setApps((current) => current ?? []);
      said(cause);
    });
  }, []);
  const close = useCallback(() => dispatch({ type: "togglePlugins", open: false }), [dispatch]);
  useEffect(() => {
    void load();
    // An app's sign-in finishes in another tab: coming back to this one reads what it connected.
    const refresh = () => { void load(); };
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      pendingPage.current?.cancel();
      pendingPage.current = null;
    };
  }, [load]);

  const connect = async (app: OwnApp) => {
    const page = reserveConnectionPage();
    pendingPage.current = page;
    setBusy(app.slug); setError(null); setSignIn(null);
    try {
      const { url } = await api<{ url: string }>(`/api/team/my-connections/apps/${encodeURIComponent(app.slug)}/connect`, { method: "POST" });
      if (pendingPage.current === page && !await page.open(url)) setSignIn({ slug: app.slug, url });
    } catch (cause) {
      said(cause);
    } finally {
      if (pendingPage.current === page) {
        page.cancel();
        pendingPage.current = null;
      }
      setBusy(null);
    }
  };
  const disconnect = async (app: OwnApp) => {
    setBusy(app.slug); setError(null);
    try {
      await api(`/api/team/my-connections/apps/${encodeURIComponent(app.slug)}`, { method: "DELETE" });
      await load();
    } catch (cause) {
      said(cause);
    } finally {
      setBusy(null);
    }
  };

  return (
    <BuiModal
      inline open layout="directory" blur={false} title={t("apps.title")} closeLabel={t("common.close")}
      dataAttributes={{ "data-member-apps": "", "data-look": "dialog" }}
      backdropLayer="z-50" className="bui-catalog" onClose={close} returnFocusRef={returnFocusRef}
    >
      <p className="mb-4 text-[13px] leading-5 text-bui-muted">{t("memberApps.subtitle", { team })}</p>
      <div className="@container">
        {error && <BuiAlert type="error" className="mb-3" content={error} />}
        {apps === null ? <div className="flex items-center justify-center py-16 text-bui-muted"><IconLoader size={14} /></div>
          : apps.length === 0 ? <p data-member-apps-none className="py-10 text-center text-[13px] text-bui-muted">{t("memberApps.none", { team })}</p>
          : <AppsSection id="member-apps-yours" title={t("memberApps.yours")}>
              {apps.map((app) => (
                <div key={app.slug} data-app-tile={app.slug} className="bui-catalog-tile">
                  <div className="flex items-center gap-3">
                    <ServiceIcon card={{ logo: null, domain: null, label: app.name }} className="size-9 shrink-0 rounded-bui-control" />
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold leading-5 text-bui-ink">{app.name}</span>
                      {app.connected && !app.reconnect && <Check size={13} strokeWidth={2.5} className="shrink-0 text-bui-success" aria-label={t("apps.connected")} />}
                    </div>
                    <BuiButton loading={busy === app.slug} size="sm" danger={app.connected && !app.reconnect} disabled={busy !== null} className="shrink-0"
                      onClick={() => void (app.connected && !app.reconnect ? disconnect(app) : connect(app))}>
                      {app.reconnect ? t("connectors.action.reconnect") : app.connected ? t("connectors.disconnect") : t("connectors.action.connect")}
                    </BuiButton>
                  </div>
                  {signIn?.slug === app.slug && (!app.connected || app.reconnect) && <a href={signIn.url} target="_blank" rel="noopener noreferrer" className="ms-[52px] mt-1.5 inline-block text-[12px] text-bui-link underline underline-offset-2">
                    {t("connectors.openAuthorizationPage")}
                  </a>}
                </div>
              ))}
            </AppsSection>}
      </div>
    </BuiModal>
  );
}
