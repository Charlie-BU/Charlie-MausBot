import SwiftUI

enum Panel: Identifiable {
    case versions(Branch), pins(String)
    case search(String?), inbox, today, routines, account, newBot, newRoom
    case threads(Peer), profile(Peer), models(Peer), followUps(Peer)
    case approval(Message), attachment(Attachment, MessageFiles, origin: SheetOrigin? = nil), trace(Message)
    var id: String {
        switch self {
        case .versions: "versions"
        case .pins: "pins"
        case .search: "search"
        case .inbox: "inbox"
        case .today: "today"
        case .routines: "routines"
        case .account: "account"
        case .newBot: "newBot"
        case .newRoom: "newRoom"
        case .threads: "threads"
        case .profile: "profile"
        case .models: "models"
        case .followUps: "followUps"
        case .approval: "approval"
        case .attachment: "attachment"
        case .trace: "trace"
        }
    }
}

@MainActor @Observable
final class Navigation {
    let reader = SpeechReader()
    var panel: Panel?
    var banner: String?
    var keyboard = UUID()
    var hideKeyboard = UUID()
    var typed = TypingGlance()
    var dragging = false
    var picking = false
}

struct WorkspaceView: View {
    let workspace: Workspace
    var disconnect: () -> Void
    @State private var navigation = Navigation()
    @GestureState private var tracking = false
    @State private var drawer = DrawerSwipe()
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
        reduced ? .linear(duration: 0.12) : .timingCurve(0.25, 0.5, 0.35, 1, duration: 0.30)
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
                ZStack {
                    if let peer = workspace.selected {
                        ChatView(peer: peer, width: width, height: geo.size.height)
                            .id(workspace.thread).transition(.identity)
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
            if phase == .background { navigation.reader.stop() }
        }
        .onDisappear { navigation.reader.stop() }
        .onChange(of: navigation.reader.issue) { navigation.banner = navigation.reader.issue }
        .onChange(of: workspace.thread) {
            cancelSwipe()
            navigation.reader.stop()
            navigation.typed = TypingGlance()
        }
        .onChange(of: workspace.listVisible) { _, open in
            if open { navigation.hideKeyboard = UUID(); navigation.reader.stop() }
            else { navigation.panel = nil }
        }
        .overlay(alignment: .top) { banner }
        .sheet(item: $router.panel) { panel in
            screen(panel)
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
        .onChange(of: workspace.local.resumeOnLaunch) { workspace.scheduleSave() }
        .onChange(of: workspace.listVisible) { workspace.scheduleSave() }
        .mausStyle()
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
                .transition(reduced ? .identity : .unfold)
                .task(id: message) {
                    try? await Task.sleep(for: .seconds(5))
                    guard !Task.isCancelled else { return }
                    if workspace.notice == message { workspace.notice = nil }
                    if navigation.banner == message { navigation.banner = nil }
                }
            }
        }
        .animation(reduced ? nil : MausMotion.menu, value: notice)
    }

    @ViewBuilder private func screen(_ panel: Panel) -> some View {
        switch panel {
        case .versions(let branch): VersionsView(branch: branch)
        case .pins(let id): PinsView(thread: id).presentationDetents([.medium, .large])
        case .search(let thread): SearchView(thread: thread)
        case .inbox:
            if workspace.companion { CompanionActivityView(today: false) } else { InboxView() }
        case .today:
            if workspace.companion { CompanionActivityView(today: true) } else { TodayView() }
        case .routines: RoutineView()
        case .account: AccountView(disconnect: disconnect)
        case .newBot: BotForm(peer: nil)
        case .newRoom: RoomForm()
        case .threads(let peer): ThreadsView(peer: peer)
        case .profile(let peer): BotForm(peer: peer)
        case .models(let peer): ModelView(peer: peer).presentationDetents([.medium, .large])
        case .followUps(let peer): FollowUpView(peer: peer)
        case .approval(let message): ApprovalView(message: message)
        case .attachment(let file, let context, let origin):
            AttachmentView(file: file, context: context)
                .zoomSheet(from: reduced ? nil : origin)
        case .trace(let message): TraceView(message: message)
        }
    }

    private func cancelSwipe() {
        withAnimation(swiping ? drawerMotion : nil) { drawer = DrawerSwipe() }
    }

    private func drawerGesture(width: CGFloat, sign: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 10)
            .updating($tracking) { _, value, _ in value = true }
            .onChanged { drag in
                guard workspace.selected != nil, navigation.panel == nil else { return }
                let start = sign == 1 ? drag.startLocation.x : width - drag.startLocation.x
                let delta = CGSize(width: sign * drag.translation.width, height: drag.translation.height)
                let began = swiping
                drawer.update(listVisible: workspace.listVisible, start: start, translation: delta, width: width)
                if !began && swiping { navigation.hideKeyboard = UUID() }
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

struct ConnectionStrip: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        ZStack {
            if !workspace.online {
                reconnect.transition(reduced ? .identity : .unfold)
            }
        }
        .animation(reduced ? nil : MausMotion.menu, value: workspace.status)
    }

    private var reconnect: some View {
        Button {
            workspace.reconnect()
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "wifi.exclamationmark")
                ViewThatFits(in: .horizontal) {
                    Text(workspace.status == .connecting ? "正在连接…" : "连接中断，正在重试")
                        .fixedSize(horizontal: true, vertical: false)
                    Text(workspace.status == .connecting ? "连接中" : "重试中")
                }
                Spacer(minLength: 0)
                Text("重新连接").font(.footnote).fixedSize(horizontal: true, vertical: false)
            }
            .font(.footnote).foregroundStyle(Palette.inkSecondary)
            .padding(.horizontal, 16).frame(minHeight: 44).background(Palette.panel)
        }
        .accessibilityHint(workspace.lastError ?? "")
    }
}
