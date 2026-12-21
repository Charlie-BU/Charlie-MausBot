import { BuiButton, useBuiScope } from "@/beautiful";
import { useMenuMotion } from "./MenuMotion";
import { useEffect, useRef } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";

import { t } from "@/lib/i18n";

export interface PhoneAppConnect {
  key: string;
  subtitle: string;
  onSelect: () => void;
}

export function PhoneAppDialog({ open, onClose, connect = [] }: { open: boolean; onClose: () => void; connect?: PhoneAppConnect[] }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const scope = useBuiScope("fixed inset-0 z-50 flex items-center justify-center bg-bui-scrim p-6");

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const motion = useMenuMotion(open);
  if (!motion.shown) return null;

  const overlay = (
    <div
      {...scope}
      {...motion.exitProps}
      data-overlay-fade={motion.closing ? "out" : "in"}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="phone-app-dialog-title"
        className="animate-pop-in max-h-full w-full max-w-[460px] overflow-y-auto rounded-bui-window bg-bui-surface p-6 shadow-bui-overlay"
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
        <BuiButton
          ref={closeRef}
          block
          onClick={onClose}
          className="mt-3"
        >
          {t("common.close")}
        </BuiButton>
      </div>
    </div>
  );

  return typeof document === "undefined" ? overlay : createPortal(overlay, document.body);
}
