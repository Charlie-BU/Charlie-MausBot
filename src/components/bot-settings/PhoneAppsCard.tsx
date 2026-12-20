import { BuiCard, SegmentedControl } from "@/beautiful";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { nextPhoneApps, phoneAppRows, phoneNames, usePhones } from "@/lib/phones";
import type { Bot } from "@/state/store";
import type { BotPatch } from "./useBotSettingsDerived";

export function PhoneAppsCard({ bot, patch }: { bot: Bot; patch: (patch: BotPatch) => void }) {
  const { phones } = usePhones();
  if (phones.length === 0) return null;
  const rows = phoneAppRows(bot, phones);
  return <BuiCard data-testid="access-phone-apps">
    <div className="text-[14px] font-semibold text-bui-ink">{t("botAccess.phone.title")}</div>
    <div className="mt-0.5 text-[13px] text-bui-muted">{t("botAccess.phone.subtitle", { phone: phoneNames(phones) })}</div>
    {bot.phoneApps === undefined && <div className="mt-1 text-[12px] text-bui-muted">{t("botAccess.phone.default")}</div>}
    <div className="mt-3 flex flex-col divide-y divide-bui-line/20 rounded-bui-control bg-bui-inset">
      {rows.map(({ cap, grant, onPhone }) => {
        const label = t(`botAccess.phone.cap.${cap}` as LocaleKey);
        return <div key={cap} className={cn("flex flex-wrap items-center justify-between gap-3 px-3 py-1.5", !onPhone && "opacity-50")}>
          <span className="min-w-0 text-[13px] text-bui-ink">{label}{!onPhone && <span className="ml-2 text-[11px] text-bui-muted">{t("botAccess.phone.notOnPhone")}</span>}</span>
          <SegmentedControl<"off" | "read" | "write"> roleMode="buttons" size="sm" label={label}
            disabled={!onPhone} value={grant ?? "off"}
            onChange={value => patch({ phoneApps: nextPhoneApps(bot, cap, value === "off" ? null : value) })}
            options={[
              { value: "off", label: t("botAccess.scopes.off") },
              { value: "read", label: t("botAccess.scopes.read") },
              { value: "write", label: t("botAccess.scopes.readWrite") },
            ]} />
        </div>;
      })}
    </div>
  </BuiCard>;
}
