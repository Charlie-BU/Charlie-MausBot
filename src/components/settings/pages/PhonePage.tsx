import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { ConnectedWorkspacesSettings } from "../../ConnectedWorkspacesSettings";
import { PhoneDevicesSection } from "../../PhoneDevicesSection";
import { ServerPairingCard } from "../../ServerPairingCard";
import { SettingsGroup, SettingsLinkRow, SettingsRows } from "../../SettingsPrimitives";
import { UsbPhoneTakeoverSettings } from "../../UsbPhoneTakeoverSettings";
import { PlaceBadge } from "../SettingsNav";
import { useOtherPlaces } from "../settings-context";
import { useSettingsShell } from "../settings-shell";
import { PlacesFromHere } from "./AppPages";

function OtherPlaces() {
  const { ctx } = useSettingsShell();
  const others = useOtherPlaces("phone").filter((place) => place.kind !== "cloud");
  if (!ctx.desktop || ctx.client || others.length === 0) return null;
  return (
    <SettingsGroup label={t("settings.otherPlaces")} block="other-places">
      <SettingsRows icons>
        {others.map((place) => (
          <SettingsLinkRow
            key={place.key}
            title={place.name}
            subtitle={t("phone.otherPlace.line", { place: place.name })}
            leading={
              <PlaceBadge
                place={{
                  kind: place.kind === "computer" ? "computer" : "server",
                  name: place.name,
                  color: place.color,
                }}
                size={24}
              />
            }
            external
            onClick={place.open}
            data={{ "data-other-place": place.key }}
          />
        ))}
      </SettingsRows>
    </SettingsGroup>
  );
}

export function PhonePage() {
  const { ctx, place } = useSettingsShell();
  const { state } = useStore();
  const focus = state.appSettingsPhonePairing;
  const hasUsbPhone = ctx.here && !ctx.client && state.config?.features?.usbPhoneTakeover !== undefined;

  return (
    <>
      {!ctx.client &&
        (ctx.here ? (
          <PhoneDevicesSection
            localOnly
            profileEmail={state.config?.profile?.email}
            focusRequest={focus}
            placeName={place.name}
          />
        ) : (
          <ServerPairingCard
            cloudHome={ctx.cloud}
            focusRequest={focus}
            team={state.config?.team?.name}
            placeName={place.name}
            simple={false}
            teamPhoneBlocked={
              state.config?.managedPolicy?.remoteAccess === false
                ? t("policy.teamRemoteBlocked", { organization: state.config.managedPolicy.organizationName })
                : null
            }
          />
        ))}

      {hasUsbPhone && (
        <SettingsGroup block="usb-phone">
          <SettingsRows>
            <UsbPhoneTakeoverSettings />
          </SettingsRows>
        </SettingsGroup>
      )}

      {ctx.desktop &&
        (window.ogb?.environments ? (
          <ConnectedWorkspacesSettings
            label={t("settings.bui.devices.servers")}
            description={t("settings.app.computersLine")}
          />
        ) : (
          !ctx.client && <PlacesFromHere />
        ))}

      <OtherPlaces />
    </>
  );
}
