import { BuiButton, BuiModal } from "@/beautiful";

import { t } from "@/lib/i18n";

export interface PhoneAppConnect {
  key: string;
  subtitle: string;
  onSelect: () => void;
}

export function PhoneAppDialog({ open, onClose, connect = [] }: { open: boolean; onClose: () => void; connect?: PhoneAppConnect[] }) {
  return (
    <BuiModal
      open={open}
      composed
      closable={false}
      width={460}
      labelledBy="phone-app-dialog-title"
      className="max-h-full overflow-y-auto p-6"
      onClose={onClose}
    >
      <h2 id="phone-app-dialog-title" className="text-[17px] font-semibold text-bui-ink">
        {t("sidebar.menu.connectPhone")}
      </h2>
      {connect.length ? (
        <div className="mt-4 flex flex-col gap-2">
          {connect.map((destination, index) => (
            <BuiButton
              key={destination.key}
              variant={index === 0 ? "primary" : "default"}
              block
              data-phone-app-connect={destination.key}
              onClick={() => {
                onClose();
                destination.onSelect();
              }}
              className="flex h-auto flex-col items-center py-2.5 whitespace-normal"
            >
              <span>{t("sidebar.menu.connectPhone")}</span>
              <span className="text-[12px] font-normal opacity-80">{destination.subtitle}</span>
            </BuiButton>
          ))}
        </div>
      ) : null}
      <BuiButton data-autofocus="" block onClick={onClose} className="mt-3">
        {t("common.close")}
      </BuiButton>
    </BuiModal>
  );
}
