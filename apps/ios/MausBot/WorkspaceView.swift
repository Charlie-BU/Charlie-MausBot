import SwiftUI

enum Panel: Identifiable {
    case versions(Branch), pins(String)
    case search(String?), inbox(MessageAlert?), routines(Peer), account, connections, newBot, newRoom
    case skills(Peer), memory(Peer), profile(Peer), models(Peer), followUps(Peer)
    case comment(Citation), routine(ChatRoutine, Peer)
    case approval(Message), callHistory(Message, String)
    var id: String {
        switch self {
        case .versions: "versions"
        case .pins: "pins"
        case .search: "search"
        case .inbox(let target): "inbox-" + (target?.id ?? "")
        case .skills: "skills"
        case .memory: "memory"
        case .routines: "routines"
        case .routine: "routine"
        case .account: "account"
        case .connections: "connections"
        case .newBot: "newBot"
        case .newRoom: "newRoom"
        case .profile: "profile"
        case .models: "models"
        case .followUps: "followUps"
        case .comment: "comment"
        case .approval: "approval"
        case .callHistory: "callHistory"
        }
    }
}

@MainActor @Observable
final class Navigation {
    let reader = SpeechReader()
    var panel: Panel? {
        didSet {
            if panel != nil && !openingWithOrigin { panelOrigin = nil }
        }
    }
    var panelOrigin: SheetOrigin?
    @ObservationIgnored private var openingWithOrigin = false
    var previewing: AttachmentPreview?
    @ObservationIgnored var images = ImageInventory(thread: "", messages: [])
    func open(_ panel: Panel, from origin: SheetOrigin? = nil) {
        openingWithOrigin = true
        panelOrigin = origin
        self.panel = panel
        openingWithOrigin = false
    }
    func preview(_ file: Attachment, in context: MessageFiles, origin: SheetOrigin? = nil, originIDs: Set<String> = []) {
        previewing = AttachmentPreview(file: file, context: context, origin: origin, originIDs: originIDs, inventory: images)
    }
    var banner: String?
    var cited: Citation?
    var selectedPassage: (id: String, text: String, initial: NSRange)?
    var focusedComposer: String?
    var typed = TypingGlance()
    var dragging = false
    var picking = false
    var workDisclosureID = UUID()
    var resumeLatest = UUID()
    @ObservationIgnored var searches: [String: String] = [:]
    func workDisclosureChanged() { workDisclosureID = UUID() }

    @MainActor func endComposerEditing() {
        focusedComposer = nil
        #if os(iOS)
        // UIKit can restore the first responder when an offscreen safe-area bar reappears.
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        #endif
    }
}

struct WorkspaceView: View {
    let workspace: Workspace
    var disconnect: () -> Void
    @State private var navigation = Navigation()
    @GestureState private var tracking = false
    @State private var drawer = DrawerSwipe()
    @State private var offlineNotice = false
    private var disconnected: Bool { !workspace.online && workspace.status != .revoked && phase == .active }
    private var swiping: Bool { drawer.progress != nil }
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.layoutDirection) private var direction

    private var scheme: ColorScheme? {
        switch workspace.local.appearance {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }

    private var drawerMotion: Animation {
        reduced ? MausMotion.reducedFade : .timingCurve(0.25, 0.5, 0.35, 1, duration: 0.30)
    }

    var body: some View {
        @Bindable var router = navigation
        GeometryReader { geo in
            let width = geo.size.width
            let progress = drawer.progress ?? (workspace.listVisible ? 1 : 0)
            let sign: CGFloat = direction == .rightToLeft ? -1 : 1
            ZStack {
                HomeView(visible: workspace.listVisible || swiping, compact: geo.size.height < 700)
                    .overlay { Color.black.opacity(reduced ? 0 : 0.22 * (1 - progress)).allowsHitTesting(false) }
                    .offset(x: reduced ? 0 : -0.28 * width * (1 - progress) * sign)
                    .opacity(reduced ? progress : 1)
                    .accessibilityHidden(!workspace.listVisible)
                    .allowsHitTesting(workspace.listVisible)
                NavigationStack(path: Binding(get: { workspace.linkedPath }, set: { path in
                    if path.count < workspace.previousChats.count { workspace.returnToChat(at: path.count) }
                })) {
                    chat(workspace.previousChats.first ?? workspace)
                        #if os(iOS)
                        .toolbar(.hidden, for: .navigationBar)
                        #endif
                        .navigationDestination(for: String.self) { id in
                            let source = workspace.previousChats.first { $0.thread == id }
                            if let presentation = source ?? (id == workspace.thread ? workspace : nil) {
                                chat(presentation)
                                    #if os(iOS)
                                    .toolbar(.visible, for: .navigationBar)
                                    #endif
                            }
                        }
                }
                .frame(width: width, height: geo.size.height)
                .background(Palette.app.ignoresSafeArea())
                .geometryGroup()
                .offset(x: reduced ? 0 : width * progress * sign)
                .opacity(reduced ? 1 - progress : 1)
                .allowsHitTesting(!workspace.listVisible)
                .accessibilityHidden(workspace.listVisible)
            }
            .frame(width: width, height: geo.size.height)
            .contentShape(Rectangle())
            .animation(!swiping ? drawerMotion : nil, value: workspace.listVisible)
            .simultaneousGesture(drawerGesture(width: width, sign: sign))
        }
        .onChange(of: swiping) { navigation.dragging = swiping }
        .onChange(of: tracking) { if !tracking { cancelSwipe() } }
        .onChange(of: phase) {
            if phase != .active { cancelSwipe() }
            else {
                workspace.phoneBridge.refreshPermissions()
                if workspace.online { workspace.phoneBridge.scheduleSync(in: workspace) }
            }
            if phase == .background { navigation.reader.stop() }
        }
        .onAppear {
            PhoneMessagePresenter.attach(to: workspace.phoneBridge)
            if MausBotIntentRouter.shared.consumeConnectionsRequest() {
                navigation.panel = .connections
            }
        }
        .onChange(of: MausBotIntentRouter.shared.openConnectionsRequested) { _, requested in
            if requested && MausBotIntentRouter.shared.consumeConnectionsRequest() {
                navigation.panel = .connections
            }
        }
        .onDisappear { navigation.reader.stop() }
        .onChange(of: navigation.reader.issue) { navigation.banner = navigation.reader.issue }
        .onChange(of: workspace.thread) {
            cancelSwipe()
            navigation.reader.stop()
            navigation.focusedComposer = nil
            navigation.typed = TypingGlance()
            navigation.cited = nil
            navigation.selectedPassage = nil
            navigation.previewing = nil
        }
        .onChange(of: workspace.listVisible) { _, open in
            if open { navigation.focusedComposer = nil; navigation.reader.stop() }
            else { navigation.panel = nil }
        }
        .overlay(alignment: .top) { banner }
        #if os(iOS)
        .task(id: workspace.online && phase == .active) {
            guard workspace.online, phase == .active else { return }
            showOpenedAlert()
            await PhoneAlerts.shared.connect(workspace)
        }
        .onChange(of: PhoneAlerts.shared.opened?.id) { showOpenedAlert() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) { _ in
            workspace.thumbnails.releaseMemory()
        }
        #endif
        .task(id: disconnected) {
            offlineNotice = false
            guard disconnected else { return }
            do { try await Task.sleep(for: .seconds(10)) } catch { return }
            if disconnected { offlineNotice = true }
        }
        .attachmentPreview($router.previewing)
        .sheet(item: $router.panel, onDismiss: { navigation.panelOrigin = nil }) { panel in
            screen(panel)
                .zoomSheet(from: reduced ? nil : navigation.panelOrigin)
                #if os(macOS)
                .frame(minWidth: 350, idealWidth: 382, minHeight: 420, idealHeight: 610)
                #endif
                .environment(workspace).environment(navigation)
                .alert("提示", isPresented: Binding(get: { workspace.notice != nil }, set: { if !$0 { workspace.notice = nil } })) {
                    Button("知道了") { workspace.notice = nil }
                } message: { Text(workspace.notice ?? "") }
        }
        .environment(workspace).environment(navigation)
        .preferredColorScheme(scheme)
        .onChange(of: workspace.local.appearance) { workspace.scheduleSave() }
        .onChange(of: workspace.listVisible) { workspace.scheduleSave() }
        .mausStyle()
    }

    private func chat(_ presentation: Workspace) -> some View {
        GeometryReader { geo in
            if let peer = presentation.selected {
                ChatView(peer: peer, width: geo.size.width, height: geo.size.height)
                    .environment(presentation).environment(navigation)
                    .id(presentation.thread)
            }
        }
        .background(Palette.app.ignoresSafeArea())
    }

    private var banner: some View {
        let notice = navigation.panel == nil ? workspace.notice ?? navigation.banner : nil
        return ZStack {
            if let message = notice {
                HStack {
                    Text(message).font(.footnote).fixedSize(horizontal: false, vertical: true)
                    IconButton("xmark", "关闭提示", size: 12) { workspace.notice = nil; navigation.banner = nil }
                }
                .padding(.leading, 14).plate(16).padding(12)
                .id(message)
                .transition(reduced ? .opacity : .unfold)
                .task(id: message) {
                    try? await Task.sleep(for: .seconds(5))
                    guard !Task.isCancelled else { return }
                    if workspace.notice == message { workspace.notice = nil }
                    if navigation.banner == message { navigation.banner = nil }
                }
            } else if let alert = workspace.incomingAlert, navigation.panel == nil {
                HStack(spacing: 6) {
                    Button { openAlert(alert) } label: {
                        HStack(spacing: 12) {
                            Avatar(glyph: workspace.peers.first { $0.id == alert.botId }?.glyph ?? .maus,
                                   size: 36, state: .happy)
                            Text(verbatim: alert.label).font(.subheadline.weight(.medium))
                                .lineLimit(2).multilineTextAlignment(.leading)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }.frame(minHeight: 52).contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityIdentifier("new-message-alert")
                    IconButton("xmark", "忽略此提醒", size: 12) { workspace.incomingAlert = nil }
                }.padding(.leading, 14).padding(.trailing, 4).padding(.vertical, 4)
                    .plate(22).padding(.horizontal, 12).padding(.top, 8).id(alert.id)
                    .transition(reduced ? .opacity : .unfold)
                    .task(id: alert.id) {
                        do { try await Task.sleep(for: .seconds(6)) } catch { return }
                        if workspace.incomingAlert?.id == alert.id { workspace.incomingAlert = nil }
                    }
            } else if disconnected && offlineNotice && navigation.panel == nil {
                Button { workspace.reconnect() } label: {
                    Label("连接中断 · 重试", systemImage: "wifi.exclamationmark")
                        .font(.subheadline.weight(.medium)).padding(.horizontal, 16).frame(minHeight: 44)
                }
                .plate(interactive: true).padding(.top, 8)
                .accessibilityHint(workspace.lastError ?? "")
                .transition(reduced ? .opacity : .unfold)
            }
        }
        .animation(MausMotion.state(MausMotion.menu, reduced: reduced), value: workspace.incomingAlert?.id)
        .animation(MausMotion.state(MausMotion.menu, reduced: reduced), value: offlineNotice)
        .animation(MausMotion.state(MausMotion.menu, reduced: reduced), value: notice)
    }

    #if os(iOS)
    private func showOpenedAlert() {
        guard workspace.online, phase == .active, let alert = PhoneAlerts.shared.opened else { return }
        PhoneAlerts.shared.opened = nil
        guard alert.pairing == workspace.server.connection.notificationKey else { return }
        _ = workspace.alertHistory.record(alert, sequence: nil, pairing: workspace.server.connection.notificationKey)
        openAlert(alert)
    }
    #endif

    private func openAlert(_ alert: MessageAlert) {
        workspace.incomingAlert = nil
        navigation.previewing = nil
        if let peer = workspace.alertPeer(alert) {
            navigation.panel = nil
            let same = workspace.thread == alert.threadId
            if workspace.open(peer, message: alert.messageId), same && alert.messageId == nil {
                navigation.resumeLatest = UUID()
            }
        } else {
            navigation.panel = .inbox(alert)
        }
    }

    @ViewBuilder private func screen(_ panel: Panel) -> some View {
        switch panel {
        case .versions(let branch): VersionsView(branch: branch)
        case .pins(let id): PinsView(thread: id).presentationDetents([.medium, .large])
        case .search(let thread):
            SearchView(thread: thread, query: navigation.searches[thread ?? ""] ?? "") { query in
                navigation.searches[thread ?? ""] = query.nonempty
            }
        case .inbox(let target):
            if workspace.companion { CompanionActivityView(target: target) } else { InboxView(target: target) }
        case .routines(let peer): RoutineView(peer: peer)
        case .routine(let link, let source): ChatRoutineSheet(link: link, source: source)
        case .skills(let peer): SkillsView(peer: peer)
        case .memory(let peer): MemoryView(peer: peer)
        case .account: AccountView(disconnect: disconnect)
        case .connections: ConnectionsView()
        case .newBot: BotForm(peer: nil)
        case .newRoom: RoomForm()
        case .profile(let peer): BotForm(peer: peer)
        case .models(let peer): ModelView(peer: peer)
        case .followUps(let peer): FollowUpView(peer: peer)
        case .comment(let citation): CitationCommentView(citation: citation).presentationDetents([.medium, .large])
        case .approval(let message): ApprovalView(message: message)
        case .callHistory(let message, let thread): CallHistoryView(message: message, thread: thread)
        }
    }

    private func cancelSwipe() {
        withAnimation(swiping ? drawerMotion : nil) { drawer = DrawerSwipe() }
    }

    private func drawerGesture(width: CGFloat, sign: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 10)
            .updating($tracking) { _, value, _ in value = true }
            .onChanged { drag in
                guard workspace.previousChats.isEmpty, let selected = workspace.selected, navigation.panel == nil,
                      !workspace.listVisible || selected.primaryThread == workspace.thread else { return }
                let start = sign == 1 ? drag.startLocation.x : width - drag.startLocation.x
                let delta = CGSize(width: sign * drag.translation.width, height: drag.translation.height)
                let began = swiping
                drawer.update(listVisible: workspace.listVisible, start: start, translation: delta, width: width)
                if !began && swiping { navigation.endComposerEditing() }
            }
            .onEnded { drag in
                let destination = drawer.destination(velocity: sign * drag.velocity.width, distance: drag.translation.width)
                withAnimation(drawerMotion) {
                    if let destination { workspace.listVisible = destination }
                    drawer = DrawerSwipe()
                }
            }
    }
}
