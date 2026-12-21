import { BuiButton, BuiInput } from "@/beautiful";
import { t } from "@/lib/i18n";
import { Fragment, useEffect, useRef, useState } from "react";
import { Laptop, Plus } from "lucide-react";
import { SettingRow, SettingsField, SettingsFoldRow, SettingsGroup, SettingsMark, SettingsRows, Switch } from "./SettingsPrimitives";
import { ServerList, type OwnServerSharing } from "./ServerList";
import { useConfirmation } from "./useConfirmation";
import { useStore } from "@/state/store";
import { sharedComputersEnabled } from "@/lib/feature-flags";

type SavedWorkspaces = Awaited<ReturnType<NonNullable<NonNullable<Window["ogb"]>["environments"]>["state"]>>;

/** Your computers (the places list, with its label), then Environments on this computer as a section of its own. */
export function ConnectedWorkspacesSettings({ label, description }: { label?: string; description?: string } = {}) {
  const [newOpen, setNewOpen] = useState(false);
  const bridge = window.ogb?.environments;
  // Security: the desktop bridge alone is not enough; never offer access the server refuses.
  const { state, dispatch } = useStore();
  const sharingOffered = sharedComputersEnabled(state.config) && Boolean(window.ogb?.computerSharing);
  // A server of the person's own takes this computer without that flag, once they allow it in main's popup.
  const sharing = window.ogb?.computerSharing;
  const [ownServers, setOwnServers] = useState<OwnServerSharing[]>([]);
  const [saved, setSaved] = useState<SavedWorkspaces | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [envName, setEnvName] = useState("");
  const [envDir, setEnvDir] = useState("");
  const [envForget, setEnvForget] = useState<string | null>(null);
  const [envPurge, setEnvPurge] = useState(false);
  const [envError, setEnvError] = useState("");
  const { ask, confirmation } = useConfirmation();
  const pending = useRef(false);
  const generation = useRef(0);

  const openComputerUseLend = (id: string) => {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("share-computer", id);
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
    dispatch({ type: "toggleAppSettings", open: true, section: "computer-use", anchor: "lend" });
  };

  useEffect(() => {
    const current = ++generation.current;
    void bridge?.state().then((next) => { if (generation.current === current) setSaved(next); })
      .catch(() => { if (generation.current === current) setError(t("servers.loadFailed")); });
    return () => { generation.current++; };
  }, [bridge]);

  useEffect(() => {
    if (!sharing?.servers || !saved) return;
    let current = true;
    const read = () => void sharing.servers!().then((next) => { if (current) setOwnServers(next); }).catch(() => {});
    read();
    const timer = setInterval(read, 5000);
    return () => { current = false; clearInterval(timer); };
  }, [sharing, saved]);

  const share = (id: string, on: boolean) => void perform(async () => {
    const current = generation.current;
    if (on) { if (await sharing?.allow?.(id)) openComputerUseLend(id); } else await sharing?.revoke(id);
    if (sharing?.servers) {
      const next = await sharing.servers();
      if (generation.current === current) setOwnServers(next);
    }
  });

  const perform = async (action: () => Promise<unknown>, fail: (message: string) => void = setError) => {
    if (pending.current || !bridge) return;
    pending.current = true; setBusy(true); setError(""); setEnvError("");
    const current = generation.current;
    try {
      // Security: a successful switch unloads this renderer; never ask for its privileged saved list again after the
      // origin changes.
      if (await action() === true) return;
      const next = await bridge.state();
      if (generation.current === current) setSaved(next);
    } catch (nextError) {
      if (generation.current === current) fail(String((nextError as Error)?.message ?? nextError)
        .replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, ""));
    } finally {
      pending.current = false;
      if (generation.current === current) setBusy(false);
    }
  };

  if (!bridge) return <p className="text-[13px] text-bui-muted">{t("servers.desktopOnly")}</p>;
  const confirmSwitch = (name: string) => {
    const message = t("connectedWorkspaces.switchConfirm", { name });
    return window.ogb?.confirm
      ? window.ogb.confirm(message)
      : ask({
          title: t("connectedWorkspaces.switchTo", { name }),
          body: message,
          confirmLabel: t("connectedWorkspaces.switch"),
          tone: "neutral",
        });
  };
  const locals = saved?.environments.filter((entry) => entry.kind === "local") ?? [];
  const forgetEntry = locals.find((entry) => entry.id === envForget);
  // The first one is "Default" here: "This computer" already names the place in Your computers just above.
  const envLabel = (entry: { name: string; dataDir?: string | null }) => (entry.dataDir ? entry.name : t("connectedWorkspaces.defaultName"));
  return <>
    <SettingsGroup label={label} description={description} block="your-computers">
      {!saved ? <SettingsRows><SettingRow title={t(error ? "servers.yours.loadFailed" : "servers.yours.loading")}>{null}</SettingRow></SettingsRows> :
        <ServerList saved={saved} busy={busy} sharingOffered={sharingOffered} ownServers={ownServers} appVersion={window.ogb?.app?.version ?? null} onShare={share}
          onSwitch={(id) => void perform(async () => { await bridge.switch(id); return true; })} onForget={(id) => void perform(() => bridge.forget(id))} onComputerAccess={openComputerUseLend} />}
      {saved && error && <p role="alert" className="px-4 text-[12px] leading-4 text-bui-danger">{error}</p>}
    </SettingsGroup>
    {saved?.packaged && (
      <SettingsGroup label={t("connectedWorkspaces.localTitle")} description={t("connectedWorkspaces.localSubtitle")} block="environments">
        <SettingsRows icons>
          {locals.map((entry) => {
            const active = entry.id === saved.activeId;
            const confirming = forgetEntry?.id === entry.id;
            return <Fragment key={entry.id}>
              <SettingRow title={envLabel(entry)} leading={<SettingsMark><Laptop size={16} strokeWidth={1.75} aria-hidden="true" /></SettingsMark>}
                subtitle={<>{entry.dataDir ?? t("connectedWorkspaces.mainFolder")}{entry.missing && <> · {t("connectedWorkspaces.missing")}</>}</>}>
                {active ? <span className="text-[13px] leading-5 text-bui-muted">{t("connectedWorkspaces.current")}</span> : <>
                  <BuiButton size="sm" disabled={busy} aria-label={t("connectedWorkspaces.switchTo", { name: entry.name })}
                    onClick={() => void perform(async () => {
                      if (!await confirmSwitch(entry.name)) return;
                      const result = await bridge.switch(entry.id);
                      if (result && result.ok === false) throw new Error(t("connectedWorkspaces.switchError"));
                      return true;
                    }, setEnvError)}>{t("connectedWorkspaces.switch")}</BuiButton>
                  {!forgetEntry && <BuiButton variant="ghost" size="sm" danger disabled={busy} data-danger="" aria-label={t("connectedWorkspaces.forgetName", { name: entry.name })}
                    onClick={() => { setEnvForget(entry.id); setEnvPurge(false); }}>{t("connectedWorkspaces.forget")}</BuiButton>}
                </>}
              </SettingRow>
              {confirming && forgetEntry && (
                <div data-env-forget="" className="flex flex-col gap-2 py-3 ps-[60px] pe-4">
                  <span className="flex items-center justify-between gap-6 text-[12px] leading-4 text-bui-muted">
                    {t("connectedWorkspaces.forgetPurge", { path: forgetEntry.dataDir ?? "" })}
                    <Switch checked={envPurge} disabled={busy} aria-label={t("connectedWorkspaces.forgetPurge", { path: forgetEntry.dataDir ?? "" })} onClick={() => setEnvPurge(!envPurge)} />
                  </span>
                  <span className="flex justify-end gap-2">
                    <BuiButton size="sm" onClick={() => setEnvForget(null)}>{t("connectedWorkspaces.cancel")}</BuiButton>
                    <BuiButton variant="primary" size="sm" danger disabled={busy} data-danger="" onClick={() => void perform(async () => {
                      const result = envPurge ? await bridge.forget(forgetEntry.id, true) : await bridge.forget(forgetEntry.id);
                      if (result && result.ok === false) throw new Error(t("connectedWorkspaces.forgetError"));
                      setEnvForget(null);
                    }, setEnvError)}>{t("connectedWorkspaces.forget")}</BuiButton>
                  </span>
                </div>
              )}
            </Fragment>;
          })}
          <SettingsFoldRow id="new-environment" title={t("connectedWorkspaces.newEnvironment")} open={newOpen} onToggle={() => setNewOpen(!newOpen)}
            leading={<SettingsMark><Plus size={16} strokeWidth={1.75} aria-hidden="true" /></SettingsMark>}>
            <form className="flex flex-col gap-3 py-3 ps-[60px] pe-4" onSubmit={(event) => {
              event.preventDefault();
              if (!envName.trim()) return;
              void perform(async () => {
                const created = await bridge.create(envName.trim(), envDir.trim() || undefined);
                if (!created?.ok) throw new Error(t("connectedWorkspaces.createError"));
                setEnvName(""); setEnvDir("");
              }, setEnvError);
            }}>
              <SettingsField label={t("connectedWorkspaces.name")}>
                <BuiInput required value={envName} disabled={busy} maxLength={60} onChange={setEnvName} placeholder={t("connectedWorkspaces.environmentPlaceholder")} />
              </SettingsField>
              <SettingsField label={t("connectedWorkspaces.dataFolder")}>
                <span className="flex gap-2">
                  <BuiInput value={envDir} disabled={busy} onChange={setEnvDir} placeholder={t("connectedWorkspaces.defaultFolder")} className="flex-1" />
                  <BuiButton size="sm" disabled={busy} className="shrink-0 self-center" onClick={() => void perform(async () => {
                    const picked = await bridge.pickDir();
                    if (picked?.ok && picked.path) setEnvDir(picked.path);
                  }, setEnvError)}>{t("connectedWorkspaces.choose")}</BuiButton>
                </span>
              </SettingsField>
              <BuiButton htmlType="submit" variant="primary" size="sm" loading={busy} disabled={busy || !envName.trim()} className="self-end">
                {t("connectedWorkspaces.create")}
              </BuiButton>
            </form>
          </SettingsFoldRow>
        </SettingsRows>
        {envError && <p role="alert" className="px-4 text-[12px] leading-4 text-bui-danger">{envError}</p>}
      </SettingsGroup>
    )}
    {confirmation}
  </>;
}
