import { useConfirmation } from "./useConfirmation";
import { BuiButton } from "@/beautiful";
import { brandStatus } from "@/lib/brand";
import { buyOfferAllowed, type CloudPlanView } from "@/lib/cloud-plan";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { localDesktopPage } from "./onboarding/WelcomeGate";
import { useCloudPlan } from "./ProIntroduction";

export type SchedulePlace = { kind: "cloud" } | { kind: "server" } | { kind: "local"; next: "add-cloud" | "open-cloud" | null };

export function schedulePlace({ cloudHome, local, plan, ready, offersAllowed }: {
  cloudHome: boolean; local: boolean; plan: CloudPlanView | null; ready: boolean; offersAllowed: boolean;
}): SchedulePlace {
  if (cloudHome) return { kind: "cloud" };
  if (!local) return { kind: "server" };
  if (plan?.kind === "paid") return { kind: "local", next: ready ? "open-cloud" : null };
  return { kind: "local", next: plan && offersAllowed && buyOfferAllowed(plan) ? "add-cloud" : null };
}

export function RoutineScheduleNote() {
  const { state, dispatch } = useStore();
  const plan = useCloudPlan();
  const local = localDesktopPage() && window.ogb?.remoteClient?.active !== true;
  const place = schedulePlace({ cloudHome: state.config?.cloudHome === true, local, plan: plan?.view ?? null,
    ready: plan?.account?.machine?.status === "ready", offersAllowed: brandStatus().source !== "file" });
  const { ask, confirmation } = useConfirmation();
  const openCloud = async () => {
    if (await ask({ title: t("cloudHome.connect"), body: t("routines.scheduleNote.leave"), confirmLabel: t("cloudHome.connect"), tone: "neutral" })) {
      void window.ogb?.cloudAccount?.connectHome().catch(() => {});
    }
  };
  return <><p data-routine-schedule-note={place.kind === "local" ? place.next ?? "local" : place.kind} className="text-[11px] leading-relaxed text-bui-muted">
    {place.kind === "cloud" ? t("routines.scheduleNote.cloud") : place.kind === "server" ? t("routines.scheduleNote.server") : <>
      {t("routines.scheduleNote.local")}
      {place.next === "add-cloud" && <> <BuiButton variant="link" onClick={() => dispatch({ type: "openCloudAdd", source: "app_routines" })}>{t("routines.scheduleNote.addCloud")}</BuiButton></>}
      {place.next === "open-cloud" && <> {t("routines.scheduleNote.openCloud")} <BuiButton variant="link" onClick={openCloud}>{t("cloudHome.connect")}</BuiButton></>}
    </>}
  </p>{confirmation}</>;
}
