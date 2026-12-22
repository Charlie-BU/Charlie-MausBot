import { BuiButton, BuiDropdown } from "@/beautiful";
import { Check } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { instanceSupportsLocalComputer, localComputerDisabledReason, localComputerSelectable, pageOnRemoteServer } from "@/lib/local-computer";
import { effectivePlace, personPin, PLACES, placeLabelKey, placeOffered, type Place } from "@/lib/place";
import { placeBlocked, placeFacts, placeHasIssue, placeViewFor, usePlaceSeat } from "@/lib/place-view";
import { useStore, type Bot, type Task } from "@/state/store";
import type { PlaceView } from "../../shared/place-view";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { PlaceIcon } from "./PlaceIcon";
import type { SidebarMenuItem } from "./SidebarPopoverMenu";

export type PlaceAvailability = Record<Place, boolean>;

export function usePlaceViews(bot: Bot): Record<Place, { view: PlaceView; reachable: boolean; policy: boolean; listed: boolean }> {
  const { state } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const seat = usePlaceSeat(state.config, capabilities);
  const backend = bot.cloudBackend === "vps" ? "vps" : "box";
  const allowed = state.config?.managedPolicy?.computers ?? { thisComputer: true, localVm: true, box: true, vps: true };
  const providerSupportsLocal = instanceSupportsLocalComputer(state.instances, bot);
  const local = {
    ready: localComputerSelectable({ capabilities, providerSupportsLocal }),
    reason: localComputerDisabledReason({ capabilities, providerSupportsLocal }) ?? t("computer.unavailableLocal"),
  };
  const entry = (place: Place) => {
    const view = placeViewFor(placeFacts({ bot, place, seat, config: state.config, instances: state.instances, local }));
    const policy = (place === "cloud" ? allowed[backend] : place === "vm" ? allowed.localVm : place === "local" ? allowed.thisComputer : true)
      && placeOffered(place, state.config);
    const listed = placeOffered(place, state.config) && !(place === "local" && pageOnRemoteServer(capabilities));
    return { view, policy, listed, reachable: policy && !placeBlocked(view) };
  };
  return { cloud: entry("cloud"), vm: entry("vm"), local: entry("local"), browser: entry("browser") };
}

export function usePlaceAvailability(bot: Bot): PlaceAvailability {
  const views = usePlaceViews(bot);
  return { cloud: views.cloud.reachable, vm: views.vm.reachable, local: views.local.reachable, browser: views.browser.reachable };
}

/** The place chip as one + menu entry with the same choices, for a phone composer that has no room for the chip. */
export function usePlaceMenuItem({ bot, task, disabled = false, onPin }: {
  bot: Bot;
  task?: Pick<Task, "surface" | "surfaceAuto"> | null;
  disabled?: boolean;
  onPin: (surface: Place | null) => void;
}): SidebarMenuItem {
  const places = usePlaceViews(bot);
  const effective = effectivePlace(bot, task);
  const pin = personPin(task);
  const pinned = Boolean(pin);
  const off = effective === "off";
  const botDefault = bot.computer ?? "auto";
  const followsAuto = botDefault === "auto";
  const check = <Check size={14} className="text-bui-ink" aria-hidden="true" />;
  const choose = (surface: Place | null) => { if (surface !== (pin ?? null)) onPin(surface); };
  return {
    key: "place",
    label: t("computer.worksOn"),
    subtitle: t(placeLabelKey(effective)),
    icon: <PlaceIcon place={effective} size={16} aria-hidden="true" />,
    disabled: disabled || off,
    onSelect: () => {},
    submenu: [
      {
        key: "place:follow",
        label: followsAuto ? t("place.auto") : t("place.followBot"),
        note: followsAuto ? t("place.autoDetail") : t("place.followBotDetail", { place: t(placeLabelKey(botDefault)) }),
        icon: <PlaceIcon place={botDefault} size={16} aria-hidden="true" />,
        active: !pinned,
        trailing: !pinned ? check : undefined,
        onSelect: () => choose(null),
      },
      ...PLACES.filter((place) => places[place].listed).map((place): SidebarMenuItem => {
        const { view, reachable, policy } = places[place];
        return {
          key: `place:${place}`,
          label: t(placeLabelKey(place)),
          note: !policy ? t("place.unavailable") : placeHasIssue(view) ? view.short : t(DESCRIPTION[place]),
          icon: <PlaceIcon place={place} size={16} aria-hidden="true" />,
          active: pin === place,
          trailing: pin === place ? check : undefined,
          disabled: !reachable,
          onSelect: () => choose(place),
        };
      }),
    ],
  };
}

const DESCRIPTION: Record<Place, "computer.dest.cloudDesc" | "computer.dest.vmDesc" | "computer.dest.localDesc" | "computer.dest.browserDesc"> = {
  cloud: "computer.dest.cloudDesc", vm: "computer.dest.vmDesc", local: "computer.dest.localDesc", browser: "computer.dest.browserDesc",
};

export function PlaceChip({ bot, task, live, disabled = false, onPin }: {
  bot: Bot;
  task?: Pick<Task, "surface" | "surfaceAuto"> | null;
  live: boolean;
  disabled?: boolean;
  onPin: (surface: Place | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const places = usePlaceViews(bot);
  const effective = effectivePlace(bot, task);
  const pin = personPin(task);
  const pinned = Boolean(pin);
  const off = effective === "off";
  const label = t(placeLabelKey(effective));
  const showLive = live && effective !== "off" && effective !== "auto";
  const title = off ? t("place.offHint") : disabled ? t("place.busy") : pinned ? t("place.pinnedHere") : t("place.fromBot");

  const choose = (surface: Place | null) => { setOpen(false); if (surface !== (pin ?? null)) onPin(surface); };
  const botDefault = bot.computer ?? "auto";
  const followsAuto = botDefault === "auto";

  return (
    <BuiDropdown
      open={open}
      onOpenChange={setOpen}
      placement="top"
      align="start"
      menuWidth={300}
      menuLabel={t("place.chipTitle")}
      menu={
        <>
          <div className="bui-menu-heading">{t("place.chipTitle")}</div>
          <BuiButton
            variant="ghost"
            data-glide-row=""
            role="menuitemradio"
            aria-checked={!pinned}
            onClick={() => choose(null)}
            className="bui-menu-item items-start gap-2.5"
          >
            <PlaceIcon place={botDefault} size={15} className="mt-0.5 shrink-0 text-bui-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium leading-[18px] text-bui-ink">{followsAuto ? t("place.auto") : t("place.followBot")}</span>
              <span className="bui-action-detail block">
                {followsAuto ? t("place.autoDetail") : t("place.followBotDetail", { place: t(placeLabelKey(botDefault)) })}
              </span>
            </span>
            {!pinned && <Check size={14} className="mt-0.5 shrink-0 text-bui-ink" aria-hidden="true" />}
          </BuiButton>
          {PLACES.filter((place) => places[place].listed).map((place) => {
            const selected = pin === place;
            const { view, reachable, policy } = places[place];
            const detail = !policy ? t("place.unavailable") : placeHasIssue(view) ? view.short : t(DESCRIPTION[place]);
            return (
              <BuiButton
                key={place}
                variant="ghost"
                data-glide-row={reachable ? "" : undefined}
                role="menuitemradio"
                aria-checked={selected}
                disabled={!reachable}
                title={!policy ? t("place.unavailable") : placeHasIssue(view) ? view.line : undefined}
                onClick={() => choose(place)}
                className="bui-menu-item items-start gap-2.5"
              >
                <PlaceIcon place={place} size={15} className="mt-0.5 shrink-0 text-bui-muted" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium leading-[18px] text-bui-ink">{t(placeLabelKey(place))}</span>
                  <span className="bui-action-detail block">{detail}</span>
                </span>
                {selected && <Check size={14} className="mt-0.5 shrink-0 text-bui-ink" aria-hidden="true" />}
              </BuiButton>
            );
          })}
        </>
      }
    >
      <BuiButton
        variant="ghost"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("place.chipAria", { place: label })}
        disabled={disabled || off}
        title={off || disabled ? title : `${label} — ${title}`}
        data-testid="place-chip"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "relative flex size-8 min-h-0 min-w-0 shrink-0 items-center justify-center rounded-full p-0 text-bui-muted hover:bg-bui-hover hover:text-bui-ink",
          pinned && "text-bui-brand hover:text-bui-brand",
          (disabled || off) && "cursor-not-allowed opacity-45 hover:bg-transparent",
        )}
      >
        <PlaceIcon place={effective} size={16} className="shrink-0 opacity-85" aria-hidden="true" />
        {showLive && <span className="absolute right-1.5 top-1.5 size-1.5 animate-pulse rounded-full bg-bui-green" aria-label={t("place.live")} />}
      </BuiButton>
    </BuiDropdown>
  );
}
