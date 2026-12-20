import { createRoot } from "react-dom/client";
import { BuiProvider } from "../../src/beautiful";
import { LibraryTab } from "../../src/components/bot-panel/LibraryTab";
import { BotEditorStore, initialState, type Bot } from "../../src/state/store";
import { applySkin } from "../../src/lib/skins";
import { setAnalyticsEnabled } from "../../src/lib/analytics";
import { setLocale } from "../../src/lib/i18n";
import "../../src/styles.css";

setAnalyticsEnabled(false);
setLocale("en");
const light = new URLSearchParams(location.search).get("skin") === "atelier";
applySkin(light ? "atelier" : "midnight");
const bot: Bot = await fetch("/__computer-files-fixture").then((response) => response.json());
const value = {
  state: { ...initialState, bots: [bot], selectedId: bot.id },
  dispatch: () => {},
  flushBotPatches: async () => null,
  refreshInstances: async () => {},
  refreshModels: async () => {},
};
createRoot(document.getElementById("root")!).render(
  <BotEditorStore value={value}>
    <BuiProvider theme={light ? "light" : "dark"} className="min-h-screen bg-bui-page">
      <main className="mx-auto flex max-w-md flex-col gap-3 p-5">
        <h1 className="text-lg font-semibold">File reviewer · Library</h1>
        <LibraryTab bot={bot} onOpen={() => {}} />
      </main>
    </BuiProvider>
  </BotEditorStore>,
);
