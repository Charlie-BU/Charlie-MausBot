import { useEffect, useState, useSyncExternalStore } from "react";
import { BuiButton, BuiTextArea } from "@/beautiful";
import { t } from "@/lib/i18n";
import { saveTeamProfile } from "@/lib/own-profile";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { createAboutMeDraft } from "./about-me-draft";

const drafts = new WeakMap<object, { controller: ReturnType<typeof createAboutMeDraft>; team: { current: boolean } }>();

export function AboutMeSettings() {
  const { state, dispatch } = useStore();
  const confirmed = state.config?.profile?.aboutMe ?? "";
  const team = Boolean(state.config?.team);
  let draft = drafts.get(dispatch);
  if (!draft) {
    const savesToTeam = { current: team };
    draft = { team: savesToTeam, controller: createAboutMeDraft(confirmed, async (sent) => {
      const profile = savesToTeam.current
        ? await saveTeamProfile({ aboutMe: sent })
        : (await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ profile: { aboutMe: sent } }), timeoutMs: 10_000 })).profile;
      dispatch({ type: "profileSaved", profile: { aboutMe: profile?.aboutMe ?? sent } });
    }) };
    drafts.set(dispatch, draft);
  }
  draft.team.current = team;
  const controller = draft.controller;
  const { value, status } = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const { flush } = controller;
  useEffect(() => { controller.confirm(confirmed); }, [controller, confirmed]);
  useEffect(() => () => { void flush(); }, [flush]);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="profile-about-me" title={t("settings.profile.aboutMeHelp")} className="bui-setting-field-name">{t("settings.profile.aboutMe")}</label>
      <BuiTextArea
        id="profile-about-me"
        value={value}
        rows={5}
        maxLength={team ? 4_000 : 24_000}
        onChange={(next) => controller.edit(next)}
        onBlur={() => void flush()}
        placeholder={t("settings.profile.aboutMeHelp")}
        className="min-h-[96px] w-full"
      />
      <LearnedFacts onChanged={(aboutMe) => { controller.confirm(aboutMe); dispatch({ type: "profileSaved", profile: { aboutMe } }); }} />
      <div className="text-[12px] leading-4 empty:hidden" role="status">
        {status === "saving" && <span className="text-bui-muted">{t("settings.profile.saving")}</span>}
        {status === "saved" && <span className="text-bui-success">{t("settings.profile.saved")}</span>}
        {status === "error" && <span className="text-bui-danger">{t("settings.profile.saveError")} {" "}
          <BuiButton variant="link" onClick={() => void flush()} className="inline h-auto p-0 align-baseline underline">{t("settings.profile.retry")}</BuiButton>
        </span>}
      </div>
    </div>
  );
}

interface LearnedFact {
  id: string;
  text: string;
  botName: string;
  at: number;
}

function LearnedFacts({ onChanged }: { onChanged: (aboutMe: string) => void }) {
  const [facts, setFacts] = useState<LearnedFact[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<{ learned: LearnedFact[] }>("/api/profile/learned")
      .then((result) => { if (!cancelled) setFacts(result.learned); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const remove = async (id: string) => {
    setBusy(id);
    setError(false);
    try {
      const result = await api<{ aboutMe: string; learned: LearnedFact[] }>(`/api/profile/learned/${encodeURIComponent(id)}/remove`, { method: "POST" });
      setFacts(result.learned);
      onChanged(result.aboutMe);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  if (!facts.length) return null;
  return (
    <div className="mt-1 rounded-[8px] p-3" style={{ background: "var(--b-inset)", boxShadow: "var(--b-shadow-hairline)" }}>
      <div className="bui-setting-field-name">{t("settings.profile.learned.title")}</div>
      <p className="mt-0.5 text-[12px] text-bui-muted">{t("settings.profile.learned.hint")}</p>
      <ul className="mt-2 flex flex-col gap-2">
        {facts.map((fact) => (
          <li key={fact.id} className="flex flex-wrap items-center gap-2 text-[13px] text-bui-ink">
            <span className="min-w-0 flex-1">
              {fact.text}{" "}
              <span className="text-[12px] text-bui-muted">{t("settings.profile.learned.from", { name: fact.botName })}</span>
            </span>
            <BuiButton variant="ghost" size="xs" disabled={busy === fact.id} onClick={() => void remove(fact.id)}>
              {t("settings.profile.learned.remove")}
            </BuiButton>
          </li>
        ))}
      </ul>
      {error && <div className="mt-2 text-[12px] text-bui-danger">{t("settings.profile.learned.error")}</div>}
    </div>
  );
}
