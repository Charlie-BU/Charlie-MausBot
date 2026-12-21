import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw } from "lucide-react";
import { BuiButton, BuiCheckbox, BuiInput } from "@/beautiful";
import { api, useStore } from "@/state/store";
import { workspacesAvailable } from "@/lib/feature-flags";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatUsd, hasFiniteCost } from "@/lib/usage";
import { ConfirmDialog } from "./ConfirmDialog";
import { CopyLink } from "./PeopleSection";
import { Card } from "./SettingsPrimitives";

export interface FleetWorkspaceView {
  slug: string;
  host: string;
  port: number;
  status: "running" | "suspended" | "provisioning" | "error" | "retained";
  createdAt: string;
  live: string;
  usage: { month: string; turns: number | null; costUsd: number | null; billableUsd: number | null; unavailable?: boolean };
}

export interface FleetView {
  domain: string;
  operator: string | null;
  workspaces: FleetWorkspaceView[];
}

const fetchFleet = (): Promise<FleetView> => api("/api/fleet");

export function WorkspacesTable({ fleet, onAct, busy }: { fleet: FleetView; onAct: (slug: string, action: "suspend" | "resume" | "delete" | "users") => void; busy: string | null }) {
  if (fleet.workspaces.length === 0) return <div className="text-[13px] text-bui-muted">{t("workspaces.empty", { domain: fleet.domain })}</div>;
  return (
    <div className="flex flex-col">
      <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-5 border-b border-dashed border-bui-line pb-2 text-[12px] font-medium text-bui-muted">
        <span>{t("workspaces.colWorkspace")}</span>
        <span className="text-end">{t("workspaces.colState")}</span>
        <span className="text-end">{t("workspaces.colMonth")}</span>
        <span />
      </div>
      {fleet.workspaces.map((workspace) => {
        const suspended = workspace.status === "suspended";
        const operational = workspace.status === "running" || suspended;
        const state = workspace.status === "provisioning" ? t("workspaces.provisioning")
          : workspace.status === "error" ? t("workspaces.error")
          : workspace.status === "retained" ? t("workspaces.retained")
          : suspended ? t("workspaces.suspended") : workspace.live === "active" ? t("workspaces.running") : workspace.live;
        return (
          <div key={workspace.slug} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-5 border-b border-bui-line-soft py-2 text-[13px]">
            <span className="min-w-0">
              <span className="block truncate text-bui-ink">{workspace.slug}</span>
              <a href={`https://${workspace.host}`} target="_blank" rel="noreferrer" className="block truncate text-[12px] text-bui-brand-ink hover:underline">{workspace.host}</a>
              {!operational && <span className="block text-[12px] text-bui-muted">{t("workspaces.recoveryHint")}</span>}
            </span>
            <span className={cn("text-end", suspended || workspace.status === "provisioning" ? "text-bui-warning" : workspace.status === "running" && workspace.live === "active" ? "text-bui-success" : "text-bui-danger")}>{state}</span>
            <span className="text-end tabular-nums text-bui-ink" title={workspace.usage.turns === null ? undefined : t("workspaces.turns", { turns: String(workspace.usage.turns) })}>
              {hasFiniteCost(workspace.usage.costUsd) ? formatUsd(workspace.usage.costUsd) : "—"}
              {hasFiniteCost(workspace.usage.billableUsd) && <span className="text-bui-muted"> · {formatUsd(workspace.usage.billableUsd)}</span>}
            </span>
            <span className="flex items-center justify-end gap-1 text-[12px]">
              {operational && <><BuiButton variant="ghost" size="xs" disabled={busy !== null} onClick={() => onAct(workspace.slug, "users")}>{t("workspaces.users")}</BuiButton>
              <BuiButton variant="ghost" size="xs" disabled={busy !== null} onClick={() => onAct(workspace.slug, suspended ? "resume" : "suspend")}>{suspended ? t("workspaces.resume") : t("workspaces.suspend")}</BuiButton>
              <BuiButton variant="ghost" size="xs" danger disabled={busy !== null} onClick={() => onAct(workspace.slug, "delete")}>{t("workspaces.delete")}</BuiButton></>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function NewWorkspaceForm({ domain, onCreated, disabled }: { domain: string; onCreated: (log: string[], created: { slug: string; admin: string }) => void; disabled: boolean }) {
  const [slug, setSlug] = useState("");
  const [admin, setAdmin] = useState("");
  const [members, setMembers] = useState("");
  const [cap, setCap] = useState("");
  const [anthropicKey, setAnthropicKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const body = {
        slug: slug.trim().toLowerCase(),
        admins: [admin.trim()],
        members: members.split(/[,\s]+/).map((item) => item.trim()).filter(Boolean),
        ...(cap.trim() ? { cap: Number(cap) } : {}),
        ...(anthropicKey.trim() ? { anthropicKey: anthropicKey.trim() } : {}),
      };
      const result: { log?: string[] } = await api("/api/fleet/workspaces", { method: "POST", body: JSON.stringify(body) });
      setSlug(""); setAdmin(""); setMembers(""); setCap(""); setAnthropicKey("");
      onCreated(result.log ?? [], { slug: body.slug, admin: body.admins[0]! });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[12px] text-bui-muted">
          {t("workspaces.name")}
          <div className="flex items-center gap-1">
            <BuiInput value={slug} onChange={setSlug} placeholder="acme" pattern="[a-z][a-z0-9-]{1,30}" required disabled={disabled || saving} aria-label={t("workspaces.name")} className="w-full" />
            <span className="whitespace-nowrap text-[12px] text-bui-muted">.{domain}</span>
          </div>
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-bui-muted">
          {t("workspaces.adminEmail")}
          <BuiInput value={admin} onChange={setAdmin} type="email" required disabled={disabled || saving} aria-label={t("workspaces.adminEmail")} className="w-full" />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-bui-muted">
          {t("workspaces.members")}
          <BuiInput value={members} onChange={setMembers} placeholder="bob@acme.test, @acme.test" disabled={disabled || saving} aria-label={t("workspaces.members")} className="w-full" />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-bui-muted">
          {t("workspaces.cap")}
          <BuiInput value={cap} onChange={setCap} inputMode="decimal" placeholder="50" disabled={disabled || saving} aria-label={t("workspaces.cap")} className="w-full tabular-nums" />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-bui-muted sm:col-span-2">
          {t("workspaces.anthropicKey")}
          <BuiInput value={anthropicKey} onChange={setAnthropicKey} type="password" autoComplete="off" placeholder="sk-ant-…" disabled={disabled || saving} aria-label={t("workspaces.anthropicKey")} className="w-full" />
        </label>
      </div>
      <p className="text-[12px] leading-5 text-bui-muted">{t("workspaces.createHint")}</p>
      {error && <p role="alert" className="text-[12px] text-bui-danger">{error}</p>}
      <div className="flex justify-end">
        <BuiButton htmlType="submit" variant="primary" size="sm" loading={saving} disabled={disabled || saving} icon={!saving ? <Plus size={13} /> : undefined}>
          {saving ? t("workspaces.creating") : t("workspaces.create")}
        </BuiButton>
      </div>
    </form>
  );
}

function UsersForm({ slug, onDone }: { slug: string; onDone: (log: string[]) => void }) {
  const [email, setEmail] = useState("");
  const [chatOnly, setChatOnly] = useState(false);
  const [busy, setBusy] = useState<"add" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: "add" | "remove") => {
    if (busy) return;
    setBusy(action);
    setError(null);
    try {
      const result: { log?: string[] } = await api(`/api/fleet/workspaces/${encodeURIComponent(slug)}/users`, { method: "POST", body: JSON.stringify({ action, email: email.trim(), chatOnly }) });
      setEmail("");
      onDone(result.log ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-2 rounded-lg border border-bui-line p-3">
      <div className="mb-2 text-[13px] font-medium text-bui-ink">{t("workspaces.usersTitle", { slug })}</div>
      <div className="flex flex-wrap items-center gap-2">
        <BuiInput value={email} onChange={setEmail} type="text" placeholder="person@example.com or @example.com" aria-label={t("workspaces.email")} disabled={busy !== null} className="min-w-[16rem] flex-1" />
        <label className="flex items-center gap-1.5 text-[12px] text-bui-muted"><BuiCheckbox checked={chatOnly} onChange={(e) => setChatOnly(e.target.checked)} disabled={busy !== null} />{t("workspaces.chatOnly")}</label>
        <BuiButton size="sm" disabled={busy !== null || !email.trim()} onClick={() => void run("add")}>{busy === "add" ? t("workspaces.working") : t("workspaces.addUser")}</BuiButton>
        <BuiButton variant="ghost" size="sm" danger disabled={busy !== null || !email.trim()} onClick={() => void run("remove")}>{busy === "remove" ? t("workspaces.working") : t("workspaces.removeUser")}</BuiButton>
      </div>
      {error && <p role="alert" className="mt-2 text-[12px] text-bui-danger">{error}</p>}
    </div>
  );
}

export function WorkspacesSection({ load = fetchFleet }: { load?: () => Promise<FleetView> }) {
  const { state } = useStore();
  const [fleet, setFleet] = useState<FleetView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [usersFor, setUsersFor] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ slug: string; keepData: boolean } | null>(null);
  const [creating, setCreating] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setFleet(await load()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setLoading(false); }
  }, [load]);
  useEffect(() => { void refresh(); }, [refresh]);

  const act = async (slug: string, action: "suspend" | "resume" | "delete" | "users") => {
    if (action === "users") { setUsersFor((current) => (current === slug ? null : slug)); return; }
    if (action === "delete") { setConfirm({ slug, keepData: false }); return; }
    setBusy(slug);
    setError(null);
    try {
      const result: { log?: string[] } = await api(`/api/fleet/workspaces/${encodeURIComponent(slug)}/${action}`, { method: "POST" });
      setLog(result.log ?? []);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!confirm) return;
    const { slug, keepData } = confirm;
    setConfirm(null);
    setBusy(slug);
    setError(null);
    try {
      const result: { log?: string[] } = await api(`/api/fleet/workspaces/${encodeURIComponent(slug)}`, { method: "DELETE", body: JSON.stringify({ keepData }) });
      setLog(result.log ?? []);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const upgrade = async () => {
    setBusy("*");
    setError(null);
    try {
      const result: { log?: string[] } = await api("/api/fleet/upgrade", { method: "POST" });
      setLog(result.log ?? [t("workspaces.upgraded")]);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  if (!workspacesAvailable(state.config)) return null;
  return (
    <div className="flex flex-col gap-5">
      <Card title={t("workspaces.title")} subtitle={t("workspaces.subtitle")}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <BuiButton variant="ghost" size="xs" onClick={() => void refresh()} disabled={loading || busy !== null} icon={<RefreshCw size={12} className={cn(loading && "animate-spin")} />}>{t("workspaces.refresh")}</BuiButton>
          <BuiButton size="xs" onClick={() => setCreating((value) => !value)} disabled={busy !== null} className="ms-auto" icon={<Plus size={13} />}>{t("workspaces.new")}</BuiButton>
          <BuiButton size="xs" onClick={() => void upgrade()} disabled={busy !== null || !fleet?.workspaces.length}>{busy === "*" ? t("workspaces.working") : t("workspaces.upgradeAll")}</BuiButton>
        </div>
        {creating && fleet && <div className="mb-4 rounded-xl border border-bui-line p-3"><NewWorkspaceForm domain={fleet.domain} disabled={busy !== null} onCreated={(lines, created) => { setCreating(false); setLog(lines); setInviteLink(`https://${created.slug}.${fleet.domain}/pair?email=${encodeURIComponent(created.admin)}`); void refresh(); }} /></div>}
        {inviteLink && <div className="mb-4"><CopyLink link={inviteLink} /></div>}
        {error && <p role="alert" className="mb-2 text-[12px] text-bui-danger">{error}</p>}
        {fleet ? <WorkspacesTable fleet={fleet} onAct={(slug, action) => void act(slug, action)} busy={busy} /> : loading ? <div className="flex items-center gap-2 text-[13px] text-bui-muted"><Loader2 size={14} className="animate-spin" />{t("common.checking")}</div> : null}
        {usersFor && <UsersForm slug={usersFor} onDone={(lines) => { setLog(lines); void refresh(); }} />}
        {log.length > 0 && (
          <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-bui-inset p-2 text-[12px] text-bui-muted">{log.join("\n")}</pre>
        )}
      </Card>
      <ConfirmDialog
        open={confirm !== null}
        title={t("workspaces.deleteTitle", { slug: confirm?.slug ?? "" })}
        body={t(confirm?.keepData ? "workspaces.deleteKeepHint" : "workspaces.deleteHint")}
        confirmLabel={t("workspaces.delete")}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void remove()}
      />
      {confirm && (
        <label className="flex items-center gap-2 text-[12px] text-bui-muted">
          <BuiCheckbox checked={confirm.keepData} onChange={(e) => setConfirm({ ...confirm, keepData: e.target.checked })} />{t("workspaces.keepData")}
        </label>
      )}
    </div>
  );
}
