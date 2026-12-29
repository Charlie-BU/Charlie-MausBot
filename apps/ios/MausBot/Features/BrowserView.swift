import SwiftUI
#if os(iOS)
import UIKit
#endif

#if os(iOS)
@MainActor
enum BrowserOrientation {
    static var lockedMask: UIInterfaceOrientationMask?

    static func setLandscape(_ landscape: Bool) {
        #if !targetEnvironment(macCatalyst)
        lockedMask = landscape ? .landscape : .portrait
        notifyControllers()
        requestScene(landscape ? .landscapeRight : .portrait)
        #endif
    }

    static func unlock(restorePortrait: Bool) {
        #if !targetEnvironment(macCatalyst)
        let forcedLandscape = lockedMask == .landscape
        lockedMask = nil
        notifyControllers()
        if restorePortrait && forcedLandscape {
            requestScene(.portrait)
        }
        #endif
    }

    #if !targetEnvironment(macCatalyst)
    private static func notifyControllers() {
        for scene in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }) {
            for window in scene.windows {
                var current = window.rootViewController
                while let vc = current {
                    vc.setNeedsUpdateOfSupportedInterfaceOrientations()
                    current = vc.presentedViewController
                }
            }
        }
    }

    private static func requestScene(_ orientations: UIInterfaceOrientationMask) {
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })
            ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            return
        }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: orientations)) { _ in }
    }
    #endif
}
#endif

struct BrowserView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var session: BrowserSession?

    private var currentPeer: Peer {
        model.peers.first { $0.id == peer.id } ?? peer
    }

    var body: some View {
        ToolStack(title: "浏览器", peer: currentPeer) {
            if let session {
                BrowserWatchSheetContent(
                    peer: currentPeer,
                    session: session,
                    openLandscapeWatch: {
                        openFullScreen(session: session, landscape: true, takeControl: false)
                    },
                    openFullScreenOperate: {
                        openFullScreen(session: session, landscape: false, takeControl: true)
                    }
                )
                .modifier(BrowserFullScreenPresenter(
                    isPresented: Binding(
                        get: { session.isFullScreen },
                        set: { active in
                            if !active {
                                session.exitFullScreen()
                                #if os(iOS)
                                BrowserOrientation.unlock(restorePortrait: true)
                                #endif
                            }
                        }
                    ),
                    onDismiss: {
                        session.exitFullScreen()
                        #if os(iOS)
                        BrowserOrientation.unlock(restorePortrait: true)
                        #endif
                    },
                    destination: {
                        BrowserFullScreenView(
                            peer: currentPeer,
                            session: session,
                            exitFullScreen: {
                                session.exitFullScreen()
                                #if os(iOS)
                                BrowserOrientation.unlock(restorePortrait: true)
                                #endif
                            }
                        )
                        .environment(model)
                    }
                ))
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Palette.app)
            }
        }
        .onAppear {
            if session == nil {
                let created = BrowserSession(peer: currentPeer, threadID: model.thread, workspace: model)
                session = created
                created.start()
            }
        }
        .onChange(of: currentPeer.active) { _, active in
            session?.botBusy = active
        }
        .onChange(of: currentPeer.name) { _, name in
            session?.botName = name
        }
        .onChange(of: scenePhase) { _, next in
            guard let session else { return }
            if next == .background {
                session.suspend()
            } else if next == .active {
                session.resume()
            }
        }
        .onDisappear {
            #if os(iOS)
            BrowserOrientation.unlock(restorePortrait: true)
            #endif
            session?.stop()
        }
        .animation(reduced ? nil : MausMotion.panel, value: session?.phase)
    }

    private func openFullScreen(session: BrowserSession, landscape: Bool, takeControl: Bool) {
        session.enterFullScreen(landscape: landscape, takeControlAfter: takeControl)
        #if os(iOS)
        BrowserOrientation.setLandscape(landscape)
        #endif
    }
}

private struct BrowserFullScreenPresenter<Destination: View>: ViewModifier {
    @Binding var isPresented: Bool
    let onDismiss: () -> Void
    @ViewBuilder let destination: () -> Destination

    func body(content: Content) -> some View {
        #if os(iOS)
        content.fullScreenCover(isPresented: $isPresented, onDismiss: onDismiss, content: destination)
        #else
        content.sheet(isPresented: $isPresented, onDismiss: onDismiss) {
            destination().frame(minWidth: 720, minHeight: 520)
        }
        #endif
    }
}

private struct BrowserWatchSheetContent: View {
    let peer: Peer
    let session: BrowserSession
    let openLandscapeWatch: () -> Void
    let openFullScreenOperate: () -> Void
    @Environment(\.displayScale) private var scale

    var body: some View {
        VStack(spacing: 10) {
            headerCard
                .padding(.horizontal, 16)
            if !session.tabs.isEmpty {
                watchTabStrip
            }
            watchStage
                .padding(.horizontal, 16)
            footerActions
                .padding(.horizontal, 16)
        }
        .padding(.top, 8)
        .padding(.bottom, 14)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.app)
    }

    private var statusText: String {
        switch session.phase {
        case .live: return session.pill.label(botName: peer.name)
        case .connecting: return "正在连接"
        case .starting: return "启动中"
        case .asleep: return "已休眠"
        case .unavailable: return "不可用"
        }
    }

    private var headerCard: some View {
        HStack(spacing: 10) {
            Image(systemName: session.currentURL.hasPrefix("https://") ? "lock.fill" : "globe")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.inkSecondary)
                .accessibilityHidden(true)
            Text(verbatim: session.displayHost)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.ink)
                .lineLimit(1)
            Spacer(minLength: 6)
            BrowserStatusChip(session: session, text: statusText)
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(Palette.hairline, lineWidth: 1 / scale)
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("当前网页 \(session.displayHost)，\(statusText)")
        .accessibilityShowsLargeContentViewer { Text(verbatim: "\(session.displayHost) · \(statusText)") }
        .accessibilityIdentifier("browser-sheet-summary")
    }

    private var watchTabStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(session.tabs) { tab in
                    HStack(spacing: 6) {
                        Circle()
                            .fill(tab.active ? Palette.accentText : Palette.inkTertiary)
                            .frame(width: 6, height: 6)
                        Text(verbatim: tab.displayTitle)
                            .font(.caption.weight(tab.active ? .semibold : .regular))
                            .foregroundStyle(tab.active ? Palette.ink : Palette.inkSecondary)
                            .lineLimit(1)
                    }
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .padding(.horizontal, 11)
                    .padding(.vertical, 7)
                    .background(tab.active ? Palette.raised : Palette.panel, in: Capsule())
                    .overlay(Capsule().strokeBorder(Palette.hairline, lineWidth: 1 / scale))
                }
            }
        }
        .contentMargins(.horizontal, 16, for: .scrollContent)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("标签页栏，共 \(session.tabs.count) 个标签页，当前为 \(session.activeTab?.displayTitle ?? session.displayHost)")
        .accessibilityIdentifier("browser-sheet-tabs")
    }

    private var watchStage: some View {
        GeometryReader { geo in
            ZStack {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Palette.inset)

                if let image = session.frame, session.phase == .live {
                    Button {
                        openLandscapeWatch()
                    } label: {
                        Image(decorative: image, scale: 1)
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("横向全屏观看 \(peer.name) 的浏览器画面")
                    .accessibilityIdentifier("browser-sheet-stage")
                } else {
                    BrowserPlaceholderView(session: session, botName: peer.name)
                        .padding(16)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(Palette.hairline, lineWidth: 1 / scale)
                    .allowsHitTesting(false)
            )
            .onAppear { session.updateViewportContainer(geo.size) }
            .onChange(of: geo.size) { _, next in
                if !session.isFullScreen { session.updateViewportContainer(next) }
            }
        }
        .frame(minHeight: 96)
    }

    private var footerActions: some View {
        let ready = session.phase == .live
        let canWatchLandscape = ready || session.phase == .starting || session.phase == .connecting
        let canOperate = ready && session.pill != .heldElsewhere
        return VStack(spacing: 10) {
            HStack(spacing: 10) {
                Button(action: openLandscapeWatch) {
                    HStack(spacing: 6) {
                        Image(systemName: "rectangle.landscape.rotate")
                            .accessibilityHidden(true)
                        Text("横向全屏")
                            .lineLimit(1)
                    }
                    .font(.subheadline.weight(.medium))
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .padding(.horizontal, 14)
                    .frame(maxWidth: .infinity, minHeight: 46)
                    .contentShape(Capsule())
                }
                .plate(23, interactive: true)
                .disabled(!canWatchLandscape)
                .accessibilityLabel("横向全屏")
                .accessibilityShowsLargeContentViewer { Label("横向全屏", systemImage: "rectangle.landscape.rotate") }
                .accessibilityIdentifier("browser-watch-landscape")

                Button(action: openFullScreenOperate) {
                    HStack(spacing: 6) {
                        Image(systemName: "hand.raised.fill")
                            .accessibilityHidden(true)
                        Text("全屏接管")
                            .lineLimit(1)
                    }
                    .font(.subheadline.weight(.semibold))
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .padding(.horizontal, 14)
                    .frame(maxWidth: .infinity, minHeight: 46)
                    .foregroundStyle(canOperate ? Palette.app : Palette.inkSecondary)
                    .background(canOperate ? Palette.ink : Palette.inset, in: Capsule())
                    .contentShape(Capsule())
                }
                .buttonStyle(TouchStyle())
                .disabled(!canOperate)
                .accessibilityLabel("全屏接管")
                .accessibilityShowsLargeContentViewer { Label("全屏接管", systemImage: "hand.raised.fill") }
                .accessibilityIdentifier("browser-take-fullscreen")
            }
            .glassGroup()

            Text(session.pill == .heldElsewhere ? "当前有其他成员正在操作此浏览器。" : "接管与页面操作在全屏下进行，退出全屏自动交还给 \(peer.name)。")
                .font(.caption)
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(Palette.inkSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity)
        }
    }
}

private struct BrowserStatusChip: View {
    let session: BrowserSession
    let text: String

    private var dotColor: Color {
        switch session.phase {
        case .live:
            switch session.pill {
            case .yours: return Palette.accentText
            case .botActive, .taking, .waiting: return Palette.warning
            case .watching, .heldOnOtherView: return Palette.success
            case .heldElsewhere, .connecting: return Palette.inkTertiary
            }
        case .connecting, .starting:
            return Palette.warning
        case .asleep, .unavailable:
            return Palette.inkTertiary
        }
    }

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(dotColor).frame(width: 7, height: 7)
            Text(text)
                .font(.caption.weight(.medium))
                .foregroundStyle(Palette.inkSecondary)
                .lineLimit(1)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Palette.composer, in: Capsule())
    }
}

private struct BrowserPlaceholderView: View {
    let session: BrowserSession
    let botName: String

    var body: some View {
        switch session.phase {
        case .connecting:
            VStack(spacing: 10) {
                ProgressView()
                Text("正在连接内置浏览器…")
                    .font(.subheadline)
                    .foregroundStyle(Palette.inkSecondary)
            }
            .accessibilityIdentifier("browser-placeholder-connecting")
        case .starting:
            VStack(spacing: 10) {
                ProgressView()
                Text("正在等待 \(botName) 的浏览器就绪…")
                    .font(.subheadline)
                    .foregroundStyle(Palette.inkSecondary)
            }
            .accessibilityIdentifier("browser-placeholder-starting")
        case .asleep:
            VStack(spacing: 12) {
                Image(systemName: "moon.zzz")
                    .font(.system(size: 26))
                    .foregroundStyle(Palette.inkTertiary)
                Text("浏览器闲置后已休眠")
                    .font(.headline)
                Text("点击重新连接即可唤醒并查看当前页面。")
                    .font(.footnote)
                    .foregroundStyle(Palette.inkSecondary)
                    .multilineTextAlignment(.center)
                Button("唤醒浏览器") { session.reconnect() }
                    .buttonStyle(InkButton())
                    .accessibilityIdentifier("browser-wake")
            }
        case .unavailable(let reason):
            VStack(spacing: 12) {
                Image(systemName: reason.symbol)
                    .font(.system(size: 26))
                    .foregroundStyle(Palette.inkTertiary)
                Text(reason.title)
                    .font(.headline)
                    .multilineTextAlignment(.center)
                Text(reason.detail)
                    .font(.footnote)
                    .foregroundStyle(Palette.inkSecondary)
                    .multilineTextAlignment(.center)
                if reason.canRetry {
                    Button("重新连接") { session.reconnect() }
                        .buttonStyle(InkButton())
                        .accessibilityIdentifier("browser-reconnect")
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("browser-placeholder-unavailable")
        case .live:
            VStack(spacing: 10) {
                ProgressView()
                Text("正在接收画面…")
                    .font(.subheadline)
                    .foregroundStyle(Palette.inkSecondary)
            }
        }
    }
}

struct BrowserFullScreenView: View {
    let peer: Peer
    let session: BrowserSession
    let exitFullScreen: () -> Void

    @Environment(\.displayScale) private var scale
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var editingAddress = false
    @State private var addressDraft = ""
    @FocusState private var addressFocused: Bool
    @State private var typedDraft = ""
    #if os(iOS)
    @State private var typingFocused = false
    #else
    @FocusState private var typingFocused: Bool
    #endif
    @State private var dialogInput = ""
    @State private var confirmRestart = false
    @State private var zoomed = false
    @State private var resetZoomNonce = 0
    @State private var tapIndicator: (id: UUID, point: CGPoint)?

    var body: some View {
        GeometryReader { geo in
            let isLandscape = geo.size.width > geo.size.height
            ZStack {
                Palette.app.ignoresSafeArea()

                VStack(spacing: 0) {
                    if editingAddress {
                        addressEditorBar
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                    } else if isLandscape {
                        if session.isControlling {
                            landscapeOperatingBar
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                        } else {
                            landscapeWatchingBar
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                        }
                    } else {
                        portraitOperatingTopBar
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                    }

                    if session.phase == .live && !session.tabs.isEmpty && !editingAddress && !(isLandscape && session.showingKeyboardBar) {
                        topTabStrip(interactive: session.isControlling)
                            .padding(.horizontal, 10)
                            .padding(.bottom, 5)
                    }

                    if let banner = session.banner ?? (session.takeState == .staleNotice ? "刚才 \(peer.name) 正在执行步骤，期间的操作未发送，请再点一次。" : nil) {
                        noticeStrip(banner)
                    }

                    stageArea(isLandscape: isLandscape)

                    if session.showingKeyboardBar && session.isControlling {
                        remoteTypingBar
                            .transition(reduced ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                    } else if !isLandscape && !editingAddress {
                        portraitOperatingBottomBar
                            .padding(.horizontal, 10)
                            .padding(.top, 6)
                            .padding(.bottom, 6)
                    }
                }

                if let dialog = session.activeDialog {
                    dialogOverlay(dialog)
                }
            }
            .onAppear {
                #if os(iOS)
                if session.prefersLandscape && !isLandscape {
                    BrowserOrientation.setLandscape(true)
                }
                #endif
            }
        }
        #if os(iOS)
        .statusBarHidden(true)
        #endif
        .mausStyle()
        .animation(reduced ? nil : MausMotion.menu, value: editingAddress)
        .animation(reduced ? nil : MausMotion.menu, value: session.showingKeyboardBar)
        .onChange(of: session.showingKeyboardBar) { _, open in
            if open {
                editingAddress = false
                typingFocused = true
            } else {
                typedDraft = ""
                typingFocused = false
            }
        }
        .onChange(of: session.secretInputMode) {
            typedDraft = ""
        }
        .onChange(of: session.activeDialog, initial: true) { _, next in
            dialogInput = next?.defaultValue ?? ""
        }
        .onDisappear {
            if session.isFullScreen {
                session.exitFullScreen()
            }
            #if os(iOS)
            BrowserOrientation.unlock(restorePortrait: true)
            #endif
        }
        .confirmAction(
            "重启内置浏览器？",
            isPresented: $confirmRestart,
            message: "这会关闭并重新启动当前浏览器的所有标签页，已保存的登录状态会保留。",
            confirm: "重启浏览器",
            destructive: true
        ) {
            session.restartBrowser()
        }
        .accessibilityAction(.escape) { exitFullScreen() }
    }

    private var landscapeWatchingBar: some View {
        HStack(spacing: 10) {
            IconButton("arrow.down.right.and.arrow.up.left", "退出全屏", size: 15) {
                exitFullScreen()
            }
            .plate(interactive: true)
            .accessibilityIdentifier("browser-exit-fullscreen")

            HStack(spacing: 6) {
                Image(systemName: session.currentURL.hasPrefix("https://") ? "lock.fill" : "globe")
                    .font(.caption)
                    .foregroundStyle(Palette.inkSecondary)
                    .accessibilityHidden(true)
                Text(verbatim: session.displayHost)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
            }
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(.horizontal, 14)
            .frame(maxWidth: .infinity, minHeight: 44)
            .plate(22)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("当前网页 \(session.displayHost)")
            .accessibilityShowsLargeContentViewer { Text(verbatim: session.displayHost) }
            .accessibilityIdentifier("browser-watch-host")

            controlPillButton(isLandscape: true)
        }
        .glassGroup()
    }

    private var landscapeOperatingBar: some View {
        let ready = session.phase == .live && session.pill != .heldElsewhere
        return HStack(spacing: 8) {
            IconButton("arrow.down.right.and.arrow.up.left", "退出全屏", size: 15) {
                exitFullScreen()
            }
            .plate(interactive: true)
            .accessibilityIdentifier("browser-exit-fullscreen")

            IconButton("chevron.backward", "后退", size: 15) {
                session.goBack()
            }
            .plate(interactive: true)
            .disabled(!ready)
            .accessibilityIdentifier("browser-back")

            unifiedAddressBar(ready: ready)
                .frame(maxWidth: .infinity)

            IconButton("keyboard", session.showingKeyboardBar ? "收起键盘输入" : "键盘输入", size: 16) {
                session.toggleKeyboardBar(secret: false)
            }
            .background(session.showingKeyboardBar ? Palette.ink : Color.clear, in: Circle())
            .foregroundStyle(session.showingKeyboardBar ? Palette.app : Palette.ink)
            .plate(interactive: true)
            .disabled(!ready)
            .accessibilityIdentifier("browser-keyboard-toggle")

            controlPillButton(isLandscape: true)

            moreMenuButton(ready: ready, isLandscape: true)
        }
        .glassGroup()
    }

    private var portraitOperatingTopBar: some View {
        let ready = session.phase == .live && session.pill != .heldElsewhere
        return HStack(spacing: 8) {
            IconButton("arrow.down.right.and.arrow.up.left", "退出全屏", size: 15) {
                exitFullScreen()
            }
            .plate(interactive: true)
            .accessibilityIdentifier("browser-exit-fullscreen")

            controlPillButton(isLandscape: false)
                .frame(maxWidth: .infinity)

            IconButton("rectangle.landscape.rotate", "横向全屏", size: 16) {
                toggleOrientation(currentlyLandscape: false)
            }
            .plate(interactive: true)
            .accessibilityIdentifier("browser-rotate")

            moreMenuButton(ready: ready, isLandscape: false)
        }
        .glassGroup()
    }

    private var portraitOperatingBottomBar: some View {
        let ready = session.phase == .live && session.pill != .heldElsewhere
        return HStack(spacing: 8) {
            IconButton("chevron.backward", "后退", size: 16) {
                session.goBack()
            }
            .plate(interactive: true)
            .disabled(!ready)
            .accessibilityIdentifier("browser-back")

            unifiedAddressBar(ready: ready)
                .frame(maxWidth: .infinity)

            IconButton("keyboard", session.showingKeyboardBar ? "收起键盘输入" : "键盘输入", size: 16) {
                session.toggleKeyboardBar(secret: false)
            }
            .background(session.showingKeyboardBar ? Palette.ink : Color.clear, in: Circle())
            .foregroundStyle(session.showingKeyboardBar ? Palette.app : Palette.ink)
            .plate(interactive: true)
            .disabled(!ready)
            .accessibilityIdentifier("browser-keyboard-toggle")
        }
        .glassGroup()
    }

    private func topTabStrip(interactive: Bool) -> some View {
        let ready = interactive && session.phase == .live && session.pill != .heldElsewhere
        return HStack(spacing: 6) {
            ScrollViewReader { proxy in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(session.tabs) { tab in
                            HStack(spacing: 2) {
                                Button {
                                    if ready { session.selectTab(tab.tabId) }
                                } label: {
                                    HStack(spacing: 6) {
                                        Circle()
                                            .fill(tab.active ? Palette.accentText : Palette.inkTertiary)
                                            .frame(width: 6, height: 6)
                                        Text(verbatim: tab.displayTitle)
                                            .font(.caption.weight(tab.active ? .semibold : .regular))
                                            .foregroundStyle(tab.active ? Palette.ink : Palette.inkSecondary)
                                            .lineLimit(1)
                                            .frame(maxWidth: 168)
                                    }
                                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                                    .padding(.leading, 12)
                                    .padding(.trailing, ready && tab.active && session.tabs.count > 1 ? 4 : 12)
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .disabled(!ready)
                                .accessibilityLabel("标签页 \(tab.displayTitle)")
                                .accessibilityAddTraits(tab.active ? .isSelected : [])
                                .accessibilityShowsLargeContentViewer { Text(verbatim: tab.displayTitle) }
                                .accessibilityIdentifier("browser-tab-\(tab.tabId)")

                                if ready && tab.active && session.tabs.count > 1 {
                                    Button {
                                        session.closeTab(tab.tabId)
                                    } label: {
                                        Image(systemName: "xmark")
                                            .font(.system(size: 11, weight: .semibold))
                                            .foregroundStyle(Palette.inkSecondary)
                                            .frame(width: 44, height: 44)
                                            .contentShape(Rectangle())
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel("关闭标签页 \(tab.displayTitle)")
                                    .accessibilityIdentifier("browser-tab-close-\(tab.tabId)")
                                }
                            }
                            .id(tab.tabId)
                            .background(
                                Capsule()
                                    .fill(tab.active ? Palette.composer : Palette.panel)
                                    .padding(.vertical, 5)
                            )
                            .overlay(
                                Capsule()
                                    .strokeBorder(tab.active ? Palette.ink.opacity(0.28) : Palette.hairline, lineWidth: 1 / scale)
                                    .padding(.vertical, 5)
                                    .allowsHitTesting(false)
                            )
                        }
                    }
                }
                .onChange(of: session.activeTab?.tabId, initial: true) { _, activeID in
                    guard let activeID else { return }
                    withAnimation(reduced ? nil : MausMotion.menu) {
                        proxy.scrollTo(activeID, anchor: .center)
                    }
                }
                .accessibilityIdentifier("browser-top-tabs")
            }

            if ready {
                IconButton("plus", "新建标签页", size: 15) {
                    session.newTab()
                }
                .plate(interactive: true)
                .accessibilityIdentifier("browser-new-tab")
            }
        }
    }

    private func controlPillButton(isLandscape: Bool) -> some View {
        let pill = session.pill
        let controlling = pill == .yours
        let handsBack = pill.canHandBack
        let terminalLabel: String? = switch session.phase {
        case .asleep: "已休眠"
        case .unavailable: "未连接"
        case .connecting, .starting, .live: nil
        }
        let busy = terminalLabel == nil && (pill == .connecting || pill == .taking || pill == .waiting)
        let enabled = session.phase == .live && (pill.canTake || handsBack) && !busy
        let shortText: String
        if let terminalLabel {
            shortText = terminalLabel
        } else if handsBack {
            shortText = isLandscape ? "交还" : "你正在操作 · 交还"
        } else if pill.canTake {
            shortText = "接管操作"
        } else {
            shortText = pill.label(botName: peer.name)
        }
        let voiceLabel = handsBack ? "你正在操作，点击交还给 \(peer.name)" : (pill.canTake ? "\(pill.label(botName: peer.name))，点击接管操作" : shortText)

        return Button {
            if handsBack {
                if isLandscape {
                    session.handBack()
                } else {
                    exitFullScreen()
                }
            } else if pill.canTake {
                session.takeControl()
            }
        } label: {
            HStack(spacing: 6) {
                if busy {
                    ProgressView().controlSize(.mini)
                } else {
                    Image(systemName: controlling ? "hand.raised.fill" : "hand.raised")
                        .font(.caption.weight(.semibold))
                        .accessibilityHidden(true)
                }
                Text(verbatim: shortText)
                    .font(.caption.weight(.semibold))
                    .lineLimit(1)
            }
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(.horizontal, 14)
            .frame(minWidth: 44, minHeight: 44)
            .foregroundStyle(controlling ? Palette.app : Palette.ink)
            .background(controlling ? Palette.ink : Color.clear, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .fixedSize(horizontal: isLandscape, vertical: false)
        .plate(22, interactive: !controlling)
        .disabled(!enabled)
        .accessibilityLabel(voiceLabel)
        .accessibilityAddTraits(controlling ? .isSelected : [])
        .accessibilityShowsLargeContentViewer { Text(verbatim: shortText) }
        .accessibilityIdentifier("browser-control-pill")
        .sensoryFeedback(.selection, trigger: controlling)
    }

    private func unifiedAddressBar(ready: Bool) -> some View {
        HStack(spacing: 0) {
            Button {
                addressDraft = session.editableAddress
                session.closeKeyboardBar()
                editingAddress = true
                addressFocused = true
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: session.currentURL.hasPrefix("https://") ? "lock.fill" : "globe")
                        .font(.caption)
                        .foregroundStyle(Palette.inkSecondary)
                        .accessibilityHidden(true)
                    Text(verbatim: session.displayHost)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.ink)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                }
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .padding(.leading, 14)
                .padding(.trailing, 4)
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!ready)
            .accessibilityLabel("地址栏，当前网页 \(session.displayHost)，点击输入网址或搜索")
            .accessibilityShowsLargeContentViewer { Text(verbatim: session.displayHost) }
            .accessibilityIdentifier("browser-address-bar")

            IconButton("arrow.clockwise", "刷新网页", size: 14) {
                session.reload()
            }
            .disabled(!ready)
            .accessibilityIdentifier("browser-reload")
        }
        .plate(22, interactive: true)
    }

    private var addressEditorBar: some View {
        HStack(spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.subheadline)
                    .foregroundStyle(Palette.inkSecondary)
                    .accessibilityHidden(true)
                TextField("输入网址或搜索词", text: $addressDraft)
                    .textFieldStyle(.plain)
                    .focused($addressFocused)
                    #if os(iOS)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    #endif
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .onSubmit(submitAddress)
                    .accessibilityIdentifier("browser-address-input")
                if !addressDraft.isEmpty {
                    IconButton("xmark.circle.fill", "清空网址", size: 15) {
                        addressDraft = ""
                    }
                }
            }
            .padding(.leading, 14)
            .padding(.trailing, addressDraft.isEmpty ? 14 : 2)
            .frame(minHeight: 44)
            .plate(22)

            Button("前往", action: submitAddress)
                .font(.subheadline.weight(.semibold))
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(Palette.app)
                .padding(.horizontal, 14)
                .frame(minWidth: 52, minHeight: 44)
                .background(Palette.ink, in: Capsule())
                .disabled(addressDraft.trimmed.isEmpty)
                .accessibilityIdentifier("browser-address-go")

            Button("取消") {
                addressFocused = false
                editingAddress = false
            }
            .font(.subheadline)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(.horizontal, 8)
            .frame(minWidth: 48, minHeight: 44)
            .contentShape(Rectangle())
            .accessibilityIdentifier("browser-address-cancel")
        }
    }

    private func moreMenuButton(ready: Bool, isLandscape: Bool) -> some View {
        IconMenu(symbol: "ellipsis.circle", label: "浏览器菜单") {
            Button("前进", systemImage: "chevron.forward") {
                session.goForward()
            }
            .disabled(!ready)

            Button("新建标签页", systemImage: "plus.square.on.square") {
                session.newTab()
            }
            .disabled(!ready)

            Button("输入密码或验证码…", systemImage: "lock") {
                session.toggleKeyboardBar(secret: true)
            }
            .disabled(!ready)

            Button(isLandscape ? "切换竖屏操作" : "切换横向全屏",
                   systemImage: isLandscape ? "rectangle.portrait.rotate" : "rectangle.landscape.rotate") {
                toggleOrientation(currentlyLandscape: isLandscape)
            }

            if !session.editableAddress.isEmpty {
                Button("复制当前网址", systemImage: "doc.on.doc") {
                    copyText(session.editableAddress)
                }
            }

            Divider()

            Button("重新连接视图", systemImage: "bolt.horizontal") {
                session.reconnect()
            }

            Button("重启浏览器…", systemImage: "arrow.counterclockwise", role: .destructive) {
                confirmRestart = true
            }
            .disabled(session.phase != .live)
        }
        .plate(interactive: true)
        .accessibilityIdentifier("browser-more-menu")
    }

    private func noticeStrip(_ message: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "info.circle")
                .font(.caption)
                .foregroundStyle(Palette.warning)
            Text(verbatim: message)
                .font(.caption)
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(Palette.ink)
                .lineLimit(2)
            Spacer(minLength: 4)
            IconButton("xmark", "关闭提示", size: 12) {
                session.dismissBanner()
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, 4)
        .background(Palette.panel)
        .overlay(alignment: .bottom) {
            Rectangle().fill(Palette.hairline).frame(height: 1 / scale)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("browser-banner")
    }

    private func stageArea(isLandscape: Bool) -> some View {
        GeometryReader { geo in
            ZStack {
                Palette.inset

                if let image = session.frame, session.phase == .live {
                    #if os(iOS)
                    BrowserInteractiveCanvas(
                        image: image,
                        viewport: session.viewport,
                        operating: session.isControlling,
                        resetNonce: resetZoomNonce,
                        zoomed: $zoomed,
                        onTap: { pagePoint, viewPoint, clicks in
                            session.tapPage(at: pagePoint, clickCount: clicks)
                            showTapFeedback(at: viewPoint)
                        },
                        onScroll: { pagePoint, dx, dy in
                            session.scrollPage(at: pagePoint, deltaX: dx, deltaY: dy)
                        }
                    )
                    .accessibilityElement()
                    .accessibilityLabel(session.isControlling ? "\(peer.name) 的浏览器页面，可点按与滑动操作" : "\(peer.name) 的浏览器实时画面，只读观看中")
                    .accessibilityIdentifier("browser-fullscreen-stage")
                    #else
                    Image(decorative: image, scale: 1)
                        .resizable()
                        .scaledToFit()
                    #endif

                    if let indicator = tapIndicator {
                        Circle()
                            .strokeBorder(Palette.accentText, lineWidth: 2)
                            .background(Circle().fill(Palette.accent.opacity(0.18)))
                            .frame(width: 34, height: 34)
                            .position(indicator.point)
                            .allowsHitTesting(false)
                            .transition(reduced ? .opacity : .scale(scale: 0.6).combined(with: .opacity))
                    }

                    if zoomed {
                        VStack {
                            Spacer()
                            HStack {
                                Spacer()
                                Button {
                                    resetZoomNonce += 1
                                } label: {
                                    Label("还原缩放", systemImage: "1.magnifyingglass")
                                        .font(.caption.weight(.semibold))
                                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                                        .padding(.horizontal, 12)
                                        .frame(minWidth: 44, minHeight: 44)
                                        .contentShape(Capsule())
                                }
                                .buttonStyle(.plain)
                                .plate(22, interactive: true)
                                .accessibilityIdentifier("browser-reset-zoom")
                            }
                        }
                        .padding(12)
                    }
                } else {
                    BrowserPlaceholderView(session: session, botName: peer.name)
                        .padding(20)
                }
            }
            .overlay(alignment: .top) {
                Rectangle().fill(Palette.hairline).frame(height: 1 / scale)
            }
            .overlay(alignment: .bottom) {
                Rectangle().fill(Palette.hairline).frame(height: 1 / scale)
            }
            .onAppear {
                if !editingAddress && !session.showingKeyboardBar {
                    session.updateViewportContainer(geo.size)
                }
            }
            .onChange(of: geo.size) { _, next in
                if !editingAddress && !session.showingKeyboardBar {
                    session.updateViewportContainer(next)
                }
            }
            .onChange(of: isLandscape) { _, _ in
                if !editingAddress && !session.showingKeyboardBar {
                    session.updateViewportContainer(geo.size)
                }
            }
            .onChange(of: editingAddress || session.showingKeyboardBar) { _, active in
                if !active {
                    session.updateViewportContainer(geo.size)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // Security: secret text goes straight to the remote focused field on send and is cleared immediately on mode change or close.
    private var remoteTypingBar: some View {
        let canSend = !typedDraft.isEmpty && session.isControlling
        return HStack(spacing: 8) {
            Button {
                typedDraft = ""
                session.toggleKeyboardBar(secret: !session.secretInputMode)
            } label: {
                Image(systemName: session.secretInputMode ? "lock.fill" : "lock")
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(session.secretInputMode ? Palette.app : Palette.ink)
                    .frame(width: 44, height: 44)
                    .background(session.secretInputMode ? Palette.ink : Color.clear, in: Circle())
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .plate(interactive: !session.secretInputMode)
            .accessibilityLabel(session.secretInputMode ? "密码模式已开启，点击切换普通输入" : "切换密码输入模式")
            .accessibilityAddTraits(session.secretInputMode ? .isSelected : [])
            .accessibilityIdentifier("browser-secret-toggle")

            #if os(iOS)
            BrowserRemoteTextField(
                text: $typedDraft,
                focused: $typingFocused,
                secret: session.secretInputMode,
                placeholder: session.secretInputMode ? "输入密码或验证码（不会保存）" : "输入文字，空按退格或回车直达网页",
                onSubmitText: sendTypedText,
                onEmptyBackspace: { session.sendKey(.backspace) },
                onEmptyReturn: { session.sendKey(.enter) }
            )
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(Palette.panel, in: Capsule())
            .overlay(Capsule().strokeBorder(Palette.hairline, lineWidth: 1 / scale))
            #else
            Group {
                if session.secretInputMode {
                    SecureField("输入密码或验证码（不会保存）", text: $typedDraft)
                } else {
                    TextField("输入文字，回车填入网页", text: $typedDraft)
                }
            }
            .textFieldStyle(.plain)
            .focused($typingFocused)
            .onSubmit(sendTypedText)
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(Palette.panel, in: Capsule())
            .overlay(Capsule().strokeBorder(Palette.hairline, lineWidth: 1 / scale))
            .accessibilityIdentifier("browser-type-input")
            #endif

            if !typedDraft.isEmpty {
                Button("填入", action: sendTypedText)
                    .font(.subheadline.weight(.semibold))
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .foregroundStyle(canSend ? Palette.app : Palette.inkSecondary)
                    .padding(.horizontal, 14)
                    .frame(minWidth: 56, minHeight: 44)
                    .background(canSend ? Palette.ink : Palette.inset, in: Capsule())
                    .disabled(!canSend)
                    .accessibilityIdentifier("browser-type-send")
            }

            IconButton("keyboard.chevron.compact.down", "收起键盘", size: 16) {
                typedDraft = ""
                session.closeKeyboardBar()
            }
            .plate(interactive: true)
            .accessibilityIdentifier("browser-type-close")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Palette.composer)
        .overlay(alignment: .top) {
            Rectangle().fill(Palette.hairline).frame(height: 1 / scale)
        }
    }

    private func dialogOverlay(_ dialog: BrowserDialog) -> some View {
        ZStack {
            Color.black.opacity(0.42)
                .ignoresSafeArea()

            VStack(alignment: .leading, spacing: 14) {
                Text("网页提示")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Text(verbatim: dialog.message)
                    .font(.subheadline)
                    .foregroundStyle(Palette.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                if dialog.type == "prompt" {
                    TextField("输入内容", text: $dialogInput)
                        .textFieldStyle(.plain)
                        .padding(.horizontal, 12)
                        .frame(minHeight: 44)
                        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .accessibilityIdentifier("browser-dialog-input")
                }
                HStack(spacing: 10) {
                    if dialog.type != "alert" {
                        Button("取消") {
                            session.answerDialog(accept: false)
                        }
                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(Palette.panel, in: Capsule())
                        .accessibilityIdentifier("browser-dialog-cancel")
                    }
                    Button("确定") {
                        session.answerDialog(
                            accept: true,
                            promptText: dialog.type == "prompt" ? dialogInput : nil
                        )
                    }
                    .font(.subheadline.weight(.semibold))
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .foregroundStyle(Palette.app)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .background(Palette.ink, in: Capsule())
                    .accessibilityIdentifier("browser-dialog-accept")
                }
            }
            .padding(20)
            .frame(maxWidth: 340)
            .background(Palette.composer, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .strokeBorder(Palette.hairline, lineWidth: 1 / scale)
            )
            .padding(24)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("browser-dialog")
    }

    private func submitAddress() {
        let target = addressDraft.trimmed
        guard !target.isEmpty else { return }
        addressFocused = false
        editingAddress = false
        session.navigate(to: target)
    }

    private func sendTypedText() {
        guard !typedDraft.isEmpty, session.isControlling else { return }
        let payload = typedDraft
        typedDraft = ""
        session.sendText(payload)
    }

    private func toggleOrientation(currentlyLandscape: Bool) {
        let nextLandscape = !currentlyLandscape
        session.setLandscape(nextLandscape)
        #if os(iOS)
        BrowserOrientation.setLandscape(nextLandscape)
        #endif
    }

    private func showTapFeedback(at point: CGPoint) {
        let id = UUID()
        withAnimation(reduced ? nil : .easeOut(duration: 0.16)) {
            tapIndicator = (id, point)
        }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(320))
            if tapIndicator?.id == id {
                withAnimation(reduced ? nil : .easeOut(duration: 0.20)) {
                    tapIndicator = nil
                }
            }
        }
    }
}

#if os(iOS)
private struct BrowserInteractiveCanvas: UIViewRepresentable {
    let image: CGImage
    let viewport: CGSize
    let operating: Bool
    let resetNonce: Int
    @Binding var zoomed: Bool
    let onTap: (BrowserPagePoint, CGPoint, Int) -> Void
    let onScroll: (BrowserPagePoint, Double, Double) -> Void

    final class StageScrollView: UIScrollView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
        let picture = UIImageView()
        var current: BrowserInteractiveCanvas
        private var laidOutBounds = CGSize.zero
        private var laidOutImageSize = CGSize.zero
        private var lastResetNonce: Int
        private var singleTap: UITapGestureRecognizer!
        private var doubleTap: UITapGestureRecognizer!
        private var remotePan: UIPanGestureRecognizer!
        private var previousTap: (time: TimeInterval, location: CGPoint)?
        private var lastPanLocation = CGPoint.zero
        private var panAnchorPagePoint: BrowserPagePoint?

        init(_ current: BrowserInteractiveCanvas) {
            self.current = current
            self.lastResetNonce = current.resetNonce
            super.init(frame: .zero)
            delegate = self
            backgroundColor = .clear
            contentInsetAdjustmentBehavior = .never
            minimumZoomScale = 1
            maximumZoomScale = 4
            showsHorizontalScrollIndicator = false
            showsVerticalScrollIndicator = false
            bouncesZoom = true
            bounces = false
            decelerationRate = .fast

            picture.contentMode = .scaleAspectFit
            picture.image = UIImage(cgImage: current.image)
            addSubview(picture)

            singleTap = UITapGestureRecognizer(target: self, action: #selector(handleSingleTap(_:)))
            singleTap.delegate = self
            doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))
            doubleTap.numberOfTapsRequired = 2
            doubleTap.delegate = self
            addGestureRecognizer(doubleTap)
            addGestureRecognizer(singleTap)

            remotePan = UIPanGestureRecognizer(target: self, action: #selector(handleRemotePan(_:)))
            remotePan.maximumNumberOfTouches = 1
            remotePan.delegate = self
            addGestureRecognizer(remotePan)

            panGestureRecognizer.isEnabled = false
        }

        required init?(coder: NSCoder) { nil }

        override func layoutSubviews() {
            super.layoutSubviews()
            let imgSize = CGSize(width: current.image.width, height: current.image.height)
            guard bounds.width > 0, bounds.height > 0 else { return }
            let boundsChanged = bounds.size != laidOutBounds
            let imageChangedAt1x = imgSize != laidOutImageSize && zoomScale <= 1.01
            guard boundsChanged || imageChangedAt1x else { return }
            laidOutBounds = bounds.size
            laidOutImageSize = imgSize
            let ratio = min(bounds.width / max(1, imgSize.width), bounds.height / max(1, imgSize.height))
            if zoomScale > 1.01 {
                zoomScale = 1
                if current.zoomed {
                    DispatchQueue.main.async { [weak self] in self?.current.zoomed = false }
                }
            }
            panGestureRecognizer.isEnabled = false
            picture.frame = CGRect(x: 0, y: 0, width: imgSize.width * ratio, height: imgSize.height * ratio)
            contentSize = picture.frame.size
            recenter()
        }

        func update(_ next: BrowserInteractiveCanvas) {
            let previous = current
            current = next
            if next.image !== previous.image {
                let nextSize = CGSize(width: next.image.width, height: next.image.height)
                picture.image = UIImage(cgImage: next.image)
                if nextSize != laidOutImageSize && zoomScale <= 1.01 {
                    laidOutBounds = .zero
                    setNeedsLayout()
                }
            }
            if next.resetNonce != lastResetNonce {
                lastResetNonce = next.resetNonce
                if zoomScale > 1.01 {
                    setZoomScale(1, animated: !UIAccessibility.isReduceMotionEnabled)
                }
            }
        }

        private func recenter() {
            let x = max(0, (bounds.width - contentSize.width) / 2)
            let y = max(0, (bounds.height - contentSize.height) / 2)
            contentInset = UIEdgeInsets(top: y, left: x, bottom: y, right: x)
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? {
            picture
        }

        func scrollViewDidZoom(_ scrollView: UIScrollView) {
            recenter()
            let isZoomed = zoomScale > 1.01
            panGestureRecognizer.isEnabled = isZoomed
            if !isZoomed, CGSize(width: current.image.width, height: current.image.height) != laidOutImageSize {
                setNeedsLayout()
            }
            if isZoomed != current.zoomed {
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    self.current.zoomed = self.zoomScale > 1.01
                }
            }
        }

        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRequireFailureOf otherGestureRecognizer: UIGestureRecognizer) -> Bool {
            if gestureRecognizer === singleTap && otherGestureRecognizer === doubleTap {
                return !current.operating || zoomScale > 1.01
            }
            return false
        }

        override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
            if gestureRecognizer === doubleTap {
                return zoomScale > 1.01 || !current.operating
            }
            if gestureRecognizer === remotePan {
                guard current.operating, zoomScale <= 1.01 else { return false }
                let pointInPicture = remotePan.location(in: picture)
                return BrowserGeometry.mapFromFittedImage(
                    point: pointInPicture,
                    fittedSize: picture.bounds.size,
                    viewport: current.viewport,
                    clamp: false
                ) != nil
            }
            return super.gestureRecognizerShouldBegin(gestureRecognizer)
        }

        @objc private func handleSingleTap(_ recognizer: UITapGestureRecognizer) {
            guard recognizer.state == .ended, current.operating else { return }
            let local = recognizer.location(in: picture)
            guard let mapped = BrowserGeometry.mapFromFittedImage(
                point: local,
                fittedSize: picture.bounds.size,
                viewport: current.viewport,
                clamp: false
            ) else { return }
            let now = ProcessInfo.processInfo.systemUptime
            let clicks: Int
            if let prev = previousTap, now - prev.time <= 0.30,
               hypot(local.x - prev.location.x, local.y - prev.location.y) <= 28 {
                clicks = 2
                previousTap = nil
            } else {
                clicks = 1
                previousTap = (now, local)
            }
            let viewLocation = recognizer.location(in: self)
            let visiblePoint = CGPoint(
                x: viewLocation.x - contentOffset.x,
                y: viewLocation.y - contentOffset.y
            )
            current.onTap(mapped, visiblePoint, clicks)
        }

        @objc private func handleDoubleTap(_ recognizer: UITapGestureRecognizer) {
            guard recognizer.state == .ended else { return }
            if zoomScale > 1.01 {
                setZoomScale(1, animated: !UIAccessibility.isReduceMotionEnabled)
                return
            }
            guard !current.operating else { return }
            let point = recognizer.location(in: picture)
            guard picture.bounds.contains(point) else { return }
            let targetScale: CGFloat = 2.4
            let w = picture.bounds.width / targetScale
            let h = picture.bounds.height / targetScale
            zoom(
                to: CGRect(x: point.x - w / 2, y: point.y - h / 2, width: w, height: h),
                animated: !UIAccessibility.isReduceMotionEnabled
            )
        }

        @objc private func handleRemotePan(_ recognizer: UIPanGestureRecognizer) {
            guard current.operating, zoomScale <= 1.01 else { return }
            let location = recognizer.location(in: picture)
            switch recognizer.state {
            case .began:
                lastPanLocation = location
                panAnchorPagePoint = BrowserGeometry.mapFromFittedImage(
                    point: location,
                    fittedSize: picture.bounds.size,
                    viewport: current.viewport,
                    clamp: false
                )
            case .changed:
                guard let anchor = panAnchorPagePoint else { return }
                let dx = Double(lastPanLocation.x - location.x) * anchor.scale
                let dy = Double(lastPanLocation.y - location.y) * anchor.scale
                lastPanLocation = location
                let currentPoint = BrowserGeometry.mapFromFittedImage(
                    point: location,
                    fittedSize: picture.bounds.size,
                    viewport: current.viewport,
                    clamp: true
                ) ?? anchor
                current.onScroll(currentPoint, dx, dy)
            default:
                panAnchorPagePoint = nil
            }
        }
    }

    func makeUIView(context: Context) -> StageScrollView {
        StageScrollView(self)
    }

    func updateUIView(_ view: StageScrollView, context: Context) {
        view.update(self)
    }
}

private final class RemoteBackspacingTextField: UITextField {
    var onEmptyDelete: (() -> Void)?

    override func deleteBackward() {
        let wasEmpty = (text ?? "").isEmpty && markedTextRange == nil
        super.deleteBackward()
        if wasEmpty {
            onEmptyDelete?()
        }
    }
}

private struct BrowserRemoteTextField: UIViewRepresentable {
    @Binding var text: String
    @Binding var focused: Bool
    let secret: Bool
    let placeholder: String
    let onSubmitText: () -> Void
    let onEmptyBackspace: () -> Void
    let onEmptyReturn: () -> Void

    final class Coordinator: NSObject, UITextFieldDelegate {
        var parent: BrowserRemoteTextField

        init(_ parent: BrowserRemoteTextField) {
            self.parent = parent
        }

        @objc func editingChanged(_ sender: UITextField) {
            guard sender.markedTextRange == nil else { return }
            let next = sender.text ?? ""
            if parent.text != next {
                parent.text = next
            }
        }

        func textFieldDidBeginEditing(_ textField: UITextField) {
            if !parent.focused {
                DispatchQueue.main.async { [weak self] in self?.parent.focused = true }
            }
        }

        func textFieldDidEndEditing(_ textField: UITextField) {
            if parent.focused {
                DispatchQueue.main.async { [weak self] in self?.parent.focused = false }
            }
        }

        func textFieldShouldReturn(_ textField: UITextField) -> Bool {
            guard textField.markedTextRange == nil else { return false }
            if (textField.text ?? "").isEmpty {
                parent.onEmptyReturn()
            } else {
                parent.onSubmitText()
                textField.text = ""
            }
            return false
        }
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIView(context: Context) -> RemoteBackspacingTextField {
        let field = RemoteBackspacingTextField()
        field.delegate = context.coordinator
        field.addTarget(context.coordinator, action: #selector(Coordinator.editingChanged(_:)), for: .editingChanged)
        field.font = UIFont.preferredFont(forTextStyle: .body)
        field.adjustsFontForContentSizeCategory = true
        field.textColor = UIColor(Palette.ink)
        field.returnKeyType = .send
        field.enablesReturnKeyAutomatically = false
        field.clearButtonMode = .never
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        field.accessibilityIdentifier = "browser-type-input"
        field.onEmptyDelete = onEmptyBackspace
        applyConfiguration(to: field)
        return field
    }

    func updateUIView(_ field: RemoteBackspacingTextField, context: Context) {
        context.coordinator.parent = self
        field.onEmptyDelete = onEmptyBackspace
        field.textColor = UIColor(Palette.ink)
        applyConfiguration(to: field)
        if field.markedTextRange == nil && field.text != text {
            field.text = text
        }
        if focused && !field.isFirstResponder && field.window != nil {
            DispatchQueue.main.async {
                if self.focused && !field.isFirstResponder && field.window != nil {
                    field.becomeFirstResponder()
                }
            }
        } else if !focused && field.isFirstResponder {
            field.resignFirstResponder()
        }
    }

    static func dismantleUIView(_ uiView: RemoteBackspacingTextField, coordinator: Coordinator) {
        uiView.text = ""
        uiView.onEmptyDelete = nil
    }

    private func applyConfiguration(to field: RemoteBackspacingTextField) {
        if field.isSecureTextEntry != secret {
            field.isSecureTextEntry = secret
        }
        field.autocorrectionType = secret ? .no : .default
        field.spellCheckingType = secret ? .no : .default
        field.autocapitalizationType = secret ? .none : .sentences
        field.smartQuotesType = .no
        field.smartDashesType = .no
        field.textContentType = nil
        if field.placeholder != placeholder {
            field.placeholder = placeholder
        }
    }
}
#endif
