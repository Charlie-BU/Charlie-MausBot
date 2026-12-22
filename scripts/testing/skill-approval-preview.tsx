// Real conversation and task controls, connected only to the disposable server.
import { BuiApp, useBuiScope } from "../../src/beautiful";
import { createRoot } from "react-dom/client";
import { ChatV2 } from "../../src/components/chat-v2/ChatV2";
import { DesktopCapabilitiesProvider } from "../../src/components/DesktopCapabilities";
import { SidebarThreadRow, threadRowActions } from "../../src/components/SidebarThreadRow";
import { StoreProvider, openBotThread, useStore } from "../../src/state/store";
import { useShowThreads } from "../../src/lib/thread-preferences";
import { setAnalyticsEnabled } from "../../src/lib/analytics";
import { applySkin } from "../../src/lib/skins";
import "../../src/styles.css";

function Fixture() {
  const scope = useBuiScope("flex h-screen flex-col bg-bui-page text-bui-ink");
  const { state, dispatch } = useStore();
  const threadsShown = useShowThreads();
  const bot = state.bots.find(candidate => candidate.id === new URLSearchParams(location.search).get("bot"));
  return <main {...scope}>
    {state.error && <p role="alert">{state.error}</p>}
    <output hidden id="fixture-state">{JSON.stringify({ threadId: bot?.threadId, pending: bot?.awaitingThreadSnapshot || bot?.switchingTo })}</output>
    {bot && <aside className="w-72">
      {bot.tasks?.map(task => <SidebarThreadRow key={task.threadId} task={task} ownerId={bot.id} locale="en"
        current={bot.threadId === task.threadId} {...threadRowActions(bot.id, dispatch)}
        onSelect={target => openBotThread(dispatch, bot, target.threadId, threadsShown)} />)}
    </aside>}
    {bot && <div className="min-h-0 flex-1"><ChatV2 key={bot.threadId} profile={bot} phoneLayout={state.phoneLayout} /></div>}
  </main>;
}
setAnalyticsEnabled(false);
applySkin("midnight");
createRoot(document.getElementById("root")!).render(<BuiApp><DesktopCapabilitiesProvider><StoreProvider><Fixture /></StoreProvider></DesktopCapabilitiesProvider></BuiApp>);
