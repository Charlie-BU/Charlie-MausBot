import { BuiApp, useBuiScope } from "../../src/beautiful";
import { createRoot } from "react-dom/client";
import { saveSidebarAttentionPinned, saveSidebarDensity } from "../../src/lib/sidebar-preferences";
import { Sidebar } from "../../src/components/Sidebar";
import { StoreProvider } from "../../src/state/store";
import { applySkin, readSkin } from "../../src/lib/skins";
import "../../src/styles.css";

const density = new URLSearchParams(window.location.search).get("density");
if (density === "comfortable" || density === "icons") {
  saveSidebarDensity(density);
}

saveSidebarAttentionPinned(true);

function Fixture() {
  const scope = useBuiScope("flex h-screen bg-bui-page text-bui-ink");
  return <div {...scope}>
    <Sidebar open onClose={() => {}} />
    <main className="p-8">
      <h1>Isolated sidebar attention verification</h1>
      <p>One unread conversation in the pinned list and avatar rail.</p>
    </main>
  </div>;
}
applySkin(readSkin());
createRoot(document.getElementById("root")!).render(<BuiApp><StoreProvider><Fixture /></StoreProvider></BuiApp>);
