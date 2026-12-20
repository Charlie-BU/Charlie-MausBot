import { BuiButton } from "@/beautiful";
import { useEffect, useState } from "react";
import { KeyRound, X } from "lucide-react";
import type { PasskeyWall } from "../../../shared/passkey-wall";
import { PASSKEY_HELP_URL, openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { api, useStore } from "@/state/store";

type LentComputer = { name: string; online: boolean; scopes?: { screen?: boolean } };

/** The PC this person lends to My Cloud with its screen, whose own browser has their passkey. */
function useLentScreen(cloudHome: boolean): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!cloudHome) return;
    let live = true;
    void api<{ computers?: LentComputer[] }>("/api/shared-computers")
      .then((answer) => { if (live) setName(answer.computers?.find((computer) => computer.online && computer.scopes?.screen)?.name ?? null); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [cloudHome]);
  return name;
}

/** A sign-in stopped at a passkey this browser cannot reach, and the ways that work instead, best first. */
export function PasskeyNotice({ wall, botName, onDismiss }: { wall: PasskeyWall; botName: string; onDismiss: () => void }) {
  const { state, dispatch } = useStore();
  const cloudHome = state.config?.cloudHome === true;
  const lent = useLentScreen(cloudHome);
  const provider = wall === "google" ? "Google" : "Microsoft";
  return (
    <section role="status" aria-label={t("browser.passkey.title")} className="shrink-0 border-b border-bui-line bg-bui-inset/60 px-3 py-2.5 text-[12px] leading-relaxed text-bui-muted">
      <div className="flex items-start gap-2">
        <KeyRound size={14} className="mt-0.5 shrink-0 text-bui-link" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-bui-ink">{t("browser.passkey.title")}</p>
          <p>{t("browser.passkey.body", { provider })}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-4">
            <li>
              {t(wall === "google" ? "browser.passkey.appsGoogle" : "browser.passkey.appsMicrosoft", { name: botName })}{" "}
              <BuiButton variant="link" onClick={() => dispatch({ type: "togglePlugins", open: true, surface: "apps" })}>{t("browser.passkey.connect")}</BuiButton>
            </li>
            <li>{t(wall === "google" ? "browser.passkey.otherWayGoogle" : "browser.passkey.otherWayMicrosoft")}</li>
            {cloudHome && <li>{lent ? t("browser.passkey.lentPc", { computer: lent, name: botName }) : t("browser.passkey.lendPc", { name: botName })}</li>}
          </ol>
          <BuiButton variant="link" className="mt-1" onClick={() => void openExternalLink(PASSKEY_HELP_URL)}>{t("browser.passkey.learnMore")}</BuiButton>
        </div>
        <BuiButton variant="ghost" size="sm" aria-label={t("browser.passkey.dismiss")} onClick={onDismiss} icon={<X size={14} />} />
      </div>
    </section>
  );
}
