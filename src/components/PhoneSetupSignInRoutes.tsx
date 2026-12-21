import { BuiButton } from "@/beautiful";
import { Wifi } from "lucide-react";
import { t } from "@/lib/i18n";
import type { PhoneSetupController } from "./PhoneSetupFlow";

export function PhoneSetupSignInRoutes({ c }: { c: PhoneSetupController }) {
  return (
    <>
      <div className="my-4 flex items-center gap-3 text-[11px] text-bui-muted">
        <span className="h-px flex-1 bg-bui-line" /> {t("phone.signIn.or")} <span className="h-px flex-1 bg-bui-line" />
      </div>
      <BuiButton
        block
        disabled={c.busy || c.accountBusy}
        onClick={c.useLocal}
        icon={<Wifi size={15} />}
      >
        {t("phone.signIn.wifiInstead")}
      </BuiButton>
      <p className="mt-2 text-center text-[11px] leading-4 text-bui-muted">
        {t("phone.signIn.wifiNote")}
      </p>
      {c.tailscaleAvailable && (
        <BuiButton
          block
          disabled={c.busy || c.accountBusy}
          onClick={c.useTailscale}
          className="mt-2"
        >
          {t("phone.signIn.tailscaleInstead")}
        </BuiButton>
      )}
      {c.tailscaleAvailable && (
        <p className="mt-2 text-center text-[11px] leading-4 text-bui-muted">
          {t("phone.signIn.tailnetNote")}
        </p>
      )}
    </>
  );
}
