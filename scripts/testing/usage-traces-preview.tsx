import { createRoot } from "react-dom/client";
import { BuiProvider } from "../../src/beautiful";
import { SettingsLook } from "../../src/components/SettingsPrimitives";
import { UsageSection } from "../../src/components/UsageSection";
import { setAnalyticsEnabled } from "../../src/lib/analytics";
import { applySkin, readSkin } from "../../src/lib/skins";
import { loadPageLanguage } from "../../src/lib/language-preference";
import { StoreProvider } from "../../src/state/store";
import "../../src/styles.css";

// Served only by scripts/verify-usage-traces.ts: the Usage page alone, at the width of the Settings page it lives on.
setAnalyticsEnabled(false);
const skin = readSkin();
applySkin(skin);
await loadPageLanguage();
createRoot(document.getElementById("root")!).render(
  <StoreProvider>
    <BuiProvider theme={skin === "midnight" ? "dark" : "light"} className="min-h-screen bg-bui-page px-3 py-5 sm:px-8 sm:py-8">
      <SettingsLook.Provider value>
        <main className="mx-auto max-w-[880px]"><UsageSection /></main>
      </SettingsLook.Provider>
    </BuiProvider>
  </StoreProvider>,
);
