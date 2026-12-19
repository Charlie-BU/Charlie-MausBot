import { BuiButton } from "@/beautiful";
// The proactive bot's one suggestion to add a helper-model key (server/host/helper-suggestion.ts), in the person's own
// language. A suggestion, not an approval: Add key opens Settings on this device, Not now is kept and ends it. Labelled as
// the app's own tip, with what the key and Jev are, so it never reads as an unattributed message from a stranger.
import { useState } from "react";
import { Lightbulb, Loader2 } from "lucide-react";

import { t } from "@/lib/i18n";
import { api, useStore, type Message } from "@/state/store";

export function HelperKeySuggestion({ threadId, message }: { threadId?: string; message: Message }) {
  const { dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const declined = message.setupSuggestion?.answer === "notNow";

  const notNow = async () => {
    if (saving || !threadId) return;
    setSaving(true);
    setError(null);
    try {
      await api("/api/helpers/suggestion/not-now", { method: "POST", body: JSON.stringify({ threadId, messageId: message.id }) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-setup-suggestion="helperKey" className="max-w-[600px] text-[15px] leading-relaxed text-bui-ink">
      <p data-testid="helper-suggestion-from" dir="auto" className="mb-1 flex items-center gap-1 text-[12px] font-medium text-bui-muted">
        <Lightbulb size={13} aria-hidden="true" />
        {t("chat.helperSuggestion.from")}
      </p>
      <p dir="auto">{t("chat.helperSuggestion.text")}</p>
      <p dir="auto" className="mt-1 text-[13px] text-bui-muted">{t("chat.helperSuggestion.about")}</p>
      {declined ? (
        <p dir="auto" className="mt-1 text-[13px] text-bui-muted">{t("chat.helperSuggestion.declined")}</p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <BuiButton variant="primary"
            data-testid="helper-suggestion-add"
            onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "decisionModel" })}
          >
            {t("chat.helperSuggestion.addKey")}
          </BuiButton>
          <BuiButton variant="ghost" size="sm" data-testid="helper-suggestion-not-now" onClick={() => void notNow()} disabled={saving}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : t("chat.helperSuggestion.notNow")}
          </BuiButton>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-[12px] text-bui-danger">{error}</p>}
    </div>
  );
}
