import { useConfirmation } from "./useConfirmation";
import { BuiAction, BuiButton, BuiTextField } from "@/beautiful";
import { useContext, useEffect, useId, useState } from "react";
import { SettingRow, SettingsEmptyRow, SettingsField, SettingsGroup, SettingsLook, SettingsRows } from "./SettingsPrimitives";
import { SettingsDialog } from "./settings/SettingsDialog";
import { Globe, Plus, Trash2 } from "lucide-react";
import { api, ApiError, useStore, type Bot, type BotAnnouncement, type BrowserProfile, type ConfigStatus } from "@/state/store";
import { browserProfileDeletionBlockReason, browserProfilesMutation, newBrowserProfileId } from "@/lib/browser-profiles";
import { isOwnerOrAdmin, readSessionState } from "@/lib/session";
import { t } from "@/lib/i18n";
import { computerDeviceText } from "@/lib/computer-device";
import { SignedInSites } from "./SignedInSites";
import { Select } from "./Select";
import { browserScope } from "@/lib/team-browser";

/** Security: the server owns session routing and erasure; this UI never handles cookies or partitions. */
export function BrowserProfilesManager({ bot, onProfileChanged, disabled = false }: {
  bot?: Bot;
  onProfileChanged?: () => void;
  disabled?: boolean;
}) {
  const { state, dispatch, flushBotPatches } = useStore();
  const settingsLook = useContext(SettingsLook);
  const profiles = state.config?.browserProfiles ?? [];
  const myChrome = state.config?.browserEngine?.myChrome === true;
  const myChromeOn = state.config?.browserEngine?.myChromeOn;
  const myChromeLendable = state.config?.browserEngine?.myChromeLendable === true;
  const bots = state.bots ?? [];
  const currentBot = bot ? bots.find((candidate) => candidate.id === bot.id) ?? bot : undefined;
  const [canManage, setCanManage] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const fieldId = useId();
  const locked = busy || disabled || canManage !== true;

  useEffect(() => {
    let alive = true;
    void readSessionState().then((session) => {
      if (alive) setCanManage(isOwnerOrAdmin(session));
    });
    return () => { alive = false; };
  }, []);

  const failed = async (cause: unknown) => {
    setError(cause instanceof Error ? cause.message : t("settings.profiles.saveError"));
    if (cause instanceof ApiError && cause.status === 409) {
      try {
        const config: ConfigStatus = await api("/api/config");
        dispatch({ type: "configStatus", config });
      } catch {
        setError(t("settings.profiles.refreshError"));
      }
    }
    if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) setCanManage(false);
  };

  const save = async (next: BrowserProfile[]): Promise<boolean> => {
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PATCH",
        body: JSON.stringify(browserProfilesMutation(profiles, next)),
      });
      dispatch({ type: "configStatus", config });
      return true;
    } catch (cause) {
      await failed(cause);
      return false;
    }
  };

  const create = async () => {
    if (locked || !name.trim() || profiles.length >= 20) return;
    setBusy(true);
    setError("");
    try {
      if (await save([...profiles, { id: newBrowserProfileId(), name: name.trim() }])) setName("");
    } finally {
      setBusy(false);
    }
  };

  const rename = async () => {
    if (locked || !renaming?.name.trim()) return;
    if (!profiles.some((profile) => profile.id === renaming.id)) {
      setError(t("settings.profiles.removed"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (await save(profiles.map((profile) => profile.id === renaming.id ? { ...profile, name: renaming.name.trim() } : profile))) {
        setRenaming(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const { ask, confirmation } = useConfirmation();
  const remove = async (profile: BrowserProfile) => {
    if (locked) return;
    const blocked = browserProfileDeletionBlockReason(bots, profile.id);
    if (blocked) return setError(blocked);
    const users = bots.filter((candidate) => candidate.browserProfile === profile.id);
    const summary = users.length ? ` ${t("settings.profiles.deleteUsers", { names: users.map((candidate) => candidate.name).join(", ") })}` : "";
    if (!await ask({
      title: t("settings.profiles.deleteTitle"),
      body: t("settings.profiles.confirm", { name: profile.name, bots: summary }),
      confirmLabel: t("common.delete"),
    })) return;
    setBusy(true);
    setError("");
    try {
      if (await save(profiles.filter((candidate) => candidate.id !== profile.id))) {
        if (renaming?.id === profile.id) setRenaming(null);
        if (currentBot?.browserProfile === profile.id) onProfileChanged?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const setBrowser = async (profile: BrowserProfile, browser: string) => {
    if (locked || (profile.browser ?? "") === browser) return;
    setBusy(true);
    setError("");
    try {
      await save(profiles.map((candidate) => candidate.id === profile.id ? { ...candidate, browser: browser === "chrome" ? "chrome" : undefined } : candidate));
    } finally {
      setBusy(false);
    }
  };

  const select = async (profileId: string) => {
    if (locked || !currentBot || currentBot.busy || profileId === (currentBot.browserProfile ?? "")) return;
    setBusy(true);
    setError("");
    try {
      // Drain coalesced settings edits first, so an older queued patch cannot put the bot back on its previous login.
      await flushBotPatches(currentBot.id);
      const result: { bot: BotAnnouncement } = await api(`/api/bots/${encodeURIComponent(currentBot.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ browserProfile: profileId || null }),
      });
      dispatch({ type: "botPatched", bot: result.bot });
      onProfileChanged?.();
    } catch (cause) {
      await failed(cause);
    } finally {
      setBusy(false);
    }
  };

  if (canManage === false) return <p className="text-[12px] text-bui-muted">{t("settings.profiles.ownerOnly")}</p>;

  const selected = currentBot?.browserProfile ?? "";
  const selectedProfile = profiles.find((profile) => profile.id === selected);
  const usersOf = (profileId: string) => bots.filter((candidate) => candidate.browserProfile === profileId).map((candidate) => candidate.name);
  // On My Cloud a My Chrome profile keeps waiting for a lent Chrome, so it has no built-in sign-ins to list.
  const usesMyChrome = (profile: BrowserProfile | undefined) => profile?.browser === "chrome" && (myChrome || myChromeLendable);
  const chromeNote = <>
    <p className="text-[12px] leading-5 text-bui-muted">{t("settings.profiles.myChromeHint")}</p>
    {myChromeOn && <p className="text-[12px] leading-5 text-bui-muted">{t("settings.profiles.myChromeLent", { name: myChromeOn.name, device: computerDeviceText(myChromeOn.device) })}</p>}
    {myChromeOn?.online === false && <p className="text-[12px] leading-5 text-bui-muted">{t("settings.profiles.myChromeLentOffline", { name: myChromeOn.name })}</p>}
  </>;
  if (settingsLook && !currentBot) {
    return (
      <SettingsGroup label={t("settings.profiles.title")} block="profiles"
        actions={<BuiButton size="sm" disabled={locked || profiles.length >= 20} className="shrink-0" data-profile-add="" onClick={() => { setAdding(true); setName(""); setError(""); }}>{t("settings.profiles.add")}</BuiButton>}>
      <div className="flex min-w-0 flex-col gap-2" aria-busy={busy}>
        <SettingsRows>
          {!profiles.length && <SettingsEmptyRow>{t("settings.profiles.noneYet")}</SettingsEmptyRow>}
          {profiles.map((profile) => {
            const users = usersOf(profile.id);
            const blocked = browserProfileDeletionBlockReason(bots, profile.id);
            const chrome = usesMyChrome(profile);
            return renaming?.id === profile.id ? (
              <form key={profile.id} className="flex items-center gap-2 px-4 py-3" onSubmit={(event) => { event.preventDefault(); void rename(); }}>
                <BuiTextField autoFocus value={renaming.name} onChange={(event) => setRenaming({ id: profile.id, name: event.target.value })} maxLength={40} required disabled={locked} aria-label={t("settings.profiles.nameAria")} />
                <BuiButton size="sm" disabled={busy} onClick={() => setRenaming(null)} className="shrink-0">{t("common.cancel")}</BuiButton>
                <BuiButton variant="primary" size="sm" htmlType="submit" disabled={locked || !renaming.name.trim()} className="shrink-0">{t("common.save")}</BuiButton>
              </form>
            ) : (
              <SettingRow key={profile.id} title={profile.name} subtitle={users.length ? t("settings.profiles.usedBy", { names: users.join(", ") }) : t("settings.profiles.notInUse")}
                message={<span className="flex flex-col gap-2 pt-1">
                  <span className="flex items-center gap-2">{t("settings.profiles.browserLabel")}
                    <Select size="sm" value={profile.browser ?? ""} disabled={locked} onChange={(event) => void setBrowser(profile, event.target.value)} aria-label={t("settings.profiles.browserLabel")}>
                      <option value="">{t("settings.profiles.builtIn")}</option>
                      <option value="chrome" disabled={!myChrome}>{t("settings.profiles.myChrome")}</option>
                    </Select>
                  </span>
                  {chrome ? chromeNote : <SignedInSites target={{ profile: profile.id }} sharedBy={users} disabled={locked} />}
                </span>}>
                <BuiButton variant="ghost" size="sm" disabled={locked} onClick={() => { setRenaming({ id: profile.id, name: profile.name }); setError(""); }} className="shrink-0">{t("settings.profiles.rename")}</BuiButton>
                <BuiButton variant="ghost" danger size="sm" onClick={() => void remove(profile)} disabled={locked || Boolean(blocked)} title={blocked ?? t("settings.profiles.deleteTitle")} aria-label={`${t("common.delete")} ${profile.name}`} data-danger="" className="shrink-0">{t("common.delete")}</BuiButton>
              </SettingRow>
            );
          })}
        </SettingsRows>
        {profiles.length >= 20 && <p className="px-4 text-[12px] leading-4 text-bui-muted">{t("settings.profiles.limit")}</p>}
        {error && !adding && <p role="alert" className="px-4 text-[12px] leading-4 text-bui-danger">{error}</p>}
      </div>
      {confirmation}
      {adding && (
        <SettingsDialog title={t("settings.profiles.addTitle")} onClose={() => setAdding(false)}
          footer={<>
            <BuiButton size="sm" className="shrink-0" onClick={() => setAdding(false)}>{t("common.cancel")}</BuiButton>
            <BuiButton variant="primary" size="sm" htmlType="submit" form={`${fieldId}-new-form`} disabled={locked || !name.trim()} className="shrink-0">{t("settings.profiles.add")}</BuiButton>
          </>}>
          <form id={`${fieldId}-new-form`} className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void create().then(() => setAdding(false)); }}>
            <SettingsField label={t("settings.profiles.newName")}>
              <BuiTextField id={`${fieldId}-new`} value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required disabled={locked} />
            </SettingsField>
            {error && <p role="alert" className="text-[12px] leading-4 text-bui-danger">{error}</p>}
          </form>
        </SettingsDialog>
      )}
      </SettingsGroup>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" aria-busy={busy}>
      {confirmation}
      {currentBot && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldId}-profile`} className="text-[12px] font-medium text-bui-ink">{t("settings.profiles.browserSession")}</label>
          <Select className="w-full"
            id={`${fieldId}-profile`}
            value={selected}
            disabled={locked || currentBot.busy}
            onChange={(event) => void select(event.target.value)}
          >
            <option value="">{t("settings.profiles.own")}</option>
            {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
            <option value="guest">{t("settings.profiles.temporary")}</option>
            {selected && selected !== "guest" && !profiles.some((profile) => profile.id === selected)
              ? <option value={selected} disabled>{t("settings.profiles.removed")}</option> : null}
          </Select>
          <p className="text-[12px] leading-5 text-bui-muted">
            {currentBot.busy ? t("settings.profiles.stopToSwitch") : selected === "guest" ? t("settings.profiles.temporaryHint") : t("settings.profiles.sharedHint")}
          </p>
          {usesMyChrome(selectedProfile) ? <>
            {chromeNote}
            {!myChrome && <p className="text-[12px] leading-5 text-bui-muted">{t("settings.profiles.myChromeShare")}</p>}
          </>
            : (selected === "" || selectedProfile) && (
              <SignedInSites key={`${currentBot.id}:${selected}`} target={{ bot: currentBot.id }} scope={browserScope(state.config?.team, bot?.threadId)} sharedBy={selected ? usersOf(selected) : [currentBot.name]} disabled={locked} />
            )}
        </div>
      )}
      <details open={!currentBot} className="min-w-0">
        <summary className="bui-browser-summary">{t("settings.profiles.manage")}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void create(); }}>
            <label htmlFor={`${fieldId}-new`} className="sr-only">{t("settings.profiles.newName")}</label>
            <BuiTextField id={`${fieldId}-new`} value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required disabled={locked || profiles.length >= 20} placeholder={t("settings.profiles.newName")} className="min-w-0 flex-1" />
            <BuiButton variant="primary" size="sm" htmlType="submit" disabled={locked || !name.trim() || profiles.length >= 20} className="shrink-0"><Plus size={13} />{t("settings.profiles.create")}</BuiButton>
          </form>
          {profiles.length >= 20 && <p className="text-[11px] text-bui-muted">{t("settings.profiles.limit")}</p>}
          {!myChrome && profiles.length > 0 && <p className="text-[12px] leading-5 text-bui-muted">{t(myChromeLendable ? "settings.profiles.myChromeShare" : "settings.profiles.myChromeUnavailable")}</p>}
          {!profiles.length && <p className="text-[12px] text-bui-muted">{t("settings.profiles.sharedEmpty")}</p>}
          <div className="divide-y divide-bui-soft">
            {profiles.map((profile) => {
              const users = usersOf(profile.id);
              const blocked = browserProfileDeletionBlockReason(bots, profile.id);
              const chrome = usesMyChrome(profile);
              return (
                <div key={profile.id} className="flex flex-col gap-1 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Globe size={14} className="shrink-0 text-bui-muted" />
                    {renaming?.id === profile.id ? (
                      <form className="flex min-w-0 flex-1 flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void rename(); }}>
                        <BuiTextField autoFocus value={renaming.name} onChange={(event) => setRenaming({ id: profile.id, name: event.target.value })} maxLength={40} required disabled={locked} className="min-w-0 flex-1" aria-label={t("settings.profiles.nameAria")} />
                        <BuiButton variant="primary" size="sm" htmlType="submit" disabled={locked || !renaming.name.trim()} className="shrink-0">{t("common.save")}</BuiButton>
                        <BuiButton size="sm" disabled={busy} onClick={() => setRenaming(null)} className="shrink-0">{t("common.cancel")}</BuiButton>
                      </form>
                    ) : (
                      <>
                        <BuiAction kind="inline" disabled={locked} onClick={() => { setRenaming({ id: profile.id, name: profile.name }); setError(""); }} className="min-w-0 flex-1 truncate text-start text-[13px] font-medium text-bui-ink" title={t("settings.profiles.rename")}>{profile.name}</BuiAction>
                        <BuiButton variant="ghost" danger size="sm" onClick={() => void remove(profile)} disabled={locked || Boolean(blocked)} title={blocked ?? t("settings.profiles.deleteTitle")} aria-label={`${t("common.delete")} ${profile.name}`} className="shrink-0"><Trash2 size={13} />{t("common.delete")}</BuiButton>
                      </>
                    )}
                  </div>
                  <p className="break-words pl-6 text-[11px] text-bui-muted">{users.length ? t("settings.profiles.usedBy", { names: users.join(", ") }) : t("settings.profiles.notInUse")}</p>
                  <div className="flex min-w-0 flex-col gap-2 pl-6 pt-1">
                    <label className="flex items-center gap-2 text-[12px] text-bui-muted">
                      {t("settings.profiles.browserLabel")}
                      <Select size="sm" value={profile.browser ?? ""} disabled={locked} onChange={(event) => void setBrowser(profile, event.target.value)}>
                        <option value="">{t("settings.profiles.builtIn")}</option>
                        <option value="chrome" disabled={!myChrome}>{t("settings.profiles.myChrome")}</option>
                      </Select>
                    </label>
                    {chrome ? chromeNote : <SignedInSites target={{ profile: profile.id }} sharedBy={users} disabled={locked} />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </details>
      {error && <p role="alert" className="text-[12px] text-bui-danger">{error}</p>}
    </div>
  );
}
