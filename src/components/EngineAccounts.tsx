import { BuiAction, BuiButton, BuiDropdown, BuiTextField } from "@/beautiful";
import { useId, useState, type ReactNode } from "react";
import { Check, Loader2, MoreHorizontal, Plus } from "lucide-react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { engineDisplayName } from "@/lib/engine-name";
import { cn } from "@/lib/cn";
import type { LocaleKey } from "@/locales";
import { ConfirmDialog } from "./ConfirmDialog";
import { ClaudeSignIn } from "./ClaudeSignIn";
import { DeviceSignIn, deviceSignInProvider } from "./DeviceSignIn";
import { ChatGptPlanStatus } from "./ChatGptPlanStatus";
import { EngineCard, engineReady, providerName, type EngineCardSummary } from "./EngineLibrary";
import { CommandRow, EngineSetup, EngineUpdateNotice, EngineWarningNotice } from "./EngineSetup";

/** Providers whose accounts are listed together on one card, each signed in on its own. */
export type AccountGroup = "claude" | "chatgpt";

export function accountGroupOf(instance: InstanceInfo): AccountGroup | null {
  if (instance.readOnly || instance.trialCredit || instance.access === "custom" || instance.access === "api") return null;
  if (instance.driverKind === "claudeAgent") return "claude";
  const method = instance.authentication?.method;
  return instance.snapshot.chatgptPlan === true || ((method === "device-code" || method === "browser-pkce") && deviceSignInProvider(instance.driverKind) === "codex")
    ? "chatgpt" : null;
}

type AccountState = "signedIn" | "signedOut" | "unknown" | "unavailable";

function accountState(instance: InstanceInfo): AccountState {
  if (instance.snapshot.state !== "available") return "unavailable";
  return instance.snapshot.authenticated === true ? "signedIn" : instance.snapshot.authenticated === false ? "signedOut" : "unknown";
}

const COPY: Record<AccountGroup, Record<"title" | "add" | "removeBody", LocaleKey>> = {
  claude: { title: "accounts.claude", add: "accounts.addClaude", removeBody: "accounts.removeBodyClaude" },
  chatgpt: { title: "accounts.chatgpt", add: "accounts.addChatgpt", removeBody: "accounts.removeBodyChatgpt" },
};

/** What an account's menu offers. Only accounts added here can be removed; each provider's first account stays, and
 * ChatGPT's built-in rows (Codex, ChatGPT plan) can be hidden instead. */
export function accountActions(group: AccountGroup, instance: InstanceInfo): { signOut: boolean; remove: boolean; hide: boolean } {
  const remove = group === "claude" ? instance.instanceId !== "claude" && instance.claudeAccount?.isDefault !== true : instance.instanceId.startsWith("chatgpt-");
  return {
    signOut: accountState(instance) === "signedIn" && instance.authentication?.signOut === true && instance.snapshot.account?.method !== "api-key",
    remove,
    hide: group === "chatgpt" && !remove,
  };
}

/** Ready while any account can run a turn: the same rule a single provider card uses. */
export function accountsReady(accounts: InstanceInfo[]): boolean {
  return accounts.some(engineReady);
}

function summaryFor(group: AccountGroup, accounts: InstanceInfo[]): EngineCardSummary {
  const signedIn = accounts.filter((instance) => accountState(instance) === "signedIn");
  const ready = accountsReady(accounts);
  const installed = accounts.some((instance) => instance.snapshot.state === "available");
  const subtitle = accounts.length > 1
    ? t("accounts.count", { count: String(accounts.length), signedIn: String(signedIn.length) })
    : signedIn[0]?.snapshot.account?.email ?? providerName(accounts[0]!);
  return {
    title: t(COPY[group].title),
    subtitle,
    ready,
    status: ready ? t("onboarding.engines.ready") : installed ? t("model.signInRequired") : t("onboarding.engines.needsSetup"),
    action: ready ? t("engines.library.manage") : installed ? t("accounts.signIn") : t("engines.library.setup"),
  };
}

function AccountMenu({ group, instance, onRename }: { group: AccountGroup; instance: InstanceInfo; onRename: () => void }) {
  const { state, dispatch, refreshInstances } = useStore();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<"signOut" | "remove" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { signOut: canSignOut, remove: canRemove, hide: canHide } = accountActions(group, instance);
  const usedBy = state.bots.filter((bot) => bot.modelSelection.instanceId === instance.instanceId || bot.fallback?.some((backup) => backup.instanceId === instance.instanceId)).length;

  const run = async (action: "signOut" | "remove" | "hide") => {
    setConfirm(null);
    setBusy(true);
    setError(null);
    try {
      const path = `/api/instances/${encodeURIComponent(instance.instanceId)}${action === "signOut" ? "/auth/sign-out" : ""}`;
      // Hide leaves the account out of every model list until Unhide (Settings → AI → More providers).
      const init = action === "signOut" ? { method: "POST" } : action === "remove" ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ hidden: true }) };
      const { instances } = await api(path, init);
      // The response is the confirmed state: a second request could fail and leave a stale row.
      if (Array.isArray(instances)) dispatch({ type: "instances", instances });
      else await refreshInstances().catch(() => {});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex items-center gap-1">
      {canRemove && <BuiButton variant="ghost" danger size="sm" disabled={busy || usedBy > 0} onClick={() => setConfirm("remove")}
        title={usedBy > 0 ? t("accounts.inUse", { count: String(usedBy) }) : undefined}>
        {t("accounts.remove")}
      </BuiButton>}
      <BuiDropdown open={open} onOpenChange={setOpen} menu={
        <div className="w-[min(214px,calc(100vw-48px))]">
          <BuiAction kind="option" role="menuitem" onClick={() => { setOpen(false); onRename(); }}>{t("accounts.rename")}</BuiAction>
          {canSignOut && <BuiAction kind="option" role="menuitem" onClick={() => { setOpen(false); setConfirm("signOut"); }}>{t("accounts.signOut")}</BuiAction>}
          {canHide && <BuiAction kind="option" role="menuitem" disabled={usedBy > 0} title={t("engines.hideHint")} onClick={() => { setOpen(false); void run("hide"); }}>{t("engines.hide")}</BuiAction>}
          {(canRemove || canHide) && usedBy > 0 && <p className="px-3 pb-1 pt-0.5 text-[11px] leading-snug text-bui-muted">{t("accounts.inUse", { count: String(usedBy) })}</p>}
        </div>
      }>
        <BuiAction kind="icon" onClick={() => setOpen((value) => !value)} disabled={busy} aria-haspopup="menu" aria-expanded={open}
          aria-label={t("accounts.menu", { name: engineDisplayName(instance) })}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <MoreHorizontal size={16} />}
        </BuiAction>
      </BuiDropdown>
      {error && <p role="alert" className="absolute end-0 top-full z-30 mt-1 w-[260px] rounded-bui-control bg-bui-surface p-2 text-[12px] text-bui-danger shadow-bui-overlay">{error}</p>}
      <ConfirmDialog
        open={confirm === "signOut"}
        title={t("accounts.signOutTitle", { name: engineDisplayName(instance) })}
        body={t("accounts.signOutBody")}
        confirmLabel={t("accounts.signOut")}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void run("signOut")}
      />
      <ConfirmDialog
        open={confirm === "remove"}
        title={t("accounts.removeTitle", { name: engineDisplayName(instance) })}
        body={t(COPY[group].removeBody)}
        confirmLabel={t("accounts.remove")}
        tone="neutral"
        onCancel={() => setConfirm(null)}
        onConfirm={() => void run("remove")}
      />
    </div>
  );
}

function RenameForm({ instance, onDone }: { instance: InstanceInfo; onDone: () => void }) {
  const { dispatch } = useStore();
  const [name, setName] = useState(engineDisplayName(instance));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const next = name.trim();
    if (!next || next === engineDisplayName(instance)) return onDone();
    setSaving(true);
    setError(null);
    try {
      const { instances } = await api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ displayName: next }) });
      if (Array.isArray(instances)) dispatch({ type: "instances", instances });
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="flex min-w-0 flex-1 flex-col gap-1" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="flex gap-2">
        <BuiTextField value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoFocus disabled={saving}
          aria-label={t("accounts.nameLabel")}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onDone(); } }}
          className="min-w-0 flex-1" />
        <BuiButton size="sm" htmlType="submit" disabled={saving || !name.trim()}>
          {saving ? <Loader2 size={13} className="animate-spin" /> : t("common.save")}
        </BuiButton>
        <BuiButton variant="ghost" size="sm" onClick={onDone} disabled={saving}>{t("common.cancel")}</BuiButton>
      </div>
      {error && <p role="alert" className="text-[12px] text-bui-danger">{error}</p>}
    </form>
  );
}

function AccountRow({ group, instance, signingIn, onSignIn, onSignInDone }: {
  group: AccountGroup;
  instance: InstanceInfo;
  signingIn: boolean;
  onSignIn: () => void;
  onSignInDone: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const state = accountState(instance);
  const account = instance.snapshot.account;
  // This server cannot run the provider's sign-in (a remote browser for a local-only flow): say why, offer nothing.
  const blocked = instance.snapshot.authenticationUnavailableReason;
  const detail = blocked && state !== "signedIn" ? blocked : state === "signedIn"
    ? account?.method === "api-key" ? t("accounts.apiKey") : [account?.email, account?.organization].filter(Boolean).join(" · ") || t("accounts.signedIn")
    : state === "signedOut" ? t("accounts.notSignedIn")
    : state === "unknown" ? t("accounts.unknown")
    : instance.snapshot.reason ?? t("onboarding.engines.needsSetup");

  return (
    <li data-account={instance.instanceId} data-account-state={state} className="px-3 py-2.5">
      <div className="flex min-h-9 items-center gap-3">
        <span aria-hidden="true" className={cn("flex size-6 shrink-0 items-center justify-center rounded-full",
          state === "signedIn" ? "bg-bui-green-tint text-bui-success" : "bg-bui-canvas text-bui-muted")}>
          {state === "signedIn" ? <Check size={13} /> : <span className={cn("size-1.5 rounded-full", state === "signedOut" ? "bg-bui-orange" : "bg-bui-muted")} />}
        </span>
        {renaming ? <RenameForm instance={instance} onDone={() => setRenaming(false)} /> : (
          <>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-bui-ink" title={engineDisplayName(instance)}>{engineDisplayName(instance)}</div>
              <div className="truncate text-[12px] text-bui-muted" title={detail}>{detail}</div>
            </div>
            {state !== "signedIn" && state !== "unavailable" && !blocked && !signingIn && (
              <BuiButton variant={state === "signedOut" ? "primary" : "default"} size="sm" onClick={onSignIn} className="shrink-0">
                {t("accounts.signIn")}
              </BuiButton>
            )}
            <AccountMenu group={group} instance={instance} onRename={() => setRenaming(true)} />
          </>
        )}
      </div>
      {signingIn && (
        <div className="pl-9">
          {group === "claude"
            ? <>
              <ClaudeSignIn instanceId={instance.instanceId} autoStart onDone={onSignInDone} />
              {instance.claudeAccount?.signInCommand && (
                <details className="mt-2 text-[12px] text-bui-muted">
                  <summary className="cursor-pointer select-none hover:text-bui-ink">{t("engineSetup.preferTerminal")}</summary>
                  <CommandRow command={instance.claudeAccount.signInCommand} actionLabel={t("engineSetup.openSignIn")} compact />
                </details>
              )}
            </>
            : <DeviceSignIn instanceId={instance.instanceId} provider="codex" browserPkce={instance.authentication?.method === "browser-pkce"} autoStart onDone={onSignInDone} />}
        </div>
      )}
      {group === "chatgpt" && state === "signedIn" && instance.snapshot.chatgptPlan && (
        <div className="pl-9"><ChatGptPlanStatus instanceId={instance.instanceId} welcome={false} /></div>
      )}
    </li>
  );
}

/** Names a new account and hands its id back, so the caller can start its sign-in at once. */
export function AddAccount({ label, endpoint, extra, folder: offerFolder = false, describedBy, onAdded }: {
  label: string;
  endpoint: string;
  extra?: Record<string, unknown>;
  folder?: boolean;
  describedBy?: string;
  onAdded: (instanceId: string) => void;
}) {
  const { dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    if (saving || !name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const body = { displayName: name.trim(), ...extra, ...(offerFolder && folder.trim() ? { configDir: folder.trim() } : {}) };
      const created = await api(endpoint, { method: "POST", body: JSON.stringify(body) });
      if (Array.isArray(created.instances)) dispatch({ type: "instances", instances: created.instances });
      setOpen(false);
      setName("");
      setFolder("");
      if (typeof created.instanceId === "string") onAdded(created.instanceId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <BuiButton variant="ghost" size="sm" onClick={() => setOpen(true)} aria-describedby={describedBy} className="w-fit">
        <Plus size={14} />{label}
      </BuiButton>
    );
  }
  return (
    <form data-add-account={endpoint} className="space-y-2.5 rounded-bui-card border border-bui-line bg-bui-page p-3" onSubmit={(event) => { event.preventDefault(); void add(); }}>
      <label className="flex flex-col gap-1 text-[12px] font-medium text-bui-ink">
        {t("accounts.nameLabel")}
        <BuiTextField value={name} onChange={(event) => setName(event.target.value)} placeholder={t("accounts.namePlaceholder")} maxLength={80} autoFocus required disabled={saving} aria-describedby={describedBy} />
      </label>
      {offerFolder && (
        <details className="text-[12px] text-bui-muted">
          <summary className="cursor-pointer select-none hover:text-bui-ink">{t("accounts.folderToggle")}</summary>
          <BuiTextField value={folder} onChange={(event) => setFolder(event.target.value)} placeholder="~/.claude-work" maxLength={4096} spellCheck={false} disabled={saving}
            aria-label={t("accounts.folderToggle")}
            className="mt-2 w-full font-mono" />
          <p className="mt-1 leading-relaxed">{t("accounts.folderHint")}</p>
        </details>
      )}
      {error && <p role="alert" className="text-[12px] text-bui-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <BuiButton variant="ghost" size="sm" onClick={() => { setOpen(false); setError(null); }} disabled={saving}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" size="sm" htmlType="submit" disabled={saving || !name.trim()}>
          {saving && <Loader2 size={13} className="animate-spin" />}{t("accounts.addSubmit")}
        </BuiButton>
      </div>
    </form>
  );
}

/** One card for a provider's accounts: who is signed in, one button for whoever is not, and one way to add another. */
export function AccountsCard({ group, accounts, advanced, bare = false }: { group: AccountGroup; accounts: InstanceInfo[]; advanced?: ReactNode; bare?: boolean }) {
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const primary = accounts[0]!;
  const installed = accounts.some((instance) => instance.snapshot.state === "available");
  const policy = accounts.find((instance) => instance.policy)?.policy;
  const noteId = useId();
  return (
    <EngineCard instance={primary} summary={summaryFor(group, accounts)} bare={bare}>
      {policy && <p className="mb-3 text-[12px] leading-relaxed text-bui-muted">
        <span className="font-medium text-bui-ink">{t("policy.managedBy", { organization: policy.organizationName })}</span> · {policy.reason}
      </p>}
      {!installed ? <EngineSetup instance={primary} unframed /> : (
        <div className="space-y-2">
          <ul data-accounts={group} className="divide-y divide-bui-soft rounded-bui-card border border-bui-line bg-bui-surface/40">
            {accounts.map((instance) => (
              <AccountRow key={instance.instanceId} group={group} instance={instance}
                signingIn={signingIn === instance.instanceId}
                onSignIn={() => setSigningIn(instance.instanceId)}
                onSignInDone={() => setSigningIn((current) => current === instance.instanceId ? null : current)} />
            ))}
          </ul>
          {!primary.snapshot.authenticationUnavailableReason && <>
            <AddAccount label={t(COPY[group].add)} endpoint={`/api/instances/${group}-accounts`} folder={group === "claude"}
              describedBy={group === "chatgpt" ? noteId : undefined} onAdded={setSigningIn} />
            {group === "chatgpt" && <p id={noteId} className="px-2 text-[12px] leading-relaxed text-bui-muted">{t("accounts.addChatgptWorkspaceNote")}</p>}
          </>}
          {group === "chatgpt" && <p data-codex-shared-setup className="px-2 text-[12px] leading-relaxed text-bui-muted">{t("accounts.chatgptSharedSetupNote")}</p>}
        </div>
      )}
      {primary.snapshot.update && <EngineUpdateNotice update={primary.snapshot.update} instance={primary} className="mt-3" quiet />}
      {primary.snapshot.warning && <EngineWarningNotice warning={primary.snapshot.warning} className="mt-3" />}
      {advanced}
    </EngineCard>
  );
}
