import SwiftUI

#if os(iOS) && !VERIFICATION
@main
struct MausBotApp: App {
    var body: some Scene {
        WindowGroup { SessionView() }
    }
}
#endif

struct SessionView: View {
    @Environment(\.scenePhase) private var phase
    @State private var workspace: Workspace?
    @State private var checking = true
    @State private var issue: String?
    @State private var retry = UUID()
    @State private var invitation: Invitation?
    @State private var connecting = false
    @State private var incoming: Invitation?
    @State private var keychainUnavailable = false
    @State private var manageStorage = false

    var body: some View {
        Group {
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
                Avatar(glyph: .maus, size: 96, state: .idle)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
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
        .task {
            defer { checking = false }
            #if DEBUG
            if CommandLine.arguments.contains("--ui-pair") { return }
            if CommandLine.arguments.contains("--ui-fixture") ||
                ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil {
                workspace = Showcase.make()
                return
            }
            #endif
            restore()
        }
        .onOpenURL { url in
            guard !connecting, url.scheme?.lowercased() == "openmausbot", url.host == "pair" else { return }
            if let workspace, workspace.status != .revoked {
                workspace.notice = "已有工作区。更换连接前，请先在「设备与连接」中断开配对。"
                return
            }
            do {
                incoming = try Invitation(address: url.absoluteString, code: "")
                issue = nil
            } catch { issue = error.localizedDescription }
        }
        .onChange(of: workspace?.status) { _, state in
            guard state == .revoked, workspace?.file != nil else { return }
            do { try CredentialStore.clear() }
            catch { issue = error.localizedDescription }
        }
        .onChange(of: phase) { _, value in
            if value == .active && keychainUnavailable { restore(); return }
            guard let workspace, workspace.file != nil else { return }
            if value == .active { workspace.connect() }
            else if value == .background { workspace.suspend() }
            else { workspace.save() }
        }
    }

    private func restore() {
        do {
            let saved = try CredentialStore.load()
            keychainUnavailable = false
            if let saved { enter(saved) }
        } catch { keychainUnavailable = true }
    }

    private func enter(_ connection: Connection) {
        incoming = nil
        issue = nil
        let model = Workspace(server: Server(connection: connection), file: LocalFile(connection: connection))
        workspace = model
        model.connect()
    }

    private func disconnect() {
        guard let current = workspace else { return }
        do {
            if current.file != nil { try CredentialStore.clear() }
        } catch {
            current.report(error)
            return
        }
        do { try current.close() }
        catch { issue = "已断开连接，但无法清理缓存。请解锁设备后重试。" }
        manageStorage = false
        workspace = nil
    }
}
