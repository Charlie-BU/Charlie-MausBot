import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import {
  BuiAction,
  BuiBadge,
  BuiCheckbox,
  BuiTextField,
  BuiButton,
  BuiCollapse,
  BuiDropdown,
  BuiInput,
  IconChevronDown,
  IconSearch,
  IconTrash,
  SegmentedControl,
} from "@/beautiful";

import { loginHeldBackFor, normalizeLoginHost, type BitwardenStatus, type LoginBots, type LoginSummary, type OnePasswordItemRef, type OnePasswordStatus, type OnePasswordVault } from "../../shared/logins";
import type { LinkedSecret, VaultSecret } from "../../shared/vault";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import { addLogin, changeLogin, connectOnePassword, deleteLogin, disconnectOnePassword, grantOnePasswordItem, grantVault, refreshOnePassword } from "@/lib/logins";
import { relativeTime } from "@/lib/memory";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { deleteSecret, listVault } from "@/lib/vault";
import { useStore } from "@/state/store";
import { BitwardenConnection } from "./BitwardenConnection";
import { LoginBotPicker, LoginForm } from "./LoginForm";
import { OverlayPresence } from "./ModalPresence";
import { Card, LearnMore, SettingsEmptyRow, SettingsField, SettingsGroup, SettingsLinkRow, SettingsRows } from "./SettingsPrimitives";
import { SettingsDialog } from "./settings/SettingsDialog";
import { EnvImportForm, SecretForm } from "./VaultSecretForms";

// Security: a row never shows a password or a secret, which no route returns. A saved value can only be replaced.

const SOURCE_KEYS = {
  card: "settings.logins.source.card",
  settings: "settings.logins.source.settings",
  "1password": "settings.logins.source.1password",
  bitwarden: "settings.logins.source.bitwarden",
  linked: "settings.logins.source.1password",
} as const;
/** A linked secret's line says which password manager it is in. */
const sourceKey = (secret: VaultSecret | LinkedSecret) => secret.source === "linked" && secret.provider === "bitwarden" ? SOURCE_KEYS.bitwarden : SOURCE_KEYS[secret.source];

type Filter = "all" | "logins" | "secrets";
type Adding = "login" | "secret" | "env" | null;
type Row = { kind: "login"; key: string; login: LoginSummary } | { kind: "secret"; key: string; secret: VaultSecret | LinkedSecret };

const ADD_CHOICES = [["login", "settings.vault.addLogin"], ["secret", "settings.vault.addSecret"], ["env", "settings.vault.importEnv"]] as const;

function rowsOf(logins: LoginSummary[], secrets: Array<VaultSecret | LinkedSecret>, filter: Filter, query: string): Row[] {
  const q = query.trim().toLowerCase();
  const rows: Row[] = [
    ...(filter === "secrets" ? [] : logins.map((login): Row => ({ kind: "login", key: [login.site, login.username, ...login.hosts].join(" "), login }))),
    ...(filter === "logins" ? [] : secrets.map((secret): Row => ({ kind: "secret", key: secret.name, secret }))),
  ];
  return rows.filter((row) => !q || row.key.toLowerCase().includes(q)).sort((a, b) => a.key.localeCompare(b.key));
}

export function VaultSettings() {
  const { state, dispatch } = useStore();
  const ownerOrAdmin = useOwnerOrAdmin();
  const member = ownerOrAdmin === false && Boolean(state.config?.team);
  const bots = state.bots.map((bot) => ({ id: bot.id, name: bot.name }));
  const [logins, setLogins] = useState<LoginSummary[] | null>(null);
  const [secrets, setSecrets] = useState<Array<VaultSecret | LinkedSecret>>([]);
  const [onePassword, setOnePassword] = useState<OnePasswordStatus>({ connected: false });
  const [bitwarden, setBitwarden] = useState<BitwardenStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [menu, setMenu] = useState(false);
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState<Adding>(null);
  const [site, setSite] = useState("");
  const [addBots, setAddBots] = useState<LoginBots>("all");
  const [addExact, setAddExact] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBots, setEditBots] = useState<LoginBots>("all");
  const [editExact, setEditExact] = useState(false);
  const [editSite, setEditSite] = useState("");
  const [removeTotp, setRemoveTotp] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [keysOff, setKeysOff] = useState<string[]>([]);

  const load = async () => {
    try {
      const answer = await listVault();
      setLogins(answer.logins ?? []);
      setSecrets(answer.secrets ?? []);
      setOnePassword(answer.onePassword ?? { connected: false });
      setBitwarden(answer.bitwarden ?? null);
      setError(null);
    }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.vault.loadError")); }
  };
  useEffect(() => { if (ownerOrAdmin || member) void load(); }, [ownerOrAdmin, member]);

  if (ownerOrAdmin === false && !member) {
    return <Card title={t("settings.vault.title")} subtitle={t("settings.vault.adminOnly")} />;
  }

  const botNames = (value: LoginBots) => {
    if (value === "all") return t("settings.logins.allBots");
    const names = value.flatMap((id) => bots.find((bot) => bot.id === id)?.name ?? []);
    return names.length ? names.join(", ") : t("settings.logins.noBots");
  };
  const used = (at: number | undefined) => at ? t("settings.logins.used", { when: relativeTime(at) }) : t("settings.logins.neverUsed");
  const startEdit = (id: string, login?: LoginSummary) => {
    setAdding(null);
    setDeleting(null);
    setRemoveTotp(false);
    if (login) { setEditBots(login.bots); setEditExact(login.exactHost); setEditSite(login.hosts[0] ?? login.site); }
    setEditing(id);
  };
  const startAdding = (kind: Adding) => {
    setMenu(false);
    setEditing(null);
    setDeleting(null);
    setAdding(kind);
  };
  const remove = async (id: string, kind: "login" | "secret") => {
    if (deleting !== id) { setDeleting(id); return; }
    setBusy(true);
    setKeysOff([]);
    try {
      if (kind === "login") await deleteLogin(id);
      else setKeysOff(await deleteSecret(id));
      setDeleting(null);
      await load();
    }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.deleteError")); }
    finally { setBusy(false); }
  };
  const rowButtons = (id: string, kind: "login" | "secret", name: string, onChange: () => void) => (
    <div className="flex shrink-0 gap-1">
      {!member && (
        <BuiButton
          variant="ghost"
          size="xs"
          disabled={busy}
          onClick={onChange}
          aria-label={kind === "login" ? t("settings.logins.changeFor", { site: name }) : t("settings.vault.secret.changeFor", { name })}
        >
          {t("settings.logins.change")}
        </BuiButton>
      )}
      <BuiButton
        variant="ghost"
        size="xs"
        danger={deleting === id}
        disabled={busy}
        onClick={() => void remove(id, kind)}
        icon={<IconTrash size={12} />}
        aria-label={deleting === id ? t("settings.logins.deleteConfirm") : kind === "login" ? t("settings.logins.deleteFor", { site: name }) : t("settings.vault.secret.deleteFor", { name })}
      >
        {deleting === id ? t("settings.logins.deleteConfirm") : t("settings.logins.delete")}
      </BuiButton>
    </div>
  );
  const whoLine = (value: LoginBots, item?: OnePasswordItemRef) =>
    item && !item.ownBots ? t("settings.logins.onePassword.vaultChoice", { who: botNames(value) }) : botNames(value);
  const itemButton = (id: string, name: string) => !member && editing !== id && (
    <BuiButton
      variant="ghost"
      size="xs"
      disabled={busy}
      onClick={() => startEdit(id)}
      aria-label={t("settings.logins.onePassword.changeItem", { name })}
    >
      {t("settings.logins.change")}
    </BuiButton>
  );
  const itemEditor = (item: OnePasswordItemRef, value: LoginBots) => (
    <OnePasswordItemAccess item={item} value={value} bots={bots} onCancel={() => setEditing(null)}
      onSaved={async () => { setEditing(null); await load(); }} />
  );
  const rows = rowsOf(logins ?? [], secrets, filter, query);
  const empty = logins !== null && logins.length === 0 && secrets.length === 0;

  const loginRow = (login: LoginSummary) => (
    <li key={login.id} className="flex flex-col gap-2 py-3" data-login-row={login.site}>
      <div className="flex min-w-0 items-start gap-2">
        <LockKeyhole size={14} aria-hidden="true" className="mt-[3px] shrink-0 text-bui-muted" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span dir="ltr" className="truncate text-[13px] font-medium text-bui-ink" title={login.site}>{login.site}</span>
            {login.hasTotp && (
              <BuiBadge tone="green">
                <ShieldCheck size={11} aria-hidden="true" />
                {t("settings.logins.twoFactor")}
              </BuiBadge>
            )}
          </div>
          <div dir="auto" className="truncate text-[12px] text-bui-muted">{login.username || t("settings.logins.noUsername")}</div>
          {signInHostsLine(login) && <div dir="ltr" className="truncate text-[12px] text-bui-muted" data-login-hosts>{signInHostsLine(login)}</div>}
          <div className="mt-0.5 text-[12px] leading-4 text-bui-muted">
            {[t(SOURCE_KEYS[login.source]), whoLine(login.bots, login.onePassword), used(login.lastUsedAt)].join(" · ")}
          </div>
          {loginHeldBackFor(login, state.bots).length > 0 && (
            <div className="mt-0.5 text-[12px] leading-4 text-bui-warning" data-login-held-back>
              {t("settings.logins.sharedBrowser", { bots: botNames(loginHeldBackFor(login, state.bots)) })}
            </div>
          )}
        </div>
        {login.source !== "1password" && login.source !== "bitwarden" && rowButtons(login.id, "login", login.site, () => startEdit(login.id, login))}
        {login.onePassword && itemButton(login.id, login.site)}
      </div>
      {editing === login.id && login.onePassword && itemEditor(login.onePassword, login.bots)}
      {editing === login.id && !login.onePassword && (
        <div className="ms-6 rounded-bui-control bg-bui-inset/60 p-3">
          <LoginForm site={{ value: editSite, onChange: setEditSite }} username={false} replacing submitLabel={t("settings.logins.saveChange")} autoFocus
            onCancel={() => setEditing(null)}
            onSubmit={async (fields) => {
              const host = normalizeLoginHost(editSite);
              await changeLogin(login.id, { ...(host && login.hosts.includes(host) ? {} : { site: editSite }), password: fields.password, totp: fields.totp, removeTotp, bots: editBots, ...(editExact === login.exactHost ? {} : { exactHost: editExact }) });
              setEditing(null);
              await load();
            }}>
            {login.hasTotp && (
              <label className="flex items-center gap-2 text-[13px] text-bui-ink">
                <BuiCheckbox checked={removeTotp} onChange={(event) => setRemoveTotp(event.target.checked)} />
                {t("settings.logins.removeTotp")}
              </label>
            )}
            <ExactHostChoice checked={editExact} onChange={setEditExact}
              label={t("settings.logins.exactHostFor", { hosts: login.hosts.join(", "), site: login.site })} />
            <LoginBotPicker value={editBots} onChange={setEditBots} bots={bots} />
          </LoginForm>
        </div>
      )}
    </li>
  );

  const secretRow = (secret: VaultSecret | LinkedSecret) => (
    <li key={secret.id} className="flex flex-col gap-2 py-3" data-secret-row={secret.name}>
      <div className="flex min-w-0 items-start gap-2">
        <KeyRound size={14} aria-hidden="true" className="mt-[3px] shrink-0 text-bui-muted" />
        <div className="min-w-0 flex-1">
          <div dir="auto" className="truncate text-[13px] font-medium text-bui-ink" title={secret.name}>{secret.name}</div>
          <div className="mt-0.5 text-[12px] leading-4 text-bui-muted">
            {[t(sourceKey(secret)), whoLine(secret.bots, secret.source === "linked" ? secret.onePassword : undefined), used(secret.lastUsedAt)].join(" · ")}
          </div>
        </div>
        {secret.source !== "linked" && rowButtons(secret.id, "secret", secret.name, () => startEdit(secret.id))}
        {secret.source === "linked" && secret.onePassword && itemButton(secret.id, secret.name)}
      </div>
      {editing === secret.id && secret.source === "linked" && secret.onePassword && itemEditor(secret.onePassword, secret.bots)}
      {editing === secret.id && secret.source !== "linked" && (
        <div className="ms-6 rounded-bui-control bg-bui-inset/60 p-3">
          <SecretForm secret={secret} bots={bots} onCancel={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />
        </div>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-6" aria-busy={logins === null || busy} data-vault>
      <SettingsGroup label={t("settings.vault.saved")} block="saved-list"
        description={member ? t("settings.vault.memberSubtitle") : state.config?.cloudHome === true ? <span data-logins-cloud-own>{t("settings.logins.cloudOwn")}</span> : undefined}
        actions={
          member ? undefined : (
            <BuiDropdown
              open={menu}
              onOpenChange={setMenu}
              align="right"
              menu={
                <div className="bui-menu-list" data-vault-add="">
                  {ADD_CHOICES.map(([kind, key]) => (
                    <BuiAction kind="option" className="bui-menu-item"
                      key={kind}
                      role="menuitem"
                      onClick={() => startAdding(kind)}
                    >
                      <span>{t(key)}</span>
                    </BuiAction>
                  ))}
                </div>
              }
            >
              <BuiButton
                size="sm"
                disabled={logins === null}
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                {t("settings.vault.add")}
                <IconChevronDown size={13} />
              </BuiButton>
            </BuiDropdown>
          )
        }
        footnote={member ? undefined : <>{t("settings.vault.limitsShort")}{" "}<LearnMore onClick={() => setMore((open) => !open)} /><BuiCollapse open={more} lazy><span className="mt-1 block">{t("settings.logins.limits")}</span></BuiCollapse></>}>
        {!empty && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {!member && (
              <SegmentedControl
                label={t("settings.vault.filter")}
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: t("settings.vault.filter.all"), dataAttributes: { "data-vault-filter": "all" } },
                  { value: "logins", label: t("settings.vault.filter.logins"), dataAttributes: { "data-vault-filter": "logins" } },
                  { value: "secrets", label: t("settings.vault.filter.secrets"), dataAttributes: { "data-vault-filter": "secrets" } },
                ]}
              />
            )}
            <BuiInput
              type="search"
              value={query}
              onChange={setQuery}
              allowClear
              prefix={<IconSearch size={13} />}
              placeholder={t("settings.vault.search")}
              aria-label={t("settings.vault.search")}
              dataAttributes={{ "data-vault-search": "" }}
              className="ms-auto"
              style={{ maxWidth: 220 }}
            />
          </div>
        )}
        <SettingsRows>
          <BuiCollapse open={adding === "login"} lazy>
            <div className="p-4">
              <LoginForm site={{ value: site, onChange: setSite }} submitLabel={t("settings.logins.save")} autoFocus
                onCancel={() => setAdding(null)}
                onSubmit={async (fields) => {
                  await addLogin(site, fields, addBots, addExact);
                  setAdding(null);
                  setSite("");
                  setAddBots("all");
                  setAddExact(false);
                  await load();
                }}>
                <ExactHostChoice checked={addExact} onChange={setAddExact} label={t("settings.logins.exactHost")} />
                <LoginBotPicker value={addBots} onChange={setAddBots} bots={bots} />
              </LoginForm>
            </div>
          </BuiCollapse>
          <BuiCollapse open={adding === "secret"} lazy>
            <div className="p-4"><SecretForm bots={bots} onCancel={() => setAdding(null)} onSaved={async () => { setAdding(null); await load(); }} /></div>
          </BuiCollapse>
          <BuiCollapse open={adding === "env"} lazy>
            <div className="p-4"><EnvImportForm bots={bots} onCancel={() => setAdding(null)} onSaved={load} /></div>
          </BuiCollapse>
          {logins === null && !error && <SettingsEmptyRow>{t("settings.vault.loading")}</SettingsEmptyRow>}
          {empty && !adding && <SettingsEmptyRow>{t(member ? "settings.vault.memberEmpty" : "settings.vault.emptyShort")}</SettingsEmptyRow>}
          {!empty && logins !== null && rows.length === 0 && <div data-vault-none className="contents"><SettingsEmptyRow>{t("settings.vault.noMatch")}</SettingsEmptyRow></div>}
          {rows.length > 0 && (
            <ul className="divide-y-[0.5px] divide-(--settings-edge) px-4" data-logins-list>
              {rows.map((row) => row.kind === "login" ? loginRow(row.login) : secretRow(row.secret))}
            </ul>
          )}
        </SettingsRows>
        {keysOff.length > 0 && <p role="status" className="px-4 text-[12px] leading-4 text-bui-warning" data-vault-keys-off>{t("settings.vault.secret.keyOff", { servers: keysOff.join(", ") })}</p>}
        {error && <p role="alert" className="px-4 text-[12px] leading-4 text-bui-danger">{error}</p>}
      </SettingsGroup>
      {!member && <SettingsGroup label={t("settings.vault.elsewhere")} block="vault-more">
        <SettingsRows>
          <div data-vault-keys className="contents">
            <SettingsLinkRow title={t("settings.vault.keys.title")} subtitle={t("settings.vault.keys.hintShort", { app: productName() })} onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "connections" })} />
          </div>
          <OnePasswordConnection status={onePassword} disabled={logins === null} bots={bots} botNames={botNames} team={Boolean(state.config?.team)}
            onChange={async (next) => { setOnePassword(next); await load(); }} />
          {bitwarden && <BitwardenConnection status={bitwarden} disabled={logins === null} team={Boolean(state.config?.team)}
            onChange={async (next) => { setBitwarden(next); await load(); }} />}
        </SettingsRows>
      </SettingsGroup>}
    </div>
  );
}

/** Where a login signs in beyond its site's own pages, or that it is kept to those hosts. */
function signInHostsLine(login: LoginSummary): string | null {
  if (login.exactHost) return t("settings.logins.onlyOn", { hosts: login.hosts.join(", ") });
  const elsewhere = login.hosts.filter((host) => host !== login.site);
  return elsewhere.length ? t("settings.logins.signsInOn", { hosts: elsewhere.join(", ") }) : null;
}

function ExactHostChoice({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="flex items-start gap-2 text-[13px] leading-4 text-bui-ink">
      <BuiCheckbox name="exactHost" className="mt-[2px]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

/** Which bots may use one 1Password item, ahead of its vault's choice; "Use the vault's choice" hands it back. */
function OnePasswordItemAccess({ item, value: initial, bots, onCancel, onSaved }: {
  item: OnePasswordItemRef;
  value: LoginBots;
  bots: ReadonlyArray<{ id: string; name: string }>;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const [value, setValue] = useState<LoginBots>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (next: LoginBots | null) => {
    setBusy(true);
    setError(null);
    try { await grantOnePasswordItem(item.item, next); await onSaved(); }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.onePassword.error")); }
    finally { setBusy(false); }
  };
  return (
    <div className="ms-6 flex flex-col gap-2 rounded-bui-control bg-bui-inset/60 p-3" data-onepassword-item={item.item}>
      <LoginBotPicker value={value} onChange={setValue} bots={bots} disabled={busy} />
      <p className="text-[12px] text-bui-muted">{t("settings.logins.onePassword.itemNote")}</p>
      {error && <p role="alert" className="text-[12px] text-bui-danger">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {item.ownBots && (
          <BuiButton size="sm" disabled={busy} onClick={() => void save(null)}>{t("settings.logins.onePassword.useVaultChoice")}</BuiButton>
        )}
        <BuiButton size="sm" disabled={busy} onClick={onCancel}>{t("logins.cancel")}</BuiButton>
        <BuiButton variant="primary" size="sm" loading={busy} disabled={busy} onClick={() => void save(value)}>{t("settings.logins.saveChange")}</BuiButton>
      </div>
    </div>
  );
}

function VaultAccess({ vault, bots, botNames, disabled, onChange }: {
  vault: OnePasswordVault;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
  disabled: boolean;
  onChange: (status: OnePasswordStatus) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<LoginBots>(vault.bots);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try { await onChange(await grantVault(vault.id, value)); setEditing(false); }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.onePassword.error")); }
    finally { setBusy(false); }
  };
  return (
    <li className="flex flex-col gap-2 py-2" data-vault={vault.title}>
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-bui-ink">{vault.title}</div>
          <div className="text-[12px] text-bui-muted">{t("settings.logins.onePassword.vaultUse", { count: String(vault.items), who: botNames(vault.bots) })}</div>
        </div>
        {!editing && (
          <BuiButton variant="ghost" size="xs" disabled={disabled || busy} onClick={() => { setValue(vault.bots); setEditing(true); }}
            aria-label={t("settings.logins.onePassword.changeVault", { vault: vault.title })}>{t("settings.logins.change")}</BuiButton>
        )}
      </div>
      <BuiCollapse open={editing} lazy>
        <div className="flex flex-col gap-2 rounded-bui-control bg-bui-inset/60 p-3">
          <LoginBotPicker value={value} onChange={setValue} bots={bots} disabled={busy} />
          {error && <p role="alert" className="text-[12px] text-bui-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <BuiButton size="sm" disabled={busy} onClick={() => setEditing(false)}>{t("logins.cancel")}</BuiButton>
            <BuiButton variant="primary" size="sm" loading={busy} disabled={busy} onClick={() => void save()}>{t("settings.logins.saveChange")}</BuiButton>
          </div>
        </div>
      </BuiCollapse>
    </li>
  );
}

/** `team`: on a Team Cloud an admin connects it for the whole team, and the row says how to keep that narrow. */
function OnePasswordConnection({ status, disabled, bots, botNames, team, onChange }: {
  status: OnePasswordStatus;
  disabled: boolean;
  team: boolean;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
  onChange: (status: OnePasswordStatus) => Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"connect" | "refresh" | "disconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<OnePasswordStatus>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try { await onChange(await work()); if (kind === "connect") { setToken(""); setOpen(false); } }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.onePassword.error")); }
    finally { setBusy(null); }
  };
  const connect = (event: FormEvent) => {
    event.preventDefault();
    if (token.trim()) void run("connect", () => connectOnePassword(token.trim()));
  };
  return (
    <section className="flex flex-col gap-2 px-4 py-3" aria-label={t("settings.vault.manager")} data-onepassword>
      <div className="flex items-center gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[14px] leading-5 text-bui-ink">{t("settings.vault.connectManager")}</span>
          <span className="text-[13px] leading-[18px] text-bui-muted">{status.connected
            ? t("settings.logins.onePassword.connected", { vaults: (status.vaults ?? []).map((vault) => vault.title).join(", ") || "—", count: String(status.items ?? 0) })
            : t("settings.vault.managerLine")}</span>
        </div>
        {status.connected ? <>
          <BuiButton variant="ghost" size="sm" loading={busy === "refresh"} disabled={disabled || busy !== null} onClick={() => void run("refresh", refreshOnePassword)}>{t("settings.logins.onePassword.refresh")}</BuiButton>
          <BuiButton size="sm" loading={busy === "disconnect"} disabled={disabled || busy !== null} onClick={() => void run("disconnect", disconnectOnePassword)}>{t("settings.logins.onePassword.disconnect")}</BuiButton>
        </> : <BuiButton size="sm" disabled={disabled} onClick={() => setOpen(true)}>{t("settings.logins.onePassword.connect")}</BuiButton>}
      </div>
      {team && <p className="text-[12px] leading-4 text-bui-muted" data-onepassword-team>{t("settings.logins.onePassword.team")}</p>}
      {status.connected && status.error && <p role="alert" className="text-[12px] leading-4 text-bui-danger">{status.error}</p>}
      {status.connected && !!status.vaults?.length && (
        <ul className="divide-y-[0.5px] divide-(--settings-edge)" aria-label={t("settings.logins.onePassword.vaults")}>
          {status.vaults.map((vault) => <VaultAccess key={vault.id} vault={vault} bots={bots} botNames={botNames} disabled={disabled} onChange={onChange} />)}
        </ul>
      )}
      {error && !open && <p role="alert" className="text-[12px] leading-4 text-bui-danger">{error}</p>}
      <OverlayPresence>
        {open && !status.connected && (
          <SettingsDialog title={t("settings.vault.connectManager")} onClose={() => setOpen(false)}
            footer={<>
              <BuiButton size="sm" onClick={() => setOpen(false)}>{t("common.cancel")}</BuiButton>
              <BuiButton htmlType="submit" form="onepassword-connect" variant="primary" size="sm" loading={busy === "connect"} disabled={disabled || busy !== null || !token.trim()}>
                {t("settings.logins.onePassword.connect")}
              </BuiButton>
            </>}>
            <form id="onepassword-connect" className="flex flex-col gap-3" onSubmit={(event) => { connect(event); }}>
              <p className="text-[13px] leading-[18px] text-bui-muted">{t("settings.logins.onePassword.guide")}</p>
              {team && <p className="text-[13px] leading-[18px] text-bui-muted">{t("settings.logins.onePassword.team")}</p>}
              <SettingsField label={t("settings.logins.onePassword.token")} hint={t("settings.logins.onePassword.note")}>
                <BuiTextField name="onePasswordToken" type="password" autoComplete="off" spellCheck={false} maxLength={8192} value={token}
                  onChange={(event) => setToken(event.target.value)} disabled={disabled || busy !== null} />
              </SettingsField>
              {error && <p role="alert" className="text-[12px] leading-4 text-bui-danger">{error}</p>}
            </form>
          </SettingsDialog>
        )}
      </OverlayPresence>
    </section>
  );
}
