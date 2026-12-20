import { useEffect, useRef, useState } from "react";
import { KeyRound } from "lucide-react";

import type { VaultChoice } from "../../shared/vault";
import { BuiAlert, BuiButton, useBuiScope } from "@/beautiful";
import { t } from "@/lib/i18n";
import { savedChoices, useSaved, type ChoiceKind } from "@/lib/vault";
import { returnFocusToComposer } from "./AskCard";

// Security: names only. Picking one never brings its value here: the server hands it to the bot and answers the card.

/** "Use a saved one" on a secure card: shown only when the Vault holds something that could fit and this person may
 * change the Vault. */
export function VaultChoices({ kind, botId, botName, threadId, messageId, inbox }: {
  inbox?: boolean;
  kind: ChoiceKind;
  botId: string;
  botName?: string;
  threadId: string;
  messageId: string;
}) {
  const scope = useBuiScope("mb-2.5 flex min-w-0 flex-col gap-1.5");
  const [choices, setChoices] = useState<VaultChoice[]>([]);
  const [using, setUsing] = useState<string | null>(null);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    savedChoices(kind, { botId, threadId, messageId }).then((found) => { if (live) setChoices(found); }, () => { if (live) setChoices([]); });
    return () => { live = false; };
  }, [kind, botId, threadId, messageId]);

  if (!choices.length) return null;
  const use = async (choice: VaultChoice) => {
    if (pending.current) return;
    pending.current = true;
    setUsing(choice.id);
    setError(null);
    try {
      await useSaved(kind, { botId, threadId, messageId }, choice.id);
      if (!inbox) returnFocusToComposer();
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("vault.choices.error"));
    } finally {
      pending.current = false;
      setUsing(null);
    }
  };
  return (
    <div {...scope} data-vault-choices={kind}>
      <div className="bui-meta font-medium">{t(kind === "login" ? "vault.choices.login" : "vault.choices.secret")}</div>
      <div className="flex flex-wrap gap-1.5">
        {choices.map((choice) => (
          <BuiButton key={choice.id} size="sm" className="max-w-full" loading={using === choice.id}
            icon={<KeyRound size={13} aria-hidden />} disabled={using !== null} onClick={() => void use(choice)} data-vault-choice={choice.id}>
            <bdi dir="auto" className="truncate">{choice.name}</bdi>
            {choice.provider === "1password" && <span className="bui-meta shrink-0">· 1Password</span>}
          </BuiButton>
        ))}
      </div>
      {botName && <p className="bui-meta">{t("vault.choices.note", { bot: botName })}</p>}
      {error && <BuiAlert type="error" content={error} />}
    </div>
  );
}
