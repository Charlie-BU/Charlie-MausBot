import { BuiButton, BuiRadio, BuiTextField } from "@/beautiful";
import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { readSessionState, type SessionState } from "../lib/session";
import { canPairDevices } from "./ServerPairingCard";
import { Card } from "./SettingsPrimitives";

export interface SignInLists {
  admins: string[];
  members: string[];
}

export function normalizeAccessEntry(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value || /\s/.test(value)) return null;
  if (value.startsWith("@")) return /^@[^@\s]+\.[^@\s]+$/.test(value) ? value : null;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? value : null;
}

export function withEntry(lists: SignInLists, entry: string, role: "admin" | "member"): SignInLists {
  const admins = lists.admins.filter((item) => item !== entry);
  const members = lists.members.filter((item) => item !== entry);
  return role === "admin" ? { admins: [...admins, entry], members } : { admins, members: [...members, entry] };
}

export function withoutEntry(lists: SignInLists, entry: string): SignInLists {
  return { admins: lists.admins.filter((item) => item !== entry), members: lists.members.filter((item) => item !== entry) };
}


export function SignInAccessCard() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [lists, setLists] = useState<SignInLists | null>(null);
  const [draft, setDraft] = useState("");
  const [role, setRole] = useState<"admin" | "member">("admin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);

  async function load() {
    try {
      const config = await api("/api/config");
      const current = config?.signIn;
      setLists({ admins: Array.isArray(current?.admins) ? current.admins : [], members: Array.isArray(current?.members) ? current.members : [] });
      const domain = await api("/api/settings/custom-domain").catch(() => null);
      setPublicUrl(typeof domain?.publicUrl === "string" ? domain.publicUrl : null);
    } catch (e) {
      setError(t("remote.signInAccess.error", { error: e instanceof Error ? e.message : String(e) }));
    }
  }

  useEffect(() => {
    void readSessionState().then((state) => {
      setSession(state);
      if (canPairDevices(state)) void load();
    });
  }, []);

  if (!canPairDevices(session) || !lists) return null;

  async function save(next: SignInLists) {
    setBusy(true);
    setError(null);
    try {
      await api("/api/config", { method: "PUT", body: JSON.stringify({ signIn: next }) });
      setLists(next);
    } catch (e) {
      setError(t("remote.signInAccess.error", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const entry = normalizeAccessEntry(draft);
    if (!entry || !lists) {
      setError(t("remote.signInAccess.invalid"));
      return;
    }
    await save(withEntry(lists, entry, role));
    setDraft("");
  }

  const rows = [...lists.admins.map((entry) => ({ entry, role: "admin" as const })), ...lists.members.map((entry) => ({ entry, role: "member" as const }))];

  return (
    <Card title={t("remote.signInAccess.title")} subtitle={t("remote.signInAccess.subtitle")}>
      {publicUrl ? (
        <p className="mt-2 text-[13px] text-bui-muted">
          {t("remote.signInAccess.link")} <code className="select-all text-bui-ink">{publicUrl}/pair</code>
        </p>
      ) : null}
      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <BuiTextField
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("remote.signInAccess.placeholder")}
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 max-w-[320px] flex-1"
          aria-label={t("remote.signInAccess.placeholder")}
        />
        <label className="flex items-center gap-1.5 text-[13px] text-bui-ink">
          <BuiRadio name="signin-role" checked={role === "admin"} onChange={() => setRole("admin")} />
          {t("remote.serverPairing.scope.admin")}
        </label>
        <label className="flex items-center gap-1.5 text-[13px] text-bui-ink">
          <BuiRadio name="signin-role" checked={role === "member"} onChange={() => setRole("member")} />
          {t("remote.serverPairing.scope.client")}
        </label>
        <BuiButton variant="primary" size="sm" htmlType="submit" disabled={busy || !draft.trim()} className="shrink-0">
          {t("remote.signInAccess.add")}
        </BuiButton>
      </form>
      {rows.length === 0 ? (
        <p className="mt-3 text-[13px] text-bui-muted">{t("remote.signInAccess.empty")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-bui-soft">
          {rows.map(({ entry, role: entryRole }) => (
            <li key={entry} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]">
              <span className="text-bui-ink">
                {entry}
                <span className="text-bui-muted"> · {entryRole === "admin" ? t("remote.serverPairing.scope.admin") : t("remote.serverPairing.scope.client")}</span>
              </span>
              <BuiButton variant="ghost" size="sm" disabled={busy} onClick={() => void save(withoutEntry(lists, entry))} className="shrink-0">
                {t("remote.signInAccess.remove")}
              </BuiButton>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[12px] leading-relaxed text-bui-muted">{t("remote.signInAccess.note")}</p>
      {error ? <p className="mt-2 text-[13px] text-bui-danger">{error}</p> : null}
    </Card>
  );
}
