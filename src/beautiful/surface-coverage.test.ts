import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import legacyScreens from "./legacy-screens.json";

const surfaces = [
  "CloudUsageMeter", "ImportDialog",
  "AboutDialog", "ConfirmDialog", "ExpandableText", "GlassScrollFrame", "InboxLine",
  "KeyboardShortcutsModal", "NotificationsPanel", "OptionCard", "PageBoundary", "RightSidePanel",
  "Select", "SettingsPrimitives", "ShortcutHint", "SidebarAttentionPanel", "SidebarBotActivity",
  "SidebarInboxButton", "SidebarPinnedThreadsPanel", "SidebarPopoverMenu", "SidebarTeamMenu", "SwatchRadios", "ToolPageShell",
  "AntigravityFreeSpace", "BotModelBadge", "ChatGptPlanStatus", "ClaudeBedrock", "ClaudeCodeSwitches",
  "ClaudeEndpoints", "ClaudeSignIn", "ClaudeUpdatePrompt", "CliLoginCard", "DeviceSignIn", "EngineAccounts",
  "EngineAppCopy", "EngineBrowserSignIn", "EngineGroupLabel", "EngineLibrary", "EngineLiveCheck",
  "EngineSetup", "EnginesSettings", "EngineUsage", "HelperKeySuggestion", "HiddenProviders", "ModelPicker",
  "ModelPickerBusyMenu", "ModelPickerFull", "ModelgoOffer", "NoEngines", "NoticeCard", "OllamaServer",
  "OllamaStatusLine", "OpenAiCompatServers", "PhoneModelSheet", "PlanUsage", "ProviderIcons",
  "WorkersAiKeyCard", "keys/KeyPanels", "keys/KeyRow", "keys/KeysLink", "keys/KeysPage",
  "AppGrantPrompt", "AppsSection", "BitwardenConnection", "ConnectionDetail", "ConnectorAlsoUseful",
  "ConnectorCard", "DiscordIcon", "EmailCard", "EmailMailbox", "EmailRequestCard", "HostedMcpIcon",
  "McpAppsSwitch", "McpCallTimeoutSettings", "McpResultBudgetField", "McpSecretRows", "McpServerEditor",
  "McpServersPanel", "MemberApps", "PluginsPanel", "PostizCard", "SavedKeysReset", "ServiceIcon",
  "SidebarConnectApps", "VaultChoices", "VaultSecretForms", "VaultSettings", "XCard",
  "ArchivedBotsPanel", "Avatar", "BotInstructionsDialog", "BotLimitPopup", "BotLiveVoiceSelect",
  "BotMenuDelete", "BotPickerList", "BotProfileAvatarCard", "BotProjects", "BotSettingsDialog",
  "CommandAllowlistDialog", "GlyphAvatar", "GlyphPicker", "LocalComputerAutoWarning", "MoveToMyCloud",
  "MoveToTeam", "NewBotDialog", "NewBotName", "NewBotPlaceItems", "NewTaskFolderDialog", "ReadyBotGallery",
  "RemoteAgentSettingsPanel", "ShareDepartmentDialog", "SoulField", "TemplateCard", "VoicePicker",
  "bot-access/AccessOverview", "bot-access/AskToChat", "bot-access/PeopleStack", "bot-access/RoomComposer",
  "bot-access/ShareBotButton", "bot-access/ShareBotDialog", "bot-access/ShareControls",
  "bot-panel/LibraryTab", "bot-panel/rows", "bot-settings/AccessSection", "bot-settings/BotApiCard",
  "bot-settings/BotEditorContext", "bot-settings/BotPanelTabs", "bot-settings/FollowupsSection",
  "bot-settings/HistorySection", "bot-settings/IdentitySection", "bot-settings/ManagedTeamsSettings",
  "bot-settings/MemorySection", "bot-settings/ModelSection", "bot-settings/OrgSkillsCard",
  "bot-settings/OverviewSection", "bot-settings/PackageProvenance", "bot-settings/PermissionsSection",
  "bot-settings/PhoneAppsCard", "bot-settings/PromptPreview", "bot-settings/ProposalStatus",
  "bot-settings/ReplyStyleField", "bot-settings/RoutinesSection",
  "bot-settings/SkillsSection", "bot-settings/SlackSection", "bot-settings/SoulSection",
  "bot-settings/ToolBudgetLine", "bot-settings/ToolGroupsCard", "bot-settings/ToolSelectionCard",
  "bot-settings/UsageSection", "bot-settings/VisibilitySection", "bot-settings/VoiceSection",
  "bot-settings/WriteCommandCard", "bot-settings/useBotOverview",
  "ApprovalModeSelector", "AwakeBotsPicker", "CloudBackendPicker", "DefaultBotControls", "VoiceSettings",
  "WorksOnGrid",
  "CanvasComputers", "ComputerNode", "MapComposer", "PeopleSection", "RoutineCalendarPage", "RoutineRunCard",
  "RoutineScheduleNote", "RoutinesPage", "TeamCanvas", "TeamDialog", "TeamLibraryPanel",
  "TeamLibraryPanelOrg", "TeamMapPage", "TeamMemoryDialog", "TeamMenu", "TeamOwner", "TeamPresence",
  "TeamPrivateChatsLine", "TeamSettingsDialog", "TeamSideSwitch", "TeammateChip", "TriggerCard",
  "TriggersPage", "WebhookTrigger", "automations/AppEventEditor", "automations/AppEventsSection",
  "automations/AutomationPanel", "automations/AutomationRow", "automations/AutomationsCalendar",
  "automations/BotPicker", "automations/LimitWarnings", "automations/NewAutomation", "automations/parts",
  "routines/AttachmentChips", "routines/CalendarEventCard", "routines/CalendarGrid",
  "routines/CalendarSidebar", "routines/CronScheduleFields", "routines/EventDetails",
  "routines/EventKindControl", "routines/ExecutionOptions", "routines/IntervalFields",
  "routines/LimitResetFields", "routines/LimitResetMarkers", "routines/MiniMonth", "routines/PausedList",
  "routines/QuickComposer", "routines/ResultsDestination", "routines/RoutineDatePicker",
  "routines/RoutineList", "useConfirmation",
  "ActivityPanel", "ActivityRun", "AndroidDevicePanel", "AttachmentGallery", "AttachmentPreview",
  "BrowserPanel", "BrowserProfilesManager", "CloudComputerRecovery", "CloudScreenPreview",
  "ComputerFilesPane", "ComputerPanel", "DataResultChip", "DesktopViewer",
  "FilePreviewButton", "FilePreviewDialog", "FilesView", "FrameBarPinnedPages", "FullScreenButton",
  "HtmlFilePreview", "ImagePreviewDialog", "InspectorPanel", "LinuxLocalControl", "LiveDesktop",
  "LocalScreenPreview", "LocalVmWorkspace", "MacCuaRecoveryActions", "MacLocalControl",
  "MarkdownFilePreview", "PhoneScreenPanel", "PublishedPageCard", "ResetCloudComputerButton", "RichTable",
  "RunLog", "ScreenFrame", "SignInAccessCard", "SignInBanner", "SignedInSites", "TableFilePreview",
  "WebPanelPage", "WindowsLocalControl", "android-device-parts", "announcements/AnnouncementsPage",
  "app/AppChrome", "app/AppFrame", "app/AppMessage", "app/PageTools", "app/PointedChips",
  "browser/AgentCursor", "browser/AuthPrompt", "browser/ChromeRow", "browser/ExtensionsMenu",
  "browser/MoreMenu", "browser/PasskeyNotice", "browser/SelectPopup", "browser/StreamSurface",
  "data/DataCard", "data/DataChart", "data/DataFilter", "data/DataGrid", "data/DataPanel",
  "data/InlineDataChart", "data/SourcesStrip", "data/SqlEditor", "published-apps/AppPreviewPanel",
  "published-apps/FrameLoading", "published-apps/PublishedAppCard", "published-apps/PublishedAppsPage",
  "published-apps/SiteFrame", "published-apps/SiteThumb", "remote-desktop-panel", "team-files/TeamFilesPage",
  "usage/TraceIcon", "usage/TraceView", "usage/TraceWaterfall", "widget/WidgetBody", "widget/WidgetChart",
  "widget/WidgetContent", "widget/WidgetControls", "widget/WidgetDayPicker", "widget/WidgetFields",
  "widget/WidgetMessage", "widget/WidgetNodes", "widget/WidgetTable", "widget/WidgetTimePicker",
  "AccountMenu", "AccountMove", "AnnouncementCard", "AppNotices", "BoatOffer", "ChromeRail", "ChromeRailToggle",
  "CloudAccountSettings", "CloudAddDialog", "CloudAsleepStrip", "CloudCancelPlan", "CloudEngineSignIn",
  "CloudHowTo", "CloudIntent", "CloudKeepHere", "CloudNotice", "CloudOwner", "CloudRoomCard", "CloudSendStrip",
  "CloudSetup", "CloudSetupSteps", "CloudTimeZone", "CloudTrialIntro", "CloudTrialNotice", "CommandPalette",
  "DesktopCapabilities", "DesktopWorkspaceSwitcher", "GrokMoveDialog", "GrokMovePopup", "HomeLine", "HomeScreen",
  "LicenseExpiryBanner", "LiveConnectionStrip", "LoginForm", "MausBotCustomize", "MausBotWelcome",
  "OtherPlaceBots", "PhoneAppDialog", "PhonePairingQr", "PhonePlus", "PhoneSetupFlow", "PhoneSetupSignInRoutes",
  "PhoneUpdateNotice", "PlaceAddSheet", "PlaceChip", "PlaceIcon", "PlaceLookCard", "PlacePicture", "PlaceTint",
  "PlacesRail", "PlacesTogetherSwitch", "ProIntroduction", "ServerList", "ServerPairingCard", "Sidebar",
  "SidebarBotMenu", "SidebarFooter", "SidebarGroupThreadList", "SidebarNewChatPanel", "SidebarNewRoomPanel",
  "SidebarPeople", "SidebarPhoneBar", "SidebarPhoneButton", "SidebarPhoneHero", "SidebarProfileMenu",
  "SidebarResizeHandle", "SidebarRoomDrag", "SidebarRowMarkers", "SidebarSectionHeader", "SidebarSectionPicker",
  "SidebarSections", "SidebarSimpleRail", "SidebarSimpleTop", "SidebarThreadRow", "SidebarTiles",
  "SidebarWorkingStep", "TeamPhoneCard", "TeamWelcome", "TrialCreditNotice", "TwoPlacesCard", "UpdateBanner",
  "UpdateIndicator", "UpdatesConsent", "WindowCaptionButtons", "WindowFrameBar", "WindowFrameRow",
  "WindowPlaceTitle", "cloud-buy/AddCloudFlow", "cloud-buy/ChooseScreen", "cloud-buy/NewOrganization",
  "cloud-buy/NightCard", "cloud-buy/OneCloudScreen", "cloud-buy/PayScreen", "cloud-buy/SetupScreen",
  "cloud-buy/SignInScreen", "cloud-buy/parts", "cloud-welcome/BringMyCloud", "cloud-welcome/CloudWelcome",
  "cloud-welcome/WelcomeBring", "cloud-welcome/WelcomeKeeper", "cloud-welcome/WelcomeSteps",
  "cloud-welcome/parts", "onboarding/ChiefIntro", "onboarding/ConnectAi", "onboarding/EmptyChatShell",
  "onboarding/FirstConversationTour", "onboarding/GuidedTour", "onboarding/MeetScreen",
  "onboarding/SharedWorkspaceHint", "onboarding/SignInPill", "onboarding/Spotlight", "onboarding/WelcomeFlow",
  "onboarding/WelcomeGate", "onboarding/beats/OrganisationRow", "onboarding/beats/shared",
  "settings/plan-parts", "whats-new/TeamPicture", "whats-new/TeamsPopup", "whats-new/WhatsNewPopup",
  "BulkSelectBar", "CachedChatImage", "ChatErrorBanner", "ChatFindBar", "ChatLinks", "ChatMarkdown", "ChatMoreMenu",
  "ChatNoticeLine", "CitationUI", "CodeBlock", "Composer", "ComposerAttachments", "ComposerContextMenu",
  "ComposerEditor", "ComposerMenuRow", "ComposerPlusMenu", "ComposerSendButton", "CopyImageButton", "CursorMark",
  "DaySeparator", "ExportTranscriptMenu", "FadeLine", "ForkMessage", "ForkPanel", "GrokBotMark", "HermesMark",
  "ImageLoading", "InlineMessageEdit", "JumpToLatestButton", "LinkHoverCard", "MarkdownTable", "MentionMenu",
  "MentionText", "MentionTextarea", "MessageActions", "MessageBoundary", "NewConversationInstead",
  "NewMessagesDivider", "PinnedCircleThreads", "PinnedMessagesMenu", "RawMarkdownToggle", "Reactions", "RenameTitle",
  "ReplyQuote", "RevealOriginalMenu", "RichMessageRow", "SlashCommandMenu", "SpeakButton", "StreamingText",
  "TaskPicker", "ThreadChip", "ThreadLinkMenu", "ThreadRefs", "TranscriptAnnouncer", "VoiceNoteBubble",
  "WorkingIndicator", "chat-v2/ChatPins", "chat-v2/ChatV2", "chat-v2/ExchangeTimeline", "chat-v2/UnloadedReplyQuote",
  "conversation-share/ConversationShareDialogs", "conversation-share/ShareRowItems", "message-menu", "thread-approval",
  "AnswerField", "ApprovalCard", "AskCard", "BurstCard", "CallRecordRow", "CallSheet", "CallView",
  "CancelledTurnRow", "DigestChip", "FailedTurnFix", "FailedTurnRow", "FirstReplyRescueRow", "GoalRunCard",
  "GroupCallView", "GroupUsageChip", "GroupView", "HandoffReply", "HelperIntro", "HelperSetup",
  "LendingActivity", "LiveCallBar", "LiveCallHost", "LiveCallPill", "LiveKeyNeeded", "LiveKeySetup",
  "ManageMembersPanel", "OpenFilesButton", "OptionsCardRow", "PartlyDoneRow", "PendingApproval",
  "QuestionCard", "RoomBulletin", "RoomChiefAbsent", "RoomClusterLabel", "RoomFarMembers", "RoomHeader",
  "RoomHoldsBanner", "RoomMoreMenu", "RoomQueueList", "RoomWorkingFolder", "SavedStepsRow",
  "SecretRequestCard", "SetupOffer", "SignInRequestCard", "SkillRequestPreview", "StackedMauses",
  "StatusActivityRow", "ToolActivity", "TurnNarrationRun", "TurnPresence", "VoiceSetupDialog",
  "AboutMeSettings", "ActivitySection", "AdminOnly", "AlwaysOnHomeSection", "AnalyticsRow", "AppSettingsRows",
  "AppearanceSelectRows", "AttachmentStorageSettings", "AutomaticRecoverySettings", "AwayEmailsSetting",
  "BrowserSettingsRows", "BugReportNote", "CacheKeepWarmSettings", "CompanyBackupSettings", "CompanyModels",
  "ComputerNameRow", "ComputerSharingSettings", "ConnectedWorkspacesSettings", "ContextWarning",
  "ConversationTurnLimit", "CustomDomainSettings", "CustomThemesSettings", "DecisionModelSettings",
  "DiagnosticsRow", "DisplayNameSetting", "EveryBotRules", "HiddenMessages", "ImageGenerationSettings",
  "ImportSettings", "Layer", "LiveCallSettings", "LiveProviderSettings", "LocalComputerSection", "MenuMotion",
  "ModalPresence", "NotificationSettingsRows", "OpenAtLoginRow", "OpenSystemSettings", "OrganizationIdentity",
  "OrganizationSettings", "PairedPhones", "PhoneDevicesSection", "PhonesList", "PinnedPanelsSettings",
  "ProfileSettings", "RemoteAccessCheck", "RemoteComputerSection", "RoomTurnTimeoutSettings", "ServerUpdateRow",
  "SettingsCard", "SettingsModal", "ShareLearnedSkillsSettings", "SkillReviewSettings", "SkillsSection",
  "SkinPicker", "TailnetComputers", "TalkShortcutRow", "ThemeRow", "UsageBudget", "UsageCaps", "UsageSection",
  "UsbPhoneTakeoverSettings", "VoiceEveryReplySetting", "VpsComputersCard", "WorkspaceBackupSettings",
  "WorkspacesSection", "computer-use/LendingSection", "computer-use/PermissionsSection",
  "computer-use/PreferencesSections", "lazy-screens", "settings/DesktopKinds", "settings/SettingsDialog",
  "settings/SettingsGrokImportModal", "settings/SettingsNav", "settings/SettingsPageHeader",
  "settings/SettingsStates", "settings/SettingsWindow", "settings/SignOutConfirm", "settings/inert",
  "settings/pages/AppPages", "settings/pages/ComputerUsePage", "settings/pages/DataPages",
  "settings/pages/PhonePage", "settings/pages/PlacePages", "settings/pages/SettingsPageBody",
].map(name => `${name}.tsx`).concat(
  readdirSync("src/components/inbox").filter(name => name.endsWith(".tsx")).map(name => `inbox/${name}`),
);

const legacyColor = /\b(?:bg|text|border|ring|divide)-(?:ink|app|menu|inset|raised|hairline|accent|black|white|gray|slate|zinc|neutral|stone)\b/;
const nativePrompt = /\bwindow\.(?:confirm|alert|prompt)\s*\(/;
const visibleSelect = /<select\b(?![^>]*\bhidden\b)/;
const screen = /(?:Page|Modal|Panel|Dialog|Window|Sheet|Screen|Drawer|Popover|View|Popup|Wizard)\.tsx$/;

it("keeps legacy UI confined to screens still awaiting migration", () => {
  const legacy = readdirSync("src", { recursive: true, encoding: "utf8" })
    .map(file => file.replaceAll("\\", "/"))
    .filter(file => screen.test(file) && !file.startsWith("testing/"))
    .filter(file => {
      const source = readFileSync(`src/${file}`, "utf8");
      return legacyColor.test(source) || nativePrompt.test(source) || visibleSelect.test(source);
    });
  expect(legacy.sort()).toEqual(legacyScreens);
});

// Remote IME composition, mirror-measured mention fields, CSS ::details-content disclosure, and the hidden form bridge require direct DOM controls.
const directControls: Record<string, string[]> = {
  "browser/StreamSurface.tsx": ["textarea"],
  "chat-v2/ExchangeTimeline.tsx": ["details", "summary"],
  "MentionTextarea.tsx": ["textarea"],
  "Select.tsx": ["select"],
};

it.each(surfaces)("%s keeps controls and colors in Beautiful UI", file => {
  const source = readFileSync(`src/components/${file}`, "utf8");
  expect(source).not.toMatch(legacyColor);
  expect(source).not.toMatch(/\bui-(?:pill|button|chip)\b/);
  expect(source).not.toMatch(nativePrompt);
  expect(source).not.toMatch(visibleSelect);
  expect(source).not.toMatch(/role="(?:tab|switch)"/);
  expect(source).not.toMatch(/(?:createElement\(\s*|\bconst\s+[A-Z]\w*\s*=\s*[^;\n"']*)["'](?:button|input|select|textarea|details|summary|dialog)["']/);
  const controls = [...source.matchAll(/<(button|input|select|textarea|details|summary|dialog)\b/g)].map(m => m[1]);
  expect(controls).toEqual(directControls[file] ?? []);
});

it("keeps retired legacy menu and modal recipes out of src/", () => {
  const retired = /\b(?:menu-recipe|use-modal-dialog|useModalDialog|popover-surface|menu-surface|DialogTitle)\b|--(?:radius-menu|menu-shadow)/;
  const offenders = readdirSync("src", { recursive: true, encoding: "utf8" })
    .map(file => file.replaceAll("\\", "/"))
    .filter(file => /\.(?:ts|tsx|css)$/.test(file) && !file.endsWith(".test.ts") && !file.endsWith(".test.tsx"))
    .filter(file => retired.test(readFileSync(`src/${file}`, "utf8")));
  expect(offenders).toEqual([]);
});
