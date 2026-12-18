import type { SettingsPageId } from "../settings-index";
import { AppPage, AppearancePage, GeneralPage } from "./AppPages";
import { ComputerUsePage } from "./ComputerUsePage";
import { DataPage, PeoplePage, SpendingPage, VaultPage } from "./DataPages";
import { PhonePage } from "./PhonePage";
import { AiPage, BotsPage, DesktopsPage, OverviewPage, SkillsPage } from "./PlacePages";

const PAGES: Record<SettingsPageId, () => React.ReactNode> = {
  overview: OverviewPage,
  bots: BotsPage,
  skills: SkillsPage,
  ai: AiPage,
  desktops: DesktopsPage,
  vault: VaultPage,
  usage: SpendingPage,
  data: DataPage,
  people: PeoplePage,
  general: GeneralPage,
  appearance: AppearancePage,
  phone: PhonePage,
  "computer-use": ComputerUsePage,
  app: AppPage,
};

export function SettingsPageBody({ page }: { page: SettingsPageId }) {
  const Page = PAGES[page];
  return <Page />;
}
