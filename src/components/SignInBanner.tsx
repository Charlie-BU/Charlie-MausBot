import { useState } from "react";
import { Check, Hand, Loader2 } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import { answerSignIn, signInHostIsHere } from "@/lib/sign-in";
import type { ComputerHelpRef } from "../../shared/wire";

export function SignInBanner({
  help,
  askerName,
  takeControl,
  onError,
}: {
  help: ComputerHelpRef;
  askerName: string;
  takeControl?: { onClick: () => void; disabled?: boolean; pending?: boolean };
  onError?: (message: string | null) => void;
}) {
  const [pending, setPending] = useState<"done" | "cancel" | null>(null);
  const answer = async (choice: "done" | "cancel") => {
    if (pending) return;
    setPending(choice);
    onError?.(null);
    try { await answerSignIn(help, choice); }
    catch (cause) { onError?.(cause instanceof Error ? cause.message : String(cause)); }
    finally { setPending(null); }
  };
  return (
    <div className="mt-3 rounded-bui-card bg-bui-orange-tint p-3 text-start" data-testid="sign-in-banner">
      <div className="text-[13px] leading-relaxed text-bui-warning">
        <b>{askerName}</b> {t("signIn.banner", { site: help.site })}
      </div>
      {help.place === "local" && (
        <div className="mt-1 text-[12px] leading-relaxed text-bui-muted">
          {t(signInHostIsHere() ? "signIn.where.local" : "signIn.where.host", { name: askerName })}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {takeControl && (
          <BuiButton variant="primary" size="sm" className="flex-1"
            onClick={takeControl.onClick}
            disabled={takeControl.disabled}>
            {takeControl.pending ? <Loader2 size={14} className="animate-spin" /> : <Hand size={14} />}
            {t("computer.takeControl")}
          </BuiButton>
        )}
        <BuiButton size="sm" variant={takeControl ? "default" : "primary"} className={takeControl ? undefined : "flex-1"}
          onClick={() => void answer("done")}
          disabled={pending !== null}>
          {pending === "done" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          {t("signIn.done")}
        </BuiButton>
        <BuiButton size="sm" variant="ghost"
          onClick={() => void answer("cancel")}
          disabled={pending !== null}>
          {t("signIn.cancel")}
        </BuiButton>
      </div>
    </div>
  );
}
