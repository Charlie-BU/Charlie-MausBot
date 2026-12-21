import { BuiButton, useBuiScope } from "@/beautiful";
import { useState } from "react";

import { newAttemptId, signInWithBrowserGrant } from "../lib/session";
import { t } from "../lib/i18n";

/** Nothing is redeemed until the person continues, so a sent link never signs this browser in unseen; the credential is never shown. */
export function BrowserSignInPage({ credential, owner, team }: { credential: string; owner: string; team?: string }) {
  const [attemptId] = useState(() => newAttemptId());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scope = useBuiScope("flex min-h-screen items-center justify-center bg-bui-canvas px-6 text-bui-ink");

  async function continueSignIn() {
    setBusy(true);
    setError(null);
    const result = await signInWithBrowserGrant(credential, attemptId);
    if (result.ok) {
      location.replace("/");
      return;
    }
    setBusy(false);
    setError(result.error);
  }

  return (
    <main {...scope}>
      <div className="w-full max-w-[420px]">
        <h1 className="text-[20px] font-semibold tracking-[-0.015em]">{team ? t("pair.browser.teamTitle", { team, owner }) : t("pair.browser.title", { owner })}</h1>
        <p className="mt-1.5 text-[14px] text-bui-muted">{t("pair.browser.notYou")}</p>
        {error ? <p role="alert" className="mt-3 text-[13px] text-bui-danger">{error}</p> : null}
        <BuiButton variant="primary" block onClick={() => void continueSignIn()} disabled={busy} className="mt-5">
          {t(busy ? "pair.signingIn" : "pair.continue")}
        </BuiButton>
      </div>
    </main>
  );
}
