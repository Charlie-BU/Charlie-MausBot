import { useEffect, useRef, useState } from "react";
import { BuiButton, BuiInput } from "@/beautiful";

import { api, useStore, type ConfigStatus } from "@/state/store";
import { liveDisclosure, liveKeyCopy } from "@/lib/call-mode";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

/**
 * The server binds a key to the provider set when the key arrives, so the provider select is held while a save is
 * pending (`onSaving`), and no key is sent while a provider change is (`locked`).
 */
export function LiveKeySetup({ onSaved, onSaving, locked = false, compact = false }: {
  onSaved: () => void;
  onSaving?: (saving: boolean) => void;
  locked?: boolean;
  compact?: boolean;
}) {
  const { state, dispatch } = useStore();
  const provider = state.config?.live?.provider;
  const azure = provider === "azure";
  const custom = provider === "custom";
  const fish = provider === "fish";
  const gemini = provider === "gemini";
  const elevenlabs = provider === "elevenlabs";
  const copy = liveKeyCopy(provider);
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const save = async () => {
    const value = key.trim();
    if (!value || saving || locked) return;
    setSaving(true);
    onSaving?.(true);
    setError(null);
    try {
      const status: ConfigStatus = window.ogb?.setCredential
        ? await window.ogb.setCredential(fish ? "fishAudioKey" : gemini ? "geminiTtsKey" : elevenlabs ? "ttsKey" : "openaiLiveKey", value)
        : await api("/api/config", { method: "PUT", body: JSON.stringify(fish ? { tts: { fishKey: value } } : gemini ? { tts: { geminiKey: value } } : elevenlabs ? { tts: { key: value } } : { live: { key: value } }) });
      dispatch({ type: "configStatus", config: status });
      // The save may finish after the prompt was dismissed; never turn it into a call the user already cancelled.
      if (!mounted.current) return;
      setKey("");
      onSaved();
    } catch (saveError) {
      if (mounted.current) setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      if (mounted.current) setSaving(false);
      onSaving?.(false);
    }
  };
  return (
    <form
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border border-bui-line bg-bui-surface p-4 text-start",
        compact ? "w-full" : "w-[420px] max-w-[90vw]",
      )}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="text-[14px] font-medium text-bui-ink">{t(copy.title)}</div>
      <div className="text-[13px] leading-[1.45] text-bui-muted">{t(copy.explain)}</div>
      <div className="text-[13px] leading-[1.45] text-bui-muted">{liveDisclosure({ cloudHome: state.config?.cloudHome === true, azure, custom, fish, gemini, elevenlabs })}</div>
      <BuiInput
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={key}
        onChange={setKey}
        placeholder={azure || custom || fish || gemini ? "…" : elevenlabs ? "sk_…" : "sk-…"}
        aria-label={t(copy.field)}
      />
      {error && <div className="text-[12px] text-bui-danger">{error}</div>}
      <BuiButton
        variant="primary"
        size="sm"
        htmlType="submit"
        disabled={!key.trim() || saving || locked}
        className="self-start"
      >
        {saving ? t("call.live.keySaving") : compact ? t("common.save") : t("call.live.keySaveAndCall")}
      </BuiButton>
    </form>
  );
}
