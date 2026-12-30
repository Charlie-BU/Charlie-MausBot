import SwiftUI

#if os(iOS) && !VERIFICATION
@main
struct MausBotApp: App {
    @UIApplicationDelegateAdaptor(NotificationDelegate.self) private var notificationDelegate
    var body: some Scene {
        WindowGroup { SessionView() }
    }
}
#endif

extension EnvironmentValues {
    @Entry var launchInFlight = false
}

struct LaunchTarget: PreferenceKey {
    static var defaultValue: Anchor<CGRect>? { nil }
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) {
        if let next = nextValue() { value = next }
    }
}

private struct LaunchFace: View {
    let ready: Bool
    let target: CGRect?
    let size: CGSize
    let glyph: Glyph
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var start = Date.now
    @State private var departure: Date?

    var body: some View {
        TimelineView(.animation) { clock in
            let elapsed = max(0, clock.date.timeIntervalSince(start))
            let t = departure.map { min(1, max(0, clock.date.timeIntervalSince($0) / (reduced ? 0.12 : 0.32))) } ?? 0
            let p = t * t * (3 - 2 * t)
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            let end = reduced ? nil : target.flatMap { CGRect(origin: .zero, size: size).contains($0) ? $0 : nil }
            let hop = reduced ? 0 : (1 - cos(elapsed * .pi / 0.56)) * 0.5 * (1 - p)
            let arc = end == nil ? 0 : sin(p * .pi)
            let x = center.x + ((end?.midX ?? center.x) - center.x) * p
            let y = center.y + ((end?.midY ?? center.y) - center.y) * p - 8 * hop - 24 * arc
            ZStack {
                Palette.app.ignoresSafeArea().opacity(1 - p)
                Avatar(glyph: glyph, size: 96, state: reduced || ready ? .idle : expression(elapsed), animates: !reduced)
                    .rotationEffect(.degrees(-2 * hop + 5 * arc))
                    .scaleEffect(1 + ((end?.width ?? 96) / 96 - 1) * p)
                    .position(x: x, y: y)
                    .opacity(end == nil ? 1 - p : 1)
            }
            .contentShape(Rectangle())
        }
        .onChange(of: ready, initial: true) { if ready { departure = .now } }
    }

    private func expression(_ elapsed: Double) -> Expression {
        if elapsed.truncatingRemainder(dividingBy: 2.1) > 1.6 { return .idle }
        return [Expression.happy, .searching, .thinking][Int(elapsed / 2.1) % 3]
    }
}

struct SessionView: View {
    @Environment(\.scenePhase) private var phase
    @State private var workspace: Workspace?
    @State private var checking = true
    @State private var launching = false
    @State private var skippedLaunch = false
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var issue: String?
    @State private var retry = UUID()
    @State private var invitation: Invitation?
    @State private var connecting = false
    @State private var incoming: Invitation?
    @State private var keychainUnavailable = false
    @State private var manageStorage = false
    #if DEBUG && os(iOS)
    @State private var railway: RailwayDebug?
    @State private var matchingCode: String?
    #endif

    var body: some View {
        ZStack {
            if let workspace, workspace.storageUnavailable {
                VStack(spacing: 12) {
                    BlankSlate(symbol: "lock.doc", title: "暂时无法读取本机草稿", hint: "为保留原来的草稿，已暂停写入。请检查设备是否已解锁。")
                    Button("重试") { workspace.connect() }.buttonStyle(InkButton())
                    Button("设备与连接") { manageStorage = true }.frame(minHeight: 44)
                }.padding(24)
                    .sheet(isPresented: $manageStorage) {
                        AccountView(disconnect: disconnect).environment(workspace)
                    }
            } else if let workspace, workspace.status != .revoked {
                WorkspaceView(workspace: workspace, disconnect: disconnect)
                    .id(workspace.server.connection.deviceID)
                    .task(id: workspace.server.connection.deviceID) { await workspace.observeNetwork() }
            } else if keychainUnavailable {
                VStack {
                    BlankSlate(symbol: "lock", title: "暂时无法读取设备授权", hint: "请解锁设备后重试。")
                    Button("重试") { restore() }.buttonStyle(InkButton())
                    Button("重新配对") { keychainUnavailable = false }.frame(minHeight: 44)
                }.padding(24)
            } else if checking {
                #if DEBUG && os(iOS)
                if let railway { debugSignIn(railway) }
                else { Palette.app.ignoresSafeArea() }
                #else
                Palette.app.ignoresSafeArea()
                #endif
            } else {
                PairView(working: connecting, issue: issue ?? workspace?.notice, incoming: incoming) { invite in
                    #if DEBUG
                    if CommandLine.arguments.contains("--ui-pair") { return }
                    #endif
                    if invitation != invite {
                        retry = UUID()
                        invitation = invite
                    }
                    connecting = true
                    issue = nil
                    Task {
                        defer { connecting = false }
                        do {
                            let connection = try await Server.pair(invite, attempt: retry)
                            try CredentialStore.save(connection)
                            invitation = nil
                            enter(connection)
                        } catch { issue = error.localizedDescription }
                    }
                }
            }
        }
        .background(Palette.app.ignoresSafeArea())
        .mausStyle()
        .environment(\.launchInFlight, launching)
        .accessibilityHidden(launching)
        .overlayPreferenceValue(LaunchTarget.self) { anchor in
            if launching {
                GeometryReader { geo in
                    LaunchFace(ready: !checking, target: anchor.map { geo[$0] }, size: geo.size,
                               glyph: workspace.flatMap { Sidebar($0.peers).hero?.glyph } ?? .maus)
                }
                .accessibilityHidden(true)
            }
        }
        .task {
            guard checking else { return }
            let delay = Task { @MainActor in
                try await Task.sleep(for: .milliseconds(150))
                if checking && !skippedLaunch && phase != .background { launching = true }
            }
            defer { delay.cancel() }
            #if DEBUG
            if CommandLine.arguments.contains("--ui-pair") { checking = false; return }
            if CommandLine.arguments.contains("--ui-fixture") ||
                ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil {
                if CommandLine.arguments.contains("--review-launch") { try? await Task.sleep(for: .seconds(2)) }
                guard !Task.isCancelled else { return }
                workspace = Showcase.make()
                checking = false
                return
            }
            #endif
            do {
                let saved = try await Task.detached(priority: .userInitiated) {
                    try CredentialStore.load().map { connection in
                        (connection, Result { try LocalFile(connection: connection).load() })
                    }
                }.value
                guard !Task.isCancelled else { return }
                if let (connection, local) = saved { enter(connection, initial: local) }
            } catch { keychainUnavailable = true }
            checking = false
            #if DEBUG && os(iOS)
            if workspace == nil, !keychainUnavailable, incoming == nil, let target = RailwayDebug() {
                launching = false
                railway = target
                checking = true
            }
            #endif
        }
        .onOpenURL { url in
            guard url.scheme?.lowercased() == "openmausbot" else { return }
            let host = url.host?.lowercased()
            if host == "shortcut-result" {
                workspace?.phoneBridge.shortcuts.handleCallbackURL(url)
                return
            }
            if host == "connections" {
                MausBotIntentRouter.shared.openConnectionsRequested = true
                return
            }
            guard !connecting, host == "pair" else { return }
            if let workspace, workspace.status != .revoked {
                workspace.notice = "已有工作区。更换连接前，请先在「设备与连接」中断开配对。"
                return
            }
            do {
                incoming = try Invitation(address: url.absoluteString, code: "")
                #if DEBUG && os(iOS)
                if railway != nil { cancelDebugSignIn() }
                #endif
                issue = nil
            } catch { issue = error.localizedDescription }
        }
        .onChange(of: workspace?.status) { _, state in
            guard state == .revoked, workspace?.file != nil else { return }
            #if os(iOS)
            PhoneAlerts.shared.detach()
            #endif
            do { try CredentialStore.clear() }
            catch { issue = error.localizedDescription }
        }
        .task(id: checking) {
            guard !checking, launching else { return }
            try? await Task.sleep(for: .milliseconds(reduced ? 120 : 320))
            if !Task.isCancelled { launching = false }
        }
        .onChange(of: phase) { _, value in
            if value == .background { skippedLaunch = true; launching = false }
            if value == .active && keychainUnavailable { restore(); return }
            guard let workspace, workspace.file != nil else { return }
            if value == .active { workspace.connect() }
            else if value == .background { workspace.suspend(allowBackgroundUploads: true) }
            else { workspace.save() }
        }
    }

    #if DEBUG && os(iOS)
    private func cancelDebugSignIn() {
        railway = nil
        matchingCode = nil
        checking = false
    }

    private func debugSignIn(_ target: RailwayDebug) -> some View {
        VStack(spacing: 18) {
            Avatar(glyph: .maus, size: 78, state: .thinking)
            Text("连接 Railway").font(.title2.bold())
            Text(target.origin.host ?? "").foregroundStyle(.secondary).font(.footnote)
            if let matchingCode {
                Text(matchingCode).font(.title.monospaced().bold())
                Text("请在电脑的 MausBot 网页核对上方代码，允许此设备以管理员身份登录。此后将自动连接。")
                    .font(.callout).foregroundStyle(.secondary)
            } else { ProgressView() }
            Button("改用手动配对", action: cancelDebugSignIn).frame(minHeight: 44)
        }
        .multilineTextAlignment(.center).padding(28)
        .task {
            defer { cancelDebugSignIn() }
            do {
                let connection = try await target.login { matchingCode = $0 }
                try Task.checkCancellation()
                guard railway != nil, workspace == nil, try CredentialStore.load() == nil else { return }
                try CredentialStore.save(connection)
                enter(connection)
            } catch {
                guard !Task.isCancelled, railway != nil else { return }
                issue = "Railway 调试授权未完成。请重新运行，或使用配对码连接。"
            }
        }
    }
    #endif

    private func restore() {
        do {
            let saved = try CredentialStore.load()
            keychainUnavailable = false
            if let saved { enter(saved) }
        } catch { keychainUnavailable = true }
    }

    private func enter(_ connection: Connection, initial: Result<LocalState, Error>? = nil) {
        incoming = nil
        issue = nil
        let model = Workspace(server: Server(connection: connection), file: LocalFile(connection: connection), initial: initial)
        workspace = model
        if phase != .background { model.connect() }
    }

    private func disconnect() {
        guard let current = workspace else { return }
        do {
            if current.file != nil { try CredentialStore.clear() }
        } catch {
            current.report(error)
            return
        }
        #if os(iOS)
        PhoneAlerts.shared.detach()
        #endif
        do { try current.close() }
        catch { issue = "已断开连接，但无法清理缓存。请解锁设备后重试。" }
        manageStorage = false
        workspace = nil
    }
}
