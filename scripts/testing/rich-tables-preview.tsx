import { createRoot } from "react-dom/client";
import { BuiProvider } from "../../src/beautiful";
import { ChatMarkdown } from "../../src/components/ChatMarkdown";
import { applySkin } from "../../src/lib/skins";
import { setAnalyticsEnabled } from "../../src/lib/analytics";
import "../../src/styles.css";

setAnalyticsEnabled(false);
const light = new URLSearchParams(location.search).get("skin") === "atelier";
applySkin(light ? "atelier" : "midnight");
const fixture = await fetch("/__table-fixture").then((response) => response.json());
createRoot(document.getElementById("root")!).render(
  <BuiProvider theme={light ? "light" : "dark"} className="min-h-screen bg-bui-page">
    <main className="mx-auto max-w-4xl p-4 sm:p-8">
      <ChatMarkdown text={fixture.text} message={fixture.message} />
    </main>
  </BuiProvider>,
);
