import { BuiButton } from "@/beautiful";
import { useEffect, useState } from "react";
import { Check, Lock, Minus } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import { productName } from "@/lib/brand";
import type { PhoneSetupController } from "./PhoneSetupFlow";

/** A fresh code while this screen is open; the previous one stays valid to its two-minute end, so a phone mid-scan
 * never misses. */
export const PAIRING_RENEW_MS = 100_000;

function RouteRow({ on, label, value }: { on: boolean; label: string; value: string }) {
  return (
    <div className="flex h-7 items-center gap-2 text-start">
      {on ? <Check size={14} className="shrink-0 text-bui-green" /> : <Minus size={14} className="shrink-0 text-bui-faint" />}
      <span className="w-[120px] shrink-0 text-[13px] text-bui-ink">{label}</span>
      <span className="min-w-0 truncate text-[12px] text-bui-muted">{value}</span>
    </div>
  );
}

/** The pairing screen once this computer serves the encrypted connection: one QR carries every route, renews itself,
 * and has no countdown, no code and no cancel. */
export function PhonePairingQr({ c, signedIn }: { c: PhoneSetupController; signedIn: boolean }) {
  const [copied, setCopied] = useState(false);
  const state = c.state;
  const renewing = Boolean(state?.pairing);
  useEffect(() => {
    if (!renewing) return;
    const timer = setInterval(() => {
      void c.act((companion) => (companion.renewPairing ? companion.renewPairing() : companion.pairing(true)));
    }, PAIRING_RENEW_MS);
    return () => clearInterval(timer);
  }, [renewing, c]);
  if (!state || !c.pairingLink) return null;
  const lan = state.lan ?? state.addresses?.[0] ?? null;
  const relay = state.e2e?.descriptor?.r?.length ? state.e2e.relay : null;
  const copy = () => {
    void copyText(c.pairingLink ?? "").then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2_500);
    });
  };
  return (
    <div className="flex w-full max-w-[440px] flex-col items-center text-center">
      <div className="rounded-2xl bg-[rgb(255_255_255)] p-4 shadow-bui-hairline transition-opacity duration-150" aria-label={t("phone.code.qrAria")}>
        <QRCodeSVG key={state.pairing?.token} value={c.pairingLink} size={320} level="L" marginSize={1} bgColor="#ffffff" fgColor="#111111" />
      </div>
      <p className="mt-4 text-[13px] text-bui-muted">{t("phone.code.installAndScan", { app: productName() })}</p>
      <p className="mt-1 text-[12px] text-bui-faint">{t("phone.code.notCamera", { app: productName() })}</p>
      <div className="mt-5 w-full px-2">
        <RouteRow on={Boolean(lan)} label={t("phone.code.e2e.wifi")} value={lan ?? ""} />
        <RouteRow on={Boolean(state.tailnetName)} label={t("phone.code.e2e.tailscale")} value={state.tailnetName ?? t("phone.code.e2e.tailscaleOff")} />
        <RouteRow
          on={Boolean(relay)}
          label={t("phone.code.e2e.relay")}
          value={relay ? t("phone.code.e2e.fromAnywhere") : signedIn ? t("phone.code.e2e.relayOff") : t("phone.code.e2e.signIn")}
        />
      </div>
      {c.localFallback && state.publicNetwork && (
        <p role="note" className="mt-3 w-full rounded-bui-control border border-bui-warning/30 bg-bui-warning/10 px-3 py-2 text-start text-[12px] leading-5 text-bui-warning">
          {t("phone.code.publicNetwork", { network: state.publicNetwork })}
        </p>
      )}
      <p className="mt-4 flex items-start gap-1.5 px-2 text-start text-[12px] text-bui-faint">
        <Lock size={12} className="mt-0.5 shrink-0" />
        {t("phone.code.e2e.encrypted")}
      </p>
      <div className="mt-5 flex w-full px-2">
        <BuiButton variant="link" size="sm" onClick={copy}>{t("phone.code.e2e.copyLink")}</BuiButton>
      </div>
      {copied && (
        <div role="status" className="mt-3 rounded-bui-control bg-bui-inset px-3 py-1.5 text-[12px] text-bui-ink shadow-bui-hairline">{t("phone.code.e2e.copied")}</div>
      )}
    </div>
  );
}
