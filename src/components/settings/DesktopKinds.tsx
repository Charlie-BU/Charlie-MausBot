import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Laptop, Server } from "lucide-react";
import { BuiBadge, BuiButton, BuiCollapse, IconCheck } from "@/beautiful";
import { productName } from "@/lib/brand";
import { computerInventoryRequest } from "@/lib/computer-requests";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { VpsConnection } from "../keys/KeyPanels";
import { LocalComputerSection } from "../LocalComputerSection";
import { OverlayPresence } from "../ModalPresence";
import { SettingRow, SettingsGroup, SettingsMark, SettingsRows, StatusDot } from "../SettingsPrimitives";
import { SettingsDialog } from "./SettingsDialog";

type PrivateStatus = { runtime: string | null; daemonUp: boolean; image: boolean; ready: boolean } | null;
type Kind = "ready" | "setup" | "none" | "attention";

const read = async <T,>(which: "status" | "vps"): Promise<T | null> => {
  const response = await fetch(...computerInventoryRequest(which)).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
};

function statusLine(kind: Kind): { tone: "success" | "warning" | null; text: string } {
  if (kind === "ready") return { tone: "success", text: t("settings.ai.ready") };
  if (kind === "attention") return { tone: "warning", text: t("settings.ai.attention") };
  if (kind === "setup") return { tone: null, text: t("settings.desktops.needsSetup") };
  return { tone: null, text: t("settings.ai.notSetUp") };
}

function PrivateSetup({
  status,
  onCheck,
  onClose,
}: {
  status: PrivateStatus;
  onCheck: () => void;
  onClose: () => void;
}) {
  const [details, setDetails] = useState(false);
  const steps = [
    { title: t("settings.desktops.step1"), done: Boolean(status?.runtime) },
    { title: t("settings.desktops.step2"), done: Boolean(status?.daemonUp) },
    { title: t("settings.desktops.step3"), done: Boolean(status?.image) },
  ];
  return (
    <SettingsDialog
      title={t("settings.desktops.setupTitle")}
      onClose={onClose}
      width="min(520px, 94vw)"
      footer={
        <>
          <BuiButton size="sm" onClick={() => setDetails((open) => !open)} className="me-auto">
            {t(details ? "settings.desktops.hideDetails" : "settings.desktops.details")}
          </BuiButton>
          <BuiButton size="sm" onClick={onClose}>
            {t("common.close")}
          </BuiButton>
          <BuiButton variant="primary" size="sm" onClick={onCheck}>
            {t("settings.desktops.checkAgain")}
          </BuiButton>
        </>
      }
    >
      <p className="bui-setting-section-desc">{t("settings.desktops.stepsLine", { app: productName() })}</p>
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <li
            key={step.title}
            data-desktop-step={index + 1}
            data-done={step.done ? "" : undefined}
            className="flex items-center gap-3 text-[13.5px] leading-5"
          >
            <BuiBadge tone={step.done ? "green" : "neutral"}>
              {step.done ? <IconCheck size={11} /> : index + 1}
            </BuiBadge>
            <span>{step.title}</span>
          </li>
        ))}
      </ol>
      <BuiCollapse open={details} lazy>
        <div data-desktop-details="" className="bui-scroll max-h-[42vh] overflow-y-auto pt-1">
          <LocalComputerSection privateOnly />
        </div>
      </BuiCollapse>
    </SettingsDialog>
  );
}

export function DesktopKinds() {
  const { state } = useStore();
  const cloudHome = state.config?.cloudHome === true;
  const [local, setLocal] = useState<PrivateStatus>(null);
  const [vps, setVps] = useState<{ configured: boolean; available: boolean } | null>(null);
  const [setup, setSetup] = useState(false);
  const [vpsSetup, setVpsSetup] = useState(false);

  const load = useCallback(() => {
    if (!cloudHome) void read<PrivateStatus>("status").then(setLocal);
    void read<{ configured: boolean; available: boolean }>("vps").then(setVps);
  }, [cloudHome]);

  useEffect(load, [load]);

  const privateKind: Kind = local?.ready ? "ready" : local?.runtime ? "setup" : "none";
  const serversKind: Kind = vps?.configured ? (vps.available ? "ready" : "attention") : "none";

  const row = (kind: Kind, title: string, line: string, icon: ReactNode, onSetUp: () => void, data: string) => {
    const status = statusLine(kind);
    return (
      <div data-desktop-kind={data} className="contents">
        <SettingRow
          title={title}
          leading={<SettingsMark>{icon}</SettingsMark>}
          subtitle={
            <>
              <StatusDot tone={status.tone} />
              {status.text} · {line}
            </>
          }
        >
          <BuiButton size="sm" onClick={onSetUp}>
            {t(kind === "ready" ? "settings.simple.ai.manage" : "settings.simple.ai.setUp")}
          </BuiButton>
        </SettingRow>
      </div>
    );
  };

  return (
    <SettingsGroup
      label={t("settings.bui.desktops.sandboxes")}
      description={t("settings.bui.desktops.sandboxesDesc")}
      block="desktops"
    >
      <SettingsRows icons>
        {!cloudHome &&
          row(
            privateKind,
            t("settings.desktops.private"),
            t("settings.desktops.privateLine"),
            <Laptop strokeWidth={1.75} />,
            () => setSetup(true),
            "private",
          )}
        {row(
          serversKind,
          t("settings.desktops.servers"),
          t("settings.desktops.serversLine"),
          <Server strokeWidth={1.75} />,
          () => setVpsSetup(true),
          "servers",
        )}
      </SettingsRows>
      <OverlayPresence>
        {setup && <PrivateSetup status={local} onCheck={load} onClose={() => setSetup(false)} />}
      </OverlayPresence>
      <OverlayPresence>
        {vpsSetup && (
          <SettingsDialog
            title={t("settings.desktops.servers")}
            onClose={() => {
              setVpsSetup(false);
              load();
            }}
            footer={
              <BuiButton
                size="sm"
                onClick={() => {
                  setVpsSetup(false);
                  load();
                }}
              >
                {t("common.close")}
              </BuiButton>
            }
          >
            <VpsConnection />
          </SettingsDialog>
        )}
      </OverlayPresence>
    </SettingsGroup>
  );
}
