import { BuiButton } from "@/beautiful";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import type { KeyId } from "./key-catalog";
import { openKeySettings } from "./key-focus";

export function KeysLink({ id, purpose }: { id: KeyId; purpose?: KeyId }) {
  const { dispatch } = useStore();
  if (typeof window !== "undefined" && window.ogb?.remoteClient?.active === true) return null;
  return (
    <BuiButton variant="link" data-keys-link={purpose ?? id} onClick={() => dispatch(openKeySettings(id, purpose))}>
      {t("keys.openPage")}
    </BuiButton>
  );
}
