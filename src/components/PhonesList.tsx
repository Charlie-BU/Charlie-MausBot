import { useState } from "react";
import { Trash2 } from "lucide-react";

import { BuiBadge, BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import { api, useStore } from "@/state/store";
import { phoneAppChips, phonePlatformLabel, phoneRemovePath, usePhones } from "../lib/phones";
import { relative } from "./PhoneDevicesSection";

export function PhonesList() {
  const { phase, phones, refresh } = usePhones();
  const { dispatch } = useStore();
  const [removing, setRemoving] = useState<string | null>(null);
  if (phase === "loading") return null;

  const remove = (key: string) => {
    if (removing) return;
    setRemoving(key);
    void api(phoneRemovePath(key), { method: "DELETE" })
      .catch((error: unknown) => dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) }))
      .finally(() => {
        setRemoving(null);
        refresh();
      });
  };

  if (phones.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" data-settings-block="phone-apps">
      <h3 className="px-4 text-[13px] font-medium leading-[18px] text-bui-ink">{t("remote.phones.title")}</h3>
      {(
        <ul data-settings-rows="" className="flex flex-col overflow-hidden rounded-[12px] border border-bui-line bg-bui-surface">
          {phones.map((phone) => {
            const { name, platform } = phone.registration;
            return (
              <li key={phone.key} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium text-bui-ink">
                      {name} <span className="font-normal text-bui-muted">· {phonePlatformLabel(platform)}</span>
                    </div>
                    <div className="text-[12px] text-bui-muted">
                      {phone.online ? t("remote.phones.online") : t("remote.phones.offline", { when: relative(phone.seen) })}
                    </div>
                  </div>
                  <BuiButton
                    variant="ghost"
                    size="xs"
                    danger
                    disabled={removing !== null}
                    onClick={() => remove(phone.key)}
                    aria-label={t("remote.phones.remove", { name })}
                    className="shrink-0"
                    icon={<Trash2 size={14} />}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {phoneAppChips(phone).map((cap) => (
                    <BuiBadge key={cap} tone="neutral">
                      {t(`botAccess.phone.cap.${cap}`)}
                    </BuiBadge>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
